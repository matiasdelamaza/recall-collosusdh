import { describe, expect, it } from "vitest";
import { setupTestEnv } from "../backend/helpers";

setupTestEnv("cases-ret");

const { getDb } = await import("@/db/client");
const { caseShipments, recallCases } = await import("@/db/schema");
const { listCases, parseCaseFilters } = await import("@/lib/recall/cases");

async function caso(caseId: string) {
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: "Prueba Devolución",
      rut: "11111111-1",
      email: `${caseId.toLowerCase()}@example.test`,
      phone: "+56 9 0000 0000",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: `S-${caseId}`,
      serialRaw: `S-${caseId}`,
      model: "COLLOSUS_DH9",
      size: "M",
      damageReported: "YES",
      accidentReported: false,
      acknowledgedStopRiding: true,
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      caseStatus: "REGISTERED",
    })
    .returning();
  return row!;
}

async function envio(caseUuid: string, direction: "OUTBOUND" | "RETURN", receivedAt: Date | null = null) {
  const db = await getDb();
  await db.insert(caseShipments).values({
    caseId: caseUuid,
    direction,
    carrier: "STARKEN",
    trackingNumber: `T-${direction}-${caseUuid.slice(0, 4)}`,
    shippedAt: "2026-12-01",
    registeredBy: direction === "OUTBOUND" ? "admin" : "customer",
    receivedAt,
  });
}

const ids = async (ret: string) => (await listCases(parseCaseFilters({ ret, status: "ALL" }))).rows.map((r) => r.caseId).sort();

describe("filtro de devolución del listado de casos", () => {
  it("separa sin devolución, en camino y recibida", async () => {
    const sinDespacho = await caso("RCDH-RET00");
    const pendiente = await caso("RCDH-RET01");
    const enCamino = await caso("RCDH-RET02");
    const recibida = await caso("RCDH-RET03");
    await envio(pendiente.id, "OUTBOUND");
    await envio(enCamino.id, "OUTBOUND");
    await envio(enCamino.id, "RETURN");
    await envio(recibida.id, "OUTBOUND");
    await envio(recibida.id, "RETURN", new Date("2026-12-05T12:00:00Z"));

    expect(await ids("NONE")).toEqual(["RCDH-RET01"]);
    expect(await ids("IN_TRANSIT")).toEqual(["RCDH-RET02"]);
    expect(await ids("RECEIVED")).toEqual(["RCDH-RET03"]);
    expect(await ids("")).toEqual(["RCDH-RET00", "RCDH-RET01", "RCDH-RET02", "RCDH-RET03"]);
    expect(sinDespacho.caseId).toBe("RCDH-RET00");
  });

  it("parseCaseFilters acepta solo valores válidos", () => {
    expect(parseCaseFilters({ ret: "IN_TRANSIT" }).returnStatus).toBe("IN_TRANSIT");
    expect(parseCaseFilters({ ret: "XXX" }).returnStatus).toBeUndefined();
    expect(parseCaseFilters({}).returnStatus).toBeUndefined();
  });
});
