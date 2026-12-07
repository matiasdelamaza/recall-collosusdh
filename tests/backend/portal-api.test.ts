import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { fakeJpeg, postForm, postJson, rutFor, setupTestEnv } from "./helpers";

const env = setupTestEnv("portal-api");

// Sesión del panel controlada por la prueba (para la ruta de comprobantes).
const session = vi.hoisted(() => ({ ok: false }));
vi.mock("@/lib/admin/session", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAdminApi: async () =>
      session.ok
        ? { ok: true, identity: { actor: "admin" } }
        : { ok: false, response: NextResponse.json({ ok: false, error: "No autorizado." }, { status: 401 }) },
  };
});

// Fallos forzados de la vista pública (getPublicPortalView) para probar los 500 y el envío ya confirmado.
const viewFailures = vi.hoisted(() => ({ remaining: 0 }));
vi.mock("@/lib/recall/expenses", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/recall/expenses")>();
  return {
    ...real,
    getPublicPortalView: async (c: Parameters<typeof real.getPublicPortalView>[0]) => {
      if (viewFailures.remaining > 0) {
        viewFailures.remaining -= 1;
        throw new Error("vista forzada a fallar");
      }
      return real.getPublicPortalView(c);
    },
  };
});

const { POST: acceso } = await import("@/app/api/portal/acceso/route");
const { POST: devolucion } = await import("@/app/api/portal/devolucion/route");
const { POST: gastos } = await import("@/app/api/portal/gastos/route");
const { POST: eliminar } = await import("@/app/api/portal/gastos/eliminar/route");
const { POST: enviar } = await import("@/app/api/portal/gastos/enviar/route");
const { GET: comprobante } = await import("@/app/api/admin/comprobantes/[kind]/[id]/route");
const { getDb } = await import("@/db/client");
const { auditEvents, casePortalAccess, caseShipments, expenseClaims, expenseItems, recallCases } = await import("@/db/schema");
const { issuePortalAccess, resolvePortalAccess } = await import("@/lib/recall/portal-access");
const { setExpenseLimits } = await import("@/lib/recall/expenses");
const { resetRateLimits } = await import("@/lib/server/rate-limit");

const BASE = "http://localhost/api/portal";
const UNAUTHORIZED = "Enlace inválido, vencido o RUT incorrecto.";
const DAY = 24 * 60 * 60 * 1000;
const RUT_A = rutFor(15444333);
const RUT_B = rutFor(16555444);
const RUT_C = rutFor(17666555);

const enc = new TextEncoder();
const MINIMAL_PDF = enc.encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF\n",
);

let ipCounter = 0;
/** IP distinta por prueba para que los intentos fallidos no se mezclen. */
function freshIp(): Record<string, string> {
  ipCounter += 1;
  return { "x-forwarded-for": `198.51.100.${ipCounter}`, "user-agent": "vitest" };
}

function file(bytes: Uint8Array, name: string, type: string): File {
  return new File([bytes.slice().buffer as ArrayBuffer], name, { type });
}

async function seedCase(caseId: string, rut: string, extra: Partial<typeof recallCases.$inferInsert> = {}) {
  const db = await getDb();
  const [row] = await db
    .insert(recallCases)
    .values({
      caseId,
      customerName: "camila Rojas Fuentes",
      rut,
      email: `${caseId.toLowerCase()}@example.test`,
      phone: "+56 9 8765 4321",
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
      ...extra,
    })
    .returning();
  return row!;
}

function tokenOf(url: string): string {
  return url.slice(url.indexOf("#") + 1);
}

function expenseForm(token: string, rut: string, overrides: Record<string, string> = {}, receipt?: File | null): FormData {
  const fd = new FormData();
  const fields: Record<string, string> = {
    token,
    rut,
    category: "FRAME_LABOR",
    amountClp: "45.000",
    description: "Mano de obra de cambio de cuadro",
    providerName: "Taller Bici Sur",
    documentDate: "2026-11-20",
    receiptInCustomerName: "on",
    website: "",
    ...overrides,
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = receipt === undefined ? file(fakeJpeg(), "boleta.jpg", "image/jpeg") : receipt;
  if (r) fd.set("receipt", r);
  return fd;
}

function returnForm(token: string, rut: string, overrides: Record<string, string> = {}, receipt?: File | null): FormData {
  const fd = new FormData();
  const fields: Record<string, string> = {
    token,
    rut,
    carrier: "STARKEN",
    carrierOther: "",
    trackingNumber: "STK-998877",
    shippedAt: "2026-12-01",
    costClp: "8.990",
    website: "",
    ...overrides,
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = receipt === undefined ? file(fakeJpeg(), "envio.jpg", "image/jpeg") : receipt;
  if (r) fd.set("receipt", r);
  return fd;
}

function adminGet(kind: string, id: string) {
  const req = new NextRequest(new Request(`http://localhost/api/admin/comprobantes/${kind}/${id}`));
  return comprobante(req, { params: Promise.resolve({ kind, id }) });
}

let caseA: Awaited<ReturnType<typeof seedCase>>;
let caseB: Awaited<ReturnType<typeof seedCase>>;
let caseC: Awaited<ReturnType<typeof seedCase>>;
let tokenA = "";
let tokenB = "";
let tokenC = "";

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  caseA = await seedCase("RCDH-PORTA", RUT_A);
  caseB = await seedCase("RCDH-PORTB", RUT_B);
  caseC = await seedCase("RCDH-PORTC", RUT_C);
  tokenA = tokenOf((await issuePortalAccess(caseA.id, "admin")).url);
  // Enlace de B emitido hace 91 días: ya vencido (vigencia 90 días).
  tokenB = tokenOf((await issuePortalAccess(caseB.id, "admin", new Date(Date.now() - 91 * DAY))).url);
  tokenC = tokenOf((await issuePortalAccess(caseC.id, "admin")).url);
  // El caso C ya tiene despachado el cuadro nuevo (requisito para registrar la devolución).
  const db = await getDb();
  await db.insert(caseShipments).values({
    caseId: caseC.id,
    direction: "OUTBOUND",
    carrier: "CHILEXPRESS",
    trackingNumber: "CX-112233",
    shippedAt: "2026-11-25",
    registeredBy: "admin",
  });
  await setExpenseLimits({ FRAME_LABOR: 120000, SHIPPING: 30000, FRAME_PROTECTOR: null, OTHER: 20000 }, "admin");
});
beforeEach(async () => {
  session.ok = false;
  viewFailures.remaining = 0;
  await resetRateLimits();
});
afterAll(() => {
  vi.restoreAllMocks();
});

describe("enlace personal del portal", () => {
  it("emite una URL /mi-caso con el token en el fragmento y guarda solo su sha256", async () => {
    const fixed = new Date("2026-12-01T12:00:00Z");
    const c = await seedCase("RCDH-PORTD", rutFor(18777666));
    const { url, expiresAt } = await issuePortalAccess(c.id, "admin", fixed);
    expect(url).toMatch(/^http:\/\/localhost:3000\/mi-caso#[A-Za-z0-9_-]{43}$/);
    expect(expiresAt.toISOString()).toBe("2027-03-01T12:00:00.000Z");
    const db = await getDb();
    const row = (await db.select().from(casePortalAccess).where(eq(casePortalAccess.caseId, c.id)))[0]!;
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toContain(tokenOf(url));
    expect(row.sentAt.toISOString()).toBe(fixed.toISOString());

    // Con `now` fijo: vigente justo antes de vencer, rechazado al vencer.
    expect(await resolvePortalAccess(tokenOf(url), rutFor(18777666), new Date(expiresAt.getTime() - 1000))).not.toBeNull();
    expect(await resolvePortalAccess(tokenOf(url), rutFor(18777666), expiresAt)).toBeNull();
    // RUT con otro formato (puntos, dv en minúscula) es el mismo RUT.
    const formatted = rutFor(18777666).replace(/^(\d{2})(\d{3})(\d{3})/, "$1.$2.$3").toLowerCase();
    expect(await resolvePortalAccess(tokenOf(url), formatted, fixed)).not.toBeNull();
  });
});

describe("POST /api/portal/acceso", () => {
  it("token inválido, RUT distinto y enlace vencido → 401 con el mismo mensaje", async () => {
    const ip = freshIp();
    const bad = await acceso(postJson(`${BASE}/acceso`, { token: "x".repeat(43), rut: RUT_A }, ip));
    const malformed = await acceso(postJson(`${BASE}/acceso`, { token: "corto", rut: RUT_A }, ip));
    const wrongRut = await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_B }, ip));
    const expired = await acceso(postJson(`${BASE}/acceso`, { token: tokenB, rut: RUT_B }, ip));
    for (const res of [bad, malformed, wrongRut, expired]) {
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: UNAUTHORIZED });
    }

    // Auditoría del fallo sin token ni RUT en claro.
    const db = await getDb();
    const failed = await db.select().from(auditEvents).where(eq(auditEvents.type, "PORTAL_ACCESS_FAILED"));
    expect(failed.length).toBeGreaterThanOrEqual(4);
    const dump = JSON.stringify(failed);
    expect(dump).not.toContain(tokenA);
    expect(dump).not.toContain(RUT_A);
    expect(dump).not.toContain(RUT_B);
    expect(failed.every((e) => e.caseId === null)).toBe(true);
  });

  it("acceso correcto → 200 con la vista pública, sin correo ni teléfono", async () => {
    const res = await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, freshIp()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const view = await res.json();
    expect(view).toMatchObject({ caseId: "RCDH-PORTA", serialNumber: "S-RCDH-PORTA", customerFirstName: "Camila" });
    expect(view.allowedCategories).toEqual(expect.arrayContaining(["FRAME_LABOR", "SHIPPING", "OTHER"]));
    expect(view.allowedCategories).not.toContain("FRAME_PROTECTOR");
    const dump = JSON.stringify(view);
    expect(dump).not.toContain(caseA.email);
    expect(dump).not.toContain("8765");
    expect(dump).not.toContain(RUT_A);

    const db = await getDb();
    const access = (await db.select().from(casePortalAccess).where(eq(casePortalAccess.caseId, caseA.id)))[0]!;
    expect(access.lastUsedAt).not.toBeNull();
  });

  it("5 RUT incorrectos con el mismo enlace → ese enlace queda bloqueado (429) incluso desde otra IP", async () => {
    const rut = rutFor(13222111);
    const c = await seedCase("RCDH-PORTF", rut);
    const token = tokenOf((await issuePortalAccess(c.id, "admin")).url);
    for (let i = 0; i < 5; i++) {
      // Cada intento desde una IP distinta: el freno es por enlace, no por IP.
      const res = await acceso(postJson(`${BASE}/acceso`, { token, rut: RUT_B }, freshIp()));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: UNAUTHORIZED });
    }
    const blocked = await acceso(postJson(`${BASE}/acceso`, { token, rut }, freshIp()));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    // Otros enlaces no se ven afectados.
    expect((await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, freshIp()))).status).toBe(200);
  });

  it("10 fallos de otros enlaces desde una IP compartida no bloquean a un cliente válido en esa IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) {
      const otherToken = `${String(i).padStart(2, "0")}${"Z".repeat(41)}`;
      expect((await acceso(postJson(`${BASE}/acceso`, { token: otherToken, rut: RUT_A }, ip))).status).toBe(401);
    }
    expect((await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, ip))).status).toBe(200);
  });

  it("50 fallos desde la misma IP → 429 para esa IP (tope alto por IP compartida)", async () => {
    const ip = freshIp();
    for (let i = 0; i < 50; i++) {
      const otherToken = `${String(i).padStart(2, "0")}${"Y".repeat(41)}`;
      expect((await acceso(postJson(`${BASE}/acceso`, { token: otherToken, rut: RUT_A }, ip))).status).toBe(401);
    }
    const blocked = await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, ip));
    expect(blocked.status).toBe(429);
    expect((await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, freshIp()))).status).toBe(200);
  });

  it("un 500 registra la pila del error sin el token ni el RUT", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    viewFailures.remaining = 1;
    const res = await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, freshIp()));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/No pudimos procesar/);
    const logged = spy.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
    spy.mockRestore();
    expect(logged).toContain("vista forzada a fallar");
    expect(logged).toMatch(/\n\s+at /);
    expect(logged).not.toContain(tokenA);
    expect(logged).not.toContain(RUT_A);
  });

  it("los accesos correctos no consumen el cupo de intentos", async () => {
    const ip = freshIp();
    for (let i = 0; i < 12; i++) {
      expect((await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, ip))).status).toBe(200);
    }
  });

  it("emitir el enlace de nuevo invalida el anterior", async () => {
    const c = await seedCase("RCDH-PORTE", rutFor(19888777));
    const first = tokenOf((await issuePortalAccess(c.id, "admin")).url);
    const second = tokenOf((await issuePortalAccess(c.id, "admin")).url);
    expect(first).not.toBe(second);
    const ip = freshIp();
    expect((await acceso(postJson(`${BASE}/acceso`, { token: first, rut: rutFor(19888777) }, ip))).status).toBe(401);
    expect((await acceso(postJson(`${BASE}/acceso`, { token: second, rut: rutFor(19888777) }, ip))).status).toBe(200);
  });

  it("cuerpo JSON de más de 4 KB → 413; JSON inválido → 400; GET → 405", async () => {
    const big = await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A, relleno: "x".repeat(5000) }, freshIp()));
    expect(big.status).toBe(413);
    const invalid = await acceso(postJson(`${BASE}/acceso`, "{no es json", freshIp()));
    expect(invalid.status).toBe(400);
    const { GET } = await import("@/app/api/portal/acceso/route");
    const res = GET();
    expect(res.status).toBe(405);
    expect((await res.json()).error).toBe("Método no permitido.");
  });
});

describe("POST /api/portal/gastos", () => {
  it("honeypot rellenado → 400", async () => {
    const res = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_A, { website: "https://spam.example" }), freshIp()));
    expect(res.status).toBe(400);
  });

  it("content-length mayor a 4,5 MB → 413", async () => {
    const res = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_A), { ...freshIp(), "content-length": "4700000" }));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/4 MB/);
  });

  it("sin token válido → 401 genérico", async () => {
    const res = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_B), freshIp()));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe(UNAUTHORIZED);
  });

  it("datos inválidos → 422 con fieldErrors (incluido el comprobante)", async () => {
    const res = await gastos(
      postForm(
        `${BASE}/gastos`,
        expenseForm(tokenA, RUT_A, { amountClp: "", receiptInCustomerName: "" }, file(enc.encode("texto ".repeat(40)), "boleta.pdf", "application/pdf")),
        freshIp(),
      ),
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.fieldErrors).toHaveProperty("amountClp");
    expect(body.fieldErrors).toHaveProperty("receiptInCustomerName");
    expect(body.fieldErrors.receipt).toMatch(/Formato no permitido/);
  });

  it("categoría sin tope (protector no habilitado) → 422", async () => {
    const res = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_A, { category: "FRAME_PROTECTOR" }), freshIp()));
    expect(res.status).toBe(422);
    expect((await res.json()).fieldErrors).toHaveProperty("category");
  });

  it("gasto válido → 201 con la vista y el comprobante guardado", async () => {
    const res = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_A), freshIp()));
    expect(res.status).toBe(201);
    const view = await res.json();
    expect(view.claim.status).toBe("DRAFT");
    expect(view.claim.items).toHaveLength(1);
    expect(view.claim.items[0]).toMatchObject({ category: "FRAME_LABOR", amountClp: 45000, fromReturn: false });

    const db = await getDb();
    const claim = (await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, caseA.id)))[0]!;
    const items = await db.select().from(expenseItems).where(eq(expenseItems.claimId, claim.id));
    expect(items).toHaveLength(1);
    expect(items[0]!.receiptInCustomerName).toBe(true);
    expect(items[0]!.receiptStorageKey).toMatch(new RegExp(`^cases/${caseA.id}/receipt-[0-9a-f-]{36}\\.jpg$`));
    expect(fs.existsSync(`${env.uploadsDir}/${items[0]!.receiptStorageKey}`)).toBe(true);
  });

  it("gasto con PDF → 201; el panel lo entrega siempre como descarga", async () => {
    const res = await gastos(
      postForm(
        `${BASE}/gastos`,
        expenseForm(tokenA, RUT_A, { category: "OTHER", amountClp: "12000", description: "Repuesto de abrazadera" }, file(MINIMAL_PDF, "factura.pdf", "application/pdf")),
        freshIp(),
      ),
    );
    expect(res.status).toBe(201);
    const view = await res.json();
    const pdfItem = view.claim.items.find((i: { category: string }) => i.category === "OTHER");
    expect(pdfItem).toBeTruthy();

    // Sin sesión → 401.
    expect((await adminGet("gasto", pdfItem.id)).status).toBe(401);

    session.ok = true;
    const admin = await adminGet("gasto", pdfItem.id);
    expect(admin.status).toBe(200);
    expect(admin.headers.get("content-type")).toBe("application/pdf");
    expect(admin.headers.get("content-disposition")).toBe('attachment; filename="factura.pdf"');
    expect(admin.headers.get("cache-control")).toBe("private, no-store");
    expect(admin.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await admin.arrayBuffer())).toEqual(MINIMAL_PDF);

    const db = await getDb();
    const viewed = await db.select().from(auditEvents).where(and(eq(auditEvents.type, "RECEIPT_VIEWED"), eq(auditEvents.caseId, caseA.id)));
    expect(viewed.length).toBe(1);

    // Comprobante inexistente → 404.
    expect((await adminGet("gasto", "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await adminGet("otro", pdfItem.id)).status).toBe(404);
  });

  it("eliminar un gasto → 200 con la vista sin ese ítem", async () => {
    const before = await (await acceso(postJson(`${BASE}/acceso`, { token: tokenA, rut: RUT_A }, freshIp()))).json();
    const target = before.claim.items.find((i: { category: string }) => i.category === "OTHER");
    const res = await eliminar(postJson(`${BASE}/gastos/eliminar`, { token: tokenA, rut: RUT_A, itemId: target.id }, freshIp()));
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view.claim.items.map((i: { id: string }) => i.id)).not.toContain(target.id);

    const missing = await eliminar(postJson(`${BASE}/gastos/eliminar`, { token: tokenA, rut: RUT_A, itemId: target.id }, freshIp()));
    expect(missing.status).toBe(404);
  });
});

describe("POST /api/portal/devolucion", () => {
  it("devolución con comprobante → 201, crea el envío RETURN y guarda el archivo", async () => {
    const res = await devolucion(postForm(`${BASE}/devolucion`, returnForm(tokenC, RUT_C), freshIp()));
    expect(res.status).toBe(201);
    const view = await res.json();
    expect(view.return).toMatchObject({ carrier: "STARKEN", trackingNumber: "STK-998877", shippedAt: "2026-12-01", receivedAt: null });

    const db = await getDb();
    const rows = await db.select().from(caseShipments).where(and(eq(caseShipments.caseId, caseC.id), eq(caseShipments.direction, "RETURN")));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.registeredBy).toBe("customer");
    expect(rows[0]!.costClp).toBe(8990);
    expect(rows[0]!.receiptStorageKey).toMatch(new RegExp(`^cases/${caseC.id}/shipment-return-[0-9a-f-]{36}\\.jpg$`));
    expect(fs.existsSync(`${env.uploadsDir}/${rows[0]!.receiptStorageKey}`)).toBe(true);

    // El comprobante de imagen se muestra en línea, con CSP sandbox.
    session.ok = true;
    const admin = await adminGet("despacho", rows[0]!.id);
    expect(admin.status).toBe(200);
    expect(admin.headers.get("content-type")).toBe("image/jpeg");
    expect(admin.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(admin.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("sin comprobante o con fecha futura → 422", async () => {
    const res = await devolucion(postForm(`${BASE}/devolucion`, returnForm(tokenC, RUT_C, { shippedAt: "2099-01-01" }, null), freshIp()));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.fieldErrors).toHaveProperty("receipt");
    expect(body.fieldErrors).toHaveProperty("shippedAt");
  });

  it("devolución ya recibida → 409", async () => {
    const db = await getDb();
    await db
      .update(caseShipments)
      .set({ receivedAt: new Date(), receivedBy: "admin" })
      .where(and(eq(caseShipments.caseId, caseC.id), eq(caseShipments.direction, "RETURN")));
    const res = await devolucion(postForm(`${BASE}/devolucion`, returnForm(tokenC, RUT_C), freshIp()));
    expect(res.status).toBe(409);
  });

  it("content-length mayor a 4,5 MB → 413", async () => {
    const res = await devolucion(postForm(`${BASE}/devolucion`, returnForm(tokenC, RUT_C), { ...freshIp(), "content-length": "4700000" }));
    expect(res.status).toBe(413);
  });
});

describe("POST /api/portal/gastos/enviar", () => {
  const payout = {
    payeeName: "Camila Rojas Fuentes",
    payeeRut: RUT_A,
    bankName: "Banco de Prueba",
    bankAccountType: "Cuenta corriente",
    bankAccountNumber: "001234567",
    comment: "Gracias",
  };

  it("sin aceptar las condiciones → 422", async () => {
    const res = await enviar(postJson(`${BASE}/gastos/enviar`, { token: tokenA, rut: RUT_A, ...payout, acceptTerms: false }, freshIp()));
    expect(res.status).toBe(422);
    expect((await res.json()).fieldErrors).toHaveProperty("acceptTerms");
  });

  it("envío correcto → 200 SUBMITTED con la cuenta enmascarada; luego agregar un gasto → 409", async () => {
    const res = await enviar(postJson(`${BASE}/gastos/enviar`, { token: tokenA, rut: RUT_A, ...payout, acceptTerms: true }, freshIp()));
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view.claim.status).toBe("SUBMITTED");
    expect(view.claim.payout.bankAccountNumberMasked).toMatch(/1234567$|4567$/);
    expect(JSON.stringify(view)).not.toContain("001234567");

    const after = await gastos(postForm(`${BASE}/gastos`, expenseForm(tokenA, RUT_A), freshIp()));
    expect(after.status).toBe(409);
    expect((await after.json()).error).toMatch(/ya fue enviada/);
  });

  async function caseWithItem(caseId: string, n: number) {
    const rut = rutFor(n);
    const c = await seedCase(caseId, rut);
    const token = tokenOf((await issuePortalAccess(c.id, "admin")).url);
    expect((await gastos(postForm(`${BASE}/gastos`, expenseForm(token, rut), freshIp()))).status).toBe(201);
    return { c, token, rut };
  }

  it("si la vista falla una vez tras enviar, se reintenta y responde 200 con la vista", async () => {
    const { c, token, rut } = await caseWithItem("RCDH-PORTG", 14111222);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    viewFailures.remaining = 1;
    const res = await enviar(postJson(`${BASE}/gastos/enviar`, { token, rut, ...payout, payeeRut: rut, acceptTerms: true }, freshIp()));
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect((await res.json()).claim.status).toBe("SUBMITTED");
    const db = await getDb();
    expect((await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, c.id)))[0]!.status).toBe("SUBMITTED");
  });

  it("si la vista falla dos veces tras enviar, responde 200 { submitted: true } (nunca un error)", async () => {
    const { c, token, rut } = await caseWithItem("RCDH-PORTH", 14333444);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    viewFailures.remaining = 2;
    const res = await enviar(postJson(`${BASE}/gastos/enviar`, { token, rut, ...payout, payeeRut: rut, acceptTerms: true }, freshIp()));
    const logged = spy.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ submitted: true });
    expect(logged).toContain("vista forzada a fallar");
    expect(logged).not.toContain(token);
    const db = await getDb();
    expect((await db.select().from(expenseClaims).where(eq(expenseClaims.caseId, c.id)))[0]!.status).toBe("SUBMITTED");
    // El portal recarga con /api/portal/acceso y ve la rendición enviada.
    const reload = await acceso(postJson(`${BASE}/acceso`, { token, rut }, freshIp()));
    expect((await reload.json()).claim.status).toBe("SUBMITTED");
  });
});
