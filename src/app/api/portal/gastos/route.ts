import type { NextRequest } from "next/server";
import {
  addExpenseItem,
  allowedCategoriesForCase,
  expenseItemInputSchema,
  getClaimWithItems,
  getExpenseLimits,
  getPublicPortalView,
} from "@/lib/recall/expenses";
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
  zodFieldErrors,
} from "@/lib/server/portal-api";
import { UploadValidationError, validateReceiptUpload, type ValidatedReceipt } from "@/lib/server/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Texto opcional: undefined si viene vacío. */
function optionalText(form: FormData, field: string): string | undefined {
  const v = formText(form, field).trim();
  return v === "" ? undefined : v;
}

/** El cliente agrega un gasto (con su comprobante) a la rendición en borrador. */
export async function POST(req: NextRequest) {
  const ipHash = portalIpHash(req);
  const limited = await portalRateLimitGate(ipHash, { upload: true });
  if (limited) return limited;

  if (declaredTooLarge(req, PORTAL_MULTIPART_MAX_BYTES)) return portalError(413, PORTAL_MESSAGES.tooLarge);

  const form = await readForm(req);
  if (!form) return portalError(400, PORTAL_MESSAGES.invalidRequest);
  if (honeypotTriggered(form.get("website"))) return portalError(400, PORTAL_MESSAGES.invalidRequest);

  const auth = await authenticatePortal(form.get("token"), form.get("rut"), ipHash, "gastos");
  if (!auth.ok) return auth.response;
  const caseRow = auth.caseRow;

  try {
    const { claim } = await getClaimWithItems(caseRow.id);
    if (claim && claim.status !== "DRAFT") return portalError(409, PORTAL_MESSAGES.claimNotDraft);

    const parsed = expenseItemInputSchema.safeParse({
      category: formText(form, "category").trim(),
      amountClp: formText(form, "amountClp"),
      description: formText(form, "description"),
      providerName: formText(form, "providerName"),
      documentDate: formText(form, "documentDate").trim(),
      carrier: optionalText(form, "carrier"),
      carrierOther: optionalText(form, "carrierOther"),
      receiptInCustomerName: formText(form, "receiptInCustomerName") === "on",
    });
    const fieldErrors: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);

    if (parsed.success) {
      const allowed = allowedCategoriesForCase(caseRow, await getExpenseLimits());
      if (!allowed.includes(parsed.data.category)) {
        fieldErrors.category = "Esta categoría no se puede rendir en tu caso.";
      }
    }

    let receipt: ValidatedReceipt | null = null;
    const file = form.get("receipt");
    if (!(file instanceof File) || file.size === 0) {
      fieldErrors.receipt = "Adjunta la foto o el PDF de la boleta o factura.";
    } else {
      try {
        receipt = await validateReceiptUpload(file);
      } catch (err) {
        if (!(err instanceof UploadValidationError)) throw err;
        fieldErrors.receipt = err.message;
      }
    }

    if (!parsed.success || !receipt || Object.keys(fieldErrors).length > 0) {
      return portalError(422, PORTAL_MESSAGES.validation, fieldErrors);
    }

    const uploadLimited = await consumePortalUpload(ipHash);
    if (uploadLimited) return uploadLimited;

    await addExpenseItem(caseRow, parsed.data, receipt);
    return portalJson(await getPublicPortalView(caseRow), 201);
  } catch (err) {
    return portalDomainError(err, "api/portal/gastos");
  }
}

export const GET = portalMethodNotAllowed;
export const PUT = portalMethodNotAllowed;
export const PATCH = portalMethodNotAllowed;
export const DELETE = portalMethodNotAllowed;
