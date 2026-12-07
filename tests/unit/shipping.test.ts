import { describe, expect, it } from "vitest";
import { TRACKING_MAX_LENGTH, normalizeTracking, parseCarrierInput } from "@/lib/recall/shipping";

describe("parseCarrierInput", () => {
  it("OTHER sin nombre del transportista falla con mensaje en español", () => {
    expect(parseCarrierInput({ carrier: "OTHER", carrierOther: "" })).toEqual({ ok: false, error: "Indica el nombre del transportista." });
    expect(parseCarrierInput({ carrier: "OTHER", carrierOther: "   x  " })).toMatchObject({ ok: false });
    expect(parseCarrierInput({ carrier: "OTHER" })).toMatchObject({ ok: false });
  });

  it("OTHER con nombre pasa y guarda el texto sin espacios sobrantes", () => {
    expect(parseCarrierInput({ carrier: "OTHER", carrierOther: "  Transportes   Sur " })).toEqual({
      ok: true,
      carrier: "OTHER",
      carrierOther: "Transportes Sur",
    });
  });

  it("OTHER con un nombre de más de 60 caracteres falla", () => {
    const r = parseCarrierInput({ carrier: "OTHER", carrierOther: "x".repeat(61) });
    expect(r.ok).toBe(false);
  });

  it("con otro transportista ignora el texto libre (se guarda null)", () => {
    expect(parseCarrierInput({ carrier: "STARKEN", carrierOther: "Lo que sea" })).toEqual({ ok: true, carrier: "STARKEN", carrierOther: null });
    expect(parseCarrierInput({ carrier: "correos_chile" })).toEqual({ ok: true, carrier: "CORREOS_CHILE", carrierOther: null });
  });

  it("rechaza un transportista desconocido o vacío", () => {
    expect(parseCarrierInput({ carrier: "DHL" })).toEqual({ ok: false, error: "Selecciona el transportista." });
    expect(parseCarrierInput({ carrier: "" })).toMatchObject({ ok: false });
    expect(parseCarrierInput({ carrier: null })).toMatchObject({ ok: false });
  });
});

describe("normalizeTracking", () => {
  it("quita espacios de los extremos y colapsa los internos", () => {
    expect(normalizeTracking("  AB 123\t\t456  ")).toBe("AB 123 456");
  });

  it("recorta a 60 caracteres", () => {
    expect(TRACKING_MAX_LENGTH).toBe(60);
    expect(normalizeTracking("9".repeat(80))).toHaveLength(60);
  });
});
