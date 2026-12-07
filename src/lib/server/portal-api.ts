import "server-only";
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import type { RecallCase } from "@/db/schema";
import { RATE_LIMITS } from "@/lib/config";
import { RECEIPT_MAX_BYTES } from "@/lib/limits";
import { ExpenseRuleError } from "@/lib/recall/expenses";
import { isPortalTokenFormat, resolvePortalAccess } from "@/lib/recall/portal-access";
import { logAudit } from "@/lib/server/audit";
import { checkRateLimit, peekRateLimit } from "@/lib/server/rate-limit";
import { getClientIp, hashIp } from "@/lib/server/request";

/**
 * Utilidades comunes de la API pública del portal del caso (/api/portal/*).
 * Todas las respuestas son JSON con Cache-Control: no-store y errores { error, fieldErrors? } en español.
 * Nunca se registra el token ni el RUT en claro: solo el hash de la IP.
 */

export const PORTAL_NO_STORE = { "Cache-Control": "no-store" } as const;

export const PORTAL_MESSAGES = {
  unauthorized: "Enlace inválido, vencido o RUT incorrecto.",
  rateLimited: "Demasiados intentos. Espera unos minutos e inténtalo nuevamente.",
  uploadRateLimited: "Has subido demasiados comprobantes en poco tiempo. Espera un rato e inténtalo nuevamente.",
  invalidRequest: "Solicitud inválida. Vuelve a cargar la página e inténtalo nuevamente.",
  tooLarge: "El archivo es demasiado grande. El máximo es 4 MB por comprobante.",
  bodyTooLarge: "La solicitud es demasiado grande.",
  validation: "Revisa los datos marcados e inténtalo nuevamente.",
  serverError: "No pudimos procesar tu solicitud. Inténtalo nuevamente en unos minutos.",
  methodNotAllowed: "Método no permitido.",
  returnAlreadyReceived: "Cross Mountain ya recibió el cuadro devuelto; los datos de la devolución no se pueden modificar.",
  claimNotDraft: "Tu rendición ya fue enviada y no admite cambios.",
} as const;

/** Margen para cabeceras multipart y campos de texto sobre el comprobante (queda bajo los 4,5 MB de Vercel). */
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;
export const PORTAL_MULTIPART_MAX_BYTES = RECEIPT_MAX_BYTES + MULTIPART_OVERHEAD_BYTES;
/** Cuerpo JSON máximo de las solicitudes sin archivo. */
export const PORTAL_JSON_MAX_BYTES = 4 * 1024;

export interface PortalErrorBody {
  error: string;
  fieldErrors?: Record<string, string>;
}

export function portalJson(body: unknown, status = 200, extra?: Record<string, string>): NextResponse {
  return NextResponse.json(body, { status, headers: { ...PORTAL_NO_STORE, ...extra } });
}

export function portalError(status: number, error: string, fieldErrors?: Record<string, string>, extra?: Record<string, string>): NextResponse {
  const body: PortalErrorBody = fieldErrors && Object.keys(fieldErrors).length > 0 ? { error, fieldErrors } : { error };
  return portalJson(body, status, extra);
}

export function portalMethodNotAllowed(): NextResponse {
  return portalError(405, PORTAL_MESSAGES.methodNotAllowed, undefined, { Allow: "POST" });
}

export function portalIpHash(req: NextRequest): string {
  return hashIp(getClientIp(req));
}

function retryAfter(windowMs: number): Record<string, string> {
  return { "Retry-After": String(Math.ceil(windowMs / 1000)) };
}

/**
 * 429 si la IP ya agotó los intentos fallidos de acceso (sin consumir cupo). El tope por IP es alto
 * (IP compartidas); el bloqueo fino es por enlace, en authenticatePortal.
 * Con `upload`, también si agotó el cupo de comprobantes.
 */
export async function portalRateLimitGate(ipHash: string, opts: { upload?: boolean } = {}): Promise<NextResponse | null> {
  if ((await peekRateLimit("portal-access", ipHash, RATE_LIMITS.portalAccess)) >= RATE_LIMITS.portalAccess.max) {
    return portalError(429, PORTAL_MESSAGES.rateLimited, undefined, retryAfter(RATE_LIMITS.portalAccess.windowMs));
  }
  if (opts.upload && (await peekRateLimit("portal-upload", ipHash, RATE_LIMITS.portalUpload)) >= RATE_LIMITS.portalUpload.max) {
    return portalError(429, PORTAL_MESSAGES.uploadRateLimited, undefined, retryAfter(RATE_LIMITS.portalUpload.windowMs));
  }
  return null;
}

/** Consume cupo de subida (solo con formulario válido). Devuelve la respuesta 429 si se agotó. */
export async function consumePortalUpload(ipHash: string): Promise<NextResponse | null> {
  const rl = await checkRateLimit("portal-upload", ipHash, RATE_LIMITS.portalUpload);
  if (rl.allowed) return null;
  return portalError(429, PORTAL_MESSAGES.uploadRateLimited, undefined, { "Retry-After": String(rl.retryAfterSeconds) });
}

/** Clave del contador de fallos de un enlace: sha256 con prefijo propio (no coincide con token_hash de la base). */
function tokenFailureKey(token: string): string {
  return createHash("sha256").update(`portal-token-failures:${token}`, "utf8").digest("hex");
}

function rateLimited(retryAfterSeconds: number): NextResponse {
  return portalError(429, PORTAL_MESSAGES.rateLimited, undefined, { "Retry-After": String(retryAfterSeconds) });
}

/**
 * Valida token + RUT.
 * - Si el enlace ya acumuló RUT incorrectos (portalTokenFailures, desde cualquier IP) → 429 sin consultar.
 * - En fallo consume un intento por IP y, si el token tiene formato válido, uno por enlace; registra
 *   PORTAL_ACCESS_FAILED (solo con el hash de la IP) y devuelve el 401 genérico (o 429 si se agotó un cupo).
 * - Un acceso correcto no consume cupo.
 */
export async function authenticatePortal(
  token: unknown,
  rut: unknown,
  ipHash: string,
  route: string,
): Promise<{ ok: true; caseRow: RecallCase } | { ok: false; response: NextResponse }> {
  const tokenKey = isPortalTokenFormat(token) ? tokenFailureKey(token) : null;
  const tokenRule = RATE_LIMITS.portalTokenFailures;
  if (tokenKey && (await peekRateLimit("portal-token", tokenKey, tokenRule)) >= tokenRule.max) {
    return { ok: false, response: rateLimited(Math.ceil(tokenRule.windowMs / 1000)) };
  }

  const resolved = typeof token === "string" && typeof rut === "string" ? await resolvePortalAccess(token, rut) : null;
  if (resolved) return { ok: true, caseRow: resolved.case };

  const ipRl = await checkRateLimit("portal-access", ipHash, RATE_LIMITS.portalAccess);
  const tokenRl = tokenKey ? await checkRateLimit("portal-token", tokenKey, tokenRule) : null;
  await logAudit({ type: "PORTAL_ACCESS_FAILED", actor: "public", caseId: null, payload: { ipHash, route } });
  if (!ipRl.allowed) return { ok: false, response: rateLimited(ipRl.retryAfterSeconds) };
  if (tokenRl && !tokenRl.allowed) return { ok: false, response: rateLimited(tokenRl.retryAfterSeconds) };
  return { ok: false, response: portalError(401, PORTAL_MESSAGES.unauthorized) };
}

/** 413 si el content-length declarado supera el máximo. */
export function declaredTooLarge(req: NextRequest, max: number): boolean {
  const declared = Number(req.headers.get("content-length") ?? "0");
  return Number.isFinite(declared) && declared > max;
}

/** Lee un cuerpo JSON pequeño (≤ 4 KB). Devuelve la respuesta de error si no es válido. */
export async function readSmallJson(req: NextRequest): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  if (declaredTooLarge(req, PORTAL_JSON_MAX_BYTES)) return { ok: false, response: portalError(413, PORTAL_MESSAGES.bodyTooLarge) };
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, response: portalError(400, PORTAL_MESSAGES.invalidRequest) };
  }
  if (new TextEncoder().encode(text).byteLength > PORTAL_JSON_MAX_BYTES) {
    return { ok: false, response: portalError(413, PORTAL_MESSAGES.bodyTooLarge) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, response: portalError(400, PORTAL_MESSAGES.invalidRequest) };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, response: portalError(400, PORTAL_MESSAGES.invalidRequest) };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}

/** Lee un formulario multipart; null si no se puede interpretar. */
export async function readForm(req: NextRequest): Promise<FormData | null> {
  try {
    return await req.formData();
  } catch {
    return null;
  }
}

/** Honeypot "website": los humanos no lo ven; los bots lo rellenan. */
export function honeypotTriggered(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

/** Texto de un campo del formulario ("" si no viene o es un archivo). */
export function formText(form: FormData, field: string): string {
  const v = form.get(field);
  return typeof v === "string" ? v : "";
}

/** Primer mensaje por campo de un ZodError. */
export function zodFieldErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

function errorCode(err: unknown): string | null {
  if (typeof err !== "object" || err === null || !("code" in err)) return null;
  const code = (err as { code: unknown }).code;
  return typeof code === "string" || typeof code === "number" ? String(code) : null;
}

/**
 * Descripción de un error para los logs, sin datos del cliente: pila (o mensaje) y código de PostgreSQL.
 * Los errores de consulta de Drizzle incluyen los parámetros (RUT, cuentas, hashes) en su mensaje y en la
 * primera línea de la pila: se reemplazan por el texto SQL sin parámetros y la causa del driver.
 */
export function describeServerError(err: unknown): string {
  if (!(err instanceof Error)) return `error no estándar (${typeof err})`;
  const cause = err.cause;
  const isQueryError = "query" in err && "params" in err && typeof (err as { query: unknown }).query === "string";
  const parts: string[] = [];
  if (isQueryError) {
    const stackFrames = (err.stack ?? "").split("\n").filter((l) => l.trim().startsWith("at "));
    parts.push(`${err.name}: consulta fallida (parámetros omitidos): ${(err as { query: string }).query}`, ...stackFrames);
  } else {
    parts.push(err.stack ?? `${err.name}: ${err.message}`);
  }
  const code = errorCode(err) ?? errorCode(cause);
  if (code) parts.push(`código: ${code}`);
  if (cause instanceof Error) parts.push(`causa: ${cause.name}: ${cause.message}`);
  return parts.join("\n");
}

/**
 * Traduce un error de las reglas de negocio a una respuesta: validación (zod) → 422; ExpenseRuleError →
 * su estado (404/409/422) con su mensaje en español; el resto → 500 genérico (sin filtrar detalles internos).
 * En el 500 se registra la pila y el código del error, nunca el token, el RUT ni el cuerpo de la solicitud.
 */
export function portalDomainError(err: unknown, logTag: string): NextResponse {
  if (err instanceof ZodError) return portalError(422, PORTAL_MESSAGES.validation, zodFieldErrors(err));
  if (err instanceof ExpenseRuleError) return portalError(err.status, err.message);
  console.error(`[${logTag}] error\n${describeServerError(err)}`);
  return portalError(500, PORTAL_MESSAGES.serverError);
}
