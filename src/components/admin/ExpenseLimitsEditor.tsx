import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/db/schema";
import { saveExpenseLimitsAction } from "@/lib/admin/expense-actions";
import { EXPENSE_CATEGORY_LABELS } from "@/lib/copy/es";
import { ADMIN } from "@/lib/copy/es-admin";
import { PendingButton } from "./PendingButton";
import { buttonPrimary, inputClass, labelClass } from "./ui";

const L = ADMIN.expenses.limits;

/** Editor de topes por categoría (CLP, por caso). Vacío = "Por definir". */
export function ExpenseLimitsEditor({ limits }: { limits: Record<ExpenseCategory, number | null> }) {
  return (
    <form action={saveExpenseLimitsAction} className="grid gap-3">
      <p className="text-sm text-ink-700">{L.intro}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {EXPENSE_CATEGORIES.map((cat) => (
          <div key={cat}>
            <label htmlFor={`limit-${cat}`} className={labelClass}>
              {EXPENSE_CATEGORY_LABELS[cat]}
            </label>
            <input
              id={`limit-${cat}`}
              name={`limit-${cat}`}
              type="number"
              min={0}
              max={5000000}
              step={1}
              inputMode="numeric"
              defaultValue={limits[cat] ?? ""}
              placeholder={L.placeholder}
              aria-label={`${L.amount}: ${EXPENSE_CATEGORY_LABELS[cat]}`}
              className={inputClass}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-ink-500">{L.undefinedHint}</p>
      <div>
        <PendingButton pendingLabel={L.saving} className={buttonPrimary}>
          {L.save}
        </PendingButton>
      </div>
    </form>
  );
}
