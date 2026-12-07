import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { caseShipments, expenseClaims, expenseItems } from "@/db/schema";
import { requireAdminApi } from "@/lib/admin/session";
import { logAudit } from "@/lib/server/audit";
import { detectReceiptType } from "@/lib/server/uploads";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Imágenes que se pueden mostrar en el navegador (con CSP sandbox). El PDF siempre se descarga. */
const INLINE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);

type ReceiptKind = "gasto" | "despacho";

interface ReceiptRef {
  caseId: string;
  storageKey: string;
  originalName: string;
  mimeType: string;
}

function notFound(): NextResponse {
  return NextResponse.json({ ok: false, error: "Comprobante no encontrado." }, { status: 404, headers: NO_STORE });
}

async function findReceipt(kind: ReceiptKind, id: string): Promise<ReceiptRef | null> {
  const db = await getDb();
  if (kind === "gasto") {
    const rows = await db
      .select({
        caseId: expenseClaims.caseId,
        storageKey: expenseItems.receiptStorageKey,
        originalName: expenseItems.receiptOriginalName,
        mimeType: expenseItems.receiptMimeType,
      })
      .from(expenseItems)
      .innerJoin(expenseClaims, eq(expenseClaims.id, expenseItems.claimId))
      .where(eq(expenseItems.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
  const rows = await db
    .select({
      caseId: caseShipments.caseId,
      storageKey: caseShipments.receiptStorageKey,
      originalName: caseShipments.receiptOriginalName,
      mimeType: caseShipments.receiptMimeType,
    })
    .from(caseShipments)
    .where(eq(caseShipments.id, id))
    .limit(1);
  const row = rows[0];
  if (!row?.storageKey) return null;
  return { caseId: row.caseId, storageKey: row.storageKey, originalName: row.originalName ?? "comprobante", mimeType: row.mimeType ?? "" };
}

/** Nombre de descarga seguro (ASCII, sin comillas ni rutas) con la extensión del tipo real. */
function downloadName(originalName: string, contentType: string): string {
  const base = originalName.replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "").slice(0, 100) || "comprobante";
  if (contentType === "application/pdf" && !base.toLowerCase().endsWith(".pdf")) return `${base}.pdf`;
  return base;
}

/** Comprobante de un gasto o de un despacho, solo para el panel interno. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { kind, id } = await ctx.params;
  if ((kind !== "gasto" && kind !== "despacho") || !UUID_PATTERN.test(id)) return notFound();

  const receipt = await findReceipt(kind, id);
  if (!receipt) return notFound();

  const stored = await getStorage().get(receipt.storageKey);
  if (!stored) return NextResponse.json({ ok: false, error: "Comprobante no disponible." }, { status: 404, headers: NO_STORE });

  await logAudit({ type: "RECEIPT_VIEWED", actor: auth.identity.actor, caseId: receipt.caseId, payload: { kind, id } });

  // El tipo se decide por el contenido real, no solo por lo guardado: si no concuerdan, se descarga como binario.
  const body = new Uint8Array(stored.data);
  const detected = detectReceiptType(body);
  const declared = receipt.mimeType === "image/heif" ? "image/heic" : receipt.mimeType;
  const contentType = detected && detected === declared ? detected : "application/octet-stream";
  const inline = INLINE_IMAGE_TYPES.has(contentType);
  const name = downloadName(receipt.originalName, contentType);

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

function methodNotAllowed() {
  return NextResponse.json({ ok: false, error: "Método no permitido." }, { status: 405, headers: { ...NO_STORE, Allow: "GET" } });
}
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
