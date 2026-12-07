import { describe, expect, it } from "vitest";
import { setupTestEnv } from "./helpers";

setupTestEnv("import-csv-proto");

const { parseSerialsCsv } = await import("@/lib/recall/import");

describe("parseSerialsCsv con cabecera __proto__", () => {
  it("parsea sin lanzar cuando una cabecera es __proto__", () => {
    const r = parseSerialsCsv("serial_number,__proto__\nIMP-0001,polluted\nIMP-0002,polluted\n");
    expect(r.errors).toEqual([]);
    expect(r.rowCount).toBe(2);
    expect(r.rows.map((x) => x.serialNumber)).toEqual(["IMP-0001", "IMP-0002"]);
  });

  it("parsea sin lanzar con constructor y __proto__ como columnas extra", () => {
    const r = parseSerialsCsv("serial_number;constructor;__proto__\nIMP-0003;a;b\nIMP-0004;c;d\n");
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.serialNumber)).toEqual(["IMP-0003", "IMP-0004"]);
  });

  it("no contamina Object.prototype ni cambia el prototipo de los registros", () => {
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    parseSerialsCsv("serial_number,__proto__,polluted\nIMP-0005,x,y\n");
    parseSerialsCsv("__proto__\nIMP-0006\n");
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).serial_number).toBeUndefined();
  });
});
