import type { ExpenseCategory } from "@/db/schema";
import { EXPENSE_CATEGORY_LABELS } from "@/lib/copy/es";
import { PORTAL } from "@/lib/copy/es-portal";
import { formatClp } from "@/lib/format-clp";

export function ExpenseLimitsTable({ limits }: { limits: Record<ExpenseCategory, number | null> }) {
  const categories = Object.keys(limits) as ExpenseCategory[];
  return (
    <div className="mt-5">
      <h4 className="mb-3 text-[17px] font-bold text-ink">{PORTAL.limits.title}</h4>
      <div className="overflow-x-auto rounded-sm border border-line">
        <table className="w-full min-w-[20rem] border-collapse text-left text-[15px]">
          <caption className="sr-only">{PORTAL.limits.tableCaption}</caption>
          <thead className="bg-paper-100 text-xs font-bold uppercase tracking-[0.12em] text-ink-500">
            <tr>
              <th scope="col" className="px-4 py-2.5">
                {PORTAL.limits.category}
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                {PORTAL.limits.max}
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((c) => (
              <tr key={c} className="border-t border-line">
                <th scope="row" className="px-4 py-3 font-semibold text-ink">
                  {EXPENSE_CATEGORY_LABELS[c]}
                </th>
                <td className="px-4 py-3 text-right text-ink-700">
                  {limits[c] === null ? PORTAL.limits.undefinedAmount : formatClp(limits[c])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-ink-500">{PORTAL.limits.note}</p>
    </div>
  );
}
