import type { NextRequest } from "next/server";
import { getPublicPortalView } from "@/lib/recall/expenses";
import {
  authenticatePortal,
  portalDomainError,
  portalIpHash,
  portalJson,
  portalMethodNotAllowed,
  portalRateLimitGate,
  readSmallJson,
} from "@/lib/server/portal-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Acceso del cliente al portal de su caso: { token, rut } → vista pública del caso. */
export async function POST(req: NextRequest) {
  const ipHash = portalIpHash(req);
  const limited = await portalRateLimitGate(ipHash);
  if (limited) return limited;

  const parsed = await readSmallJson(req);
  if (!parsed.ok) return parsed.response;

  const auth = await authenticatePortal(parsed.body.token, parsed.body.rut, ipHash, "acceso");
  if (!auth.ok) return auth.response;

  try {
    return portalJson(await getPublicPortalView(auth.caseRow), 200);
  } catch (err) {
    return portalDomainError(err, "api/portal/acceso");
  }
}

export const GET = portalMethodNotAllowed;
export const PUT = portalMethodNotAllowed;
export const PATCH = portalMethodNotAllowed;
export const DELETE = portalMethodNotAllowed;
