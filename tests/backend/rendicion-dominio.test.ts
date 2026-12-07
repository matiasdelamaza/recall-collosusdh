import fs from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { fakeJpeg, rutFor, setupTestEnv } from "./helpers";

setupTestEnv("rendicion-dominio");

const { getDb } = await import("@/db/client");
const { auditEvents, expenseClaims, expenseItems, recallCases, settings } = await import("@/db/schema");
const { getStorage } = await import("@/lib/storage");
const expenses = await import("@/lib/recall/expenses");
const {
  ExpenseRuleError,
  addExpenseItem,
  computeClaimTotals,
  ensureClaim,
  expenseItemInputSchema,
  finalizeExpenseReview,
  getExpenseLimits,
  getPublicPortalView,
  markExpenseClaimPaid,
  parseClpInput,
  payoutSchema,
  removeExpenseItem,
  returnExpenseClaim,
  reviewExpenseItem,
  setExpenseLimits,
  setFrameProtectorEnabled,
  submitExpenseClaim,
} = expenses;

type CaseRow = typeof recallCases.$inferSelect;
type Limits = Awaited<ReturnType<typeof getExpenseLimits>>;

const CUSTOMER_RUT = rutFor(12345678);
let seq = 0;

async function caso(o: Partial<typeof recallCases.$inferInsert> = {}): Promise<CaseRow> {
  seq++;
  const caseId = `RCDH-RD${String(seq).padStart(3, "0")}`;
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: "juana Pérez Soto",
      rut: CUSTOMER_RUT,
      email: `${caseId.toLowerCase()}@example.test`,
      phone: "+56 9 1111 2222",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: `S-${caseId}`,
      serialRaw: `S-${caseId}`,
      model: "COLLOSUS_DH9",
      size: "M",
      damageReported: "NO",
      accidentReported: false,
      acknowledgedStopRiding: true,
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      caseStatus: "FRAME_IN_TRANSIT",
      ...o,
    })
    .returning();
  return row!;
}

function receipt(name = "boleta.jpg") {
  const data = fakeJpeg(300);
  return { data, mimeType: "image/jpeg", extension: ".jpg", originalName: name, size: data.byteLength };
}

function item(category: string, amountClp: number, extra: Record<string, unknown> = {}) {
  return expenseItemInputSchema.parse({
    category,
    amountClp: String(amountClp),
    description: "Cambio de cuadro en taller",
    providerName: "Taller Las Condes",
    documentDate: "2026-11-20",
    receiptInCustomerName: "on",
    ...extra,
  });
}

const PAYOUT = () =>
  payoutSchema.parse({
    payeeName: "Juana Pérez Soto",
    payeeRut: CUSTOMER_RUT,
    bankName: "Banco Estado",
    bankAccountType: "RUT",
    bankAccountNumber: "12345678",
  });

async function rejects(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(ExpenseRuleError);
    expect((err as InstanceType<typeof ExpenseRuleError>).code).toBe(code);
    expect((err as Error).message).toMatch(/[áéíóúñ]|\s/);
    return;
  }
  throw new Error(`debía fallar con ${code}`);
}

const ALL_LIMITS: Limits = { FRAME_LABOR: 50_000, SHIPPING: 20_000, FRAME_PROTECTOR: 15_000, OTHER: 10_000 };

describe("rendición de gastos: reglas de dominio", () => {
  beforeAll(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  beforeEach(async () => {
    await setExpenseLimits(ALL_LIMITS, "prueba");
  });

  it("computeClaimTotals: estimación = min(rendido, tope) y 0 con tope por definir", () => {
    const items = [
      { category: "FRAME_LABOR" as const, amountClp: 40_000, status: "APPROVED" as const, approvedAmountClp: 35_000 },
      { category: "FRAME_LABOR" as const, amountClp: 30_000, status: "PENDING" as const, approvedAmountClp: null },
      { category: "SHIPPING" as const, amountClp: 8_000, status: "REJECTED" as const, approvedAmountClp: null },
    ];
    const none = computeClaimTotals(items, { FRAME_LABOR: null, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null });
    expect(none.byCategory.FRAME_LABOR).toEqual({ claimed: 70_000, approved: 35_000, limit: null, reimbursableEstimate: 0 });
    expect(none.claimed).toBe(78_000);
    expect(none.approved).toBe(35_000);

    const withLimits = computeClaimTotals(items, ALL_LIMITS);
    expect(withLimits.byCategory.FRAME_LABOR.reimbursableEstimate).toBe(50_000);
    expect(withLimits.byCategory.SHIPPING.reimbursableEstimate).toBe(8_000);
    expect(withLimits.byCategory.OTHER).toEqual({ claimed: 0, approved: 0, limit: 10_000, reimbursableEstimate: 0 });
  });

  it("los topes se guardan como JSON y por defecto están por definir", async () => {
    const db = await getDb();
    await db.delete(settings);
    expect(await getExpenseLimits()).toEqual({ FRAME_LABOR: null, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null });
    await setExpenseLimits({ FRAME_LABOR: 60_000, SHIPPING: null, FRAME_PROTECTOR: 0, OTHER: null }, "prueba");
    expect(await getExpenseLimits()).toEqual({ FRAME_LABOR: 60_000, SHIPPING: null, FRAME_PROTECTOR: 0, OTHER: null });
    await rejects(setExpenseLimits({ FRAME_LABOR: -1, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null }, "prueba"), "INVALID");
    const audits = await db.select().from(auditEvents).where(eq(auditEvents.type, "EXPENSE_LIMITS_CHANGED"));
    expect(audits.length).toBeGreaterThan(0);
  });

  it("el protector de cuadro no se puede rendir sin habilitarlo, ni una categoría sin tope", async () => {
    const c = await caso();
    await rejects(addExpenseItem(c, item("FRAME_PROTECTOR", 10_000), receipt()), "CATEGORY_NOT_ALLOWED");
    const enabled = { ...c, frameProtectorEnabled: true };
    const ok = await addExpenseItem(enabled, item("FRAME_PROTECTOR", 10_000), receipt());
    expect(ok.category).toBe("FRAME_PROTECTOR");

    await setExpenseLimits({ ...ALL_LIMITS, OTHER: null }, "prueba");
    await rejects(addExpenseItem(c, item("OTHER", 5_000), receipt()), "CATEGORY_NOT_ALLOWED");
  });

  it("exige la declaración de comprobante a nombre del cliente y transportista en SHIPPING", () => {
    const base = { category: "SHIPPING", amountClp: "5.000", description: "Flete", providerName: "Starken", documentDate: "2026-11-20" };
    expect(expenseItemInputSchema.safeParse(base).success).toBe(false);
    const noCarrier = expenseItemInputSchema.safeParse({ ...base, receiptInCustomerName: "on" });
    expect(noCarrier.success).toBe(false);
    const ok = expenseItemInputSchema.parse({ ...base, receiptInCustomerName: "on", carrier: "starken" });
    expect(ok).toMatchObject({ amountClp: 5_000, carrier: "STARKEN", carrierOther: null, receiptInCustomerName: true });
  });

  it("enviar exige al menos un gasto y marca si el titular de la cuenta no es el cliente", async () => {
    const c = await caso();
    await rejects(submitExpenseClaim(c, PAYOUT()), "NO_ITEMS");
    await addExpenseItem(c, item("FRAME_LABOR", 40_000), receipt());

    const same = await submitExpenseClaim(c, PAYOUT());
    expect(same.status).toBe("SUBMITTED");
    expect(same.payeeDiffers).toBe(false);
    expect(same.bankAccountType).toBe("RUT");
    await rejects(addExpenseItem(c, item("FRAME_LABOR", 1_000), receipt()), "NOT_DRAFT");

    await returnExpenseClaim(same.id, "admin", "Falta la boleta legible");
    const other = await submitExpenseClaim(c, { ...PAYOUT(), payeeName: "Pedro Pérez", payeeRut: rutFor(9876543) });
    expect(other.payeeDiffers).toBe(true);
  });

  it("no se puede aprobar sobre el monto rendido ni sobre el tope de la categoría en el caso", async () => {
    const c = await caso();
    const a = await addExpenseItem(c, item("FRAME_LABOR", 40_000), receipt());
    const b = await addExpenseItem(c, item("FRAME_LABOR", 30_000), receipt());
    const claim = await submitExpenseClaim(c, PAYOUT());

    await rejects(reviewExpenseItem({ itemId: a.id, decision: "APPROVED", approvedAmountClp: 40_001, actor: "admin" }), "OVER_AMOUNT");
    await reviewExpenseItem({ itemId: a.id, decision: "APPROVED", actor: "admin" });
    await rejects(reviewExpenseItem({ itemId: b.id, decision: "APPROVED", actor: "admin" }), "OVER_LIMIT");
    const partial = await reviewExpenseItem({ itemId: b.id, decision: "APPROVED", approvedAmountClp: 10_000, note: "Tope de la categoría", actor: "admin" });
    expect(partial.approvedAmountClp).toBe(10_000);

    expect(await finalizeExpenseReview(claim.id, "admin")).toBe("PARTIALLY_APPROVED");
  });

  it("dos aprobaciones simultáneas no superan el tope", async () => {
    const c = await caso();
    const a = await addExpenseItem(c, item("FRAME_LABOR", 30_000), receipt());
    const b = await addExpenseItem(c, item("FRAME_LABOR", 30_000), receipt());
    await submitExpenseClaim(c, PAYOUT());
    const results = await Promise.allSettled([
      reviewExpenseItem({ itemId: a.id, decision: "APPROVED", actor: "admin" }),
      reviewExpenseItem({ itemId: b.id, decision: "APPROVED", actor: "admin" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const db = await getDb();
    const approved = await db.select().from(expenseItems).where(eq(expenseItems.status, "APPROVED"));
    const sum = approved.filter((i) => i.id === a.id || i.id === b.id).reduce((s, i) => s + (i.approvedAmountClp ?? 0), 0);
    expect(sum).toBeLessThanOrEqual(50_000);
  });

  it("con tope por definir no se puede aprobar", async () => {
    const c = await caso();
    const a = await addExpenseItem(c, item("OTHER", 5_000), receipt());
    await submitExpenseClaim(c, PAYOUT());
    await setExpenseLimits({ ...ALL_LIMITS, OTHER: null }, "prueba");
    await rejects(reviewExpenseItem({ itemId: a.id, decision: "APPROVED", actor: "admin" }), "LIMIT_UNDEFINED");
    await reviewExpenseItem({ itemId: a.id, decision: "REJECTED", note: "Sin tope", actor: "admin" });
  });

  it("finalización: exige todo revisado y resuelve APPROVED o REJECTED", async () => {
    const c1 = await caso();
    const i1 = await addExpenseItem(c1, item("FRAME_LABOR", 20_000), receipt());
    const i2 = await addExpenseItem(c1, item("OTHER", 5_000), receipt());
    const claim1 = await submitExpenseClaim(c1, PAYOUT());
    await reviewExpenseItem({ itemId: i1.id, decision: "APPROVED", actor: "admin" });
    await rejects(finalizeExpenseReview(claim1.id, "admin"), "PENDING_ITEMS");
    await reviewExpenseItem({ itemId: i2.id, decision: "APPROVED", approvedAmountClp: 5_000, actor: "admin" });
    expect(await finalizeExpenseReview(claim1.id, "admin", "Todo en orden")).toBe("APPROVED");

    const c2 = await caso();
    const j1 = await addExpenseItem(c2, item("FRAME_LABOR", 20_000), receipt());
    const claim2 = await submitExpenseClaim(c2, PAYOUT());
    await reviewExpenseItem({ itemId: j1.id, decision: "REJECTED", note: "Boleta a nombre de otra persona", actor: "admin" });
    expect(await finalizeExpenseReview(claim2.id, "admin")).toBe("REJECTED");
    await rejects(markExpenseClaimPaid(claim2.id, { paymentReference: "TRX-1" }, "admin"), "NOT_APPROVED");
  });

  it("no se paga sin aprobar; pagar exige referencia y registra auditoría", async () => {
    const c = await caso();
    const i = await addExpenseItem(c, item("FRAME_LABOR", 20_000), receipt());
    const claim = await submitExpenseClaim(c, PAYOUT());
    await rejects(markExpenseClaimPaid(claim.id, { paymentReference: "TRX-1" }, "admin"), "NOT_APPROVED");
    await reviewExpenseItem({ itemId: i.id, decision: "APPROVED", actor: "admin" });
    await finalizeExpenseReview(claim.id, "admin");
    await rejects(markExpenseClaimPaid(claim.id, { paymentReference: "  " }, "admin"), "INVALID");
    const paid = await markExpenseClaimPaid(claim.id, { paymentReference: "TRX-0001" }, "admin");
    expect(paid).toMatchObject({ status: "PAID", paymentReference: "TRX-0001", paidBy: "admin" });
    const db = await getDb();
    const audits = await db.select().from(auditEvents).where(eq(auditEvents.type, "EXPENSE_PAID"));
    expect(audits.some((a) => a.caseId === c.id)).toBe(true);
  });

  it("eliminar un gasto solo en DRAFT y borra su comprobante", async () => {
    const c = await caso();
    const i = await addExpenseItem(c, item("FRAME_LABOR", 20_000), receipt());
    expect(await getStorage().get(i.receiptStorageKey)).not.toBeNull();
    await removeExpenseItem(c, i.id);
    expect(await getStorage().get(i.receiptStorageKey)).toBeNull();
    await rejects(removeExpenseItem(c, i.id), "ITEM_NOT_FOUND");

    const j = await addExpenseItem(c, item("FRAME_LABOR", 20_000), receipt());
    await submitExpenseClaim(c, PAYOUT());
    await rejects(removeExpenseItem(c, j.id), "NOT_DRAFT");
  });

  it("si la inserción falla, no queda el comprobante guardado", async () => {
    const c = await caso();
    const claim = await ensureClaim(c.id);
    const db = await getDb();
    await db.update(expenseClaims).set({ status: "SUBMITTED" }).where(eq(expenseClaims.id, claim.id));
    const before = new Set(fs.readdirSync(process.env.LOCAL_STORAGE_DIR!, { recursive: true }).map(String));
    await rejects(addExpenseItem(c, item("FRAME_LABOR", 1_000), receipt()), "NOT_DRAFT");
    const after = fs.readdirSync(process.env.LOCAL_STORAGE_DIR!, { recursive: true }).map(String);
    expect(after.filter((f) => !before.has(f) && !f.endsWith(".meta.json") && f.includes("receipt-"))).toEqual([]);
  });

  it("la vista pública enmascara RUT y cuenta y no expone correo ni teléfono", async () => {
    const c = await caso();
    const empty = await getPublicPortalView(c);
    expect(empty.claim).toMatchObject({ status: "DRAFT", items: [], payout: null, reviewNote: null, paidAt: null });
    expect(empty.claim.totals.claimed).toBe(0);
    expect(empty.allowedCategories).toEqual(["FRAME_LABOR", "SHIPPING", "OTHER"]);

    await addExpenseItem(c, item("FRAME_LABOR", 12_345), receipt());
    await submitExpenseClaim(c, { ...PAYOUT(), bankAccountType: "VISTA", bankAccountNumber: "0012345678901234" });
    const view = await getPublicPortalView(c);
    expect(view.customerFirstName).toBe("Juana");
    expect(view.claim.payout).toEqual({
      payeeName: "Juana Pérez Soto",
      payeeRutMasked: "12.***.***-5",
      bankName: "Banco Estado",
      bankAccountType: "VISTA",
      bankAccountNumberMasked: "****1234",
    });
    expect(view.claim.items[0]).toMatchObject({ amountClp: 12_345, fromReturn: false, status: "PENDING" });
    const json = JSON.stringify(view);
    expect(json).not.toContain(c.email);
    expect(json).not.toContain(c.phone);
    expect(json).not.toContain("0012345678901234");
    expect(json).not.toContain("12345678-5");
  });

  it("el esquema de pago valida RUT, tipo de cuenta y número de cuenta", () => {
    const base = { payeeName: "Juana Pérez", payeeRut: "12.345.678-5", bankName: "Banco de Chile", bankAccountType: "CORRIENTE", bankAccountNumber: "123456" };
    expect(payoutSchema.parse(base)).toMatchObject({ payeeRut: "12345678-5", bankAccountType: "CORRIENTE" });
    expect(payoutSchema.parse({ ...base, bankAccountType: "Cuenta de ahorro" }).bankAccountType).toBe("AHORRO");
    expect(payoutSchema.safeParse({ ...base, payeeRut: "12.345.678-9" }).success).toBe(false);
    expect(payoutSchema.safeParse({ ...base, bankAccountType: "PLATINO" }).success).toBe(false);
    expect(payoutSchema.safeParse({ ...base, bankAccountNumber: "123" }).success).toBe(false);
    expect(payoutSchema.safeParse({ ...base, bankAccountNumber: "12ab34" }).success).toBe(false);
  });
  it("finalizar revalida lo aprobado contra el tope vigente (bajó tras aprobar)", async () => {
    const c = await caso();
    const a = await addExpenseItem(c, item("FRAME_LABOR", 40_000), receipt());
    const claim = await submitExpenseClaim(c, PAYOUT());
    await reviewExpenseItem({ itemId: a.id, decision: "APPROVED", actor: "admin" });
    await setExpenseLimits({ ...ALL_LIMITS, FRAME_LABOR: 30_000 }, "prueba");
    await rejects(finalizeExpenseReview(claim.id, "admin"), "OVER_LIMIT");
    await setExpenseLimits({ ...ALL_LIMITS, FRAME_LABOR: null }, "prueba");
    await rejects(finalizeExpenseReview(claim.id, "admin"), "CATEGORY_NOT_ALLOWED");
    await reviewExpenseItem({ itemId: a.id, decision: "REJECTED", actor: "admin" });
    expect(await finalizeExpenseReview(claim.id, "admin")).toBe("REJECTED");
  });

  it("finalizar rechaza lo aprobado del protector si se deshabilitó después", async () => {
    const c = await caso({ frameProtectorEnabled: true });
    const p = await addExpenseItem(c, item("FRAME_PROTECTOR", 10_000), receipt());
    const claim = await submitExpenseClaim(c, PAYOUT());
    await reviewExpenseItem({ itemId: p.id, decision: "APPROVED", actor: "admin" });
    await setFrameProtectorEnabled(c.id, false, "admin");
    await rejects(finalizeExpenseReview(claim.id, "admin"), "CATEGORY_NOT_ALLOWED");
    await setFrameProtectorEnabled(c.id, true, "admin");
    expect(await finalizeExpenseReview(claim.id, "admin")).toBe("APPROVED");
  });

  it("devolver la rendición deja todos los gastos en PENDING sin monto aprobado y conserva sus notas", async () => {
    const c = await caso();
    const a = await addExpenseItem(c, item("FRAME_LABOR", 20_000), receipt());
    const b = await addExpenseItem(c, item("OTHER", 5_000), receipt());
    const claim = await submitExpenseClaim(c, PAYOUT());
    await reviewExpenseItem({ itemId: a.id, decision: "APPROVED", approvedAmountClp: 15_000, note: "Parcial", actor: "admin" });
    await reviewExpenseItem({ itemId: b.id, decision: "REJECTED", note: "Ilegible", actor: "admin" });
    const back = await returnExpenseClaim(claim.id, "admin", "Adjunta la boleta legible");
    expect(back).toMatchObject({ status: "DRAFT", reviewNote: "Adjunta la boleta legible" });
    const db = await getDb();
    const rows = await db.select().from(expenseItems).where(eq(expenseItems.claimId, claim.id));
    expect(rows.map((r) => [r.status, r.approvedAmountClp, r.reviewNote]).sort()).toEqual([
      ["PENDING", null, "Ilegible"],
      ["PENDING", null, "Parcial"],
    ]);
  });

  it("parseClpInput acepta solo enteros con o sin separador de miles", () => {
    expect(parseClpInput("$12.345")).toBe(12_345);
    expect(parseClpInput("12 345")).toBe(12_345);
    expect(parseClpInput("12345")).toBe(12_345);
    expect(parseClpInput("1.234.567")).toBe(1_234_567);
    expect(parseClpInput("")).toBeUndefined();
    for (const bad of ["12990.50", "1.5", "12,5", "-1", "12.34", "1.2345", "abc"]) expect(parseClpInput(bad)).toBeNaN();
    expect(expenseItemInputSchema.safeParse({ category: "FRAME_LABOR", amountClp: "5000001", description: "Cambio", providerName: "Taller", documentDate: "2026-11-20", receiptInCustomerName: "on" }).success).toBe(false);
    expect(expenseItemInputSchema.safeParse({ category: "FRAME_LABOR", amountClp: "12990.50", description: "Cambio", providerName: "Taller", documentDate: "2026-11-20", receiptInCustomerName: "on" }).success).toBe(false);
  });
});
