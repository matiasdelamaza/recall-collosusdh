import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { expenseClaims, expenseItems, recallCases } from "@/db/schema";
import { requireAdminApi } from "@/lib/admin/session";
import { REPORT_CATEGORY_LABELS, REPORT_CLAIM_STATUS_LABELS, REPORT_ITEM_STATUS_LABELS } from "@/lib/recall/polygon-report";
import { logAudit } from "@/lib/server/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEP = ";";

const RENDICIONES_HEADERS = [
  "N° caso",
  "Número de serie",
  "Cliente",
  "Estado rendición",
  "Categoría",
  "Proveedor",
  "Fecha documento",
  "Monto rendido (CLP)",
  "Monto aprobado (CLP)",
  "Estado ítem",
  "Nota de revisión",
  "Pagado",
  "Fecha pago",
  "Referencia de pago",
  "Titular distinto al cliente",
];

/**
 * Escapa un valor para CSV; neutraliza fórmulas (=, +, -, @) para hojas de cálculo
 * anteponiendo un espacio (mismo criterio que casos.csv).
 */
function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = ` ${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Una fila por ítem de gasto de todas las rendiciones. Sin número de cuenta ni datos bancarios. */
export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const rows = await db
    .select({ item: expenseItems, claim: expenseClaims, caseId: recallCases.caseId, serial: recallCases.serialNumber, customer: recallCases.customerName })
    .from(expenseItems)
    .innerJoin(expenseClaims, eq(expenseItems.claimId, expenseClaims.id))
    .innerJoin(recallCases, eq(expenseClaims.caseId, recallCases.id))
    .orderBy(asc(recallCases.createdAt), asc(expenseItems.createdAt), asc(expenseItems.id));

  const lines: string[] = [RENDICIONES_HEADERS.map(cell).join(SEP)];
  for (const { item, claim, caseId, serial, customer } of rows) {
    const paid = claim.status === "PAID" && item.status === "APPROVED";
    const approved = item.status === "APPROVED" ? (item.approvedAmountClp ?? item.amountClp) : item.status === "REJECTED" ? 0 : null;
    lines.push(
      [
        caseId,
        serial,
        customer,
        REPORT_CLAIM_STATUS_LABELS[claim.status],
        REPORT_CATEGORY_LABELS[item.category],
        item.providerName,
        item.documentDate,
        item.amountClp,
        approved,
        REPORT_ITEM_STATUS_LABELS[item.status],
        item.reviewNote,
        paid ? "Sí" : "No",
        claim.status === "PAID" ? claim.paidAt : null,
        claim.status === "PAID" ? claim.paymentReference : null,
        claim.payeeDiffers ? "Sí" : "No",
      ]
        .map(cell)
        .join(SEP),
    );
  }

  await logAudit({ type: "EXPORT_CSV", actor: auth.identity.actor, payload: { export: "rendiciones", rows: rows.length } });

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const csv = "﻿" + lines.join("\r\n") + "\r\n";
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="rendiciones-recall-collosus-dh-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
