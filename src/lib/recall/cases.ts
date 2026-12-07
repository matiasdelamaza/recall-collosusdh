/**
 * Consultas de casos para el panel interno (SOLO servidor).
 */
import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  auditEvents,
  caseFiles,
  caseNotes,
  caseShipments,
  expenseClaims,
  expenseItems,
  recallCases,
  CASE_STATUSES,
  PRIORITIES,
  REQUEST_TYPES,
  TRI_STATE,
  type AuditEvent,
  type CaseFile,
  type CaseNote,
  type CaseShipment,
  type ExpenseClaim,
  type ExpenseItem,
  type CaseStatus,
  type ExpenseClaimStatus,
  type Priority,
  type RecallCase,
  type RequestType,
  type SerialVerificationStatus,
  type TriState,
} from "@/db/schema";
import { isValidCaseId, normalizeCaseId } from "@/lib/case-id";
import { cleanRut, normalizeRut } from "@/lib/rut";
import { normalizeSerial } from "@/lib/serial";

export interface CaseListFilters {
  q?: string;
  /** "OPEN" = todos menos los cerrados (por defecto); "ALL" = todos los estados. */
  status?: CaseStatus | typeof STATUS_OPEN | typeof STATUS_ALL;
  priority?: Priority;
  damage?: TriState;
  accident?: "YES" | "NO";
  requestType?: RequestType;
  /** "ALL" = todas las verificaciones de CASE_LIST_VERIFICATIONS (por defecto). */
  verification?: (typeof CASE_LIST_VERIFICATIONS)[number] | typeof VERIFICATION_ALL;
  /** Devolución del cuadro dañado: NONE = despachado y sin devolución registrada; IN_TRANSIT = en camino; RECEIVED = recibida. */
  returnStatus?: (typeof RETURN_FILTERS)[number];
  page?: number;
  pageSize?: number;
}

export const RETURN_FILTERS = ["NONE", "IN_TRANSIT", "RECEIVED"] as const;

export const DEFAULT_PAGE_SIZE = 50;

/**
 * Casos muestra solo unidades afectadas y no identificadas (30-10-2026, pedido de Cross Mountain).
 * El resto (p. ej. tanda reforzada) queda solo en Consultas.
 */
export const CASE_LIST_VERIFICATIONS = ["AFFECTED", "NOT_IDENTIFIED"] as const satisfies readonly SerialVerificationStatus[];

/** Valor del filtro Verificación para ver todas las de CASE_LIST_VERIFICATIONS. */
export const VERIFICATION_ALL = "ALL";

/** Valores del filtro Estado: sin cerrados (por defecto) o todos los estados. */
export const STATUS_OPEN = "OPEN";
export const STATUS_ALL = "ALL";

/** Convierte searchParams (strings) en filtros tipados, descartando valores inválidos. */
export function parseCaseFilters(params: Record<string, string | string[] | undefined>): CaseListFilters {
  const pick = (k: string) => {
    const v = params[k];
    const s = Array.isArray(v) ? v[0] : v;
    return typeof s === "string" ? s.trim() : "";
  };
  const inList = <T extends string>(v: string, list: readonly T[]): T | undefined => ((list as readonly string[]).includes(v) ? (v as T) : undefined);
  const page = Math.max(1, Number.parseInt(pick("page") || "1", 10) || 1);
  return {
    q: pick("q").slice(0, 120) || undefined,
    // Casos oculta los cerrados salvo que se pidan (30-10-2026, pedido de Cross Mountain); una búsqueda abarca todos.
    status: inList(pick("status"), [...CASE_STATUSES, STATUS_OPEN, STATUS_ALL]) ?? (pick("q") ? STATUS_ALL : STATUS_OPEN),
    priority: inList(pick("priority"), PRIORITIES),
    damage: inList(pick("damage"), TRI_STATE),
    accident: inList(pick("accident"), ["YES", "NO"] as const),
    requestType: inList(pick("requestType"), REQUEST_TYPES),
    verification: inList(pick("verification"), CASE_LIST_VERIFICATIONS) ?? VERIFICATION_ALL,
    returnStatus: inList(pick("ret"), RETURN_FILTERS),
    page,
    pageSize: DEFAULT_PAGE_SIZE,
  };
}

/** Subconsulta EXISTS sobre case_shipments del caso de la fila, para un sentido y una condición extra. */
function shipmentExists(direction: "OUTBOUND" | "RETURN", extra?: SQL): SQL {
  return sql`exists (select 1 from ${caseShipments} where ${caseShipments.caseId} = ${recallCases.id} and ${caseShipments.direction} = ${direction}${extra ? sql` and ${extra}` : sql``})`;
}

function buildWhere(filters: CaseListFilters): SQL | undefined {
  const conds: SQL[] = [];
  if (filters.status === STATUS_OPEN) conds.push(ne(recallCases.caseStatus, "CLOSED"));
  else if (filters.status && filters.status !== STATUS_ALL) conds.push(eq(recallCases.caseStatus, filters.status));
  if (filters.priority) conds.push(eq(recallCases.priority, filters.priority));
  if (filters.damage) conds.push(eq(recallCases.damageReported, filters.damage));
  if (filters.accident) conds.push(eq(recallCases.accidentReported, filters.accident === "YES"));
  if (filters.requestType) conds.push(eq(recallCases.requestType, filters.requestType));
  if (filters.verification && filters.verification !== VERIFICATION_ALL) conds.push(eq(recallCases.serialVerificationStatus, filters.verification));
  else conds.push(inArray(recallCases.serialVerificationStatus, [...CASE_LIST_VERIFICATIONS]));

  if (filters.returnStatus === "NONE") conds.push(sql`${shipmentExists("OUTBOUND")} and not ${shipmentExists("RETURN")}`);
  else if (filters.returnStatus === "IN_TRANSIT") conds.push(shipmentExists("RETURN", isNull(caseShipments.receivedAt)));
  else if (filters.returnStatus === "RECEIVED") conds.push(shipmentExists("RETURN", isNotNull(caseShipments.receivedAt)));

  const q = filters.q?.trim();
  if (q) {
    const ors: SQL[] = [];
    const caseId = normalizeCaseId(q);
    if (isValidCaseId(caseId)) ors.push(eq(recallCases.caseId, caseId));
    const serial = normalizeSerial(q);
    if (serial.length >= 3) ors.push(eq(recallCases.serialNumber, serial));
    const rutClean = cleanRut(q);
    if (rutClean.length >= 7 && /^\d+[0-9K]$/.test(rutClean)) ors.push(eq(recallCases.rut, normalizeRut(q)));
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    ors.push(ilike(recallCases.serialNumber, like)); // búsqueda parcial de serie
    ors.push(ilike(recallCases.customerName, like));
    ors.push(ilike(recallCases.email, like));
    ors.push(ilike(recallCases.phone, like));
    conds.push(or(...ors)!);
  }
  return conds.length ? and(...conds) : undefined;
}

export interface CaseListResult {
  rows: RecallCase[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listCases(filters: CaseListFilters): Promise<CaseListResult> {
  const db = await getDb();
  const where = buildWhere(filters);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize ?? DEFAULT_PAGE_SIZE));

  const [{ total }] = await db.select({ total: count() }).from(recallCases).where(where);
  const rows = await db
    .select()
    .from(recallCases)
    .where(where)
    .orderBy(sql`case when ${recallCases.priority} = 'HIGH' then 0 else 1 end`, desc(recallCases.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return { rows, total: Number(total), page, pageSize, totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)) };
}

/** Resumen por caso para el listado: despacho/devolución y rendición. */
export interface CaseListExtra {
  outbound?: CaseShipment;
  return?: CaseShipment;
  claim?: { status: ExpenseClaimStatus; claimedClp: number; approvedClp: number };
}

/** Carga el resumen de despacho, devolución y rendición de los casos indicados (ids internos). */
export async function getListExtras(ids: string[]): Promise<Map<string, CaseListExtra>> {
  const out = new Map<string, CaseListExtra>();
  if (ids.length === 0) return out;
  // Importación diferida: el listado de casos no carga los módulos de despacho y rendición hasta necesitarlos.
  const [{ getShipmentsByCaseIds }, { getClaimSummariesByCaseIds }] = await Promise.all([import("./shipments"), import("./expenses")]);
  const [shipments, claims] = await Promise.all([getShipmentsByCaseIds(ids), getClaimSummariesByCaseIds(ids)]);
  for (const id of ids) {
    const sh = shipments.get(id);
    const claim = claims.get(id);
    out.set(id, { outbound: sh?.outbound, return: sh?.return, claim });
  }
  return out;
}

/** Todas las filas que cumplen los filtros (para exportación). Límite de seguridad: 20.000. */
export async function listAllCasesForExport(filters: CaseListFilters): Promise<RecallCase[]> {
  const db = await getDb();
  const where = buildWhere(filters);
  return db
    .select()
    .from(recallCases)
    .where(where)
    .orderBy(sql`case when ${recallCases.priority} = 'HIGH' then 0 else 1 end`, desc(recallCases.createdAt))
    .limit(20_000);
}

export interface CaseDetail {
  case: RecallCase;
  files: CaseFile[];
  notes: CaseNote[];
  audit: AuditEvent[];
}

export async function getCaseByCaseId(caseIdInput: string): Promise<CaseDetail | null> {
  const caseId = normalizeCaseId(caseIdInput);
  if (!isValidCaseId(caseId)) return null;
  const db = await getDb();
  const row = await db.query.recallCases.findFirst({ where: eq(recallCases.caseId, caseId) });
  if (!row) return null;
  const [files, notes, audit] = await Promise.all([
    db.select().from(caseFiles).where(eq(caseFiles.caseId, row.id)).orderBy(asc(caseFiles.createdAt)),
    db.select().from(caseNotes).where(eq(caseNotes.caseId, row.id)).orderBy(desc(caseNotes.createdAt)),
    db.select().from(auditEvents).where(eq(auditEvents.caseId, row.id)).orderBy(desc(auditEvents.createdAt)).limit(200),
  ]);
  return { case: row, files, notes, audit };
}

export async function getCaseFile(fileId: string): Promise<(CaseFile & { caseIdPublic: string }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
  const db = await getDb();
  const rows = await db
    .select({ file: caseFiles, caseIdPublic: recallCases.caseId })
    .from(caseFiles)
    .innerJoin(recallCases, eq(caseFiles.caseId, recallCases.id))
    .where(eq(caseFiles.id, fileId))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return { ...r.file, caseIdPublic: r.caseIdPublic };
}

/** Rendición del caso con sus ítems, para el detalle del panel. */
export async function getCaseExpenseDetail(caseUuid: string): Promise<{ claim: ExpenseClaim; items: ExpenseItem[] } | null> {
  const db = await getDb();
  const claim = await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.caseId, caseUuid) });
  if (!claim) return null;
  const items = await db.select().from(expenseItems).where(eq(expenseItems.claimId, claim.id)).orderBy(asc(expenseItems.createdAt));
  return { claim, items };
}

export interface ClaimListRow {
  claimId: string;
  caseId: string;
  customerName: string;
  status: ExpenseClaimStatus;
  claimedClp: number;
  approvedClp: number;
  /** Aprobado si la rendición está pagada; 0 en otro caso. */
  paidClp: number;
  updatedAt: Date;
}

/** Listado de rendiciones para el panel (sin borradores vacíos), opcionalmente filtrado por estado. */
export async function listClaimsForAdmin(status?: ExpenseClaimStatus): Promise<ClaimListRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      claimId: expenseClaims.id,
      caseId: recallCases.caseId,
      customerName: recallCases.customerName,
      status: expenseClaims.status,
      updatedAt: expenseClaims.updatedAt,
      claimed: sql<number>`coalesce(sum(${expenseItems.amountClp}), 0)`,
      approved: sql<number>`coalesce(sum(case when ${expenseItems.status} = 'APPROVED' then ${expenseItems.approvedAmountClp} else 0 end), 0)`,
    })
    .from(expenseClaims)
    .innerJoin(recallCases, eq(expenseClaims.caseId, recallCases.id))
    .leftJoin(expenseItems, eq(expenseItems.claimId, expenseClaims.id))
    .where(status ? eq(expenseClaims.status, status) : undefined)
    .groupBy(expenseClaims.id, recallCases.caseId, recallCases.customerName)
    .orderBy(desc(expenseClaims.updatedAt))
    .limit(500);
  return rows.map((r) => ({
    claimId: r.claimId,
    caseId: r.caseId,
    customerName: r.customerName,
    status: r.status,
    claimedClp: Number(r.claimed),
    approvedClp: Number(r.approved),
    paidClp: r.status === "PAID" ? Number(r.approved) : 0,
    updatedAt: r.updatedAt,
  }));
}
