/**
 * Cambio de estado de un caso (SOLO servidor). Punto único para el panel, el cierre desde el
 * listado y la recepción del cuadro dañado.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { ACTIVE_CASE_STATUSES, recallCases, type CaseStatus, type RecallCase } from "@/db/schema";
import { logAudit } from "@/lib/server/audit";
import { notifyStageChange } from "./follow-up";

export interface ChangeCaseStatusResult {
  changed: boolean;
  notified: boolean;
  row: RecallCase;
}

/**
 * Cambia el estado del caso. CLOSED y REPLACED fijan la fecha de cierre; un estado activo la limpia
 * (reabrir un caso). Con `notify`, avisa al cliente de la nueva etapa (solo afectadas y etapas del reemplazo).
 */
export async function changeCaseStatus(
  row: RecallCase,
  status: CaseStatus,
  opts: { actor: string; notify: boolean },
): Promise<ChangeCaseStatusResult> {
  if (row.caseStatus === status) return { changed: false, notified: false, row };
  const now = new Date();
  const closes = status === "CLOSED" || status === "REPLACED";
  const reopens = ACTIVE_CASE_STATUSES.includes(status);
  const db = await getDb();
  const [updated] = await db
    .update(recallCases)
    .set({ caseStatus: status, updatedAt: now, closedAt: closes ? now : reopens ? null : row.closedAt })
    .where(eq(recallCases.id, row.id))
    .returning();
  const next = updated ?? { ...row, caseStatus: status, updatedAt: now };
  await logAudit({ type: "STATUS_CHANGED", actor: opts.actor, caseId: row.id, payload: { from: row.caseStatus, to: status } });
  const notified = opts.notify ? await notifyStageChange(next) : false;
  return { changed: true, notified, row: next };
}

/** Valida la URL de retorno de una acción: solo rutas internas del panel ("/admin…", nunca "//"). */
export function safeBackUrl(value: string): string {
  return value.startsWith("/admin") && !value.startsWith("//") ? value : "/admin";
}
