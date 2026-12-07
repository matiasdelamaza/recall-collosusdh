import { inflateRawSync } from "node:zlib";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { setupTestEnv } from "./helpers";

setupTestEnv("polygon-report");

vi.mock("@/lib/admin/session", () => ({
  requireAdminApi: async () => ({ ok: true, identity: { actor: "admin" } }),
}));

const { getDb } = await import("@/db/client");
const { auditEvents, caseShipments, expenseClaims, expenseItems, recallCases } = await import("@/db/schema");
const { buildPolygonReport, listReceiptFilesForPackage, polygonReportToXlsx } = await import("@/lib/recall/polygon-report");
const { GET: exportPolygon } = await import("@/app/api/admin/exportar/polygon.xlsx/route");
const { GET: exportRendiciones } = await import("@/app/api/admin/exportar/rendiciones.csv/route");

type XlsxCell = string | number | boolean | Date | null | undefined;

/** Lee los archivos de un ZIP recorriendo sus encabezados locales. */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const name = buf.toString("utf8", p + 30, p + 30 + nameLen);
    const start = p + 30 + nameLen;
    out.set(name, inflateRawSync(buf.subarray(start, start + size)).toString("utf8"));
    p = start + size;
  }
  return out;
}

const PAYEE_RUT = "11111111-1";
const ACCOUNT_A = "000123456789";
const ACCOUNT_B = "999888777666";
const CUSTOMER_RUT = "12345678-5";

let counter = 0;
async function insertCase(caseId: string, extra: Partial<typeof recallCases.$inferInsert> = {}) {
  counter += 1;
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: `Cliente ${counter}`,
      rut: CUSTOMER_RUT,
      email: `cliente${counter}@example.test`,
      phone: "+56 9 1234 5678",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: `SERIE-PR-${counter}`,
      serialRaw: `SERIE-PR-${counter}`,
      model: "COLLOSUS_DH7",
      size: "M",
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      damageReported: "NO",
      createdAt: new Date(Date.UTC(2026, 10, counter)),
      ...extra,
    })
    .returning();
  return row!;
}

const receipt = (key: string, mime: string) => ({
  receiptStorageKey: key,
  receiptOriginalName: "comprobante",
  receiptMimeType: mime,
  receiptSizeBytes: 1000,
  receiptInCustomerName: true,
});

beforeAll(async () => {
  const db = await getDb();

  // Caso A: despacho ida y vuelta (recibido), rendición PAGADA con ítems aprobados y uno rechazado.
  const a = await insertCase("RCDH-PA001", { caseStatus: "CLOSED", closedAt: new Date("2026-12-05T15:00:00Z") });
  await db.insert(caseShipments).values({
    caseId: a.id,
    direction: "OUTBOUND",
    carrier: "STARKEN",
    trackingNumber: "STK-1",
    shippedAt: "2026-11-20",
    costClp: 8500,
    receiptStorageKey: `cases/${a.id}/shipment-outbound-1.pdf`,
    receiptOriginalName: "envio.pdf",
    receiptMimeType: "application/pdf",
    receiptSizeBytes: 900,
    registeredBy: "admin",
  });
  const [ret] = await db
    .insert(caseShipments)
    .values({
      caseId: a.id,
      direction: "RETURN",
      carrier: "CHILEXPRESS",
      trackingNumber: "CHX-9",
      shippedAt: "2026-11-25",
      costClp: 6000,
      receiptStorageKey: `cases/${a.id}/shipment-return-1.jpg`,
      receiptOriginalName: "devolucion.jpg",
      receiptMimeType: "image/jpeg",
      receiptSizeBytes: 900,
      registeredBy: "customer",
      receivedAt: new Date("2026-12-01T14:00:00Z"),
      receivedBy: "admin",
    })
    .returning();
  const [claimA] = await db
    .insert(expenseClaims)
    .values({
      caseId: a.id,
      status: "PAID",
      payeeName: "Titular Distinto",
      payeeRut: PAYEE_RUT,
      bankName: "Banco de Prueba",
      bankAccountType: "Cuenta corriente",
      bankAccountNumber: ACCOUNT_A,
      payeeDiffers: true,
      submittedAt: new Date("2026-11-26T12:00:00Z"),
      paidAt: new Date("2026-12-03T12:00:00Z"),
      paidBy: "admin",
      paymentReference: "TRF-777",
    })
    .returning();
  await db.insert(expenseItems).values([
    {
      claimId: claimA!.id,
      category: "FRAME_LABOR",
      amountClp: 50000,
      approvedAmountClp: 45000,
      status: "APPROVED",
      description: "Cambio de cuadro",
      providerName: "Taller Uno",
      documentDate: "2026-11-22",
      createdAt: new Date("2026-11-26T10:00:00Z"),
      ...receipt(`cases/${a.id}/receipt-1.pdf`, "application/pdf"),
    },
    {
      claimId: claimA!.id,
      category: "SHIPPING",
      amountClp: 6000,
      approvedAmountClp: 6000,
      status: "APPROVED",
      description: "Devolución del cuadro dañado",
      providerName: "Chilexpress",
      documentDate: "2026-11-25",
      carrier: "CHILEXPRESS",
      shipmentId: ret!.id,
      createdAt: new Date("2026-11-26T10:01:00Z"),
      ...receipt(`cases/${a.id}/shipment-return-1.jpg`, "image/jpeg"),
    },
    {
      claimId: claimA!.id,
      category: "FRAME_PROTECTOR",
      amountClp: 20000,
      status: "REJECTED",
      reviewNote: "No habilitado",
      description: "Protector",
      providerName: "Tienda",
      documentDate: "2026-11-23",
      createdAt: new Date("2026-11-26T10:02:00Z"),
      ...receipt(`cases/${a.id}/receipt-3.pdf`, "application/pdf"),
    },
  ]);

  // Caso B: solo despacho de ida (otro transportista, sin comprobante) y rendición ENVIADA (en revisión).
  const b = await insertCase("RCDH-PB002");
  await db.insert(caseShipments).values({
    caseId: b.id,
    direction: "OUTBOUND",
    carrier: "OTHER",
    carrierOther: "Transportes Sur",
    trackingNumber: "TS-55",
    shippedAt: "2026-11-28",
    costClp: 9000,
    registeredBy: "admin",
  });
  const [claimB] = await db
    .insert(expenseClaims)
    .values({
      caseId: b.id,
      status: "SUBMITTED",
      payeeName: "Cliente 2",
      payeeRut: CUSTOMER_RUT,
      bankName: "Banco de Prueba",
      bankAccountType: "Cuenta vista",
      bankAccountNumber: ACCOUNT_B,
      submittedAt: new Date("2026-11-29T12:00:00Z"),
    })
    .returning();
  await db.insert(expenseItems).values({
    claimId: claimB!.id,
    category: "FRAME_LABOR",
    amountClp: 40000,
    approvedAmountClp: 40000,
    status: "APPROVED",
    description: "Cambio de cuadro",
    providerName: "Taller Dos",
    documentDate: "2026-11-29",
    ...receipt(`cases/${b.id}/receipt-1.pdf`, "application/pdf"),
  });

  // Caso C: solo un borrador de rendición: no se informa.
  const c = await insertCase("RCDH-PC003");
  const [claimC] = await db.insert(expenseClaims).values({ caseId: c.id, status: "DRAFT" }).returning();
  await db.insert(expenseItems).values({
    claimId: claimC!.id,
    category: "OTHER",
    amountClp: 77777,
    description: "Borrador",
    providerName: "Proveedor",
    documentDate: "2026-11-30",
    ...receipt(`cases/${c.id}/receipt-1.pdf`, "application/pdf"),
  });
});

function sheet(report: { sheets: { name: string; rows: XlsxCell[][] }[] }, name: string): XlsxCell[][] {
  const s = report.sheets.find((x) => x.name === name);
  expect(s, `hoja ${name}`).toBeDefined();
  return s!.rows;
}

function resumenValue(rows: XlsxCell[][], concept: string): XlsxCell {
  const row = rows.find((r) => r[0] === concept);
  expect(row, `fila «${concept}»`).toBeDefined();
  return row![1];
}

/** Objeto de filas con encabezado → valor. */
function records(rows: XlsxCell[][]): Record<string, XlsxCell>[] {
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head!.map((h, i) => [String(h), r[i]])));
}

describe("Informe para Polygon", () => {
  it("arma las cuatro hojas y el nombre del archivo con la fecha de Chile", async () => {
    const report = await buildPolygonReport(new Date("2026-12-07T02:00:00Z")); // 6 de diciembre en Chile
    expect(report.filename).toBe("informe-polygon-recall-collosus-dh-2026-12-06.xlsx");
    expect(report.sheets.map((s) => s.name)).toEqual(["Resumen", "Casos", "Gastos", "Despachos"]);

    const parts = unzip(polygonReportToXlsx(report));
    expect(parts.get("xl/workbook.xml")).toContain('<sheet name="Despachos" sheetId="4" r:id="rId4"/>');
    expect([...parts.keys()]).toEqual(expect.arrayContaining(["xl/worksheets/sheet1.xml", "xl/worksheets/sheet4.xml"]));
    expect(parts.get("xl/worksheets/sheet3.xml")).toContain("RCDH-PA001/gasto-1-frame-labor.pdf");
  });

  it("calcula los totales del Resumen: pagado solo cuenta rendiciones PAGADAS y el cobro suma los despachos de ida", async () => {
    const now = new Date("2026-12-07T15:00:00Z");
    const rows = sheet(await buildPolygonReport(now), "Resumen");
    expect(rows[0]).toEqual(["Concepto", "Valor", "Nota"]);
    expect(resumenValue(rows, "Fecha de generación")).toEqual(now);

    expect(resumenValue(rows, "Rendido — Mano de obra del taller (cambio de cuadro)")).toBe(90000);
    expect(resumenValue(rows, "Rendido — Envío / flete")).toBe(6000);
    expect(resumenValue(rows, "Rendido — Protector de cuadro")).toBe(20000);
    expect(resumenValue(rows, "Rendido — Otro")).toBe(0); // el borrador no se informa
    expect(resumenValue(rows, "Total rendido")).toBe(116000);

    // El ítem aprobado de la rendición en revisión (SUBMITTED) no cuenta como aprobado ni pagado.
    expect(resumenValue(rows, "Aprobado — Mano de obra del taller (cambio de cuadro)")).toBe(45000);
    expect(resumenValue(rows, "Pagado — Mano de obra del taller (cambio de cuadro)")).toBe(45000);
    expect(resumenValue(rows, "Pagado — Envío / flete")).toBe(6000);
    expect(resumenValue(rows, "Pagado — Protector de cuadro")).toBe(0);
    expect(resumenValue(rows, "Total aprobado")).toBe(51000);
    expect(resumenValue(rows, "Total pagado a clientes")).toBe(51000);

    // Despachos de ida (8.500 + 9.000); la devolución (6.000) ya está en la rendición del cliente.
    expect(resumenValue(rows, "Costo despachos Cross Mountain (cuadro nuevo)")).toBe(17500);
    expect(resumenValue(rows, "Total a cobrar a Polygon")).toBe(51000 + 17500);

    expect(resumenValue(rows, "Casos con despacho del cuadro nuevo")).toBe(2);
    expect(resumenValue(rows, "Casos con devolución del cuadro dañado registrada")).toBe(1);
    expect(resumenValue(rows, "Casos con cuadro dañado recibido")).toBe(1);
    expect(resumenValue(rows, "Casos cerrados")).toBe(1);
    expect(resumenValue(rows, "Rendiciones enviadas")).toBe(2);
    expect(resumenValue(rows, "Rendiciones pagadas")).toBe(1);
  });

  it("la hoja Casos trae una fila por caso con despacho o rendición enviada", async () => {
    const casos = records(sheet(await buildPolygonReport(), "Casos"));
    expect(casos.map((c) => c["N° caso"])).toEqual(["RCDH-PA001", "RCDH-PB002"]);
    const a = casos[0]!;
    expect(a["Despacho: transportista"]).toBe("Starken");
    expect(a["Devolución: transportista"]).toBe("Chilexpress");
    expect(a["Despacho: costo (CLP)"]).toBe(8500);
    expect(a["Total pagado"]).toBe(51000);
    expect(a["Total a cobrar (pagado + despacho)"]).toBe(59500);
    expect(casos[1]!["Despacho: transportista"]).toBe("Otro: Transportes Sur");
    expect(casos[1]!["Total pagado"]).toBe(0);
  });

  it("los nombres de archivo de Gastos y Despachos coinciden con el paquete de comprobantes", async () => {
    const report = await buildPolygonReport();
    const gastos = records(sheet(report, "Gastos"));
    const despachos = records(sheet(report, "Despachos"));
    const files = await listReceiptFilesForPackage();

    const sheetPaths = [...gastos.map((g) => g["Archivo de comprobante"]), ...despachos.map((d) => d["Archivo de comprobante"])].filter(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    expect(new Set(files.map((f) => f.path))).toEqual(new Set(sheetPaths));
    expect(files.map((f) => f.path).sort()).toEqual(
      [
        "RCDH-PA001/gasto-1-frame-labor.pdf",
        "RCDH-PA001/gasto-2-shipping.jpg",
        "RCDH-PA001/gasto-3-frame-protector.pdf",
        "RCDH-PA001/despacho-ida.pdf",
        "RCDH-PA001/despacho-vuelta.jpg",
        "RCDH-PB002/gasto-1-frame-labor.pdf",
      ].sort(),
    );
    const vuelta = files.find((f) => f.path === "RCDH-PA001/despacho-vuelta.jpg")!;
    expect(vuelta.storageKey).toMatch(/shipment-return-1\.jpg$/);
    expect(vuelta.mimeType).toBe("image/jpeg");

    const pagados = gastos.filter((g) => g["Pagado"] === "Sí");
    expect(pagados.map((g) => g["Monto aprobado (CLP)"])).toEqual([45000, 6000]);
    expect(gastos.find((g) => g["Estado ítem"] === "Rechazado")!["Monto aprobado (CLP)"]).toBe(0);
    expect(gastos.every((g) => g["N° caso"] !== "RCDH-PC003")).toBe(true);
    // El despacho de ida del caso B no tiene comprobante.
    expect(despachos.find((d) => d["N° caso"] === "RCDH-PB002")!["Archivo de comprobante"]).toBeNull();
  });

  it("no incluye números de cuenta, RUT del titular ni RUT del cliente en ninguna celda", async () => {
    const report = await buildPolygonReport();
    const text = report.sheets
      .flatMap((s) => s.rows.flat())
      .map((v) => (v instanceof Date ? v.toISOString() : String(v ?? "")))
      .join("\n");
    for (const forbidden of [ACCOUNT_A, ACCOUNT_B, "11111111", "11.111.111", "12345678", "12.345.678", "Banco de Prueba", "Titular Distinto"]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("la ruta del panel descarga el Excel con su nombre, sin caché, y registra la auditoría", async () => {
    const res = await exportPolygon();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="informe-polygon-recall-collosus-dh-\d{4}-\d{2}-\d{2}\.xlsx"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.subarray(0, 2).toString()).toBe("PK");
    const db = await getDb();
    const events = await db.select().from(auditEvents).where(eq(auditEvents.type, "POLYGON_REPORT_EXPORTED"));
    expect(events).toHaveLength(1);
  });

  it("rendiciones.csv trae una fila por ítem, sin número de cuenta", async () => {
    const res = await exportRendiciones();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    const bytes = Buffer.from(await res.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM UTF-8
    const csv = bytes.subarray(3).toString("utf8");
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe(
      "N° caso;Número de serie;Cliente;Estado rendición;Categoría;Proveedor;Fecha documento;Monto rendido (CLP);Monto aprobado (CLP);Estado ítem;Nota de revisión;Pagado;Fecha pago;Referencia de pago;Titular distinto al cliente",
    );
    expect(lines).toHaveLength(1 + 5); // 3 + 1 + 1 (incluye el borrador)
    expect(lines[1]).toContain("RCDH-PA001;");
    expect(lines[1]).toContain(";Pagada;Mano de obra del taller (cambio de cuadro);Taller Uno;2026-11-22;50000;45000;Aprobado;;Sí;");
    expect(lines[1]).toMatch(/;TRF-777;Sí$/);
    expect(csv).not.toContain(ACCOUNT_A);
    expect(csv).not.toContain(ACCOUNT_B);
  });
});
