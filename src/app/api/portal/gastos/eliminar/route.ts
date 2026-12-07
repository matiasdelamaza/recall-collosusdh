import type { NextRequest } from "next/server";
import { getPublicPortalView, removeExpenseItem } from "@/lib/recall/expenses";
import {
  PORTAL_MESSAGES,
  authenticatePortal,
  portalDomainError,
  portalError,
  portalIpHash,
  portalJson,
  portalMethodNotAllowed,
  portalRateLimitGate,
  readSmallJson,
} from "@/lib/server/portal-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El cliente quita un gasto de su rendición en borrador: { token, rut, itemId }. */
export async function POST(req: NextRequest) {
  const ipHash = portalIpHash(req);
  const limited = await portalRateLimitGate(ipHash);
  if (limited) return limited;

  const parsed = await readSmallJson(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (typeof body.website === "string" && body.website.trim() !== "") return portalError(400, PORTAL_MESSAGES.invalidRequest);

  const auth = await authenticatePortal(body.token, body.rut, ipHash, "gastos/eliminar");
  if (!auth.ok) return auth.response;
  const caseRow = auth.caseRow;

  const itemId = typeof body.itemId === "string" ? body.itemId.trim() : "";
  if (!UUID_PATTERN.test(itemId)) return portalError(422, PORTAL_MESSAGES.validation, { itemId: "Gasto no válido." });

  try {
    // removeExpenseItem verifica que el gasto sea de este caso (404) y que la rendición siga en borrador (409).
    await removeExpenseItem(caseRow, itemId);
    return portalJson(await getPublicPortalView(caseRow), 200);
  } catch (err) {
    return portalDomainError(err, "api/portal/gastos/eliminar");
  }
}

export const GET = portalMethodNotAllowed;
export const PUT = portalMethodNotAllowed;
export const PATCH = portalMethodNotAllowed;
export const DELETE = portalMethodNotAllowed;
