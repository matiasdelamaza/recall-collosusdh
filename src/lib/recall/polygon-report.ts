/**
 * Informe para Polygon: todo lo que Cross Mountain cobra a la fábrica por el recall (gastos reembolsados
 * a los clientes y despachos del cuadro nuevo), más el índice de comprobantes del paquete que arma
 * `npm run reporte:comprobantes`. Los nombres de archivo de las hojas Gastos y Despachos son exactamente
 * las rutas que devuelve listReceiptFilesForPackage.
 *
 * No incluye datos bancarios ni el RUT del titular de la cuenta (ni datos de contacto del cliente).
 * Montos en CLP enteros.
 */
import { asc, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  EXPENSE_CATEGORIES,
  caseShipments,
  expenseClaims,
  expenseItems,
  recallCases,
  type CaseShipment,
  type ExpenseCategory,
  type ExpenseClaim,
  type ExpenseClaimStatus,
  type ExpenseItem,
  type ExpenseItemStatus,
  type RecallCase,
} from "@/db/schema";
import { STATUS_LABELS } from "@/lib/copy/es";
import { buildXlsxWorkbook, type XlsxCell } from "@/lib/xlsx";
import { exportCarrierName, type CaseExportShipments } from "./case-export";

const TIME_ZONE = "America/Santiago";

/** Categorías de gasto en el informe. */
export const REPORT_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  FRAME_LABOR: "Mano de obra del taller (cambio de cuadro)",
  SHIPPING: "Envío / flete",
  FRAME_PROTECTOR: "Protector de cuadro",
  OTHER: "Otro",
};

export const REPORT_CLAIM_STATUS_LABELS: Record<ExpenseClaimStatus, string> = {
  DRAFT: "Borrador",
  SUBMITTED: "Enviada (en revisión)",
  APPROVED: "Aprobada",
  PARTIALLY_APPROVED: "Aprobada parcialmente",
  REJECTED: "Rechazada",
  PAID: "Pagada",
};

export const REPORT_ITEM_STATUS_LABELS: Record<ExpenseItemStatus, string> = {
  PENDING: "Pendiente",
  APPROVED: "Aprobado",
  REJECTED: "Rechazado",
};

/** Rendiciones con revisión terminada y aprobada (total o parcialmente), pagadas o no. */
const FINALIZED_APPROVED: readonly ExpenseClaimStatus[] = ["APPROVED", "PARTIALLY_APPROVED", "PAID"];

export interface PolygonReportSheet {
  name: string;
  /** La primera fila es el encabezado. */
  rows: XlsxCell[][];
}

export interface PolygonReport {
  filename: string;
  sheets: PolygonReportSheet[];
}

export interface PackageFile {
  /** Ruta dentro del paquete: `{caseId}/gasto-{n}-{categoria}{ext}` o `{caseId}/despacho-{ida|vuelta}{ext}`. */
  path: string;
  storageKey: string;
  mimeType: string;
}

// ── Carga de datos ──────────────────────────────────────────────────────

interface ItemEntry {
  item: ExpenseItem;
  claim: ExpenseClaim;
  /** Número del gasto dentro del caso (1, 2, …) en orden de creación. */
  n: number;
  path: string;
}

interface CaseEntry {
  row: RecallCase;
  shipments: CaseExportShipments;
  claim: ExpenseClaim | null;
  items: ItemEntry[];
}

const MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
};

/** Extensión del comprobante: la de la clave de almacenamiento o, si no tiene, la del tipo de archivo. */
function receiptExtension(storageKey: string, mimeType: string | null): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(storageKey.split("/").pop() ?? "");
  if (m) return `.${m[1]!.toLowerCase()}`;
  return (mimeType && MIME_EXTENSIONS[mimeType]) || "";
}

/** Carpeta del caso en el paquete (el N° de caso ya es seguro; por si acaso se limpian otros caracteres). */
function caseFolder(caseId: string): string {
  return caseId.replace(/[^A-Za-z0-9-]/g, "_");
}

function itemPath(caseId: string, n: number, item: ExpenseItem): string {
  const category = item.category.toLowerCase().replace(/_/g, "-");
  return `${caseFolder(caseId)}/gasto-${n}-${category}${receiptExtension(item.receiptStorageKey, item.receiptMimeType)}`;
}

function shipmentPath(caseId: string, s: CaseShipment): string | null {
  if (!s.receiptStorageKey) return null;
  const dir = s.direction === "OUTBOUND" ? "ida" : "vuelta";
  return `${caseFolder(caseId)}/despacho-${dir}${receiptExtension(s.receiptStorageKey, s.receiptMimeType)}`;
}

function chunks<T>(list: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Casos con despacho, devolución o rendición enviada (los borradores de rendición no se informan). */
async function loadReportData(): Promise<CaseEntry[]> {
  const db = await getDb();
  const shipments = await db.select().from(caseShipments);
  const claims = await db.select().from(expenseClaims).where(ne(expenseClaims.status, "DRAFT"));

  const items: ExpenseItem[] = [];
  for (const ids of chunks(claims.map((c) => c.id))) {
    items.push(
      ...(await db.select().from(expenseItems).where(inArray(expenseItems.claimId, ids)).orderBy(asc(expenseItems.createdAt), asc(expenseItems.id))),
    );
  }

  const caseIds = [...new Set([...shipments.map((s) => s.caseId), ...claims.map((c) => c.caseId)])];
  const cases: RecallCase[] = [];
  for (const ids of chunks(caseIds)) cases.push(...(await db.select().from(recallCases).where(inArray(recallCases.id, ids))));
  cases.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.caseId.localeCompare(b.caseId));

  const claimByCase = new Map(claims.map((c) => [c.caseId, c]));
  const itemsByClaim = new Map<string, ExpenseItem[]>();
  for (const it of items) {
    const list = itemsByClaim.get(it.claimId) ?? [];
    list.push(it);
    itemsByClaim.set(it.claimId, list);
  }
  const shipmentsByCase = new Map<string, CaseExportShipments>();
  for (const s of shipments) {
    const entry = shipmentsByCase.get(s.caseId) ?? {};
    if (s.direction === "OUTBOUND") entry.outbound = s;
    else entry.return = s;
    shipmentsByCase.set(s.caseId, entry);
  }

  return cases.map((row) => {
    const claim = claimByCase.get(row.id) ?? null;
    const sorted = [...(claim ? (itemsByClaim.get(claim.id) ?? []) : [])].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
    return {
      row,
      shipments: shipmentsByCase.get(row.id) ?? {},
      claim,
      items: claim ? sorted.map((item, i) => ({ item, claim, n: i + 1, path: itemPath(row.caseId, i + 1, item) })) : [],
    };
  });
}

// ── Montos ──────────────────────────────────────────────────────────────

/** Monto aprobado de un ítem (0 si no está aprobado). */
function approvedAmount(item: ExpenseItem): number {
  return item.status === "APPROVED" ? (item.approvedAmountClp ?? item.amountClp) : 0;
}

/** Aprobado que cuenta en los totales: solo rendiciones con revisión terminada (aprobada, parcial o pagada). */
function countedApproved(e: ItemEntry): number {
  return FINALIZED_APPROVED.includes(e.claim.status) ? approvedAmount(e.item) : 0;
}

/** Pagado: monto aprobado de los ítems aprobados de rendiciones pagadas. */
function countedPaid(e: ItemEntry): number {
  return e.claim.status === "PAID" ? approvedAmount(e.item) : 0;
}

type CategoryTotals = Record<ExpenseCategory, { claimed: number; approved: number; paid: number }>;

function emptyTotals(): CategoryTotals {
  return Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, { claimed: 0, approved: 0, paid: 0 }])) as CategoryTotals;
}

function sumTotals(entries: ItemEntry[]): CategoryTotals {
  const t = emptyTotals();
  for (const e of entries) {
    t[e.item.category].claimed += e.item.amountClp;
    t[e.item.category].approved += countedApproved(e);
    t[e.item.category].paid += countedPaid(e);
  }
  return t;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ── Informe ─────────────────────────────────────────────────────────────

/** Fecha YYYY-MM-DD en hora de Chile. */
function chileDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function polygonReportFilename(now: Date): string {
  return `informe-polygon-recall-collosus-dh-${chileDate(now)}.xlsx`;
}

const DIRECTION_LABELS = { OUTBOUND: "Ida: cuadro nuevo", RETURN: "Vuelta: cuadro dañado" } as const;

export async function buildPolygonReport(now: Date = new Date()): Promise<PolygonReport> {
  const cases = await loadReportData();
  const allItems = cases.flatMap((c) => c.items);
  const totals = sumTotals(allItems);
  const outbound = cases.map((c) => c.shipments.outbound).filter((s): s is CaseShipment => Boolean(s));
  const returns = cases.map((c) => c.shipments.return).filter((s): s is CaseShipment => Boolean(s));
  const claims = cases.map((c) => c.claim).filter((c): c is ExpenseClaim => Boolean(c));

  const totalClaimed = sum(EXPENSE_CATEGORIES.map((c) => totals[c].claimed));
  const totalApproved = sum(EXPENSE_CATEGORIES.map((c) => totals[c].approved));
  const totalPaid = sum(EXPENSE_CATEGORIES.map((c) => totals[c].paid));
  const outboundCost = sum(outbound.map((s) => s.costClp ?? 0));
  const totalToCharge = totalPaid + outboundCost;

  // Resumen
  const resumen: XlsxCell[][] = [
    ["Concepto", "Valor", "Nota"],
    ["Fecha de generación", now, "Hora de Chile."],
    ["Moneda", "CLP", "Pesos chilenos, montos enteros."],
    ["Casos con despacho del cuadro nuevo", outbound.length, null],
    ["Casos con devolución del cuadro dañado registrada", returns.length, null],
    ["Casos con cuadro dañado recibido", returns.filter((s) => s.receivedAt).length, null],
    ["Casos cerrados", cases.filter((c) => c.row.caseStatus === "CLOSED").length, "Entre los casos de este informe."],
    ["Rendiciones enviadas", claims.length, "Rendiciones enviadas por los clientes; los borradores no se incluyen."],
    ["Rendiciones pagadas", claims.filter((c) => c.status === "PAID").length, null],
  ];
  for (const c of EXPENSE_CATEGORIES) {
    const label = REPORT_CATEGORY_LABELS[c];
    resumen.push(
      [`Rendido — ${label}`, totals[c].claimed, "Suma de los montos rendidos por los clientes (rendiciones enviadas)."],
      [`Aprobado — ${label}`, totals[c].approved, "Monto aprobado de los ítems aprobados en rendiciones con revisión terminada."],
      [`Pagado — ${label}`, totals[c].paid, "Monto aprobado de los ítems aprobados en rendiciones pagadas."],
    );
  }
  resumen.push(
    ["Total rendido", totalClaimed, "Suma de todas las categorías."],
    ["Total aprobado", totalApproved, "Suma de todas las categorías."],
    ["Total pagado a clientes", totalPaid, "Transferido a los clientes (rendiciones en estado Pagada)."],
    ["Costo despachos Cross Mountain (cuadro nuevo)", outboundCost, "Suma del costo de los despachos de ida registrados por Postventa."],
    [
      "Despachos del cuadro nuevo sin costo registrado",
      outbound.filter((s) => s.costClp === null).length,
      "No se suman al cobro: registrar el costo en el caso y volver a generar el informe.",
    ],
    [
      "Total a cobrar a Polygon",
      totalToCharge,
      "Total pagado a clientes + costo despachos Cross Mountain. El flete de la devolución del cuadro dañado lo paga el cliente y ya está en su rendición (Envío / flete), por eso no se suma de nuevo.",
    ],
  );

  // Casos
  const caseHeaders: XlsxCell[] = [
    "N° caso",
    "Número de serie",
    "Modelo",
    "Talla",
    "Región",
    "Ciudad",
    "Estado del caso",
    "Fecha registro",
    "Despacho: fecha",
    "Despacho: transportista",
    "Despacho: seguimiento",
    "Despacho: costo (CLP)",
    "Devolución: fecha envío",
    "Devolución: transportista",
    "Devolución: seguimiento",
    "Devolución: recibida",
    "Fecha cierre",
    "Estado rendición",
    ...EXPENSE_CATEGORIES.flatMap((c) => [`Aprobado — ${REPORT_CATEGORY_LABELS[c]}`, `Pagado — ${REPORT_CATEGORY_LABELS[c]}`]),
    "Total aprobado",
    "Total pagado",
    "Total a cobrar (pagado + despacho)",
  ];
  const caseRows: XlsxCell[][] = [caseHeaders];
  for (const c of cases) {
    const t = sumTotals(c.items);
    const out = c.shipments.outbound;
    const ret = c.shipments.return;
    const paid = sum(EXPENSE_CATEGORIES.map((k) => t[k].paid));
    caseRows.push([
      c.row.caseId,
      c.row.serialNumber,
      STATUS_LABELS.model[c.row.model],
      STATUS_LABELS.size[c.row.size],
      c.row.region,
      c.row.city,
      STATUS_LABELS.caseStatus[c.row.caseStatus],
      c.row.createdAt,
      out?.shippedAt ?? null,
      out ? exportCarrierName(out.carrier, out.carrierOther) : null,
      out?.trackingNumber ?? null,
      out?.costClp ?? null,
      ret?.shippedAt ?? null,
      ret ? exportCarrierName(ret.carrier, ret.carrierOther) : null,
      ret?.trackingNumber ?? null,
      ret?.receivedAt ?? null,
      c.row.closedAt,
      c.claim ? REPORT_CLAIM_STATUS_LABELS[c.claim.status] : "Sin rendición",
      ...EXPENSE_CATEGORIES.flatMap((k) => [t[k].approved, t[k].paid]),
      sum(EXPENSE_CATEGORIES.map((k) => t[k].approved)),
      paid,
      paid + (out?.costClp ?? 0),
    ]);
  }

  // Gastos
  const expenseRows: XlsxCell[][] = [
    [
      "N° caso",
      "Número de serie",
      "N° gasto",
      "Categoría",
      "Descripción",
      "Proveedor",
      "Fecha documento",
      "Transportista",
      "Monto rendido (CLP)",
      "Monto aprobado (CLP)",
      "Estado ítem",
      "Estado rendición",
      "Pagado",
      "Fecha pago",
      "Referencia de pago",
      "Origen",
      "Archivo de comprobante",
    ],
  ];
  for (const c of cases) {
    for (const e of c.items) {
      const it = e.item;
      expenseRows.push([
        c.row.caseId,
        c.row.serialNumber,
        e.n,
        REPORT_CATEGORY_LABELS[it.category],
        it.description,
        it.providerName,
        it.documentDate,
        it.carrier ? exportCarrierName(it.carrier, it.carrierOther) : null,
        it.amountClp,
        it.status === "PENDING" ? null : approvedAmount(it),
        REPORT_ITEM_STATUS_LABELS[it.status],
        REPORT_CLAIM_STATUS_LABELS[e.claim.status],
        e.claim.status === "PAID" && it.status === "APPROVED" ? "Sí" : "No",
        e.claim.status === "PAID" ? e.claim.paidAt : null,
        e.claim.status === "PAID" ? e.claim.paymentReference : null,
        it.shipmentId ? "Devolución del cuadro dañado (mismo comprobante que despacho-vuelta)" : "Rendido por el cliente",
        e.path,
      ]);
    }
  }

  // Despachos
  const shipmentRows: XlsxCell[][] = [
    [
      "N° caso",
      "Número de serie",
      "Sentido",
      "Transportista",
      "Seguimiento",
      "Fecha envío",
      "Costo (CLP)",
      "Pagado por",
      "Registrado por",
      "Recibido en Cross Mountain",
      "Archivo de comprobante",
    ],
  ];
  for (const c of cases) {
    for (const s of [c.shipments.outbound, c.shipments.return]) {
      if (!s) continue;
      shipmentRows.push([
        c.row.caseId,
        c.row.serialNumber,
        DIRECTION_LABELS[s.direction],
        exportCarrierName(s.carrier, s.carrierOther),
        s.trackingNumber,
        s.shippedAt,
        s.costClp,
        s.direction === "OUTBOUND" ? "Cross Mountain" : "Cliente (se reembolsa en su rendición)",
        s.registeredBy === "customer" ? "Cliente" : "Postventa",
        s.receivedAt,
        shipmentPath(c.row.caseId, s),
      ]);
    }
  }

  return {
    filename: polygonReportFilename(now),
    sheets: [
      { name: "Resumen", rows: resumen },
      { name: "Casos", rows: caseRows },
      { name: "Gastos", rows: expenseRows },
      { name: "Despachos", rows: shipmentRows },
    ],
  };
}

/** Archivo .xlsx del informe (la primera fila de cada hoja es su encabezado). */
export function polygonReportToXlsx(report: PolygonReport): Buffer {
  return buildXlsxWorkbook({
    sheets: report.sheets.map((s) => ({
      name: s.name,
      headers: (s.rows[0] ?? []).map((h) => (h === null || h === undefined ? "" : String(h))),
      rows: s.rows.slice(1),
    })),
  });
}

/** Comprobantes del paquete para Polygon, con las mismas rutas que las hojas Gastos y Despachos. */
export async function listReceiptFilesForPackage(): Promise<PackageFile[]> {
  const cases = await loadReportData();
  const files: PackageFile[] = [];
  for (const c of cases) {
    for (const e of c.items) files.push({ path: e.path, storageKey: e.item.receiptStorageKey, mimeType: e.item.receiptMimeType });
    for (const s of [c.shipments.outbound, c.shipments.return]) {
      const p = s ? shipmentPath(c.row.caseId, s) : null;
      if (s && p && s.receiptStorageKey) {
        files.push({ path: p, storageKey: s.receiptStorageKey, mimeType: s.receiptMimeType ?? "application/octet-stream" });
      }
    }
  }
  return files;
}
