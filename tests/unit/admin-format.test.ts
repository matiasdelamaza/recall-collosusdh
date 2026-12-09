import { describe, expect, it } from "vitest";
import { fmtDate, fmtDateTime } from "@/components/admin/format";

describe("fmtDate con fecha solo-día (columnas Postgres date)", () => {
  it("muestra el 7 de diciembre de 2026 (verano, UTC-3)", () => {
    expect(fmtDate("2026-12-07")).toBe("07-12-2026");
  });
  it("muestra el 15 de julio de 2026 (invierno, UTC-4)", () => {
    expect(fmtDate("2026-07-15")).toBe("15-07-2026");
  });
  it("1 de enero no retrocede al año anterior", () => {
    expect(fmtDate("2027-01-01")).toBe("01-01-2027");
  });
  it("fin de mes (28 de febrero)", () => {
    expect(fmtDate("2026-02-28")).toBe("28-02-2026");
  });
});

describe("fmtDate con timestamps (comportamiento actual correcto)", () => {
  it("Date 2026-12-07T02:00:00Z es el 6 en Santiago", () => {
    expect(fmtDate(new Date("2026-12-07T02:00:00Z"))).toBe("06-12-2026");
  });
  it("string ISO con hora se interpreta como instante", () => {
    expect(fmtDate("2026-12-07T02:00:00Z")).toBe("06-12-2026");
  });
  it("null, undefined y vacío dan —", () => {
    expect(fmtDate(null)).toBe("—");
    expect(fmtDate(undefined)).toBe("—");
    expect(fmtDate("")).toBe("—");
  });
  it("texto no fecha da —", () => {
    expect(fmtDate("no-es-fecha")).toBe("—");
  });
});

describe("fmtDateTime", () => {
  it("formatea un Date timestamp en hora de Santiago", () => {
    const d = new Date("2026-12-07T02:00:00Z");
    const expected = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" }).format(d);
    expect(fmtDateTime(d)).toBe(expected);
  });
  it("null da —", () => {
    expect(fmtDateTime(null)).toBe("—");
  });
});
