/**
 * Rendición de gastos del cliente (SOLO servidor): topes por caso y categoría, ítems con comprobante,
 * envío con datos de pago, revisión del admin, devolución, pago y vista pública del portal.
 *
 * Las operaciones que leen, validan y escriben montos corren en una transacción que bloquea la fila
 * de la rendición (SELECT … FOR UPDATE), para que dos aprobaciones simultáneas no superen el tope.
 * Los tipos y funciones puras viven en ./expenses-shared (importables desde el cliente).
 */
import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db/client";
import {
  EXPENSE_CATEGORIES,
  SETTING_KEYS,
  caseShipments,
  expenseClaims,
  expenseItems,
  recallCases,
  settings,
  type ExpenseClaim,
  type ExpenseClaimStatus,
  type ExpenseItem,
  type RecallCase,
} from "@/db/schema";
import { EXPENSE_CATEGORY_LABELS, EXPENSE_ERRORS, EXPENSE_VALIDATION } from "@/lib/copy/es";
import { formatClp } from "@/lib/format-clp";
import { normalizeRut } from "@/lib/rut";
import { logAudit } from "@/lib/server/audit";
import { buildReceiptStorageKey, type ValidatedReceipt } from "@/lib/server/uploads";
import { getStorage } from "@/lib/storage";
import {
  DEFAULT_EXPENSE_LIMITS,
  allowedCategoriesForCase,
  computeClaimTotals,
  parseExpenseLimits,
  resolveReviewOutcome,
  toPublicClaimView,
  type ExpenseItemInput,
  type ExpenseLimits,
  type PayoutInput,
  type PublicPortalView,
  type ShipmentPair,
} from "./expenses-shared";

export * from "./expenses-shared";

/** Transacción de Drizzle (PostgreSQL o PGlite). */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type ExpenseRuleCode =
  | "INVALID"
  | "NOT_DRAFT"
  | "CATEGORY_NOT_ALLOWED"
  | "ITEM_NOT_FOUND"
  | "ITEM_FROM_RETURN"
  | "NO_ITEMS"
  | "CLAIM_NOT_FOUND"
  | "NOT_SUBMITTED"
  | "OVER_AMOUNT"
  | "OVER_LIMIT"
  | "LIMIT_UNDEFINED"
  | "PENDING_ITEMS"
  | "NOT_APPROVED"
  | "NO_OUTBOUND"
  | "RETURN_RECEIVED"
  | "RETURN_LOCKED"
  | "NO_RETURN";

/** Regla de negocio incumplida. `message` va en español y se puede mostrar al cliente o al admin. */
export class ExpenseRuleError extends Error {
  constructor(
    public readonly code: ExpenseRuleCode,
    message: string,
  ) {
    super(message);
    this.name = "ExpenseRuleError";
  }

  /** Estado HTTP sugerido para las rutas del portal: 404 no encontrado, 409 estado no permite la acción, 422 dato inválido. */
  get status(): 404 | 409 | 422 {
    return EXPENSE_RULE_STATUS[this.code];
  }
}

const EXPENSE_RULE_STATUS: Record<ExpenseRuleCode, 404 | 409 | 422> = {
  INVALID: 422,
  NOT_DRAFT: 409,
  CATEGORY_NOT_ALLOWED: 422,
  ITEM_NOT_FOUND: 404,
  ITEM_FROM_RETURN: 409,
  NO_ITEMS: 422,
  CLAIM_NOT_FOUND: 404,
  NOT_SUBMITTED: 409,
  OVER_AMOUNT: 422,
  OVER_LIMIT: 422,
  LIMIT_UNDEFINED: 422,
  PENDING_ITEMS: 409,
  NOT_APPROVED: 409,
  NO_OUTBOUND: 409,
  RETURN_RECEIVED: 409,
  RETURN_LOCKED: 409,
  NO_RETURN: 409,
};

// ── Topes ─────────────────────────────────────────────────────────────

/** Topes por caso y categoría (null = por definir). Por defecto todos null. */
export async function getExpenseLimits(): Promise<ExpenseLimits> {
  const db = await getDb();
  const row = await db.query.settings.findFirst({ where: eq(settings.key, SETTING_KEYS.EXPENSE_LIMITS) });
  if (!row) return { ...DEFAULT_EXPENSE_LIMITS };
  try {
    return parseExpenseLimits(JSON.parse(row.value));
  } catch (err) {
    console.error("[rendición] topes guardados ilegibles; se usan topes por definir", err);
    return { ...DEFAULT_EXPENSE_LIMITS };
  }
}

/** Guarda los topes (enteros ≥ 0 o null). */
export async function setExpenseLimits(limits: ExpenseLimits, actor: string): Promise<ExpenseLimits> {
  for (const cat of EXPENSE_CATEGORIES) {
    const v = limits[cat];
    if (v !== null && (!Number.isInteger(v) || v < 0)) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.limit);
  }
  const next = parseExpenseLimits(limits);
  const before = await getExpenseLimits();
  const db = await getDb();
  const now = new Date();
  const value = JSON.stringify(next);
  await db
    .insert(settings)
    .values({ key: SETTING_KEYS.EXPENSE_LIMITS, value, updatedBy: actor, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedBy: actor, updatedAt: now } });
  await logAudit({ type: "EXPENSE_LIMITS_CHANGED", actor, payload: { from: before, to: next } });
  return next;
}

/** Habilita o deshabilita la rendición del protector de cuadro en el caso. */
export async function setFrameProtectorEnabled(caseUuid: string, enabled: boolean, actor: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db.select({ before: recallCases.frameProtectorEnabled }).from(recallCases).where(eq(recallCases.id, caseUuid));
  if (!row) return false;
  if (row.before === enabled) return false;
  await db.update(recallCases).set({ frameProtectorEnabled: enabled, updatedAt: new Date() }).where(eq(recallCases.id, caseUuid));
  await logAudit({ type: "FRAME_PROTECTOR_SET", actor, caseId: caseUuid, payload: { enabled } });
  return true;
}

// ── Rendición ─────────────────────────────────────────────────────────

/** Rendición del caso dentro de una transacción (la crea en DRAFT si no existe) y bloquea su fila. */
export async function ensureClaimTx(tx: Tx, caseUuid: string): Promise<ExpenseClaim> {
  await tx.insert(expenseClaims).values({ caseId: caseUuid }).onConflictDoNothing({ target: expenseClaims.caseId });
  const [claim] = await tx.select().from(expenseClaims).where(eq(expenseClaims.caseId, caseUuid)).for("update");
  if (!claim) throw new ExpenseRuleError("CLAIM_NOT_FOUND", EXPENSE_ERRORS.claimNotFound);
  return claim;
}

/** Rendición del caso; la crea en DRAFT si no existe. */
export async function ensureClaim(caseUuid: string): Promise<ExpenseClaim> {
  const db = await getDb();
  return db.transaction((tx) => ensureClaimTx(tx, caseUuid));
}

async function lockClaimById(tx: Tx, claimId: string): Promise<ExpenseClaim> {
  const [claim] = await tx.select().from(expenseClaims).where(eq(expenseClaims.id, claimId)).for("update");
  if (!claim) throw new ExpenseRuleError("CLAIM_NOT_FOUND", EXPENSE_ERRORS.claimNotFound);
  return claim;
}

async function deleteBlob(key: string): Promise<void> {
  try {
    await getStorage().delete(key);
  } catch (err) {
    console.error("[rendición] no se pudo borrar el comprobante", key, err);
  }
}

/** Agrega un gasto a la rendición (solo en DRAFT y con categoría habilitada para el caso). Guarda el comprobante. */
export async function addExpenseItem(
  caseRow: RecallCase,
  input: ExpenseItemInput,
  receipt: ValidatedReceipt,
  opts: { shipmentId?: string } = {},
): Promise<ExpenseItem> {
  if (input.receiptInCustomerName !== true) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.receiptInCustomerName);
  const limits = await getExpenseLimits();
  if (!allowedCategoriesForCase(caseRow, limits).includes(input.category)) {
    throw new ExpenseRuleError("CATEGORY_NOT_ALLOWED", EXPENSE_ERRORS.categoryNotAllowed);
  }
  const key = buildReceiptStorageKey(caseRow.id, receipt.extension);
  await getStorage().put(key, receipt.data, receipt.mimeType);

  let item: ExpenseItem;
  try {
    const db = await getDb();
    item = await db.transaction(async (tx) => {
      const claim = await ensureClaimTx(tx, caseRow.id);
      if (claim.status !== "DRAFT") throw new ExpenseRuleError("NOT_DRAFT", EXPENSE_ERRORS.notDraft);
      const now = new Date();
      const [row] = await tx
        .insert(expenseItems)
        .values({
          claimId: claim.id,
          category: input.category,
          amountClp: input.amountClp,
          description: input.description,
          providerName: input.providerName,
          documentDate: input.documentDate,
          carrier: input.carrier,
          carrierOther: input.carrierOther,
          receiptStorageKey: key,
          receiptOriginalName: receipt.originalName,
          receiptMimeType: receipt.mimeType,
          receiptSizeBytes: receipt.size,
          receiptInCustomerName: true,
          shipmentId: opts.shipmentId ?? null,
        })
        .returning();
      await tx.update(expenseClaims).set({ updatedAt: now }).where(eq(expenseClaims.id, claim.id));
      return row!;
    });
  } catch (err) {
    await deleteBlob(key);
    throw err;
  }
  await logAudit({
    type: "EXPENSE_ITEM_ADDED",
    actor: "customer",
    caseId: caseRow.id,
    payload: { itemId: item.id, category: item.category, amountClp: item.amountClp },
  });
  return item;
}

/** Elimina un gasto (solo DRAFT). Los gastos creados desde la devolución se gestionan desde la devolución. */
export async function removeExpenseItem(caseRow: RecallCase, itemId: string): Promise<void> {
  const db = await getDb();
  const removed = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ item: expenseItems, claim: expenseClaims })
      .from(expenseItems)
      .innerJoin(expenseClaims, eq(expenseClaims.id, expenseItems.claimId))
      .where(and(eq(expenseItems.id, itemId), eq(expenseClaims.caseId, caseRow.id)));
    if (!found) throw new ExpenseRuleError("ITEM_NOT_FOUND", EXPENSE_ERRORS.itemNotFound);
    const claim = await lockClaimById(tx, found.claim.id);
    if (claim.status !== "DRAFT") throw new ExpenseRuleError("NOT_DRAFT", EXPENSE_ERRORS.notDraft);
    if (found.item.shipmentId) throw new ExpenseRuleError("ITEM_FROM_RETURN", EXPENSE_ERRORS.itemFromReturn);
    await tx.delete(expenseItems).where(eq(expenseItems.id, itemId));
    await tx.update(expenseClaims).set({ updatedAt: new Date() }).where(eq(expenseClaims.id, claim.id));
    return found.item;
  });
  await deleteBlob(removed.receiptStorageKey);
  await logAudit({
    type: "EXPENSE_ITEM_REMOVED",
    actor: "customer",
    caseId: caseRow.id,
    payload: { itemId, category: removed.category, amountClp: removed.amountClp },
  });
}

/** Envía la rendición a revisión con los datos de pago (≥ 1 gasto). Marca si el titular no es el cliente. */
export async function submitExpenseClaim(caseRow: RecallCase, payout: PayoutInput): Promise<ExpenseClaim> {
  const db = await getDb();
  const payeeRut = normalizeRut(payout.payeeRut);
  const payeeDiffers = payeeRut !== normalizeRut(caseRow.rut);
  const claim = await db.transaction(async (tx) => {
    const current = await ensureClaimTx(tx, caseRow.id);
    if (current.status !== "DRAFT") throw new ExpenseRuleError("NOT_DRAFT", EXPENSE_ERRORS.notDraft);
    const [{ n }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(expenseItems).where(eq(expenseItems.claimId, current.id))) as [{ n: number }];
    if (Number(n) < 1) throw new ExpenseRuleError("NO_ITEMS", EXPENSE_ERRORS.noItems);
    const now = new Date();
    const [updated] = await tx
      .update(expenseClaims)
      .set({
        status: "SUBMITTED",
        payeeName: payout.payeeName,
        payeeRut,
        bankName: payout.bankName,
        bankAccountType: payout.bankAccountType,
        bankAccountNumber: payout.bankAccountNumber,
        payeeDiffers,
        customerComment: payout.comment ?? null,
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: null,
        reviewNote: null,
        updatedAt: now,
      })
      .where(eq(expenseClaims.id, current.id))
      .returning();
    return updated!;
  });
  await logAudit({ type: "EXPENSE_SUBMITTED", actor: "customer", caseId: caseRow.id, payload: { claimId: claim.id, payeeDiffers } });
  return claim;
}

/**
 * Revisión de un gasto por el admin (rendición en SUBMITTED). Al aprobar: monto aprobado ≤ monto rendido,
 * la categoría debe tener tope (y estar habilitada) y la suma aprobada de la categoría en el caso ≤ tope.
 */
export async function reviewExpenseItem(input: {
  itemId: string;
  decision: "APPROVED" | "REJECTED";
  approvedAmountClp?: number | null;
  note?: string | null;
  actor: string;
  /** El admin verificó que el comprobante está a nombre del cliente (la acción lo exige al aprobar). */
  receiptVerified?: boolean;
}): Promise<ExpenseItem> {
  const limits = await getExpenseLimits();
  const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
  const db = await getDb();
  const { item, caseUuid } = await db.transaction(async (tx) => {
    const [ref] = await tx.select({ claimId: expenseItems.claimId }).from(expenseItems).where(eq(expenseItems.id, input.itemId));
    if (!ref) throw new ExpenseRuleError("ITEM_NOT_FOUND", EXPENSE_ERRORS.itemNotFound);
    const claim = await lockClaimById(tx, ref.claimId);
    // El ítem se lee con la rendición ya bloqueada (pudo cambiar o eliminarse entre ambas lecturas).
    const [found] = await tx.select().from(expenseItems).where(and(eq(expenseItems.id, input.itemId), eq(expenseItems.claimId, claim.id)));
    if (!found) throw new ExpenseRuleError("ITEM_NOT_FOUND", EXPENSE_ERRORS.itemNotFound);
    if (claim.status !== "SUBMITTED") throw new ExpenseRuleError("NOT_SUBMITTED", EXPENSE_ERRORS.notSubmitted);
    const now = new Date();

    if (input.decision === "REJECTED") {
      const [row] = await tx
        .update(expenseItems)
        .set({ status: "REJECTED", approvedAmountClp: null, reviewNote: note, updatedAt: now })
        .where(eq(expenseItems.id, found.id))
        .returning();
      await tx.update(expenseClaims).set({ updatedAt: now }).where(eq(expenseClaims.id, claim.id));
      return { item: row!, caseUuid: claim.caseId };
    }

    const amount = input.approvedAmountClp ?? found.amountClp;
    if (!Number.isInteger(amount) || amount < 0) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.amount);
    if (amount > found.amountClp) throw new ExpenseRuleError("OVER_AMOUNT", EXPENSE_ERRORS.overAmount);
    const [caseRow] = await tx.select({ frameProtectorEnabled: recallCases.frameProtectorEnabled }).from(recallCases).where(eq(recallCases.id, claim.caseId));
    const limit = limits[found.category];
    if (limit === null) throw new ExpenseRuleError("LIMIT_UNDEFINED", EXPENSE_ERRORS.limitUndefined);
    if (!caseRow || !allowedCategoriesForCase(caseRow, limits).includes(found.category)) {
      throw new ExpenseRuleError("CATEGORY_NOT_ALLOWED", EXPENSE_ERRORS.categoryNotAllowed);
    }
    const others = await tx
      .select({ approved: expenseItems.approvedAmountClp })
      .from(expenseItems)
      .where(and(eq(expenseItems.claimId, claim.id), eq(expenseItems.category, found.category), eq(expenseItems.status, "APPROVED"), ne(expenseItems.id, found.id)));
    const approvedOthers = others.reduce((s, o) => s + (o.approved ?? 0), 0);
    if (approvedOthers + amount > limit) {
      throw new ExpenseRuleError(
        "OVER_LIMIT",
        EXPENSE_ERRORS.overLimit(EXPENSE_CATEGORY_LABELS[found.category], formatClp(limit), formatClp(Math.max(0, limit - approvedOthers))),
      );
    }
    const [row] = await tx
      .update(expenseItems)
      .set({ status: "APPROVED", approvedAmountClp: amount, reviewNote: note, updatedAt: now })
      .where(eq(expenseItems.id, found.id))
      .returning();
    await tx.update(expenseClaims).set({ updatedAt: now }).where(eq(expenseClaims.id, claim.id));
    return { item: row!, caseUuid: claim.caseId };
  });
  await logAudit({
    type: "EXPENSE_ITEM_REVIEWED",
    actor: input.actor,
    caseId: caseUuid,
    payload: { itemId: item.id, decision: item.status, approvedAmountClp: item.approvedAmountClp, amountClp: item.amountClp, receiptVerified: input.receiptVerified ?? false },
  });
  return item;
}

/** Cierra la revisión: todos los gastos revisados → APPROVED, PARTIALLY_APPROVED o REJECTED. */
export async function finalizeExpenseReview(claimId: string, actor: string, note?: string | null): Promise<"APPROVED" | "PARTIALLY_APPROVED" | "REJECTED"> {
  const db = await getDb();
  const reviewNote = note?.trim() ? note.trim().slice(0, 1000) : null;
  const limits = await getExpenseLimits();
  const { status, caseUuid } = await db.transaction(async (tx) => {
    const claim = await lockClaimById(tx, claimId);
    if (claim.status !== "SUBMITTED") throw new ExpenseRuleError("NOT_SUBMITTED", EXPENSE_ERRORS.notSubmitted);
    const items = await tx.select().from(expenseItems).where(eq(expenseItems.claimId, claim.id));
    if (items.length === 0) throw new ExpenseRuleError("NO_ITEMS", EXPENSE_ERRORS.noItems);
    if (items.some((it) => it.status === "PENDING")) throw new ExpenseRuleError("PENDING_ITEMS", EXPENSE_ERRORS.pendingItems);
    // Los topes o el protector pueden haber cambiado después de aprobar: se revalida lo aprobado.
    const [caseRow] = await tx.select({ frameProtectorEnabled: recallCases.frameProtectorEnabled }).from(recallCases).where(eq(recallCases.id, claim.caseId));
    const allowed = caseRow ? allowedCategoriesForCase(caseRow, limits) : [];
    const totals = computeClaimTotals(items, limits);
    for (const cat of EXPENSE_CATEGORIES) {
      const t = totals.byCategory[cat];
      if (t.approved <= 0) continue;
      if (!allowed.includes(cat)) throw new ExpenseRuleError("CATEGORY_NOT_ALLOWED", EXPENSE_ERRORS.categoryNotAllowed);
      if (t.limit !== null && t.approved > t.limit) {
        throw new ExpenseRuleError("OVER_LIMIT", EXPENSE_ERRORS.approvedOverLimit(EXPENSE_CATEGORY_LABELS[cat], formatClp(t.approved), formatClp(t.limit)));
      }
    }
    const outcome = resolveReviewOutcome(items);
    const now = new Date();
    await tx
      .update(expenseClaims)
      .set({ status: outcome, reviewedAt: now, reviewedBy: actor, reviewNote, updatedAt: now })
      .where(eq(expenseClaims.id, claim.id));
    return { status: outcome, caseUuid: claim.caseId };
  });
  await logAudit({ type: "EXPENSE_REVIEW_FINALIZED", actor, caseId: caseUuid, payload: { claimId, status } });
  return status;
}

/**
 * Devuelve la rendición al cliente para que la corrija (SUBMITTED → DRAFT, con nota obligatoria).
 * Todos los gastos vuelven a PENDING (sin monto aprobado; se conserva la nota de cada uno).
 */
export async function returnExpenseClaim(claimId: string, actor: string, note: string): Promise<ExpenseClaim> {
  const text = (note ?? "").trim().slice(0, 1000);
  if (!text) throw new ExpenseRuleError("INVALID", EXPENSE_ERRORS.returnNote);
  const db = await getDb();
  const claim = await db.transaction(async (tx) => {
    const current = await lockClaimById(tx, claimId);
    if (current.status !== "SUBMITTED") throw new ExpenseRuleError("NOT_SUBMITTED", EXPENSE_ERRORS.notSubmitted);
    const now = new Date();
    await tx.update(expenseItems).set({ status: "PENDING", approvedAmountClp: null, updatedAt: now }).where(eq(expenseItems.claimId, current.id));
    const [updated] = await tx
      .update(expenseClaims)
      .set({ status: "DRAFT", reviewNote: text, reviewedAt: now, reviewedBy: actor, updatedAt: now })
      .where(eq(expenseClaims.id, current.id))
      .returning();
    return updated!;
  });
  await logAudit({ type: "EXPENSE_RETURNED", actor, caseId: claim.caseId, payload: { claimId } });
  return claim;
}

/** Marca la rendición como pagada (solo APPROVED o PARTIALLY_APPROVED; exige la referencia de la transferencia). */
export async function markExpenseClaimPaid(claimId: string, data: { paymentReference: string }, actor: string): Promise<ExpenseClaim> {
  const reference = (data.paymentReference ?? "").trim().slice(0, 120);
  if (!reference) throw new ExpenseRuleError("INVALID", EXPENSE_ERRORS.paymentReference);
  const db = await getDb();
  const claim = await db.transaction(async (tx) => {
    const current = await lockClaimById(tx, claimId);
    if (current.status !== "APPROVED" && current.status !== "PARTIALLY_APPROVED") throw new ExpenseRuleError("NOT_APPROVED", EXPENSE_ERRORS.notApproved);
    const now = new Date();
    const [updated] = await tx
      .update(expenseClaims)
      .set({ status: "PAID", paidAt: now, paidBy: actor, paymentReference: reference, updatedAt: now })
      .where(eq(expenseClaims.id, current.id))
      .returning();
    return updated!;
  });
  await logAudit({ type: "EXPENSE_PAID", actor, caseId: claim.caseId, payload: { claimId, paymentReference: reference } });
  return claim;
}

// ── Lecturas ──────────────────────────────────────────────────────────

/** Rendición del caso (sin crearla) con sus gastos en orden de creación. */
export async function getClaimWithItems(caseUuid: string): Promise<{ claim: ExpenseClaim | null; items: ExpenseItem[] }> {
  const db = await getDb();
  const [claim] = await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, caseUuid));
  if (!claim) return { claim: null, items: [] };
  const items = await db.select().from(expenseItems).where(eq(expenseItems.claimId, claim.id)).orderBy(expenseItems.createdAt);
  return { claim, items };
}

async function shipmentsOf(caseUuid: string): Promise<ShipmentPair> {
  const db = await getDb();
  const rows = await db.select().from(caseShipments).where(eq(caseShipments.caseId, caseUuid));
  return {
    outbound: rows.find((r) => r.direction === "OUTBOUND"),
    return: rows.find((r) => r.direction === "RETURN"),
  };
}

/** Vista pública completa del caso para el portal (/mi-caso). No crea la rendición. */
export async function getPublicPortalView(caseRow: RecallCase): Promise<PublicPortalView> {
  const [{ claim, items }, limits, shipments] = await Promise.all([getClaimWithItems(caseRow.id), getExpenseLimits(), shipmentsOf(caseRow.id)]);
  return toPublicClaimView(caseRow, claim, items, limits, shipments);
}

export interface ExpenseClaimListRow {
  claim: ExpenseClaim;
  case: Pick<RecallCase, "id" | "caseId" | "customerName" | "serialNumber" | "caseStatus">;
  itemCount: number;
  claimedClp: number;
  approvedClp: number;
}

/** Rendiciones (opcionalmente por estado), con totales; las más recientes primero. */
export async function listExpenseClaims(opts: { status?: ExpenseClaimStatus } = {}): Promise<ExpenseClaimListRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      claim: expenseClaims,
      case: { id: recallCases.id, caseId: recallCases.caseId, customerName: recallCases.customerName, serialNumber: recallCases.serialNumber, caseStatus: recallCases.caseStatus },
    })
    .from(expenseClaims)
    .innerJoin(recallCases, eq(recallCases.id, expenseClaims.caseId))
    .where(opts.status ? eq(expenseClaims.status, opts.status) : undefined)
    .orderBy(sql`${expenseClaims.updatedAt} desc`);
  const totals = await totalsByClaim(rows.map((r) => r.claim.id));
  return rows.map((r) => ({ ...r, ...(totals.get(r.claim.id) ?? { itemCount: 0, claimedClp: 0, approvedClp: 0 }) }));
}

async function totalsByClaim(claimIds: string[]): Promise<Map<string, { itemCount: number; claimedClp: number; approvedClp: number }>> {
  const out = new Map<string, { itemCount: number; claimedClp: number; approvedClp: number }>();
  if (claimIds.length === 0) return out;
  const db = await getDb();
  const items = await db
    .select({ claimId: expenseItems.claimId, amount: expenseItems.amountClp, status: expenseItems.status, approved: expenseItems.approvedAmountClp })
    .from(expenseItems)
    .where(inArray(expenseItems.claimId, claimIds));
  for (const it of items) {
    const t = out.get(it.claimId) ?? { itemCount: 0, claimedClp: 0, approvedClp: 0 };
    t.itemCount++;
    t.claimedClp += it.amount;
    if (it.status === "APPROVED") t.approvedClp += it.approved ?? 0;
    out.set(it.claimId, t);
  }
  return out;
}

/** Resumen de la rendición por caso (uuid interno) para listados. */
export async function getClaimSummariesByCaseIds(ids: string[]): Promise<Map<string, { status: ExpenseClaimStatus; claimedClp: number; approvedClp: number }>> {
  const out = new Map<string, { status: ExpenseClaimStatus; claimedClp: number; approvedClp: number }>();
  if (ids.length === 0) return out;
  const db = await getDb();
  const claims = await db.select({ id: expenseClaims.id, caseId: expenseClaims.caseId, status: expenseClaims.status }).from(expenseClaims).where(inArray(expenseClaims.caseId, ids));
  const totals = await totalsByClaim(claims.map((c) => c.id));
  for (const c of claims) {
    const t = totals.get(c.id);
    out.set(c.caseId, { status: c.status, claimedClp: t?.claimedClp ?? 0, approvedClp: t?.approvedClp ?? 0 });
  }
  return out;
}
