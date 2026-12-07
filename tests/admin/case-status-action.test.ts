import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { setupTestEnv } from "../backend/helpers";

setupTestEnv("case-status");

const { getDb } = await import("@/db/client");
const { auditEvents, recallCases } = await import("@/db/schema");
const { changeCaseStatus } = await import("@/lib/recall/case-status");

async function caso(caseId: string, overrides: Partial<typeof recallCases.$inferInsert> = {}) {
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: "Prueba Estado",
      rut: "11111111-1",
      email: `${caseId.toLowerCase()}@example.test`,
      phone: "+56 9 0000 0000",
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
      caseStatus: "REGISTERED",
      ...overrides,
    })
    .returning();
  return row!;
}

async function auditOf(id: string, type: string) {
  const db = await getDb();
  return (await db.select().from(auditEvents).where(eq(auditEvents.caseId, id))).filter((e) => e.type === type);
}

describe("changeCaseStatus", () => {
  beforeAll(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("al cerrar fija closedAt y deja auditoría con el estado anterior y el nuevo", async () => {
    const c = await caso("RCDH-EST01");
    const r = await changeCaseStatus(c, "CLOSED", { actor: "admin", notify: false });
    expect(r.changed).toBe(true);
    expect(r.notified).toBe(false);
    expect(r.row.caseStatus).toBe("CLOSED");
    expect(r.row.closedAt).toBeInstanceOf(Date);
    const events = await auditOf(c.id, "STATUS_CHANGED");
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toEqual({ from: "REGISTERED", to: "CLOSED" });
    expect(events[0]!.actor).toBe("admin");
  });

  it("al reabrir a un estado activo limpia closedAt", async () => {
    const c = await caso("RCDH-EST02", { caseStatus: "CLOSED", closedAt: new Date() });
    const r = await changeCaseStatus(c, "VALIDATED", { actor: "admin", notify: false });
    expect(r.changed).toBe(true);
    expect(r.row.closedAt).toBeNull();
    const db = await getDb();
    const [row] = await db.select().from(recallCases).where(eq(recallCases.id, c.id));
    expect(row!.caseStatus).toBe("VALIDATED");
    expect(row!.closedAt).toBeNull();
  });

  it("con el mismo estado no cambia nada ni audita", async () => {
    const c = await caso("RCDH-EST03");
    const r = await changeCaseStatus(c, "REGISTERED", { actor: "admin", notify: true });
    expect(r).toMatchObject({ changed: false, notified: false });
    expect(await auditOf(c.id, "STATUS_CHANGED")).toHaveLength(0);
  });

  it("en REPLACED con notify avisa al cliente y fija closedAt", async () => {
    const c = await caso("RCDH-EST04", { caseStatus: "SERVICE_SCHEDULED" });
    const r = await changeCaseStatus(c, "REPLACED", { actor: "admin", notify: true });
    expect(r.notified).toBe(true);
    expect(r.row.closedAt).toBeInstanceOf(Date);
    const sent = (await auditOf(c.id, "EMAIL_SENT")).filter((e) => (e.payload as { kind?: string }).kind === "CUSTOMER_FOLLOW_UP");
    expect(sent.length).toBeGreaterThan(0);
  });

  it("sin notify no envía aviso", async () => {
    const c = await caso("RCDH-EST05", { caseStatus: "SERVICE_SCHEDULED" });
    const r = await changeCaseStatus(c, "REPLACED", { actor: "admin", notify: false });
    expect(r.notified).toBe(false);
    expect(await auditOf(c.id, "EMAIL_SENT")).toHaveLength(0);
  });
});
