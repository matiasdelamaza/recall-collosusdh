/**
 * Validación compartida de los datos de envío (despacho del cuadro nuevo, devolución del cuadro dañado
 * e ítems de flete de la rendición). Las etiquetas visibles de los transportistas viven en los textos (copy).
 */
import { SHIPPING_CARRIERS, type ShippingCarrier } from "@/db/schema";

/** Largo máximo del número de seguimiento y del nombre de "otro" transportista. */
export const TRACKING_MAX_LENGTH = 60;
const CARRIER_OTHER_MIN_LENGTH = 2;
const CARRIER_OTHER_MAX_LENGTH = 60;

export type ParsedCarrier = { ok: true; carrier: ShippingCarrier; carrierOther: string | null } | { ok: false; error: string };

function isCarrier(v: string): v is ShippingCarrier {
  return (SHIPPING_CARRIERS as readonly string[]).includes(v);
}

/** Quita espacios de los extremos y colapsa los internos. */
function collapse(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

/**
 * Valida el transportista. Con OTHER exige el nombre (2 a 60 caracteres); con cualquier otro
 * transportista el texto libre se descarta (se guarda null).
 */
export function parseCarrierInput(input: { carrier: unknown; carrierOther?: unknown }): ParsedCarrier {
  const raw = typeof input.carrier === "string" ? input.carrier.trim().toUpperCase() : "";
  if (!raw || !isCarrier(raw)) return { ok: false, error: "Selecciona el transportista." };
  if (raw !== "OTHER") return { ok: true, carrier: raw, carrierOther: null };
  const other = typeof input.carrierOther === "string" ? collapse(input.carrierOther) : "";
  if (other.length < CARRIER_OTHER_MIN_LENGTH) return { ok: false, error: "Indica el nombre del transportista." };
  if (other.length > CARRIER_OTHER_MAX_LENGTH) {
    return { ok: false, error: `El nombre del transportista no puede superar ${CARRIER_OTHER_MAX_LENGTH} caracteres.` };
  }
  return { ok: true, carrier: "OTHER", carrierOther: other };
}

/** Normaliza un número de seguimiento: sin espacios en los extremos, espacios internos colapsados, máximo 60 caracteres. */
export function normalizeTracking(s: string): string {
  return collapse(s).slice(0, TRACKING_MAX_LENGTH).trim();
}
