import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/session";
import { buildPolygonReport, polygonReportToXlsx } from "@/lib/recall/polygon-report";
import { logAudit } from "@/lib/server/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Informe para Polygon (Resumen, Casos, Gastos, Despachos) como planilla Excel. Sin datos bancarios. */
export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const report = await buildPolygonReport(new Date());
  const file = polygonReportToXlsx(report);

  await logAudit({
    type: "POLYGON_REPORT_EXPORTED",
    actor: auth.identity.actor,
    payload: { filename: report.filename, rows: Object.fromEntries(report.sheets.map((s) => [s.name, Math.max(s.rows.length - 1, 0)])) },
  });

  return new NextResponse(new Uint8Array(file), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${report.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
