import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { casePortalAccess, recallCases, type RecallCase } from "@/db/schema";
import { PORTAL_LINK_TTL_DAYS, getEnv } from "@/lib/config";
import { cleanRut, normalizeRut } from "@/lib/rut";

/**
 * Enlace personal del cliente al portal de su caso (/mi-caso).
 *
 * El token (32 bytes aleatorios en base64url) viaja solo en el fragmento (#) de la URL, que el
 * navegador no envía al servidor ni a terceros en el Referer. En la base se guarda únicamente su
 * sha256: el token en claro nunca se almacena ni se registra en logs. Cada solicitud del portal
 * exige además el RUT del caso. Reenviar el enlace lo regenera e invalida el anterior.
 */

const TOKEN_BYTES = 32;
/** base64url sin relleno de 32 bytes = 43 caracteres. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Comparación en tiempo constante de dos cadenas (se comparan sus sha256 para igualar largos). */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** true si el texto tiene la forma de un token del portal (no consulta la base). */
export function isPortalTokenFormat(token: unknown): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

/**
 * Genera (o regenera) el enlace personal del caso. Reemplaza cualquier enlace anterior.
 * Devuelve la URL con el token en el fragmento y la fecha de vencimiento.
 */
export async function issuePortalAccess(caseUuid: string, actor: string, now: Date = new Date()): Promise<{ url: string; expiresAt: Date }> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(now.getTime() + PORTAL_LINK_TTL_DAYS * DAY_MS);

  const db = await getDb();
  await db
    .insert(casePortalAccess)
    .values({ caseId: caseUuid, tokenHash, expiresAt, sentAt: now, lastUsedAt: null, createdBy: actor })
    .onConflictDoUpdate({
      target: casePortalAccess.caseId,
      set: { tokenHash, expiresAt, sentAt: now, lastUsedAt: null, createdBy: actor },
    });

  const base = getEnv().NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  return { url: `${base}/mi-caso#${token}`, expiresAt };
}

/**
 * Resuelve el caso a partir del token del enlace y el RUT ingresado por el cliente.
 * Devuelve null ante cualquier fallo (token mal formado o desconocido, vencido, RUT distinto),
 * sin distinguir la causa. Si es válido, actualiza last_used_at.
 */
export async function resolvePortalAccess(token: string, rut: string, now: Date = new Date()): Promise<{ case: RecallCase } | null> {
  if (!isPortalTokenFormat(token)) return null;
  if (typeof rut !== "string") return null;
  const cleaned = cleanRut(rut);
  if (cleaned.length < 2 || cleaned.length > 9) return null;
  const rutNormalized = normalizeRut(cleaned);

  const tokenHash = sha256Hex(token);
  const db = await getDb();
  const rows = await db
    .select({ access: casePortalAccess, case: recallCases })
    .from(casePortalAccess)
    .innerJoin(recallCases, eq(recallCases.id, casePortalAccess.caseId))
    .where(eq(casePortalAccess.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  // Defensa en profundidad: la igualdad de la consulta no es de tiempo constante.
  const hashMatches = safeEqual(row.access.tokenHash, tokenHash);
  const notExpired = row.access.expiresAt.getTime() > now.getTime();
  const rutMatches = safeEqual(normalizeRut(row.case.rut), rutNormalized);
  if (!hashMatches || !notExpired || !rutMatches) return null;

  await db.update(casePortalAccess).set({ lastUsedAt: now }).where(eq(casePortalAccess.caseId, row.access.caseId));
  return { case: row.case };
}
