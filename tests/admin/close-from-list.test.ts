import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { setupTestEnv } from "../backend/helpers";

setupTestEnv("close-list");

class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(url);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new RedirectSignal(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/admin/session", () => ({ requireAdmin: async () => ({ actor: "admin" }) }));
vi.spyOn(console, "log").mockImplementation(() => {});

const { getDb } = await import("@/db/client");
const { recallCases } = await import("@/db/schema");
const { changeCaseStatus, safeBackUrl } = await import("@/lib/recall/case-status");

describe("safeBackUrl", () => {
  it("acepta rutas internas del panel con sus filtros", () => {
    expect(safeBackUrl("/admin")).toBe("/admin");
    expect(safeBackUrl("/admin?status=OPEN&page=2")).toBe("/admin?status=OPEN&page=2");
    expect(safeBackUrl("/admin/rendiciones")).toBe("/admin/rendiciones");
  });

  it("rechaza URLs externas, relativas al protocolo o vacías", () => {
    expect(safeBackUrl("")).toBe("/admin");
    expect(safeBackUrl("//evil.example/admin")).toBe("/admin");
    expect(safeBackUrl("https://evil.example/admin")).toBe("/admin");
    expect(safeBackUrl("/otra-ruta")).toBe("/admin");
    expect(safeBackUrl("admin")).toBe("/admin");
  });
});

describe("cerrar desde el listado", () => {
  it("cierra el caso sin avisar al cliente y registra la fecha de cierre", async () => {
    const db = await getDb();
    const [row] = await db
      .insert(recallCases)
      .values({
        caseId: "RCDH-CLO01",
        customerName: "Prueba Cierre",
        rut: "11111111-1",
        email: "clo01@example.test",
        phone: "+56 9 0000 0000",
        region: "Metropolitana de Santiago",
        city: "Santiago",
        serialNumber: "S-CLO01",
        serialRaw: "S-CLO01",
        model: "COLLOSUS_DH9",
        size: "M",
        damageReported: "NO",
        accidentReported: false,
        acknowledgedStopRiding: true,
        serialVerificationStatus: "AFFECTED",
        requestType: "REPLACEMENT",
        caseStatus: "FRAME_RECEIVED",
      })
      .returning();
    const r = await changeCaseStatus(row!, "CLOSED", { actor: "admin", notify: false });
    expect(r).toMatchObject({ changed: true, notified: false });
    const [after] = await db.select().from(recallCases).where(eq(recallCases.id, row!.id));
    expect(after!.caseStatus).toBe("CLOSED");
    expect(after!.closedAt).toBeInstanceOf(Date);
  });
});

describe("receiveReturnFromListAction", () => {
  it("sin devolución registrada vuelve a la URL de origen con msg=invalid", async () => {
    const db = await getDb();
    await db.insert(recallCases).values({
      caseId: "RCDH-REC01",
      customerName: "Prueba Recepción",
      rut: "11111111-1",
      email: "rec01@example.test",
      phone: "+56 9 0000 0000",
      region: "Metropolitana de Santiago",
      city: "Santiago",
      serialNumber: "S-REC01",
      serialRaw: "S-REC01",
      model: "COLLOSUS_DH9",
      size: "M",
      damageReported: "NO",
      accidentReported: false,
      acknowledgedStopRiding: true,
      serialVerificationStatus: "AFFECTED",
      requestType: "REPLACEMENT",
      caseStatus: "REGISTERED",
    });
    const { receiveReturnFromListAction } = await import("@/lib/admin/actions");
    const fd = new FormData();
    fd.set("caseId", "RCDH-REC01");
    fd.set("back", "/admin?status=OPEN");
    await expect(receiveReturnFromListAction(fd)).rejects.toMatchObject({ url: "/admin?status=OPEN&msg=invalid" });
  });
});
