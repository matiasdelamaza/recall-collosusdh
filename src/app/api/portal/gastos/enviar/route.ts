import type { NextRequest } from "next/server";
import type { RecallCase } from "@/db/schema";
import { getClaimWithItems, getPublicPortalView, payoutSchema, submitExpenseClaim, type PublicPortalView } from "@/lib/recall/expenses";
import { sendExpenseSubmittedEmails } from "@/lib/recall/notifications";
import {
  PORTAL_MESSAGES,
  authenticatePortal,
  describeServerError,
  portalDomainError,
  portalError,
  portalIpHash,
  portalJson,
  portalMethodNotAllowed,
  portalRateLimitGate,
  readSmallJson,
  zodFieldErrors,
} from "@/lib/server/portal-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAYOUT_FIELDS = ["payeeName", "payeeRut", "bankName", "bankAccountType", "bankAccountNumber", "comment", "acceptTerms"] as const;

/** El cliente envía su rendición a revisión con los datos para la transferencia. */
export async function POST(req: NextRequest) {
  const ipHash = portalIpHash(req);
  const limited = await portalRateLimitGate(ipHash);
  if (limited) return limited;

  const parsed = await readSmallJson(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (typeof body.website === "string" && body.website.trim() !== "") return portalError(400, PORTAL_MESSAGES.invalidRequest);

  const auth = await authenticatePortal(body.token, body.rut, ipHash, "gastos/enviar");
  if (!auth.ok) return auth.response;
  const caseRow = auth.caseRow;

  try {
    const { claim, items } = await getClaimWithItems(caseRow.id);
    if (claim && claim.status !== "DRAFT") return portalError(409, PORTAL_MESSAGES.claimNotDraft);

    // Solo los campos del pago: el token y el RUT de acceso nunca llegan a las reglas de negocio.
    const input: Record<string, unknown> = {};
    for (const f of PAYOUT_FIELDS) if (f in body) input[f] = body[f];

    const result = payoutSchema.safeParse(input);
    const fieldErrors: Record<string, string> = result.success ? {} : zodFieldErrors(result.error);
    if (body.acceptTerms !== true) fieldErrors.acceptTerms = "Debes aceptar las condiciones de la rendición.";
    if (items.length === 0) fieldErrors.items = "Agrega al menos un gasto antes de enviar la rendición.";
    if (!result.success || Object.keys(fieldErrors).length > 0) return portalError(422, PORTAL_MESSAGES.validation, fieldErrors);

    await submitExpenseClaim(caseRow, result.data);
  } catch (err) {
    return portalDomainError(err, "api/portal/gastos/enviar");
  }

  // La rendición ya quedó enviada: desde aquí ningún fallo puede responder como si el envío hubiera fallado.
  const view = await buildViewAfterSubmit(caseRow);
  if (view) {
    try {
      // Los correos llevan el resumen de la vista; se esperan para que queden registrados antes de responder.
      await sendExpenseSubmittedEmails(caseRow, view);
    } catch (err) {
      console.error(`[api/portal/gastos/enviar] correos de rendición enviada\n${describeServerError(err)}`);
    }
    return portalJson(view, 200);
  }
  // Sin vista no se pueden armar los correos; el portal recarga el caso con /api/portal/acceso.
  return portalJson({ submitted: true }, 200);
}

/** Vista tras el envío, con un reintento. null si falla dos veces (queda registrado en el log). */
async function buildViewAfterSubmit(caseRow: RecallCase): Promise<PublicPortalView | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await getPublicPortalView(caseRow);
    } catch (err) {
      console.error(`[api/portal/gastos/enviar] vista tras el envío (intento ${attempt})\n${describeServerError(err)}`);
    }
  }
  return null;
}

export const GET = portalMethodNotAllowed;
export const PUT = portalMethodNotAllowed;
export const PATCH = portalMethodNotAllowed;
export const DELETE = portalMethodNotAllowed;
