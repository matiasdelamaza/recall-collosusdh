/**
 * Rendición de gastos: tipos, esquemas y funciones PURAS (sin BD ni server-only), reutilizables
 * desde el servidor, el portal del cliente y el panel. La lógica con base de datos vive en ./expenses.
 */
import { z } from "zod";
import {
  EXPENSE_CATEGORIES,
  SHIPPING_CARRIERS,
  type CaseShipment,
  type ExpenseCategory,
  type ExpenseClaim,
  type ExpenseClaimStatus,
  type ExpenseItem,
  type ExpenseItemStatus,
  type RecallCase,
  type ShippingCarrier,
} from "@/db/schema";
import { BANK_ACCOUNT_TYPE_LABELS, EXPENSE_VALIDATION, SHIPPING_CARRIER_LABELS } from "@/lib/copy/es";
import { cleanRut, formatRut, isValidRut, normalizeRut } from "@/lib/rut";

/** Monto máximo de un gasto (igual al CHECK de expense_items.amount_clp). */
export const EXPENSE_AMOUNT_MAX_CLP = 5_000_000;

/** Tope por caso y categoría; null = "[POR DEFINIR]" (la categoría no se puede rendir ni aprobar). */
export type ExpenseLimits = Record<ExpenseCategory, number | null>;

export const DEFAULT_EXPENSE_LIMITS: ExpenseLimits = { FRAME_LABOR: null, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null };

export interface CategoryTotals {
  claimed: number;
  approved: number;
  limit: number | null;
  reimbursableEstimate: number;
}

export interface ComputedTotals {
  byCategory: Record<ExpenseCategory, CategoryTotals>;
  claimed: number;
  approved: number;
}

/** Vista del caso que recibe el portal público: sin correo, teléfono ni datos bancarios completos. */
export interface PublicPortalView {
  caseId: string;
  serialNumber: string;
  customerFirstName: string;
  outbound: { carrier: ShippingCarrier; carrierOther: string | null; trackingNumber: string; shippedAt: string } | null;
  return: { carrier: ShippingCarrier; carrierOther: string | null; trackingNumber: string; shippedAt: string; receivedAt: string | null } | null;
  limits: ExpenseLimits;
  allowedCategories: ExpenseCategory[];
  claim: {
    status: ExpenseClaimStatus;
    items: {
      id: string;
      category: ExpenseCategory;
      amountClp: number;
      providerName: string;
      documentDate: string;
      description: string;
      status: ExpenseItemStatus;
      approvedAmountClp: number | null;
      reviewNote: string | null;
      fromReturn: boolean;
    }[];
    totals: ComputedTotals;
    payout: { payeeName: string; payeeRutMasked: string; bankName: string; bankAccountType: string; bankAccountNumberMasked: string } | null;
    reviewNote: string | null;
    paidAt: string | null;
  };
}

export type ShipmentPair = { outbound?: CaseShipment; return?: CaseShipment };

// ── Funciones puras ───────────────────────────────────────────────────

/** Nombre visible del transportista ("Otro" muestra el nombre escrito). */
export function carrierDisplayName(carrier: ShippingCarrier, carrierOther: string | null | undefined): string {
  return carrier === "OTHER" && carrierOther ? carrierOther : SHIPPING_CARRIER_LABELS[carrier];
}

/** Lee un JSON de topes tolerando claves faltantes o valores inválidos (→ null). */
export function parseExpenseLimits(raw: unknown): ExpenseLimits {
  const out: ExpenseLimits = { ...DEFAULT_EXPENSE_LIMITS };
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const cat of EXPENSE_CATEGORIES) {
    const v = obj[cat];
    out[cat] = typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
  }
  return out;
}

/** Categorías que el cliente puede rendir: con tope definido, y el protector solo si el admin lo habilitó. */
export function allowedCategoriesForCase(c: Pick<RecallCase, "frameProtectorEnabled">, limits: ExpenseLimits): ExpenseCategory[] {
  return EXPENSE_CATEGORIES.filter((cat) => limits[cat] !== null && (cat !== "FRAME_PROTECTOR" || c.frameProtectorEnabled));
}

/**
 * Totales por categoría: rendido (todos los ítems), aprobado (ítems APPROVED) y estimación
 * reembolsable = min(rendido, tope), o 0 si el tope está por definir.
 */
export function computeClaimTotals(
  items: readonly Pick<ExpenseItem, "category" | "amountClp" | "status" | "approvedAmountClp">[],
  limits: ExpenseLimits,
): ComputedTotals {
  const byCategory = {} as Record<ExpenseCategory, CategoryTotals>;
  for (const cat of EXPENSE_CATEGORIES) byCategory[cat] = { claimed: 0, approved: 0, limit: limits[cat], reimbursableEstimate: 0 };
  for (const it of items) {
    const t = byCategory[it.category];
    t.claimed += it.amountClp;
    if (it.status === "APPROVED") t.approved += it.approvedAmountClp ?? 0;
  }
  let claimed = 0;
  let approved = 0;
  for (const cat of EXPENSE_CATEGORIES) {
    const t = byCategory[cat];
    t.reimbursableEstimate = t.limit === null ? 0 : Math.min(t.claimed, t.limit);
    claimed += t.claimed;
    approved += t.approved;
  }
  return { byCategory, claimed, approved };
}

/** Estado final de la revisión según los ítems (todos ya revisados). */
export function resolveReviewOutcome(items: readonly Pick<ExpenseItem, "amountClp" | "status" | "approvedAmountClp">[]): "APPROVED" | "PARTIALLY_APPROVED" | "REJECTED" {
  const approvedTotal = items.reduce((s, it) => s + (it.status === "APPROVED" ? (it.approvedAmountClp ?? 0) : 0), 0);
  if (approvedTotal === 0) return "REJECTED";
  const allFull = items.every((it) => it.status === "APPROVED" && it.approvedAmountClp === it.amountClp);
  return allFull ? "APPROVED" : "PARTIALLY_APPROVED";
}

/** "12.345.678-K" → "12.***.***-K". */
export function maskRut(rut: string): string {
  const formatted = formatRut(rut);
  const dash = formatted.lastIndexOf("-");
  if (dash < 0) return "***";
  const groups = formatted.slice(0, dash).split(".");
  return `${[groups[0], ...groups.slice(1).map(() => "***")].join(".")}-${formatted.slice(dash + 1)}`;
}

/** Número de cuenta enmascarado: "****1234". */
export function maskAccountNumber(account: string): string {
  const digits = account.replace(/\D/g, "");
  return `****${digits.slice(-4)}`;
}

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first ? `${first.charAt(0).toLocaleUpperCase("es-CL")}${first.slice(1)}` : "";
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Construye la vista pública del caso (sin correo, teléfono, RUT ni cuenta completos). */
export function toPublicClaimView(
  caseRow: Pick<RecallCase, "caseId" | "serialNumber" | "customerName" | "frameProtectorEnabled">,
  claim: ExpenseClaim | null,
  items: readonly ExpenseItem[],
  limits: ExpenseLimits,
  shipments: ShipmentPair,
): PublicPortalView {
  const out = shipments.outbound;
  const ret = shipments.return;
  const payout =
    claim && claim.payeeName && claim.payeeRut && claim.bankName && claim.bankAccountType && claim.bankAccountNumber
      ? {
          payeeName: claim.payeeName,
          payeeRutMasked: maskRut(claim.payeeRut),
          bankName: claim.bankName,
          bankAccountType: claim.bankAccountType,
          bankAccountNumberMasked: maskAccountNumber(claim.bankAccountNumber),
        }
      : null;
  return {
    caseId: caseRow.caseId,
    serialNumber: caseRow.serialNumber,
    customerFirstName: firstName(caseRow.customerName),
    outbound: out ? { carrier: out.carrier, carrierOther: out.carrierOther, trackingNumber: out.trackingNumber, shippedAt: out.shippedAt } : null,
    return: ret
      ? { carrier: ret.carrier, carrierOther: ret.carrierOther, trackingNumber: ret.trackingNumber, shippedAt: ret.shippedAt, receivedAt: iso(ret.receivedAt) }
      : null,
    limits: { ...limits },
    allowedCategories: allowedCategoriesForCase(caseRow, limits),
    claim: {
      status: claim?.status ?? "DRAFT",
      items: items.map((it) => ({
        id: it.id,
        category: it.category,
        amountClp: it.amountClp,
        providerName: it.providerName,
        documentDate: it.documentDate,
        description: it.description,
        status: it.status,
        approvedAmountClp: it.approvedAmountClp,
        reviewNote: it.reviewNote,
        fromReturn: it.shipmentId !== null,
      })),
      totals: computeClaimTotals(items, limits),
      payout,
      reviewNote: claim?.reviewNote ?? null,
      paidAt: iso(claim?.paidAt),
    },
  };
}

// ── Esquemas (zod, mensajes en español) ───────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha "YYYY-MM-DD" real (no 2026-02-31). */
export function isIsoDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Hoy en Chile como "YYYY-MM-DD". */
export function todayInChile(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Entero CLP desde texto o número ("12.345", "$12345", "12 345", 12345). Vacío → undefined.
 * Solo dígitos, o miles separados con punto; decimales, comas o signo → NaN (inválido).
 */
export function parseClpInput(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number") return v;
  if (typeof v !== "string") return Number.NaN;
  const s = v.trim();
  if (!s) return undefined;
  const cleaned = s.replace(/[$\s]/g, "");
  if (/^\d+$/.test(cleaned)) return Number(cleaned);
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) return Number(cleaned.replace(/\./g, ""));
  return Number.NaN;
}

const trimmed = (min: number, max: number, message: string) =>
  z
    .string({ error: message })
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(min, message).max(max, message));

const pastDate = (message: string) =>
  z
    .string({ error: message })
    .trim()
    .refine(isIsoDate, message)
    .refine((v) => v <= todayInChile(), EXPENSE_VALIDATION.documentDateFuture);

/** Ítem de gasto enviado desde el portal. SHIPPING exige transportista (y su nombre si es OTHER). */
export const expenseItemInputSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES, { error: EXPENSE_VALIDATION.category }),
    amountClp: z.preprocess(parseClpInput, z.number({ error: EXPENSE_VALIDATION.amount }).int(EXPENSE_VALIDATION.amount).min(1, EXPENSE_VALIDATION.amount).max(EXPENSE_AMOUNT_MAX_CLP, EXPENSE_VALIDATION.amount)),
    description: trimmed(3, 300, EXPENSE_VALIDATION.description),
    providerName: trimmed(2, 120, EXPENSE_VALIDATION.provider),
    documentDate: pastDate(EXPENSE_VALIDATION.documentDate),
    carrier: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined), z.enum(SHIPPING_CARRIERS, { error: EXPENSE_VALIDATION.carrier }).optional()),
    carrierOther: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : undefined), z.string().max(60, EXPENSE_VALIDATION.carrierOther).optional()),
    receiptInCustomerName: z.preprocess((v) => v === true || v === "on" || v === "true" || v === "1", z.literal(true, { error: EXPENSE_VALIDATION.receiptInCustomerName })),
  })
  .superRefine((v, ctx) => {
    if (v.category !== "SHIPPING") return;
    if (!v.carrier) ctx.addIssue({ code: "custom", path: ["carrier"], message: EXPENSE_VALIDATION.carrier });
    else if (v.carrier === "OTHER" && (!v.carrierOther || v.carrierOther.length < 2)) {
      ctx.addIssue({ code: "custom", path: ["carrierOther"], message: EXPENSE_VALIDATION.carrierOther });
    }
  })
  .transform((v) => ({
    ...v,
    carrier: v.category === "SHIPPING" ? (v.carrier ?? null) : null,
    carrierOther: v.category === "SHIPPING" && v.carrier === "OTHER" ? (v.carrierOther ?? null) : null,
  }));
export type ExpenseItemInput = z.output<typeof expenseItemInputSchema>;

/** Claves de tipo de cuenta bancaria (se guardan en expense_claims.bank_account_type). */
export const BANK_ACCOUNT_TYPES = ["CORRIENTE", "VISTA", "AHORRO", "RUT"] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

/** Texto visible del tipo de cuenta (acepta también valores antiguos guardados como texto). */
export function bankAccountTypeLabel(value: string): string {
  const key = normalizeBankAccountType(value);
  return key ? BANK_ACCOUNT_TYPE_LABELS[key] : value;
}

/** Normaliza el tipo de cuenta a su clave: acepta "CORRIENTE", "Cuenta corriente", "vista", "Cuenta de ahorro", "RUT"… */
export function normalizeBankAccountType(v: unknown): BankAccountType | undefined {
  if (typeof v !== "string") return undefined;
  const key = v
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^cuenta\s+(de\s+)?/, "");
  const map: Record<string, BankAccountType> = { corriente: "CORRIENTE", vista: "VISTA", ahorro: "AHORRO", ahorros: "AHORRO", rut: "RUT" };
  return map[key];
}

/** Datos de pago (transferencia) del cliente al enviar la rendición. */
export const payoutSchema = z.object({
  payeeName: trimmed(3, 120, EXPENSE_VALIDATION.payeeName),
  payeeRut: z
    .string({ error: EXPENSE_VALIDATION.payeeRut })
    .refine((v) => isValidRut(v), EXPENSE_VALIDATION.payeeRut)
    .transform((v) => normalizeRut(cleanRut(v))),
  bankName: trimmed(2, 80, EXPENSE_VALIDATION.bankName),
  bankAccountType: z.preprocess(normalizeBankAccountType, z.enum(BANK_ACCOUNT_TYPES, { error: EXPENSE_VALIDATION.bankAccountType })),
  bankAccountNumber: z
    .string({ error: EXPENSE_VALIDATION.bankAccountNumber })
    .transform((v) => v.replace(/[\s.-]/g, ""))
    .pipe(z.string().regex(/^\d{4,30}$/, EXPENSE_VALIDATION.bankAccountNumber)),
  comment: z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined),
    z.string().max(500, EXPENSE_VALIDATION.comment).optional(),
  ),
});
export type PayoutInput = z.output<typeof payoutSchema>;

/** Datos de un envío (despacho o devolución). La fecha no puede ser futura. */
export const shipmentInputSchema = z
  .object({
    carrier: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.enum(SHIPPING_CARRIERS, { error: EXPENSE_VALIDATION.carrier })),
    carrierOther: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : undefined), z.string().max(60, EXPENSE_VALIDATION.carrierOther).optional()),
    trackingNumber: trimmed(1, 60, EXPENSE_VALIDATION.tracking),
    shippedAt: pastDate(EXPENSE_VALIDATION.shippedAt),
    costClp: z.preprocess(parseClpInput, z.number({ error: EXPENSE_VALIDATION.cost }).int(EXPENSE_VALIDATION.cost).min(0, EXPENSE_VALIDATION.cost).max(EXPENSE_AMOUNT_MAX_CLP, EXPENSE_VALIDATION.cost).nullish()),
  })
  .superRefine((v, ctx) => {
    if (v.carrier === "OTHER" && (!v.carrierOther || v.carrierOther.length < 2)) {
      ctx.addIssue({ code: "custom", path: ["carrierOther"], message: EXPENSE_VALIDATION.carrierOther });
    }
  })
  .transform((v) => ({ ...v, carrierOther: v.carrier === "OTHER" ? (v.carrierOther ?? null) : null, costClp: v.costClp ?? null }));
export type ShipmentInput = z.output<typeof shipmentInputSchema>;
