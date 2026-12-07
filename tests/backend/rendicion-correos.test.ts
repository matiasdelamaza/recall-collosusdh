import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { fakeJpeg, rutFor, setupTestEnv } from "./helpers";

setupTestEnv("rendicion-correos");

vi.mock("@/lib/admin/session", () => ({ requireAdmin: async () => ({ actor: "admin" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { formatClp } = await import("@/lib/format-clp");
const { getEmailProvider } = await import("@/lib/email");
const { redactForAi } = await import("@/lib/ai/redact");
const { ingestInbound } = await import("@/lib/recall/inbox");
const templates = await import("@/lib/email/templates");
const { RETURN_ADDRESS } = await import("@/lib/copy/es");
const { getDb } = await import("@/db/client");
const { auditEvents, casePortalAccess, emailMessages, expenseItems, recallCases } = await import("@/db/schema");
const { addExpenseItem, expenseItemInputSchema, payoutSchema, setExpenseLimits, submitExpenseClaim, toPublicClaimView } = await import("@/lib/recall/expenses");
const { sendFollowUp } = await import("@/lib/recall/notifications");
const { registerOutboundShipment } = await import("@/lib/recall/shipments");
const actions = await import("@/lib/admin/expense-actions");

const CTX = { siteUrl: "https://recallcollosusdh.cl", contactEmail: "contacto@crossmountain.cl" };
const CASE = { caseId: "RCDH-ABC23", customerName: "ana <b>López</b>", serialNumber: "H24003418", frameProtectorEnabled: false };
const LIMITS = { FRAME_LABOR: 45_000, SHIPPING: 12_345, FRAME_PROTECTOR: 15_000, OTHER: null };
const SHIPMENT = { carrier: "BLUE_EXPRESS" as const, carrierOther: null, trackingNumber: "BX-<99>", shippedAt: "2026-12-03", costClp: 6_500 };
const PORTAL = { url: "https://recallcollosusdh.cl/mi-caso#token-de-prueba", expiresAt: new Date("2027-03-07T15:00:00Z") };

function sampleView(status: "SUBMITTED" | "APPROVED" | "PARTIALLY_APPROVED" | "REJECTED" | "PAID" | "DRAFT", reviewNote: string | null = null) {
  const now = new Date("2026-12-05T12:00:00Z");
  const claim = {
    id: "00000000-0000-4000-8000-000000000001",
    caseId: "00000000-0000-4000-8000-000000000002",
    status,
    payeeName: "Ana López",
    payeeRut: "12345678-5",
    bankName: "Banco Estado",
    bankAccountType: "RUT",
    bankAccountNumber: "0099887766",
    payeeDiffers: false,
    customerComment: null,
    submittedAt: now,
    reviewedAt: null,
    reviewedBy: null,
    reviewNote,
    paidAt: status === "PAID" ? now : null,
    paidBy: null,
    paymentReference: null,
    createdAt: now,
    updatedAt: now,
  };
  const item = {
    id: "00000000-0000-4000-8000-000000000003",
    claimId: claim.id,
    category: "FRAME_LABOR" as const,
    amountClp: 12_345,
    description: "Cambio de cuadro",
    providerName: "Taller <Sur>",
    documentDate: "2026-12-01",
    carrier: null,
    carrierOther: null,
    receiptStorageKey: "cases/x/receipt-1.jpg",
    receiptOriginalName: "boleta.jpg",
    receiptMimeType: "image/jpeg",
    receiptSizeBytes: 10,
    receiptInCustomerName: true,
    shipmentId: null,
    status: status === "REJECTED" ? ("REJECTED" as const) : status === "SUBMITTED" || status === "DRAFT" ? ("PENDING" as const) : ("APPROVED" as const),
    approvedAmountClp: status === "PARTIALLY_APPROVED" ? 10_000 : status === "APPROVED" || status === "PAID" ? 12_345 : null,
    reviewNote: status === "REJECTED" ? "Boleta a nombre de otra persona" : null,
    createdAt: now,
    updatedAt: now,
  };
  return toPublicClaimView(CASE, claim, [item], LIMITS, {});
}

function allText(m: { subject: string; text: string; html: string }): string {
  return `${m.subject}\n${m.text}\n${m.html}`;
}

const ENGLISH = /\b(Submit|Register|Verify|Loading|Affected|Shipment|Tracking|Expense|Receipt|Paid|Approved|Rejected)\b/;

describe("correos de despacho, devolución y rendición", () => {
  beforeAll(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("formatClp usa separador de miles chileno, sin decimales", () => {
    expect(formatClp(12_345)).toBe("$12.345");
    expect(formatClp(1_234)).toBe("$1.234");
    expect(formatClp(0)).toBe("$0");
    expect(formatClp(1_500_000)).toBe("$1.500.000");
    expect(formatClp(-12_345)).toBe("-$12.345");
  });

  it("el correo de despacho trae envío, devolución, enlace con vigencia, boletas a nombre del cliente y topes", () => {
    const m = templates.customerShipmentDispatchedEmail(CASE, SHIPMENT, PORTAL, LIMITS, CTX);
    expect(m.subject).toBe("Despachamos tu cuadro de reemplazo – caso RCDH-ABC23");
    expect(m.text).toContain("Hola Ana,");
    expect(m.text).toContain("Transportista: Blue Express");
    expect(m.text).toContain("Número de seguimiento: BX-<99>");
    expect(m.text).toContain("Fecha de despacho: 03-12-2026");
    expect(m.text).toContain("devolver el cuadro dañado a Cross Mountain para su destrucción");
    expect(m.text).toContain(RETURN_ADDRESS);
    expect(RETURN_ADDRESS).toBe("Cross Mountain — Volcán Láscar 801, Bodega 2A, Pudahuel, Región Metropolitana");
    expect(m.text).toContain(PORTAL.url);
    expect(m.text).toContain("vence el 7 de marzo de 2027");
    expect(m.text).toContain("emitidas a tu nombre");
    expect(m.text).toContain("Mano de obra del taller (cambio de cuadro): $45.000");
    expect(m.text).toContain("Envío / flete: $12.345");
    expect(m.text).toContain("Otro: [POR DEFINIR]");
    expect(m.text).not.toContain("Protector de cuadro");
    // Datos del usuario escapados en HTML.
    expect(m.html).not.toContain("<b>López</b>");
    expect(m.html).toContain("BX-&lt;99&gt;");
    expect(allText(m)).not.toMatch(ENGLISH);

    const withProtector = templates.customerShipmentDispatchedEmail({ ...CASE, frameProtectorEnabled: true }, SHIPMENT, PORTAL, LIMITS, CTX);
    expect(withProtector.text).toContain("Protector de cuadro: $15.000");
  });

  it("muestra la dirección de devolución confirmada", () => {
    const m = templates.customerShipmentDispatchedEmail(CASE, SHIPMENT, PORTAL, LIMITS, CTX);
    expect(m.text).toContain("Cross Mountain — Volcán Láscar 801, Bodega 2A, Pudahuel, Región Metropolitana");
    expect(m.html).toContain("Cross Mountain — Volcán Láscar 801, Bodega 2A, Pudahuel, Región Metropolitana");
    expect(m.text).not.toContain("[POR DEFINIR: dirección de devolución]");
    expect(m.html).not.toContain("[POR DEFINIR: dirección de devolución]");
    expect(m.text).toContain("Dirección de devolución:\nCross Mountain");
    expect(m.html).toContain(">Dirección de devolución</p>");
    expect(m.text).not.toContain("Dirección e instrucciones de devolución");
    expect(m.html).not.toContain("Dirección e instrucciones de devolución");
  });

  it("devolución registrada, recibida y reenvío del enlace", () => {
    const reg = templates.customerReturnRegisteredEmail(CASE, SHIPMENT, CTX, { shippingItemCreated: true });
    expect(reg.subject).toBe("Registramos la devolución del cuadro dañado – caso RCDH-ABC23");
    expect(reg.text).toContain("Monto pagado por el envío: $6.500");
    expect(reg.text).toContain("rendición de gastos por $6.500");

    const internal = templates.internalReturnRegisteredEmail({ ...CASE, phone: "+56 9 1", email: "ana@example.test" }, SHIPMENT, CTX);
    expect(internal.subject).toBe("Devolución registrada · RCDH-ABC23");
    expect(internal.text).toContain("https://recallcollosusdh.cl/admin/casos/RCDH-ABC23");

    const received = templates.customerReturnReceivedEmail(CASE, CTX);
    expect(received.text).toContain("cerramos tu caso");
    expect(received.text).toContain("no la detiene");

    const link = templates.customerPortalLinkEmail(CASE, PORTAL, CTX);
    expect(link.text).toContain(PORTAL.url);
    for (const m of [reg, internal, received, link]) expect(allText(m)).not.toMatch(ENGLISH);
  });

  it("rendición enviada, resultado (aprobada, parcial, rechazada, devuelta) y pago con montos en CLP", () => {
    const submitted = templates.customerExpenseSubmittedEmail(CASE, sampleView("SUBMITTED"), CTX);
    expect(submitted.text).toContain("Total rendido: $12.345");
    expect(submitted.text).toContain("Cuenta RUT ****7766 · Banco Estado");
    expect(submitted.text).not.toContain("0099887766");
    expect(submitted.html).toContain("Taller &lt;Sur&gt;");

    const internal = templates.internalExpenseSubmittedEmail({ ...CASE, phone: "+56 9 1", email: "ana@example.test" }, sampleView("SUBMITTED"), CTX, { payeeDiffers: true });
    expect(internal.text).toContain("El titular de la cuenta no es el cliente del caso");

    const approved = templates.customerExpenseResultEmail(CASE, sampleView("APPROVED"), CTX);
    expect(approved.text).toContain("Aprobamos tu rendición de gastos.");
    expect(approved.text).toContain("Total aprobado: $12.345");
    expect(approved.text).toContain("Realizaremos la transferencia");

    const partial = templates.customerExpenseResultEmail(CASE, sampleView("PARTIALLY_APPROVED"), CTX);
    expect(partial.text).toContain("Aprobado: $10.000");
    expect(partial.text).toContain("Estado de la rendición: Aprobada parcialmente");

    const rejected = templates.customerExpenseResultEmail(CASE, sampleView("REJECTED"), CTX);
    expect(rejected.text).toContain("Rechazado (Boleta a nombre de otra persona)");
    expect(rejected.text).not.toContain("Realizaremos la transferencia");

    const returned = templates.customerExpenseResultEmail(CASE, sampleView("DRAFT", "Adjunta la boleta completa"), CTX);
    expect(returned.subject).toBe("Tu rendición de gastos necesita correcciones – caso RCDH-ABC23");
    expect(returned.text).toContain("Adjunta la boleta completa");

    const paid = templates.customerExpensePaidEmail(CASE, sampleView("PAID"), CTX, { paymentReference: "TRX-77" });
    expect(paid.text).toContain("Monto transferido: $12.345");
    expect(paid.text).toContain("Referencia de la transferencia: TRX-77");

    for (const m of [submitted, internal, approved, partial, rejected, returned, paid]) expect(allText(m)).not.toMatch(ENGLISH);
  });

  it("el correo de etapa agrega transportista y seguimiento cuando hay despacho", () => {
    const base = { caseId: "RCDH-ABC23", customerName: "Ana", serialNumber: "H24003418", caseStatus: "FRAME_IN_TRANSIT" as const };
    const without = templates.customerFollowUpEmail(base, "STAGE", CTX);
    expect(without.text).not.toContain("Transportista del despacho");
    const withOut = templates.customerFollowUpEmail({ ...base, outbound: { carrier: "OTHER", carrierOther: "Transportes Sur", trackingNumber: "TS-55" } }, "STAGE", CTX);
    expect(withOut.text).toContain("Transportista del despacho: Transportes Sur");
    expect(withOut.text).toContain("Número de seguimiento: TS-55");
    expect(withOut.text).toContain("avanzó a la etapa: Cuadro en tránsito.");
  });

  it("sendFollowUp incluye el despacho registrado del caso y queda en la bandeja", async () => {
    const db = await getDb();
    const [c] = await db
      .insert(recallCases)
      .values({
        caseId: "RCDH-CXR23",
        customerName: "Ana López",
        rut: rutFor(13000000),
        email: "ana.lopez@example.test",
        phone: "+56 9 5555 6666",
        region: "Biobío",
        city: "Concepción",
        serialNumber: "S-COR01",
        serialRaw: "S-COR01",
        model: "COLLOSUS_DH9",
        size: "S",
        damageReported: "NO",
        accidentReported: false,
        acknowledgedStopRiding: true,
        serialVerificationStatus: "AFFECTED",
        requestType: "REPLACEMENT",
        caseStatus: "FRAME_IN_TRANSIT",
      })
      .returning();
    await registerOutboundShipment(c!.id, { carrier: "CHILEXPRESS", trackingNumber: "CX-4455", shippedAt: "2026-12-02" }, null, "admin");
    expect(await sendFollowUp(c!, "STAGE")).toBe(true);
    const [msg] = await db.select().from(emailMessages).where(eq(emailMessages.caseId, c!.id)).orderBy(desc(emailMessages.createdAt)).limit(1);
    expect(msg!.bodyText).toContain("Transportista del despacho: Chilexpress");
    expect(msg!.bodyText).toContain("Número de seguimiento: CX-4455");

    // Acción del panel: despacho + enlace personal + correo al cliente.
    const fd = new FormData();
    fd.set("caseId", "RCDH-CXR23");
    fd.set("carrier", "STARKEN");
    fd.set("carrierOther", "");
    fd.set("trackingNumber", "STK-1");
    fd.set("shippedAt", "2026-12-03");
    fd.set("costClp", "");
    fd.set("receipt", new File([fakeJpeg(64).slice().buffer as ArrayBuffer], "guia.jpg", { type: "image/jpeg" }));
    fd.set("notifyCustomer", "on");
    await expect(actions.setOutboundShipmentAction(fd)).rejects.toThrow("REDIRECT:/admin/casos/RCDH-CXR23?msg=shipmentSavedNotified");
    const access = await db.select().from(casePortalAccess).where(eq(casePortalAccess.caseId, c!.id));
    expect(access).toHaveLength(1);
    const dispatched = await db
      .select()
      .from(emailMessages)
      .where(and(eq(emailMessages.caseId, c!.id), eq(emailMessages.kind, "CUSTOMER_SHIPMENT_DISPATCHED")));
    expect(dispatched).toHaveLength(1);
    // La copia en la bandeja no guarda el token del enlace personal.
    expect(dispatched[0]!.bodyText).toContain("/mi-caso#[enlace personal]");
    expect(dispatched[0]!.bodyText).not.toMatch(/\/mi-caso#[A-Za-z0-9_-]{20,}/);
    const audits = await db.select().from(auditEvents).where(and(eq(auditEvents.type, "PORTAL_LINK_SENT"), eq(auditEvents.caseId, c!.id)));
    expect(audits).toHaveLength(1);

    // Topes: vacío = por definir; negativo = inválido.
    const limits = new FormData();
    limits.set("limit-FRAME_LABOR", "45000");
    limits.set("limit-SHIPPING", "");
    limits.set("limit-FRAME_PROTECTOR", "0");
    limits.set("limit-OTHER", "");
    await expect(actions.saveExpenseLimitsAction(limits)).rejects.toThrow("REDIRECT:/admin/rendiciones?msg=expenseLimitsSaved");
    limits.set("limit-OTHER", "-5");
    await expect(actions.saveExpenseLimitsAction(limits)).rejects.toThrow("REDIRECT:/admin/rendiciones?msg=expenseInvalid");
  });
  it("aprobar un gasto exige verificar que el comprobante está a nombre del cliente; rechazar no", async () => {
    await setExpenseLimits({ FRAME_LABOR: 50_000, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null }, "prueba");
    const db = await getDb();
    const [c] = await db
      .insert(recallCases)
      .values({
        caseId: "RCDH-VRF23",
        customerName: "Ana López",
        rut: rutFor(14000000),
        email: "ana.verif@example.test",
        phone: "+56 9 7777 8888",
        region: "Biobío",
        city: "Concepción",
        serialNumber: "S-VRF23",
        serialRaw: "S-VRF23",
        model: "COLLOSUS_DH9",
        size: "S",
        damageReported: "NO",
        accidentReported: false,
        acknowledgedStopRiding: true,
        serialVerificationStatus: "AFFECTED",
        requestType: "REPLACEMENT",
        caseStatus: "FRAME_RECEIVED",
      })
      .returning();
    const data = fakeJpeg(64);
    const input = expenseItemInputSchema.parse({ category: "FRAME_LABOR", amountClp: "20000", description: "Cambio de cuadro", providerName: "Taller", documentDate: "2026-12-01", receiptInCustomerName: "on" });
    const it1 = await addExpenseItem(c!, input, { data, mimeType: "image/jpeg", extension: ".jpg", originalName: "b.jpg", size: data.byteLength });
    await submitExpenseClaim(c!, payoutSchema.parse({ payeeName: "Ana López", payeeRut: rutFor(14000000), bankName: "Banco Estado", bankAccountType: "RUT", bankAccountNumber: "14000000" }));

    const review = (extra: Record<string, string>) => {
      const fd = new FormData();
      fd.set("caseId", "RCDH-VRF23");
      fd.set("itemId", it1.id);
      fd.set("approvedAmountClp", "20000");
      fd.set("note", "");
      for (const [k, v] of Object.entries(extra)) fd.set(k, v);
      return actions.reviewExpenseItemAction(fd);
    };
    await expect(review({ decision: "APPROVED" })).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=expenseReceiptNotVerified");
    let [row] = await db.select().from(expenseItems).where(eq(expenseItems.id, it1.id));
    expect(row!.status).toBe("PENDING");

    await expect(review({ decision: "REJECTED" })).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=expenseItemReviewed");
    await expect(review({ decision: "APPROVED", receiptVerified: "on" })).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=expenseItemReviewed");
    [row] = await db.select().from(expenseItems).where(eq(expenseItems.id, it1.id));
    expect(row).toMatchObject({ status: "APPROVED", approvedAmountClp: 20_000 });
    const audits = await db.select().from(auditEvents).where(and(eq(auditEvents.type, "EXPENSE_ITEM_REVIEWED"), eq(auditEvents.caseId, c!.id)));
    expect(audits.map((a) => (a.payload as { receiptVerified: boolean }).receiptVerified)).toEqual([false, true]);
  });
  it("si falla el correo después de guardar, la acción lo informa con la clave «NotNotified»", async () => {
    const db = await getDb();
    const [claimRow] = await db
      .select({ id: expenseItems.claimId })
      .from(expenseItems)
      .innerJoin(recallCases, eq(recallCases.caseId, "RCDH-VRF23"))
      .where(eq(expenseItems.description, "Cambio de cuadro"))
      .limit(1);
    const provider = getEmailProvider();
    const failing = vi.spyOn(provider, "send").mockResolvedValue({ ok: false, provider: "console", error: "proveedor caído" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fin = new FormData();
      fin.set("caseId", "RCDH-VRF23");
      fin.set("claimId", claimRow!.id);
      fin.set("note", "");
      await expect(actions.finalizeExpenseReviewAction(fin)).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=expenseFinalizedNotNotified");

      const pay = new FormData();
      pay.set("caseId", "RCDH-VRF23");
      pay.set("claimId", claimRow!.id);
      pay.set("paymentReference", "TRX-9");
      await expect(actions.markExpenseClaimPaidAction(pay)).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=expensePaidNotNotified");

      const ship = new FormData();
      ship.set("caseId", "RCDH-VRF23");
      ship.set("carrier", "FEDEX");
      ship.set("trackingNumber", "FX-1");
      ship.set("shippedAt", "2026-12-03");
      ship.set("notifyCustomer", "on");
      await expect(actions.setOutboundShipmentAction(ship)).rejects.toThrow("REDIRECT:/admin/casos/RCDH-VRF23?msg=shipmentSavedNotifyFailed");
    } finally {
      failing.mockRestore();
    }
    // Con el correo funcionando, el despacho vuelve a informar «avisado».
    const ok = new FormData();
    ok.set("caseId", "RCDH-VRF23");
    ok.set("carrier", "FEDEX");
    ok.set("trackingNumber", "FX-2");
    ok.set("shippedAt", "2026-12-03");
    ok.set("notifyCustomer", "on");
    await expect(actions.setOutboundShipmentAction(ok)).rejects.toThrow("msg=shipmentSavedNotified");
  });

  it("redactForAi quita el token del enlace personal", () => {
    const out = redactForAi("Tu enlace: https://recallcollosusdh.cl/mi-caso#AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde gracias");
    expect(out).toContain("/mi-caso#[enlace personal]");
    expect(out).not.toContain("AbCdEfGh");
  });
  it("un correo entrante que cita el enlace personal se guarda sin el token", async () => {
    const token = "Zx9_Yw8-Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0FeDcBa98765";
    expect(token).toHaveLength(43);
    const res = await ingestInbound({
      providerId: "entrante-enlace-1",
      from: "Ana López <ana.otra@example.test>",
      to: ["casilla@example.test"],
      subject: `Re: enlace https://recallcollosusdh.cl/mi-caso#${token}`,
      text: `Gracias, ya envié el cuadro.\n\n> Ir a mi caso: https://recallcollosusdh.cl/mi-caso#${token}`,
      html: null,
      headers: {},
      attachments: [],
      receivedAt: new Date("2026-12-06T12:00:00Z"),
    });
    const db = await getDb();
    const [row] = await db.select().from(emailMessages).where(eq(emailMessages.id, res.id!));
    expect(row!.bodyText).toContain("https://recallcollosusdh.cl/mi-caso#[enlace personal]");
    expect(row!.subject).toContain("/mi-caso#[enlace personal]");
    expect(`${row!.subject}${row!.bodyText}`).not.toContain(token);
  });
});
