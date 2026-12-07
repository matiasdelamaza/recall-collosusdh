import type { NextRequest } from "next/server";
import { EXPENSE_AMOUNT_MAX_CLP, getPublicPortalView, isIsoDate, parseClpInput, todayInChile } from "@/lib/recall/expenses";
import { TRACKING_MAX_LENGTH, normalizeTracking, parseCarrierInput } from "@/lib/recall/shipping";
import { sendReturnRegisteredEmails } from "@/lib/recall/notifications";
import { getShipmentsByCaseIds, registerReturnShipment } from "@/lib/recall/shipments";
import {
  PORTAL_MESSAGES,
  PORTAL_MULTIPART_MAX_BYTES,
  authenticatePortal,
  consumePortalUpload,
  declaredTooLarge,
  formText,
  honeypotTriggered,
  portalDomainError,
  portalError,
  portalIpHash,
  portalJson,
  portalMethodNotAllowed,
  portalRateLimitGate,
  readForm,
} from "@/lib/server/portal-api";
import { UploadValidationError, validateReceiptUpload, type ValidatedReceipt } from "@/lib/server/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** El cliente registra la devolución del cuadro dañado (transportista, seguimiento, fecha y comprobante). */
export async function POST(req: NextRequest) {
  const ipHash = portalIpHash(req);
  const limited = await portalRateLimitGate(ipHash, { upload: true });
  if (limited) return limited;

  if (declaredTooLarge(req, PORTAL_MULTIPART_MAX_BYTES)) return portalError(413, PORTAL_MESSAGES.tooLarge);

  const form = await readForm(req);
  if (!form) return portalError(400, PORTAL_MESSAGES.invalidRequest);
  if (honeypotTriggered(form.get("website"))) return portalError(400, PORTAL_MESSAGES.invalidRequest);

  const auth = await authenticatePortal(form.get("token"), form.get("rut"), ipHash, "devolucion");
  if (!auth.ok) return auth.response;
  const caseRow = auth.caseRow;
  try {
    const previous = (await getShipmentsByCaseIds([caseRow.id])).get(caseRow.id)?.return;
    if (previous?.receivedAt) return portalError(409, PORTAL_MESSAGES.returnAlreadyReceived);
  } catch (err) {
    return portalDomainError(err, "api/portal/devolucion");
  }

  const fieldErrors: Record<string, string> = {};

  const carrier = parseCarrierInput({ carrier: formText(form, "carrier"), carrierOther: formText(form, "carrierOther") });
  if (!carrier.ok) fieldErrors[formText(form, "carrier").trim().toUpperCase() === "OTHER" ? "carrierOther" : "carrier"] = carrier.error;

  const trackingRaw = formText(form, "trackingNumber").trim().replace(/\s+/g, " ");
  const trackingNumber = normalizeTracking(trackingRaw);
  if (trackingNumber.length < 3) fieldErrors.trackingNumber = "Ingresa el número de seguimiento del envío.";
  else if (trackingRaw.length > TRACKING_MAX_LENGTH) {
    fieldErrors.trackingNumber = `El número de seguimiento no puede superar ${TRACKING_MAX_LENGTH} caracteres.`;
  }

  const shippedAt = formText(form, "shippedAt").trim();
  if (!isIsoDate(shippedAt)) fieldErrors.shippedAt = "Ingresa la fecha de envío.";
  else if (shippedAt > todayInChile()) fieldErrors.shippedAt = "La fecha de envío no puede ser futura.";

  const costClp = parseClpInput(formText(form, "costClp")) ?? null;
  if (costClp !== null && (!Number.isInteger(costClp) || costClp < 0 || costClp > EXPENSE_AMOUNT_MAX_CLP)) {
    fieldErrors.costClp = "Ingresa el monto pagado en pesos, sin decimales (máximo $5.000.000).";
  }

  let receipt: ValidatedReceipt | null = null;
  const file = form.get("receipt");
  if (!(file instanceof File) || file.size === 0) {
    fieldErrors.receipt = "Adjunta la foto o el PDF del comprobante de envío.";
  } else {
    try {
      receipt = await validateReceiptUpload(file);
    } catch (err) {
      if (!(err instanceof UploadValidationError)) return portalDomainError(err, "api/portal/devolucion");
      fieldErrors.receipt = err.message;
    }
  }

  if (Object.keys(fieldErrors).length > 0 || !receipt || !carrier.ok) {
    return portalError(422, PORTAL_MESSAGES.validation, fieldErrors);
  }

  const uploadLimited = await consumePortalUpload(ipHash);
  if (uploadLimited) return uploadLimited;

  try {
    const shipment = await registerReturnShipment(
      caseRow,
      { carrier: carrier.carrier, carrierOther: carrier.carrierOther ?? undefined, trackingNumber, shippedAt, costClp },
      receipt,
    );
    // Los correos nunca lanzan; se esperan para que queden registrados antes de responder.
    await sendReturnRegisteredEmails(caseRow, shipment);
    return portalJson(await getPublicPortalView(caseRow), 201);
  } catch (err) {
    return portalDomainError(err, "api/portal/devolucion");
  }
}

export const GET = portalMethodNotAllowed;
export const PUT = portalMethodNotAllowed;
export const PATCH = portalMethodNotAllowed;
export const DELETE = portalMethodNotAllowed;
