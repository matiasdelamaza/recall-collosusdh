import Link from "next/link";
import { CasesFilters, filtersToQuery } from "@/components/admin/CasesFilters";
import { CasesTable } from "@/components/admin/CasesTable";
import { Flash, PageHeader, buttonSecondary } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/session";
import { ADMIN } from "@/lib/copy/es-admin";
import { getListExtras, listCases, parseCaseFilters, STATUS_ALL, STATUS_OPEN } from "@/lib/recall/cases";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

const MESSAGES: Record<string, { kind: "ok" | "error"; text: string }> = {
  caseClosed: { kind: "ok", text: ADMIN.cases.messages.caseClosed },
  returnReceived: { kind: "ok", text: ADMIN.cases.messages.returnReceived },
  returnReceivedNotNotified: { kind: "error", text: ADMIN.cases.messages.returnReceivedNotNotified },
  invalid: { kind: "error", text: ADMIN.cases.messages.invalid },
};

export default async function AdminCasesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const sp = await searchParams;
  const filters = parseCaseFilters(sp);
  const result = await listCases(filters);
  const extras = await getListExtras(result.rows.map((r) => r.id));
  // URL actual del listado (con sus filtros): las acciones por fila vuelven aquí.
  const back = `/admin${filtersToQuery(filters)}`;
  const msgKey = Array.isArray(sp.msg) ? sp.msg[0] : sp.msg;
  const msg = msgKey ? MESSAGES[msgKey] : undefined;

  return (
    <>
      <PageHeader title={ADMIN.cases.title}>
        <span className="text-sm text-ink-500">{ADMIN.cases.total(result.total)}</span>
        <a href={`/api/admin/exportar/casos.csv${filtersToQuery(filters, { page: undefined })}`} className={buttonSecondary}>
          {ADMIN.cases.exportCsv}
        </a>
        <a href={`/api/admin/exportar/casos.xlsx${filtersToQuery(filters, { page: undefined })}`} className={buttonSecondary}>
          {ADMIN.cases.exportXlsx}
        </a>
        <a href="/api/admin/exportar/polygon.xlsx" className={buttonSecondary}>
          {ADMIN.cases.downloads.polygon}
        </a>
        <a href="/api/admin/exportar/rendiciones.csv" className={buttonSecondary}>
          {ADMIN.cases.downloads.claimsCsv}
        </a>
      </PageHeader>

      {msg ? <Flash kind={msg.kind}>{msg.text}</Flash> : null}

      <CasesFilters filters={filters} />
      {filters.status === STATUS_OPEN ? (
        <p className="mb-3 text-sm text-ink-500">
          {ADMIN.cases.closedHidden}{" "}
          <Link href={`/admin${filtersToQuery(filters, { status: STATUS_ALL, page: undefined })}`} className="font-semibold text-ink underline underline-offset-2">
            {ADMIN.cases.showClosed}
          </Link>
        </p>
      ) : null}
      <CasesTable rows={result.rows} extras={extras} back={back} />

      {result.totalPages > 1 ? (
        <nav aria-label="Paginación" className="mt-4 flex items-center justify-between text-sm">
          {result.page > 1 ? (
            <Link href={`/admin${filtersToQuery(filters, { page: result.page - 1 })}`} className={buttonSecondary}>
              {ADMIN.cases.prev}
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink-500">{ADMIN.cases.page(result.page, result.totalPages)}</span>
          {result.page < result.totalPages ? (
            <Link href={`/admin${filtersToQuery(filters, { page: result.page + 1 })}`} className={buttonSecondary}>
              {ADMIN.cases.next}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
