import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { caseShipments, expenseClaims, type CaseShipment, type RecallCase } from "@/db/schema";
import { getEnv, getInternalNotificationEmails } from "@/lib/config";
import { CONTACT } from "@/lib/copy/es";
import { redactPortalLinks } from "@/lib/ai/redact";
import { getEmailProvider } from "@/lib/email";
import {
  affectedReminderEmail,
  contactBroadcastEmail,
  customerExpensePaidEmail,
  customerExpenseResultEmail,
  customerExpenseSubmittedEmail,
  customerFollowUpEmail,
  customerPortalLinkEmail,
  customerReturnReceivedEmail,
  customerReturnRegisteredEmail,
  customerShipmentDispatchedEmail,
  internalExpenseSubmittedEmail,
  internalReturnRegisteredEmail,
  type FollowUpKind,
  customerConfirmationEmail,
  customerResultAffectedEmail,
  customerResultNotIdentifiedEmail,
  customerResultReinforcedEmail,
  internalAffectedContactEmail,
  internalNotificationEmail,
  internalUrgentMessageEmail,
  manualEmail,
  type UrgentMessageEmailData,
  type AffectedContactEmailData,
  type CaseEmailData,
  type EmailContext,
  type RenderedEmail,
} from "@/lib/email/templates";
import { logAudit } from "@/lib/server/audit";
import { getExpenseLimits, type PublicPortalView } from "./expenses";
import { recordOutgoing } from "./mailbox";

export function getEmailContext(): EmailContext {
  const env = getEnv();
  return {
    siteUrl: env.NEXT_PUBLIC_SITE_URL,
    contactEmail: env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || CONTACT.defaultEmail,
    contactWhatsapp: env.NEXT_PUBLIC_CONTACT_WHATSAPP?.trim() || undefined,
    contactHours: env.NEXT_PUBLIC_CONTACT_HOURS?.trim() || undefined,
  };
}

type Kind =
  | "MANUAL_EMAIL" | "INTERNAL_URGENT_MESSAGE" | "CUSTOMER_FOLLOW_UP" | "CUSTOMER_BROADCAST" | "CUSTOMER_CONFIRMATION" | "INTERNAL_NEW_CASE" | "INTERNAL_AFFECTED_CONTACT" | "CUSTOMER_AFFECTED_REMINDER" | "CUSTOMER_RESULT_AFFECTED" | "CUSTOMER_RESULT_REINFORCED" | "CUSTOMER_RESULT_NOT_IDENTIFIED"
  // Despacho, devolución y rendición de gastos
  | "CUSTOMER_SHIPMENT_DISPATCHED" | "CUSTOMER_PORTAL_LINK" | "CUSTOMER_RETURN_REGISTERED" | "INTERNAL_RETURN_REGISTERED" | "CUSTOMER_RETURN_RECEIVED"
  | "CUSTOMER_EXPENSE_SUBMITTED" | "INTERNAL_EXPENSE_SUBMITTED" | "CUSTOMER_EXPENSE_RESULT" | "CUSTOMER_EXPENSE_PAID";

/** Tiempo máximo de espera por envío; pasado este plazo se registra el fallo y la petición continúa. */
const SEND_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`tiempo de espera agotado (${ms} ms)`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Dirección a la que responden los clientes: la casilla de la mesa de control si está configurada. */
export function getReplyToEmail(): string | undefined {
  return getEnv().INBOX_EMAIL || getEmailContext().contactEmail;
}

/** Los correos a clientes quedan en la bandeja (bitácora por caso); los avisos internos no. */
function isCustomerEmail(kind: Kind, to: string | string[]): boolean {
  if (kind.startsWith("INTERNAL_")) return false;
  const internal = new Set(getInternalNotificationEmails().map((e) => e.toLowerCase()));
  return (Array.isArray(to) ? to : [to]).some((e) => !internal.has(e.toLowerCase()));
}

/** `c` es el caso al que se asocia el envío en la bitácora; null para avisos sin caso (consultas). */
async function deliver(kind: Kind, to: string | string[], rendered: RenderedEmail, c: Pick<RecallCase, "id" | "caseId"> | null, label = c?.caseId ?? "", actor?: string): Promise<boolean> {
  // La copia que queda en la bandeja no guarda el token del enlace personal; el correo real sale intacto.
  const stored: RenderedEmail = { subject: rendered.subject, text: redactPortalLinks(rendered.text), html: redactPortalLinks(rendered.html) };
  const log = (status: "SENT" | "FAILED", providerId?: string, error?: string) =>
    isCustomerEmail(kind, to) ? recordOutgoing({ kind, to, rendered: stored, caseUuid: c?.id || null, providerId, status, error, actor }) : Promise.resolve();
  try {
    const provider = getEmailProvider();
    // Se envía desde EMAIL_FROM (no-reply); las respuestas llegan a la casilla de la mesa de control.
    const replyTo = getReplyToEmail();
    const res = await withTimeout(provider.send({ to, subject: rendered.subject, text: rendered.text, html: rendered.html, replyTo }), SEND_TIMEOUT_MS);
    if (res.ok) {
      await logAudit({ type: "EMAIL_SENT", caseId: c?.id || null, actor, payload: { kind, provider: res.provider, id: res.id, caseId: label } });
      await log("SENT", res.id);
      return true;
    }
    console.error(`[email] fallo al enviar ${kind} para ${label}:`, res.error);
    await logAudit({ type: "EMAIL_FAILED", caseId: c?.id || null, actor, payload: { kind, provider: res.provider, error: res.error, caseId: label } });
    await log("FAILED", undefined, res.error);
    return false;
  } catch (err) {
    console.error(`[email] excepción al enviar ${kind} para ${label}:`, err);
    const error = err instanceof Error ? err.message : String(err);
    await logAudit({ type: "EMAIL_FAILED", caseId: c?.id || null, actor, payload: { kind, error, caseId: label } });
    await log("FAILED", undefined, error);
    return false;
  }
}

/** Correo escrito por Postventa desde la bandeja. Nunca lanza. */
export async function sendManualEmail(c: Pick<RecallCase, "id" | "caseId" | "serialNumber"> | null, to: string, message: { subject: string; body: string }, actor: string): Promise<boolean> {
  return deliver("MANUAL_EMAIL", to, manualEmail(c, message, getEmailContext()), c, c?.caseId ?? to, actor);
}

/** Alerta interna "llamar ahora" por un correo de alta prioridad. Nunca lanza. */
export async function sendUrgentMessageAlert(d: UrgentMessageEmailData): Promise<boolean> {
  const internalTo = getInternalNotificationEmails();
  if (internalTo.length === 0) {
    console.warn(`[email] INTERNAL_NOTIFICATION_EMAILS no configurado: no se envió la alerta del correo ${d.messageId}`);
    return false;
  }
  return deliver("INTERNAL_URGENT_MESSAGE", internalTo, internalUrgentMessageEmail(d, getEmailContext()), null, d.caseId ?? d.fromEmail);
}

/** Correo de confirmación al cliente + alerta interna. Nunca lanza. */
export async function sendNewCaseNotifications(c: RecallCase): Promise<{ customer: boolean; internal: boolean }> {
  const ctx = getEmailContext();
  const data: CaseEmailData = c;
  const customer = await deliver("CUSTOMER_CONFIRMATION", c.email, customerConfirmationEmail(data, ctx), c);

  const internalTo = getInternalNotificationEmails();
  let internal = false;
  if (internalTo.length === 0) {
    console.warn(`[email] INTERNAL_NOTIFICATION_EMAILS no configurado: no se envió alerta interna del caso ${c.caseId}`);
    await logAudit({ type: "EMAIL_FAILED", caseId: c.id, payload: { kind: "INTERNAL_NEW_CASE", error: "sin destinatarios configurados", caseId: c.caseId } });
  } else {
    internal = await deliver("INTERNAL_NEW_CASE", internalTo, internalNotificationEmail(data, ctx), c);
  }
  return { customer, internal };
}

/** Notifica al cliente el resultado tras el reproceso contra la base oficial. Nunca lanza. */
export async function sendResultNotification(c: RecallCase, result: "AFFECTED" | "REINFORCED" | "NOT_IDENTIFIED"): Promise<boolean> {
  const ctx = getEmailContext();
  if (result === "AFFECTED") return deliver("CUSTOMER_RESULT_AFFECTED", c.email, customerResultAffectedEmail(c, ctx), c);
  if (result === "REINFORCED") return deliver("CUSTOMER_RESULT_REINFORCED", c.email, customerResultReinforcedEmail(c, ctx), c);
  return deliver("CUSTOMER_RESULT_NOT_IDENTIFIED", c.email, customerResultNotIdentifiedEmail(c, ctx), c);
}

/** Alerta interna: consulta de serie afectada con correo, aún sin caso. Nunca lanza. */
/** Seguimiento a un cliente con caso (cambio de etapa, novedad semanal o comunicado). Nunca lanza. */
export async function sendFollowUp(c: RecallCase, kind: FollowUpKind, message?: { subject: string; body: string }, to: string | string[] = c.email): Promise<boolean> {
  const outbound = c.id ? await findShipment(c.id, "OUTBOUND") : null;
  const rendered = customerFollowUpEmail({ ...c, outbound }, kind, getEmailContext(), message);
  return deliver(kind === "BROADCAST" ? "CUSTOMER_BROADCAST" : "CUSTOMER_FOLLOW_UP", to, rendered, c.id ? c : null, c.caseId);
}

/** Comunicado a quien dejó su correo con una serie afectada y no tiene caso. Nunca lanza. */
export async function sendBroadcastToContact(email: string | string[], serials: string[], message: { subject: string; body: string }): Promise<boolean> {
  return deliver("CUSTOMER_BROADCAST", email, contactBroadcastEmail(serials, message, getEmailContext()), null, serials.join(", "));
}

/** Recordatorio a quien dejó su correo con una serie afectada y no registró caso. Nunca lanza. */
export async function sendAffectedReminder(email: string, serials: string[]): Promise<boolean> {
  return deliver("CUSTOMER_AFFECTED_REMINDER", email, affectedReminderEmail(serials, getEmailContext()), null, serials.join(", "));
}

export async function sendAffectedContactNotification(d: AffectedContactEmailData): Promise<boolean> {
  const internalTo = getInternalNotificationEmails();
  if (internalTo.length === 0) {
    console.warn(`[email] INTERNAL_NOTIFICATION_EMAILS no configurado: no se envió aviso de la serie afectada ${d.serial}`);
    return false;
  }
  return deliver("INTERNAL_AFFECTED_CONTACT", internalTo, internalAffectedContactEmail(d, getEmailContext()), null, d.serial);
}

// ── Despacho, devolución y rendición de gastos ─────────────────────────

/** Envío del caso en un sentido (null si no existe o si falla la lectura: el correo sale igual). */
async function findShipment(caseUuid: string, direction: "OUTBOUND" | "RETURN"): Promise<CaseShipment | null> {
  try {
    const db = await getDb();
    const [row] = await db.select().from(caseShipments).where(and(eq(caseShipments.caseId, caseUuid), eq(caseShipments.direction, direction)));
    return row ?? null;
  } catch (err) {
    console.error("[email] no se pudo leer el despacho del caso", caseUuid, err);
    return null;
  }
}

/** Envía a los correos internos; si no hay destinatarios configurados registra el fallo y devuelve false. */
async function deliverInternal(kind: Kind, c: RecallCase, render: () => RenderedEmail): Promise<boolean> {
  const internalTo = getInternalNotificationEmails();
  if (internalTo.length === 0) {
    console.warn(`[email] INTERNAL_NOTIFICATION_EMAILS no configurado: no se envió ${kind} del caso ${c.caseId}`);
    await logAudit({ type: "EMAIL_FAILED", caseId: c.id, payload: { kind, error: "sin destinatarios configurados", caseId: c.caseId } });
    return false;
  }
  return deliver(kind, internalTo, render(), c);
}

/** Renderiza y envía sin lanzar nunca (también si falla la plantilla o una lectura previa). */
async function safeSend(kind: Kind, c: RecallCase, send: () => Promise<boolean>): Promise<boolean> {
  try {
    return await send();
  } catch (err) {
    console.error(`[email] no se pudo preparar ${kind} para ${c.caseId}:`, err);
    await logAudit({ type: "EMAIL_FAILED", caseId: c.id, payload: { kind, error: err instanceof Error ? err.message : String(err), caseId: c.caseId } });
    return false;
  }
}

/** Despacho del cuadro nuevo con el enlace personal, instrucciones de devolución y topes. Nunca lanza. */
export async function sendShipmentDispatchedEmail(c: RecallCase, shipment: CaseShipment, portalUrl: string, expiresAt: Date, actor?: string): Promise<boolean> {
  return safeSend("CUSTOMER_SHIPMENT_DISPATCHED", c, async () => {
    const limits = await getExpenseLimits();
    const rendered = customerShipmentDispatchedEmail(c, shipment, { url: portalUrl, expiresAt }, limits, getEmailContext());
    return deliver("CUSTOMER_SHIPMENT_DISPATCHED", c.email, rendered, c, c.caseId, actor);
  });
}

/** Reenvío del enlace personal al portal del caso. Nunca lanza. */
export async function sendPortalLinkEmail(c: RecallCase, portalUrl: string, expiresAt: Date, actor?: string): Promise<boolean> {
  return safeSend("CUSTOMER_PORTAL_LINK", c, async () =>
    deliver("CUSTOMER_PORTAL_LINK", c.email, customerPortalLinkEmail(c, { url: portalUrl, expiresAt }, getEmailContext()), c, c.caseId, actor),
  );
}

/** Devolución registrada: confirmación al cliente + aviso interno. Nunca lanza. */
export async function sendReturnRegisteredEmails(c: RecallCase, shipment: CaseShipment): Promise<{ customer: boolean; internal: boolean }> {
  const ctx = getEmailContext();
  const customer = await safeSend("CUSTOMER_RETURN_REGISTERED", c, async () => {
    const shippingItemCreated = shipment.costClp !== null && shipment.costClp > 0 && (await claimIsDraft(c.id));
    return deliver("CUSTOMER_RETURN_REGISTERED", c.email, customerReturnRegisteredEmail(c, shipment, ctx, { shippingItemCreated }), c);
  });
  const internal = await safeSend("INTERNAL_RETURN_REGISTERED", c, () => deliverInternal("INTERNAL_RETURN_REGISTERED", c, () => internalReturnRegisteredEmail(c, shipment, ctx)));
  return { customer, internal };
}

async function claimIsDraft(caseUuid: string): Promise<boolean> {
  const db = await getDb();
  const [claim] = await db.select({ status: expenseClaims.status }).from(expenseClaims).where(eq(expenseClaims.caseId, caseUuid));
  return claim?.status === "DRAFT";
}

/** Confirmación al cliente: recibimos el cuadro dañado y cerramos el caso. Nunca lanza. */
export async function sendReturnReceivedEmail(c: RecallCase): Promise<boolean> {
  return safeSend("CUSTOMER_RETURN_RECEIVED", c, async () => deliver("CUSTOMER_RETURN_RECEIVED", c.email, customerReturnReceivedEmail(c, getEmailContext()), c));
}

/** Rendición enviada: confirmación al cliente + aviso interno (marca si el titular difiere). Nunca lanza. */
export async function sendExpenseSubmittedEmails(c: RecallCase, view: PublicPortalView): Promise<{ customer: boolean; internal: boolean }> {
  const ctx = getEmailContext();
  const customer = await safeSend("CUSTOMER_EXPENSE_SUBMITTED", c, async () => deliver("CUSTOMER_EXPENSE_SUBMITTED", c.email, customerExpenseSubmittedEmail(c, view, ctx), c));
  const internal = await safeSend("INTERNAL_EXPENSE_SUBMITTED", c, async () => {
    const db = await getDb();
    const [claim] = await db.select({ payeeDiffers: expenseClaims.payeeDiffers }).from(expenseClaims).where(eq(expenseClaims.caseId, c.id));
    return deliverInternal("INTERNAL_EXPENSE_SUBMITTED", c, () => internalExpenseSubmittedEmail(c, view, ctx, { payeeDiffers: claim?.payeeDiffers ?? false }));
  });
  return { customer, internal };
}

/** Resultado de la revisión de la rendición (o devolución para corregir). Nunca lanza. */
export async function sendExpenseResultEmail(c: RecallCase, view: PublicPortalView, actor?: string): Promise<boolean> {
  return safeSend("CUSTOMER_EXPENSE_RESULT", c, async () => deliver("CUSTOMER_EXPENSE_RESULT", c.email, customerExpenseResultEmail(c, view, getEmailContext()), c, c.caseId, actor));
}

/** Aviso de pago (transferencia) de la rendición. Nunca lanza. */
export async function sendExpensePaidEmail(c: RecallCase, view: PublicPortalView, actor?: string, paymentReference?: string | null): Promise<boolean> {
  return safeSend("CUSTOMER_EXPENSE_PAID", c, async () =>
    deliver("CUSTOMER_EXPENSE_PAID", c.email, customerExpensePaidEmail(c, view, getEmailContext(), { paymentReference }), c, c.caseId, actor),
  );
}
