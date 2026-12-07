import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { setupTestEnv } from "./helpers";

setupTestEnv("migracion-0008");

const { PGlite } = await import("@electric-sql/pglite");
const { getDb } = await import("@/db/client");
const { casePortalAccess, caseShipments, expenseClaims, expenseItems, recallCases } = await import("@/db/schema");

const DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

/** Sentencias de un archivo de migración de Drizzle (separadas por `--> statement-breakpoint`). */
function statementsOf(tag: string): string[] {
  const sqlText = fs.readFileSync(path.join(DRIZZLE_DIR, `${tag}.sql`), "utf8");
  return sqlText
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Texto del error y de sus causas (Drizzle envuelve el error de PostgreSQL en `cause`). */
function errorText(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  while (current instanceof Error) {
    parts.push(current.message);
    current = current.cause;
  }
  return parts.join(" | ");
}

async function expectDbError(promise: Promise<unknown>, fragment: string): Promise<void> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught, `se esperaba un error con «${fragment}»`).not.toBeNull();
  expect(errorText(caught)).toContain(fragment);
}

let counter = 0;
async function insertCase() {
  counter += 1;
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId: `RCDH-M8${String(counter).padStart(3, "0")}`,
      customerName: "Cliente de Prueba",
      rut: "12345678-5",
      email: `cliente${counter}@example.test`,
      phone: "+56 9 1234 5678",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: `SERIE-M8-${counter}`,
      serialRaw: `SERIE-M8-${counter}`,
      model: "COLLOSUS_DH7",
      size: "M",
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      damageReported: "NO",
    })
    .returning();
  return row!;
}

const RECEIPT = {
  receiptStorageKey: "cases/x/receipt-1.pdf",
  receiptOriginalName: "boleta.pdf",
  receiptMimeType: "application/pdf",
  receiptSizeBytes: 1234,
};

describe("Migración 0008 (rendición de gastos y despacho)", () => {
  it("es aditiva: un caso creado antes de 0008 sigue leyéndose con frame_protector_enabled = false", async () => {
    const journal = JSON.parse(fs.readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    const previous = journal.entries.filter((e) => e.idx < 8).map((e) => e.tag);
    expect(previous).toHaveLength(8);
    expect(journal.entries.find((e) => e.idx === 8)?.tag).toBe("0008_rendicion_despacho");

    const pg = new PGlite();
    for (const tag of previous) for (const stmt of statementsOf(tag)) await pg.exec(stmt);
    await pg.query(
      `insert into recall_cases (case_id, customer_name, rut, email, phone, region, city, serial_number, serial_raw,
         model, size, serial_verification_status, request_type, damage_reported)
       values ('RCDH-ANTES', 'Cliente Antiguo', '12345678-5', 'antiguo@example.test', '+56 9 1111 2222',
         'Metropolitana de Santiago', 'Santiago', 'SERIE-ANTES', 'SERIE-ANTES', 'COLLOSUS_DH7', 'M',
         'AFFECTED', 'REPLACEMENT', 'NO')`,
    );
    for (const stmt of statementsOf("0008_rendicion_despacho")) await pg.exec(stmt);
    const res = await pg.query<{ case_id: string; frame_protector_enabled: boolean }>(
      "select case_id, frame_protector_enabled from recall_cases",
    );
    expect(res.rows).toEqual([{ case_id: "RCDH-ANTES", frame_protector_enabled: false }]);
    await pg.close();
  });

  it("las migraciones aplican con el migrador y un caso nuevo queda con el protector deshabilitado", async () => {
    const created = await insertCase();
    const db = await getDb();
    const [row] = await db.select().from(recallCases).where(eq(recallCases.id, created.id));
    expect(row!.frameProtectorEnabled).toBe(false);
  });

  it("permite un despacho OUTBOUND y uno RETURN por caso, y rechaza un segundo OUTBOUND", async () => {
    const c = await insertCase();
    const db = await getDb();
    const base = { caseId: c.id, carrier: "STARKEN" as const, trackingNumber: "ABC123", shippedAt: "2026-12-01" };
    const [out] = await db.insert(caseShipments).values({ ...base, direction: "OUTBOUND", registeredBy: "admin", costClp: 8500 }).returning();
    const [ret] = await db.insert(caseShipments).values({ ...base, direction: "RETURN", registeredBy: "customer" }).returning();
    expect(out!.shippedAt).toBe("2026-12-01");
    expect(out!.receivedAt).toBeNull();
    expect(ret!.costClp).toBeNull();
    await expectDbError(
      db.insert(caseShipments).values({ ...base, direction: "OUTBOUND", registeredBy: "admin" }),
      "case_shipments_case_id_direction_idx",
    );
  });

  it("exige carrier_other cuando el transportista es OTHER", async () => {
    const c = await insertCase();
    const db = await getDb();
    const base = { caseId: c.id, direction: "OUTBOUND" as const, trackingNumber: "X1", shippedAt: "2026-12-01", registeredBy: "admin" };
    await expectDbError(db.insert(caseShipments).values({ ...base, carrier: "OTHER" }), "case_shipments_carrier_other_check");
    const [ok] = await db.insert(caseShipments).values({ ...base, carrier: "OTHER", carrierOther: "Transportes Sur" }).returning();
    expect(ok!.carrierOther).toBe("Transportes Sur");
  });

  it("rechaza montos de gasto en 0 y montos aprobados mayores a lo rendido", async () => {
    const c = await insertCase();
    const db = await getDb();
    const [claim] = await db.insert(expenseClaims).values({ caseId: c.id }).returning();
    expect(claim!.status).toBe("DRAFT");
    expect(claim!.payeeDiffers).toBe(false);
    const item = {
      claimId: claim!.id,
      category: "FRAME_LABOR" as const,
      description: "Cambio de cuadro",
      providerName: "Taller de prueba",
      documentDate: "2026-12-02",
      receiptInCustomerName: true,
      ...RECEIPT,
    };
    await expectDbError(db.insert(expenseItems).values({ ...item, amountClp: 0 }), "expense_items_amount_clp_check");
    await expectDbError(
      db.insert(expenseItems).values({ ...item, amountClp: 10000, approvedAmountClp: 10001 }),
      "expense_items_approved_amount_clp_check",
    );
    const [ok] = await db.insert(expenseItems).values({ ...item, amountClp: 10000, approvedAmountClp: 10000 }).returning();
    expect(ok!.status).toBe("PENDING");
  });

  it("borrar el caso borra en cascada rendición, ítems, despachos y acceso al portal", async () => {
    const c = await insertCase();
    const db = await getDb();
    const [shipment] = await db
      .insert(caseShipments)
      .values({ caseId: c.id, direction: "RETURN", carrier: "CHILEXPRESS", trackingNumber: "R1", shippedAt: "2026-12-03", registeredBy: "customer" })
      .returning();
    const [claim] = await db.insert(expenseClaims).values({ caseId: c.id }).returning();
    const [item] = await db
      .insert(expenseItems)
      .values({
        claimId: claim!.id,
        category: "SHIPPING",
        amountClp: 5990,
        description: "Devolución del cuadro dañado",
        providerName: "Chilexpress",
        documentDate: "2026-12-03",
        carrier: "CHILEXPRESS",
        receiptInCustomerName: true,
        shipmentId: shipment!.id,
        ...RECEIPT,
      })
      .returning();
    await db.insert(casePortalAccess).values({
      caseId: c.id,
      tokenHash: `hash-${c.id}`,
      expiresAt: new Date("2027-03-01T00:00:00Z"),
      sentAt: new Date("2026-12-01T00:00:00Z"),
      createdBy: "admin",
    });

    await db.delete(recallCases).where(eq(recallCases.id, c.id));

    expect(await db.select().from(caseShipments).where(eq(caseShipments.caseId, c.id))).toHaveLength(0);
    expect(await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, c.id))).toHaveLength(0);
    expect(await db.select().from(expenseItems).where(eq(expenseItems.id, item!.id))).toHaveLength(0);
    expect(await db.select().from(casePortalAccess).where(eq(casePortalAccess.caseId, c.id))).toHaveLength(0);
  });
});
