import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { fakeJpeg, rutFor, setupTestEnv } from "./helpers";

setupTestEnv("despachos");

const { getDb } = await import("@/db/client");
const { auditEvents, caseShipments, expenseClaims, expenseItems, recallCases } = await import("@/db/schema");
const { getStorage } = await import("@/lib/storage");
const { ExpenseRuleError, ensureClaim, getPublicPortalView, removeExpenseItem, setExpenseLimits } = await import("@/lib/recall/expenses");
const { getShipmentsByCaseIds, markReturnReceived, registerOutboundShipment, registerReturnShipment } = await import("@/lib/recall/shipments");
const { sendReturnRegisteredEmails } = await import("@/lib/recall/notifications");

type CaseRow = typeof recallCases.$inferSelect;
let seq = 0;

async function caso(o: Partial<typeof recallCases.$inferInsert> = {}): Promise<CaseRow> {
  seq++;
  const caseId = `RCDH-DS${String(seq).padStart(3, "0")}`;
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: "Pedro González",
      rut: rutFor(15000000 + seq),
      email: `${caseId.toLowerCase()}@example.test`,
      phone: "+56 9 3333 4444",
      region: "Valparaíso",
      city: "Viña del Mar",
      serialNumber: `S-${caseId}`,
      serialRaw: `S-${caseId}`,
      model: "COLLOSUS_DH7",
      size: "L",
      damageReported: "NO",
      accidentReported: false,
      acknowledgedStopRiding: true,
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      caseStatus: "REPLACED",
      closedAt: new Date("2026-11-01T12:00:00Z"),
      ...o,
    })
    .returning();
  return row!;
}

function receipt(name = "comprobante.jpg") {
  const data = fakeJpeg(200);
  return { data, mimeType: "image/jpeg", extension: ".jpg", originalName: name, size: data.byteLength };
}

const OUT = { carrier: "STARKEN" as const, trackingNumber: "STK-123456", shippedAt: "2026-11-25", costClp: 7_990 };
const RET = { carrier: "CHILEXPRESS" as const, trackingNumber: "CX 998877", shippedAt: "2026-12-01", costClp: 6_500 };

async function returnItems(caseUuid: string) {
  const db = await getDb();
  return db
    .select({ item: expenseItems })
    .from(expenseItems)
    .innerJoin(expenseClaims, eq(expenseClaims.id, expenseItems.claimId))
    .where(eq(expenseClaims.caseId, caseUuid))
    .then((rows) => rows.map((r) => r.item));
}

describe("despacho del cuadro nuevo y devolución del cuadro dañado", () => {
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    await setExpenseLimits({ FRAME_LABOR: 50_000, SHIPPING: 20_000, FRAME_PROTECTOR: null, OTHER: null }, "prueba");
  });

  it("el despacho se registra una sola vez por caso (upsert) y conserva el comprobante si no se envía otro", async () => {
    const c = await caso();
    const first = await registerOutboundShipment(c.id, OUT, receipt("guia.jpg"), "admin");
    expect(first).toMatchObject({ direction: "OUTBOUND", registeredBy: "admin", carrier: "STARKEN", costClp: 7_990 });
    const firstKey = first.receiptStorageKey!;
    expect(firstKey).toMatch(new RegExp(`^cases/${c.id}/shipment-outbound-`));

    const second = await registerOutboundShipment(c.id, { ...OUT, carrier: "OTHER", carrierOther: "Transportes Sur", trackingNumber: "TS-1", costClp: null }, null, "admin");
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ carrier: "OTHER", carrierOther: "Transportes Sur", trackingNumber: "TS-1", costClp: null, receiptStorageKey: firstKey });

    const third = await registerOutboundShipment(c.id, OUT, receipt("guia2.jpg"), "admin");
    expect(third.receiptStorageKey).not.toBe(firstKey);
    expect(await getStorage().get(firstKey)).toBeNull();

    const db = await getDb();
    const rows = await db.select().from(caseShipments).where(eq(caseShipments.caseId, c.id));
    expect(rows).toHaveLength(1);
    const audits = await db.select().from(auditEvents).where(and(eq(auditEvents.type, "SHIPMENT_SET"), eq(auditEvents.caseId, c.id)));
    expect(audits).toHaveLength(3);
  });

  it("la devolución sin despacho previo falla con mensaje en español", async () => {
    const c = await caso();
    await expect(registerReturnShipment(c, RET, receipt())).rejects.toThrow("Aún no registramos el despacho de tu cuadro nuevo.");
    await expect(registerReturnShipment(c, RET, receipt())).rejects.toBeInstanceOf(ExpenseRuleError);
  });

  it("la devolución con costo crea un ítem SHIPPING ligado una sola vez; re-registrar lo reemplaza", async () => {
    const c = await caso();
    await registerOutboundShipment(c.id, OUT, null, "admin");
    const ret = await registerReturnShipment(c, RET, receipt());
    expect(ret).toMatchObject({ direction: "RETURN", registeredBy: "customer", costClp: 6_500 });

    let items = await returnItems(c.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      category: "SHIPPING",
      amountClp: 6_500,
      providerName: "Chilexpress",
      documentDate: "2026-12-01",
      description: "Envío del cuadro dañado a Cross Mountain",
      receiptInCustomerName: true,
      shipmentId: ret.id,
      receiptStorageKey: ret.receiptStorageKey,
      carrier: "CHILEXPRESS",
    });
    await expect(removeExpenseItem(c, items[0]!.id)).rejects.toMatchObject({ code: "ITEM_FROM_RETURN" });

    const again = await registerReturnShipment(c, { ...RET, costClp: 8_000, trackingNumber: "CX 111" }, receipt("nuevo.jpg"));
    expect(again.id).toBe(ret.id);
    items = await returnItems(c.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ amountClp: 8_000, receiptStorageKey: again.receiptStorageKey });
    expect(await getStorage().get(ret.receiptStorageKey!)).toBeNull();

    await registerReturnShipment(c, { ...RET, costClp: null }, receipt());
    expect(await returnItems(c.id)).toHaveLength(0);

    const view = await getPublicPortalView(c);
    expect(view.return).toMatchObject({ carrier: "CHILEXPRESS", receivedAt: null });
  });

  it("con la rendición ya enviada y un ítem ligado, re-registrar la devolución se rechaza (RETURN_LOCKED)", async () => {
    const c = await caso();
    await registerOutboundShipment(c.id, OUT, null, "admin");
    const ret = await registerReturnShipment(c, RET, receipt());
    const claim = await ensureClaim(c.id);
    const db = await getDb();
    await db.update(expenseClaims).set({ status: "SUBMITTED" }).where(eq(expenseClaims.id, claim.id));
    await expect(registerReturnShipment(c, { ...RET, costClp: 9_999 }, receipt("otro.jpg"))).rejects.toMatchObject({
      code: "RETURN_LOCKED",
      status: 409,
      message: "Tu rendición ya fue enviada; contáctanos para corregir la devolución.",
    });
    const items = await returnItems(c.id);
    expect(items).toHaveLength(1);
    expect(items[0]!.amountClp).toBe(6_500);
    const [row] = await db.select().from(caseShipments).where(eq(caseShipments.id, ret.id));
    expect(row!.receiptStorageKey).toBe(ret.receiptStorageKey);
    expect(await getStorage().get(ret.receiptStorageKey!)).not.toBeNull();
  });

  it("una devolución sin costo no crea una rendición vacía; con costo y tope por definir igual crea el ítem", async () => {
    const c = await caso();
    await registerOutboundShipment(c.id, OUT, null, "admin");
    await registerReturnShipment(c, { ...RET, costClp: null }, receipt());
    const db = await getDb();
    expect(await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, c.id))).toHaveLength(0);

    await setExpenseLimits({ FRAME_LABOR: 50_000, SHIPPING: null, FRAME_PROTECTOR: null, OTHER: null }, "prueba");
    try {
      await registerReturnShipment(c, RET, receipt());
      expect(await returnItems(c.id)).toHaveLength(1);
    } finally {
      await setExpenseLimits({ FRAME_LABOR: 50_000, SHIPPING: 20_000, FRAME_PROTECTOR: null, OTHER: null }, "prueba");
    }
  });

  it("los avisos de devolución llegan al cliente y a Postventa", async () => {
    const c = await caso();
    await registerOutboundShipment(c.id, OUT, null, "admin");
    const ret = await registerReturnShipment(c, RET, receipt());
    expect(await sendReturnRegisteredEmails(c, ret)).toEqual({ customer: true, internal: true });
  });

  it("marcar el cuadro recibido cierra el caso con closedAt, avisa al cliente y bloquea nuevos registros", async () => {
    const c = await caso({ caseStatus: "FRAME_RECEIVED", closedAt: null });
    await registerOutboundShipment(c.id, OUT, null, "admin");
    await expect(markReturnReceived(c.id, "admin")).rejects.toMatchObject({ code: "NO_RETURN" });
    await registerReturnShipment(c, RET, receipt());

    expect(await markReturnReceived(c.id, "admin")).toEqual({ closed: true, notified: true });
    const db = await getDb();
    const [row] = await db.select().from(recallCases).where(eq(recallCases.id, c.id));
    expect(row!.caseStatus).toBe("CLOSED");
    expect(row!.closedAt).toBeInstanceOf(Date);
    const [ret] = await db.select().from(caseShipments).where(and(eq(caseShipments.caseId, c.id), eq(caseShipments.direction, "RETURN")));
    expect(ret!.receivedAt).toBeInstanceOf(Date);
    expect(ret!.receivedBy).toBe("admin");

    const sent = (await db.select().from(auditEvents).where(and(eq(auditEvents.type, "EMAIL_SENT"), eq(auditEvents.caseId, c.id)))).map((e) => (e.payload as { kind: string }).kind);
    expect(sent).toContain("CUSTOMER_RETURN_RECEIVED");
    expect(sent).not.toContain("CUSTOMER_FOLLOW_UP");

    await expect(registerReturnShipment(c, RET, receipt())).rejects.toMatchObject({ code: "RETURN_RECEIVED" });
    // Repetir no reenvía el correo.
    expect(await markReturnReceived(c.id, "admin")).toEqual({ closed: true, notified: false });
    const again = (await db.select().from(auditEvents).where(and(eq(auditEvents.type, "EMAIL_SENT"), eq(auditEvents.caseId, c.id)))).filter(
      (e) => (e.payload as { kind: string }).kind === "CUSTOMER_RETURN_RECEIVED",
    );
    expect(again).toHaveLength(1);
  });

  it("si el caso se reabrió tras recibir el cuadro, marcarlo de nuevo lo cierra y vuelve a avisar", async () => {
    const c = await caso({ caseStatus: "FRAME_RECEIVED", closedAt: null });
    await registerOutboundShipment(c.id, OUT, null, "admin");
    await registerReturnShipment(c, RET, receipt());
    await markReturnReceived(c.id, "admin");
    const db = await getDb();
    await db.update(recallCases).set({ caseStatus: "SERVICE_SCHEDULED", closedAt: null }).where(eq(recallCases.id, c.id));
    expect(await markReturnReceived(c.id, "admin")).toEqual({ closed: true, notified: true });
    const [row] = await db.select().from(recallCases).where(eq(recallCases.id, c.id));
    expect(row!.caseStatus).toBe("CLOSED");
  });

  it("getShipmentsByCaseIds agrupa ida y vuelta por caso", async () => {
    const a = await caso();
    const b = await caso();
    await registerOutboundShipment(a.id, OUT, null, "admin");
    await registerReturnShipment(a, RET, receipt());
    const map = await getShipmentsByCaseIds([a.id, b.id]);
    expect(map.get(a.id)?.outbound?.trackingNumber).toBe("STK-123456");
    expect(map.get(a.id)?.return?.trackingNumber).toBe("CX 998877");
    expect(map.has(b.id)).toBe(false);
  });
});
