import { describe, expect, it } from "vitest";
import { RECEIPT_MAX_BYTES } from "@/lib/limits";
import {
  UploadValidationError,
  buildReceiptStorageKey,
  buildShipmentReceiptStorageKey,
  detectReceiptType,
  validateReceiptUpload,
} from "@/lib/server/uploads";

const enc = new TextEncoder();

/** PDF real mínimo (una página vacía). */
const MINIMAL_PDF = enc.encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \n" +
    "trailer<</Size 4/Root 1 0 R>>\nstartxref\n0\n%%EOF\n",
);

function jpeg(size = 256): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return b;
}

function png(size = 256): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  return b;
}

function file(bytes: Uint8Array, name: string, type = "application/octet-stream"): File {
  return new File([bytes.slice().buffer as ArrayBuffer], name, { type });
}

async function rejection(p: Promise<unknown>): Promise<UploadValidationError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof UploadValidationError) return err;
    throw err;
  }
  throw new Error("se esperaba un rechazo");
}

describe("detectReceiptType", () => {
  it("reconoce PDF por la cabecera %PDF-", () => {
    expect(detectReceiptType(MINIMAL_PDF)).toBe("application/pdf");
  });

  it("acepta la cabecera PDF dentro del primer kilobyte, no después", () => {
    const early = new Uint8Array(600);
    early.set(enc.encode("%PDF-1.7"), 500);
    expect(detectReceiptType(early)).toBe("application/pdf");
    const late = new Uint8Array(2000);
    late.set(enc.encode("%PDF-1.7"), 1500);
    expect(detectReceiptType(late)).toBeNull();
  });

  it("reconoce imágenes JPEG y PNG", () => {
    expect(detectReceiptType(jpeg())).toBe("image/jpeg");
    expect(detectReceiptType(png())).toBe("image/png");
  });

  it("rechaza texto plano", () => {
    expect(detectReceiptType(enc.encode("hola, esto no es un comprobante"))).toBeNull();
  });
});

describe("validateReceiptUpload", () => {
  it("acepta un PDF real", async () => {
    const r = await validateReceiptUpload(file(MINIMAL_PDF, "boleta.pdf", "application/pdf"));
    expect(r).toMatchObject({ mimeType: "application/pdf", extension: ".pdf", originalName: "boleta.pdf", size: MINIMAL_PDF.byteLength });
    expect(r.data.byteLength).toBe(MINIMAL_PDF.byteLength);
  });

  it("acepta JPEG y PNG (la extensión guardada sale del tipo real)", async () => {
    expect(await validateReceiptUpload(file(jpeg(), "foto.JPEG"))).toMatchObject({ mimeType: "image/jpeg", extension: ".jpg" });
    expect(await validateReceiptUpload(file(png(), "captura.png"))).toMatchObject({ mimeType: "image/png", extension: ".png" });
  });

  it("sanea el nombre original", async () => {
    const r = await validateReceiptUpload(file(MINIMAL_PDF, "../../etc/bo<le>ta.pdf"));
    expect(r.originalName).toBe("bo_le_ta.pdf");
  });

  it("rechaza un .pdf que en realidad es texto", async () => {
    const err = await rejection(validateReceiptUpload(file(enc.encode("no soy un pdf ".repeat(20)), "boleta.pdf", "application/pdf")));
    expect(err.field).toBe("receipt");
    expect(err.message).toMatch(/Formato no permitido/);
  });

  it("rechaza un .jpg con contenido PDF", async () => {
    const err = await rejection(validateReceiptUpload(file(MINIMAL_PDF, "foto.jpg", "image/jpeg")));
    expect(err.field).toBe("receipt");
    expect(err.message).toMatch(/no corresponde a su extensión/);
  });

  it("rechaza un .pdf con contenido de imagen", async () => {
    const err = await rejection(validateReceiptUpload(file(jpeg(), "boleta.pdf")));
    expect(err.message).toMatch(/no corresponde a su extensión/);
  });

  it("rechaza extensiones fuera de la lista blanca", async () => {
    const err = await rejection(validateReceiptUpload(file(MINIMAL_PDF, "boleta.html")));
    expect(err.message).toMatch(/Formato no permitido/);
    await rejection(validateReceiptUpload(file(jpeg(), "sin-extension")));
  });

  it("rechaza un comprobante que supera el máximo", async () => {
    const big = new Uint8Array(RECEIPT_MAX_BYTES + 1);
    big.set(enc.encode("%PDF-1.4"), 0);
    const err = await rejection(validateReceiptUpload(file(big, "grande.pdf")));
    expect(err.field).toBe("receipt");
    expect(err.message).toMatch(/4 MB/);
  });

  it("rechaza un archivo vacío", async () => {
    const err = await rejection(validateReceiptUpload(file(new Uint8Array(0), "vacio.pdf")));
    expect(err.message).toMatch(/vacío/);
  });
});

describe("claves de almacenamiento de comprobantes", () => {
  const caseUuid = "11111111-2222-4333-8444-555555555555";
  it("gasto: cases/{caso}/receipt-{uuid}{ext}", () => {
    expect(buildReceiptStorageKey(caseUuid, ".pdf")).toMatch(new RegExp(`^cases/${caseUuid}/receipt-[0-9a-f-]{36}\\.pdf$`));
  });
  it("despacho: cases/{caso}/shipment-{outbound|return}-{uuid}{ext}", () => {
    expect(buildShipmentReceiptStorageKey(caseUuid, "RETURN", ".jpg")).toMatch(new RegExp(`^cases/${caseUuid}/shipment-return-[0-9a-f-]{36}\\.jpg$`));
    expect(buildShipmentReceiptStorageKey(caseUuid, "OUTBOUND", ".pdf")).toMatch(new RegExp(`^cases/${caseUuid}/shipment-outbound-[0-9a-f-]{36}\\.pdf$`));
  });
});
