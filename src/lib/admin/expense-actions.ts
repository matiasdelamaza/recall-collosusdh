"use server";
/**
 * Server actions del panel para despacho, enlace personal, protector de cuadro, recepción de la
 * devolución, revisión y pago de la rendición de gastos, y topes. Todas exigen sesión válida,
 * validan la entrada, registran auditoría y redirigen con `?msg=…`.
 *
 * `caseId` es siempre el número público del caso (RCDH-XXXXX), no el uuid interno.
 */
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { EXPENSE_CATEGORIES, expenseClaims, expenseItems, recallCases, type RecallCase } from "@/db/schema";
import { isValidCaseId, normalizeCaseId } from "@/lib/case-id";
import {
  ExpenseRuleError,
  finalizeExpenseReview,
  getPublicPortalView,
  markExpenseClaimPaid,
  parseClpInput,
  returnExpenseClaim,
  reviewExpenseItem,
  setExpenseLimits,
  setFrameProtectorEnabled,
  shipmentInputSchema,
  type ExpenseLimits,
} from "@/lib/recall/expenses";
import { sendExpensePaidEmail, sendExpenseResultEmail, sendPortalLinkEmail, sendShipmentDispatchedEmail } from "@/lib/recall/notifications";
import { issuePortalAccess } from "@/lib/recall/portal-access";
import { markReturnReceived, registerOutboundShipment } from "@/lib/recall/shipments";
import { logAudit } from "@/lib/server/audit";
import { UploadValidationError, validateReceiptUpload, type ValidatedReceipt } from "@/lib/server/uploads";
import { requireAdmin } from "./session";

const LIMITS_PATH = "/admin/rendiciones";

function str(formData: FormData, key: string, max = 500): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function isChecked(formData: FormData, key: string): boolean {
  const v = formData.get(key);
  return v === "on" || v === "true" || v === "1";
}

async function loadCase(formData: FormData): Promise<RecallCase | null> {
  const caseId = normalizeCaseId(str(formData, "caseId", 20));
  if (!isValidCaseId(caseId)) return null;
  const db = await getDb();
  const row = await db.query.recallCases.findFirst({ where: eq(recallCases.caseId, caseId) });
  return row ?? null;
}

function caseRedirect(caseId: string, msg: string): never {
  revalidatePath(`/admin/casos/${caseId}`);
  revalidatePath("/admin");
  revalidatePath(LIMITS_PATH);
  redirect(`/admin/casos/${encodeURIComponent(caseId)}?msg=${encodeURIComponent(msg)}`);
}

/** Sin caso válido no hay detalle al que volver: se vuelve al listado de rendiciones. */
function invalidCaseRedirect(formData: FormData): never {
  const caseId = normalizeCaseId(str(formData, "caseId", 20));
  if (isValidCaseId(caseId)) caseRedirect(caseId, "expenseInvalid");
  redirect(`${LIMITS_PATH}?msg=expenseInvalid`);
}

/** Clave de mensaje para un error de las reglas (los demás errores se relanzan). */
function ruleMsg(err: unknown): "expenseInvalid" | "expenseOverLimit" {
  if (err instanceof ExpenseRuleError) return err.code === "OVER_LIMIT" || err.code === "OVER_AMOUNT" ? "expenseOverLimit" : "expenseInvalid";
  if (err instanceof UploadValidationError || err instanceof z.ZodError) return "expenseInvalid";
  throw err;
}

/** true si la rendición pertenece al caso. */
async function claimOfCase(claimId: string, caseUuid: string): Promise<boolean> {
  if (!z.uuid().safeParse(claimId).success) return false;
  const db = await getDb();
  const [row] = await db.select({ id: expenseClaims.id }).from(expenseClaims).where(and(eq(expenseClaims.id, claimId), eq(expenseClaims.caseId, caseUuid)));
  return Boolean(row);
}

/** true si el gasto pertenece a la rendición del caso. */
async function itemOfCase(itemId: string, caseUuid: string): Promise<boolean> {
  if (!z.uuid().safeParse(itemId).success) return false;
  const db = await getDb();
  const [row] = await db
    .select({ id: expenseItems.id })
    .from(expenseItems)
    .innerJoin(expenseClaims, eq(expenseClaims.id, expenseItems.claimId))
    .where(and(eq(expenseItems.id, itemId), eq(expenseClaims.caseId, caseUuid)));
  return Boolean(row);
}

/**
 * Pasos posteriores a un cambio ya guardado (enlace, vista y correo): un fallo no deshace lo guardado,
 * se registra y la acción informa "no notificado". Nunca envuelve un redirect().
 */
async function afterCommit(label: string, fn: () => Promise<boolean>): Promise<boolean> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[panel] falló el aviso posterior (${label}):`, err instanceof Error ? err.stack ?? err.message : err);
    return false;
  }
}

/** Correo con la vista pública actualizada del caso, después de guardar. */
function notifyWithView(label: string, row: RecallCase, send: (c: RecallCase, view: Awaited<ReturnType<typeof getPublicPortalView>>) => Promise<boolean>): Promise<boolean> {
  return afterCommit(label, async () => {
    const c = await freshCase(row.id, row);
    return send(c, await getPublicPortalView(c));
  });
}

async function freshCase(caseUuid: string, fallback: RecallCase): Promise<RecallCase> {
  const db = await getDb();
  const row = await db.query.recallCases.findFirst({ where: eq(recallCases.id, caseUuid) });
  return row ?? fallback;
}

// ── Despacho y enlace personal ────────────────────────────────────────

/** Registra o actualiza el despacho del cuadro nuevo; con "notifyCustomer" envía el correo con el enlace personal. */
export async function setOutboundShipmentAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);

  const parsed = shipmentInputSchema.safeParse({
    carrier: str(formData, "carrier", 40),
    carrierOther: str(formData, "carrierOther", 120),
    trackingNumber: str(formData, "trackingNumber", 200),
    shippedAt: str(formData, "shippedAt", 20),
    costClp: str(formData, "costClp", 20),
  });
  if (!parsed.success) caseRedirect(row.caseId, "expenseInvalid");

  let msg: string;
  let shipment: Awaited<ReturnType<typeof registerOutboundShipment>> | null = null;
  try {
    let receipt: ValidatedReceipt | null = null;
    const file = formData.get("receipt");
    if (file instanceof File && file.size > 0) receipt = await validateReceiptUpload(file);
    shipment = await registerOutboundShipment(row.id, parsed.data, receipt, actor);
    msg = "shipmentSaved";
  } catch (err) {
    msg = ruleMsg(err);
  }
  if (shipment && isChecked(formData, "notifyCustomer")) {
    const saved = shipment;
    msg = (await afterCommit("despacho", async () => {
      const portal = await issuePortalAccess(row.id, actor);
      await logAudit({ type: "PORTAL_LINK_SENT", actor, caseId: row.id, payload: { reason: "shipment", expiresAt: portal.expiresAt.toISOString() } });
      return sendShipmentDispatchedEmail(row, saved, portal.url, portal.expiresAt, actor);
    }))
      ? "shipmentSavedNotified"
      : "shipmentSavedNotifyFailed";
  }
  caseRedirect(row.caseId, msg);
}

/** Regenera el enlace personal del cliente (invalida el anterior) y se lo envía por correo. */
export async function sendPortalLinkAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  const portal = await issuePortalAccess(row.id, actor);
  await logAudit({ type: "PORTAL_LINK_SENT", actor, caseId: row.id, payload: { reason: "manual", expiresAt: portal.expiresAt.toISOString() } });
  const sent = await sendPortalLinkEmail(row, portal.url, portal.expiresAt, actor);
  caseRedirect(row.caseId, sent ? "portalLinkSent" : "portalLinkFailed");
}

/** Habilita ("enabled" marcado) o deshabilita la rendición del protector de cuadro en el caso. */
export async function setFrameProtectorAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  await setFrameProtectorEnabled(row.id, isChecked(formData, "enabled"), actor);
  caseRedirect(row.caseId, "protectorUpdated");
}

/** Cuadro dañado recibido en Cross Mountain: cierra el caso y avisa al cliente. */
export async function markReturnReceivedAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  let msg: string;
  try {
    const { notified } = await markReturnReceived(row.id, actor);
    msg = notified ? "returnReceived" : "returnReceivedNotNotified";
  } catch (err) {
    msg = ruleMsg(err);
  }
  caseRedirect(row.caseId, msg);
}

// ── Revisión y pago de la rendición ───────────────────────────────────

/** Aprueba (con monto, por defecto el rendido, y con "receiptVerified" marcado) o rechaza un gasto. */
export async function reviewExpenseItemAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  const itemId = str(formData, "itemId", 60);
  const decision = str(formData, "decision", 20);
  const amount = parseClpInput(str(formData, "approvedAmountClp", 20));
  if ((decision !== "APPROVED" && decision !== "REJECTED") || Number.isNaN(amount) || !(await itemOfCase(itemId, row.id))) {
    caseRedirect(row.caseId, "expenseInvalid");
  }
  // Aprobar exige que el admin verifique que el comprobante está a nombre del cliente.
  const receiptVerified = isChecked(formData, "receiptVerified");
  if (decision === "APPROVED" && !receiptVerified) caseRedirect(row.caseId, "expenseReceiptNotVerified");
  let msg: string;
  try {
    await reviewExpenseItem({ itemId, decision, approvedAmountClp: decision === "APPROVED" ? amount : null, note: str(formData, "note", 500), actor, receiptVerified });
    msg = "expenseItemReviewed";
  } catch (err) {
    msg = ruleMsg(err);
  }
  caseRedirect(row.caseId, msg);
}

/** Finaliza la revisión (todos los gastos revisados) y avisa el resultado al cliente. */
export async function finalizeExpenseReviewAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  const claimId = str(formData, "claimId", 60);
  if (!(await claimOfCase(claimId, row.id))) caseRedirect(row.caseId, "expenseInvalid");
  let msg: string;
  try {
    await finalizeExpenseReview(claimId, actor, str(formData, "note", 1000));
    msg = "expenseFinalized";
  } catch (err) {
    msg = ruleMsg(err);
  }
  if (msg === "expenseFinalized") {
    const sent = await notifyWithView("expenseFinalized", row, (c, view) => sendExpenseResultEmail(c, view, actor));
    if (!sent) msg = "expenseFinalizedNotNotified";
  }
  caseRedirect(row.caseId, msg);
}

/** Devuelve la rendición al cliente para corregirla (nota obligatoria) y le avisa por correo. */
export async function returnExpenseClaimAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  const claimId = str(formData, "claimId", 60);
  const note = str(formData, "note", 1000);
  if (!note || !(await claimOfCase(claimId, row.id))) caseRedirect(row.caseId, "expenseInvalid");
  let msg: string;
  try {
    await returnExpenseClaim(claimId, actor, note);
    msg = "expenseReturned";
  } catch (err) {
    msg = ruleMsg(err);
  }
  if (msg === "expenseReturned") {
    const sent = await notifyWithView("expenseReturned", row, (c, view) => sendExpenseResultEmail(c, view, actor));
    if (!sent) msg = "expenseReturnedNotNotified";
  }
  caseRedirect(row.caseId, msg);
}

/** Marca la rendición como pagada (exige la referencia de la transferencia) y avisa al cliente. */
export async function markExpenseClaimPaidAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const row = await loadCase(formData);
  if (!row) invalidCaseRedirect(formData);
  const claimId = str(formData, "claimId", 60);
  const paymentReference = str(formData, "paymentReference", 120);
  if (!paymentReference || !(await claimOfCase(claimId, row.id))) caseRedirect(row.caseId, "expenseInvalid");
  let msg: string;
  try {
    await markExpenseClaimPaid(claimId, { paymentReference }, actor);
    msg = "expensePaid";
  } catch (err) {
    msg = ruleMsg(err);
  }
  if (msg === "expensePaid") {
    const sent = await notifyWithView("expensePaid", row, (c, view) => sendExpensePaidEmail(c, view, actor, paymentReference));
    if (!sent) msg = "expensePaidNotNotified";
  }
  caseRedirect(row.caseId, msg);
}

// ── Topes ─────────────────────────────────────────────────────────────

/** Guarda los topes por caso y categoría (campos limit-CATEGORÍA; vacío = por definir). */
export async function saveExpenseLimitsAction(formData: FormData): Promise<void> {
  const { actor } = await requireAdmin();
  const limits = {} as ExpenseLimits;
  let valid = true;
  for (const cat of EXPENSE_CATEGORIES) {
    const raw = str(formData, `limit-${cat}`, 20);
    const value = parseClpInput(raw);
    if (value === undefined) limits[cat] = null;
    else if (Number.isInteger(value) && value >= 0) limits[cat] = value;
    else valid = false;
  }
  let msg = "expenseInvalid";
  if (valid) {
    try {
      await setExpenseLimits(limits, actor);
      msg = "expenseLimitsSaved";
    } catch (err) {
      msg = ruleMsg(err);
    }
  }
  revalidatePath(LIMITS_PATH);
  revalidatePath("/admin");
  redirect(`${LIMITS_PATH}?msg=${msg}`);
}
