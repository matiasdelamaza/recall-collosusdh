import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { setupTestEnv } from "./helpers";

setupTestEnv("case-export");

vi.mock("@/lib/admin/session", () => ({
  requireAdminApi: async () => ({ ok: true, identity: { actor: "admin" } }),
}));

const { getDb } = await import("@/db/client");
const { caseShipments, recallCases } = await import("@/db/schema");
const { CASE_EXPORT_HEADERS, caseExportRows, caseExportValues } = await import("@/lib/recall/case-export");
const { GET: exportCsv } = await import("@/app/api/admin/exportar/casos.csv/route");
const { GET: exportXlsx } = await import("@/app/api/admin/exportar/casos.xlsx/route");

const NEW_HEADERS = [
  "Despacho: transportista",
  "Despacho: seguimiento",
  "Despacho: fecha",
  "Devolución: transportista",
  "Devolución: seguimiento",
  "Devolución: fecha envío",
  "Devolución: recibida",
];

let counter = 0;
async function insertCase() {
  counter += 1;
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId: `RCDH-CE${String(counter).padStart(3, "0")}`,
      customerName: "Cliente de Prueba",
      rut: "12345678-5",
      email: `cliente${counter}@example.test`,
      phone: "+56 9 1234 5678",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: `SERIE-CE-${counter}`,
      serialRaw: `SERIE-CE-${counter}`,
      model: "COLLOSUS_DH7",
      size: "M",
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      damageReported: "NO",
    })
    .returning();
  return row!;
}

describe("Exportación de casos con despachos", () => {
  it("agrega las columnas de despacho y devolución al final, sin mover las existentes", () => {
    expect(CASE_EXPORT_HEADERS.slice(-NEW_HEADERS.length)).toEqual(NEW_HEADERS);
    expect(CASE_EXPORT_HEADERS[0]).toBe("N° caso");
    expect(CASE_EXPORT_HEADERS[CASE_EXPORT_HEADERS.length - NEW_HEADERS.length - 1]).toBe("Cerrado");
  });

  it("caseExportValues mantiene el largo del encabezado (columnas nuevas vacías) y caseExportRows las llena", async () => {
    const withShipments = await insertCase();
    const without = await insertCase();
    const db = await getDb();
    await db.insert(caseShipments).values([
      {
        caseId: withShipments.id,
        direction: "OUTBOUND",
        carrier: "BLUE_EXPRESS",
        trackingNumber: "BX-1",
        shippedAt: "2026-11-20",
        registeredBy: "admin",
      },
      {
        caseId: withShipments.id,
        direction: "RETURN",
        carrier: "OTHER",
        carrierOther: "Transportes Sur",
        trackingNumber: "TS-2",
        shippedAt: "2026-11-25",
        registeredBy: "customer",
        receivedAt: new Date("2026-12-01T14:00:00Z"),
      },
    ]);

    const plain = caseExportValues(withShipments);
    expect(plain).toHaveLength(CASE_EXPORT_HEADERS.length);
    expect(plain.slice(-NEW_HEADERS.length).every((v) => v === null)).toBe(true);

    const [full, empty] = await caseExportRows([withShipments, without]);
    expect(full).toHaveLength(CASE_EXPORT_HEADERS.length);
    expect(full!.slice(-NEW_HEADERS.length)).toEqual([
      "Blue Express",
      "BX-1",
      "2026-11-20",
      "Otro: Transportes Sur",
      "TS-2",
      "2026-11-25",
      new Date("2026-12-01T14:00:00Z"),
    ]);
    expect(empty!.slice(-NEW_HEADERS.length).every((v) => v === null)).toBe(true);
  });

  it("las rutas casos.csv y casos.xlsx siguen funcionando con el encabezado ampliado", async () => {
    const csvRes = await exportCsv(new NextRequest("http://localhost/api/admin/exportar/casos.csv"));
    expect(csvRes.status).toBe(200);
    const csv = Buffer.from(await csvRes.arrayBuffer()).subarray(3).toString("utf8");
    const [head, ...lines] = csv.trim().split("\r\n");
    expect(head!.split(";")).toEqual(CASE_EXPORT_HEADERS);
    for (const line of lines) expect(line.split(";")).toHaveLength(CASE_EXPORT_HEADERS.length);
    // La ruta llena las columnas de despacho con los datos reales del despacho sembrado.
    const sembrado = lines.map((l) => l.split(";")).find((cells) => cells[0] === "RCDH-CE001")!;
    const col = (h: string) => sembrado[CASE_EXPORT_HEADERS.indexOf(h)];
    expect(col("Despacho: transportista")).toBe("Blue Express");
    expect(col("Despacho: seguimiento")).toBe("BX-1");
    expect(col("Despacho: fecha")).toBe("2026-11-20");
    expect(col("Devolución: transportista")).toBe("Otro: Transportes Sur");
    expect(col("Devolución: seguimiento")).toBe("TS-2");
    expect(col("Devolución: recibida")).toBe("2026-12-01T14:00:00.000Z");

    const xlsxRes = await exportXlsx(new NextRequest("http://localhost/api/admin/exportar/casos.xlsx"));
    expect(xlsxRes.status).toBe(200);
    expect(Buffer.from(await xlsxRes.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  });
});
