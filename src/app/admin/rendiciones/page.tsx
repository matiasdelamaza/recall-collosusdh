import Link from "next/link";
import { EXPENSE_CLAIM_STATUSES, type ExpenseClaimStatus } from "@/db/schema";
import { ExpenseLimitsEditor } from "@/components/admin/ExpenseLimitsEditor";
import { Badge, Card, Flash, PageHeader, buttonPrimary, buttonSecondary, labelClass, selectClass } from "@/components/admin/ui";
import { fmtDateTime } from "@/components/admin/format";
import { requireAdmin } from "@/lib/admin/session";
import { ADMIN } from "@/lib/copy/es-admin";
import { formatClp } from "@/lib/format-clp";
import { listClaimsForAdmin } from "@/lib/recall/cases";
import { getExpenseLimits } from "@/lib/recall/expenses";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const E = ADMIN.expenses;

const MESSAGES: Record<string, { kind: "ok" | "error"; text: string }> = {
  expenseLimitsSaved: { kind: "ok", text: E.messages.expenseLimitsSaved },
  expenseInvalid: { kind: "error", text: E.messages.expenseInvalid },
};

export default async function AdminExpensesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const sp = await searchParams;
  const pick = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const statusParam = pick("status");
  const status = (EXPENSE_CLAIM_STATUSES as readonly string[]).includes(statusParam) ? (statusParam as ExpenseClaimStatus) : undefined;
  const msg = MESSAGES[pick("msg")];
  const claims = await listClaimsForAdmin(status);
  const limits = await getExpenseLimits();

  return (
    <>
      <PageHeader title={E.listTitle}>
        <span className="text-sm text-ink-500">{E.list.total(claims.length)}</span>
        <a href="/api/admin/exportar/polygon.xlsx" className={buttonSecondary}>
          {ADMIN.cases.downloads.polygon}
        </a>
        <a href="/api/admin/exportar/rendiciones.csv" className={buttonSecondary}>
          {ADMIN.cases.downloads.claimsCsv}
        </a>
      </PageHeader>

      {msg ? <Flash kind={msg.kind}>{msg.text}</Flash> : null}

      <div className="grid gap-4">
        <Card title={E.limits.title}>
          <ExpenseLimitsEditor limits={limits} />
        </Card>

        <form method="get" action="/admin/rendiciones" className="flex flex-wrap items-end gap-2 rounded-md border border-line bg-paper-100 p-3">
          <div className="min-w-48">
            <label htmlFor="status" className={labelClass}>
              {E.list.statusFilter}
            </label>
            <select id="status" name="status" defaultValue={status ?? ""} className={selectClass}>
              <option value="">{E.list.all}</option>
              {EXPENSE_CLAIM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {E.claimStatus[s]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={buttonPrimary}>
            {E.list.apply}
          </button>
        </form>

        {claims.length === 0 ? (
          <p className="rounded-md border border-line bg-paper-100 p-6 text-center text-sm text-ink-500">{E.list.empty}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="bg-paper-100 text-[11px] uppercase tracking-wider text-ink-500">
                <tr>
                  <th className="px-2 py-2 font-semibold">{E.list.case}</th>
                  <th className="px-2 py-2 font-semibold">{E.list.customer}</th>
                  <th className="px-2 py-2 font-semibold">{E.list.status}</th>
                  <th className="px-2 py-2 text-right font-semibold">{E.list.claimed}</th>
                  <th className="px-2 py-2 text-right font-semibold">{E.list.approved}</th>
                  <th className="px-2 py-2 text-right font-semibold">{E.list.paid}</th>
                  <th className="px-2 py-2 font-semibold">{ADMIN.caseDetail.fields.updatedAt}</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.claimId} className="border-t border-line align-top hover:bg-paper-100">
                    <td className="px-2 py-2">
                      <Link href={`/admin/casos/${encodeURIComponent(c.caseId)}`} className="font-mono font-bold text-ink underline underline-offset-2">
                        {c.caseId}
                      </Link>
                    </td>
                    <td className="px-2 py-2">{c.customerName}</td>
                    <td className="px-2 py-2">
                      <Badge variant={c.status === "SUBMITTED" ? "caution" : c.status === "PAID" ? "dark" : "neutral"}>{E.claimStatus[c.status]}</Badge>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatClp(c.claimedClp)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatClp(c.approvedClp)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatClp(c.paidClp)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-ink-500">{fmtDateTime(c.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
