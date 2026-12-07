/**
 * Columnas de la exportación de casos, compartidas por el CSV y el Excel para que siempre coincidan.
 */
import { inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { caseShipments, type CaseShipment, type RecallCase, type ShippingCarrier } from "@/db/schema";
import { STATUS_LABELS } from "@/lib/copy/es";
import { formatRut } from "@/lib/rut";
import type { XlsxCell } from "@/lib/xlsx";

/** Nombres de los transportistas en las exportaciones (planillas internas y para Polygon). */
export const EXPORT_CARRIER_LABELS: Record<ShippingCarrier, string> = {
  STARKEN: "Starken",
  CHILEXPRESS: "Chilexpress",
  BLUE_EXPRESS: "Blue Express",
  FEDEX: "FedEx",
  CORREOS_CHILE: "Correos de Chile",
  OTHER: "Otro",
};

/** "Starken", "Otro: Transportes Sur"… (vacío si no hay transportista). */
export function exportCarrierName(carrier: ShippingCarrier | null | undefined, carrierOther: string | null | undefined): string {
  if (!carrier) return "";
  if (carrier === "OTHER") return carrierOther ? `${EXPORT_CARRIER_LABELS.OTHER}: ${carrierOther}` : EXPORT_CARRIER_LABELS.OTHER;
  return EXPORT_CARRIER_LABELS[carrier];
}

/** Despachos de un caso: ida (cuadro nuevo) y vuelta (devolución del cuadro dañado). */
export interface CaseExportShipments {
  outbound?: CaseShipment;
  return?: CaseShipment;
}

export const CASE_EXPORT_HEADERS = [
  "N° caso",
  "Fecha registro",
  "Última actualización",
  "Estado",
  "Prioridad",
  "Tipo de solicitud",
  "Verificación de serie",
  "Nombre",
  "RUT",
  "Correo",
  "Teléfono",
  "Región",
  "Ciudad",
  "Número de serie",
  "Serie ingresada",
  "Modelo",
  "Talla",
  "Lugar de compra",
  "Fecha aprox. compra",
  "Daño reportado",
  "Accidente reportado",
  "Descripción incidente",
  "Confirmó no utilizar",
  "Serie cuadro reemplazo",
  "Versión cuadro reemplazo",
  "Asignado a",
  "Origen",
  "Código de enlace",
  "Resultado notificado",
  "Cerrado",
  "Despacho: transportista",
  "Despacho: seguimiento",
  "Despacho: fecha",
  "Devolución: transportista",
  "Devolución: seguimiento",
  "Devolución: fecha envío",
  "Devolución: recibida",
];

/**
 * Valores de un caso en el orden de CASE_EXPORT_HEADERS; las fechas quedan como Date.
 * Sin despachos las columnas de despacho/devolución quedan vacías: para llenarlas usa
 * caseExportRows (consulta los despachos en lote) o caseExportRow con los despachos ya cargados.
 */
export function caseExportValues(r: RecallCase): XlsxCell[] {
  return caseExportRow(r, {});
}

/** Valores de un caso con sus despachos, en el orden de CASE_EXPORT_HEADERS. */
export function caseExportRow(r: RecallCase, shipments: CaseExportShipments): XlsxCell[] {
  return [...baseValues(r), ...shipmentValues(shipments)];
}

/** Filas completas de la exportación (con despachos), consultando los despachos de todos los casos en lote. */
export async function caseExportRows(rows: RecallCase[]): Promise<XlsxCell[][]> {
  const byCase = await loadShipmentsByCaseIds(rows.map((r) => r.id));
  return rows.map((r) => caseExportRow(r, byCase.get(r.id) ?? {}));
}

/** Despachos agrupados por caso (uuid interno). Consulta en lotes para no exceder el límite de parámetros. */
export async function loadShipmentsByCaseIds(ids: string[]): Promise<Map<string, CaseExportShipments>> {
  const out = new Map<string, CaseExportShipments>();
  if (ids.length === 0) return out;
  const db = await getDb();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 1000) {
    const chunk = unique.slice(i, i + 1000);
    const found = await db.select().from(caseShipments).where(inArray(caseShipments.caseId, chunk));
    for (const s of found) {
      const entry = out.get(s.caseId) ?? {};
      if (s.direction === "OUTBOUND") entry.outbound = s;
      else entry.return = s;
      out.set(s.caseId, entry);
    }
  }
  return out;
}

function shipmentValues(s: CaseExportShipments): XlsxCell[] {
  const out = s.outbound;
  const ret = s.return;
  return [
    out ? exportCarrierName(out.carrier, out.carrierOther) : null,
    out?.trackingNumber ?? null,
    out?.shippedAt ?? null, // fecha sin hora (YYYY-MM-DD): como texto para no desplazarla por zona horaria
    ret ? exportCarrierName(ret.carrier, ret.carrierOther) : null,
    ret?.trackingNumber ?? null,
    ret?.shippedAt ?? null,
    ret?.receivedAt ?? null,
  ];
}

function baseValues(r: RecallCase): XlsxCell[] {
  return [
    r.caseId,
    r.createdAt,
    r.updatedAt,
    STATUS_LABELS.caseStatus[r.caseStatus],
    STATUS_LABELS.priority[r.priority],
    STATUS_LABELS.requestType[r.requestType],
    STATUS_LABELS.verification[r.serialVerificationStatus],
    r.customerName,
    formatRut(r.rut),
    r.email,
    r.phone,
    r.region,
    r.city,
    r.serialNumber,
    r.serialRaw,
    STATUS_LABELS.model[r.model],
    STATUS_LABELS.size[r.size],
    r.dealer,
    r.purchaseDate,
    STATUS_LABELS.tri[r.damageReported],
    r.accidentReported ? "Sí" : "No",
    r.incidentDescription,
    r.acknowledgedStopRiding ? "Sí" : "No",
    r.replacementFrameSerial,
    r.replacementFrameVersion,
    r.assignedTo,
    r.source,
    r.outreachRef,
    r.resultNotifiedAt,
    r.closedAt,
  ];
}
