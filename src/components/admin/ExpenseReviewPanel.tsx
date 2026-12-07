import type { ExpenseCategory, ExpenseClaim, ExpenseItem, ExpenseItemStatus } from "@/db/schema";
import { EXPENSE_CATEGORIES } from "@/db/schema";
import {
  finalizeExpenseReviewAction,
  markExpenseClaimPaidAction,
  returnExpenseClaimAction,
  reviewExpenseItemAction,
} from "@/lib/admin/expense-actions";
import { BANK_ACCOUNT_TYPE_LABELS, EXPENSE_CATEGORY_LABELS } from "@/lib/copy/es";
import { ADMIN } from "@/lib/copy/es-admin";
import { formatClp } from "@/lib/format-clp";
import { computeClaimTotals } from "@/lib/recall/expenses";
import { ConfirmSubmit } from "./ConfirmSubmit";
import { fmtDate, fmtDateTime } from "./format";
import { AlertBox, Badge, Card, FieldRow, buttonDanger, buttonPrimary, buttonSecondary, inputClass, labelClass } from "./ui";

const E = ADMIN.expenses;

export function ExpenseReviewPanel({
  caseId,
  claim,
  items,
  limits,
}: {
  caseId: string;
  claim: ExpenseClaim | null;
  items: ExpenseItem[];
  limits: Record<ExpenseCategory, number | null>;
}) {
  if (!claim) {
    return (
      <Card title={E.title}>
        <p className="text-sm text-ink-500">{E.none}</p>
      </Card>
    );
  }
  const totals = computeClaimTotals(items, limits);
  const reviewable = claim.status === "SUBMITTED";
  const payable = claim.status === "APPROVED" || claim.status === "PARTIALLY_APPROVED";
  const submitted = claim.submittedAt !== null;

  return (
    <Card title={E.title}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge variant={claim.status === "PAID" ? "dark" : reviewable ? "caution" : "neutral"}>{E.claimStatus[claim.status]}</Badge>
        {claim.reviewedAt ? <span className="text-xs text-ink-500">{E.review.reviewedBy(claim.reviewedBy ?? "—", fmtDateTime(claim.reviewedAt))}</span> : null}
        {claim.paidAt ? (
          <span className="text-xs text-ink-500">
            {E.review.paidAt(fmtDateTime(claim.paidAt))}
            {claim.paymentReference ? ` · ${E.review.paidRef(claim.paymentReference)}` : ""}
          </span>
        ) : null}
      </div>
      {claim.reviewNote ? <p className="mb-4 whitespace-pre-wrap rounded-sm border border-line bg-paper-100 p-2 text-sm">{claim.reviewNote}</p> : null}

      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-500">{E.payment.title}</h3>
      {submitted ? (
        <div className="mb-4 grid gap-2">
          {claim.payeeDiffers ? <AlertBox>{E.payment.payeeDiffers}</AlertBox> : null}
          <dl>
            <FieldRow label={E.payment.payeeName}>{claim.payeeName ?? "—"}</FieldRow>
            <FieldRow label={E.payment.payeeRut} mono>
              {claim.payeeRut ?? "—"}
            </FieldRow>
            <FieldRow label={E.payment.bank}>{claim.bankName ?? "—"}</FieldRow>
            <FieldRow label={E.payment.accountType}>{accountTypeLabel(claim.bankAccountType)}</FieldRow>
            <FieldRow label={E.payment.accountNumber} mono>
              {claim.bankAccountNumber ?? "—"}
            </FieldRow>
            <FieldRow label={E.payment.submittedAt}>{fmtDateTime(claim.submittedAt)}</FieldRow>
            {claim.customerComment ? (
              <FieldRow label={E.payment.comment}>
                <p className="whitespace-pre-wrap">{claim.customerComment}</p>
              </FieldRow>
            ) : null}
          </dl>
        </div>
      ) : (
        <p className="mb-4 text-sm text-ink-500">{E.payment.notSubmitted}</p>
      )}

      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-500">{E.items.title}</h3>
      {reviewable ? <p className="mb-2 text-sm font-semibold text-caution">{E.items.reviewReminder}</p> : null}
      {items.length === 0 ? (
        <p className="mb-4 text-sm text-ink-500">{E.items.empty}</p>
      ) : (
        <div className="mb-4 overflow-x-auto rounded-md border border-line">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-paper-100 text-[11px] uppercase tracking-wider text-ink-500">
              <tr>
                <th className="px-2 py-2 font-semibold">{E.items.category}</th>
                <th className="px-2 py-2 font-semibold">{E.items.provider}</th>
                <th className="px-2 py-2 font-semibold">{E.items.date}</th>
                <th className="px-2 py-2 text-right font-semibold">{E.items.amount}</th>
                <th className="px-2 py-2 font-semibold">{E.items.receipt}</th>
                <th className="px-2 py-2 font-semibold">{E.items.status}</th>
                <th className="px-2 py-2 font-semibold">{E.items.review}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-t border-line align-top">
                  <td className="px-2 py-2">
                    <div className="font-semibold">{EXPENSE_CATEGORY_LABELS[it.category]}</div>
                    {it.shipmentId ? <Badge>{E.items.fromReturn}</Badge> : null}
                    <div className="mt-1 text-xs text-ink-500">{it.description}</div>
                  </td>
                  <td className="px-2 py-2">{it.providerName}</td>
                  <td className="whitespace-nowrap px-2 py-2">{fmtDate(it.documentDate)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatClp(it.amountClp)}</td>
                  <td className="px-2 py-2">
                    <a href={`/api/admin/comprobantes/gasto/${it.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                      {E.items.openReceipt}
                    </a>
                  </td>
                  <td className="px-2 py-2">
                    <ItemStatus status={it.status} />
                    {it.status === "APPROVED" && it.approvedAmountClp !== null ? <div className="mt-1 text-xs tabular-nums">{formatClp(it.approvedAmountClp)}</div> : null}
                    {it.reviewNote ? <div className="mt-1 text-xs text-ink-500">{it.reviewNote}</div> : null}
                  </td>
                  <td className="px-2 py-2">
                    {reviewable ? (
                      <form action={reviewExpenseItemAction} className="grid gap-1.5">
                        <input type="hidden" name="caseId" value={caseId} />
                        <input type="hidden" name="itemId" value={it.id} />
                        <div>
                          <label htmlFor={`amt-${it.id}`} className={labelClass}>
                            {E.items.approvedAmount}
                          </label>
                          <input
                            id={`amt-${it.id}`}
                            name="approvedAmountClp"
                            type="number"
                            min={0}
                            max={it.amountClp}
                            step={1}
                            inputMode="numeric"
                            defaultValue={it.approvedAmountClp ?? it.amountClp}
                            className={inputClass}
                          />
                          <p className="mt-0.5 text-[11px] text-ink-500">{E.items.approvedAmountHint(formatClp(it.amountClp))}</p>
                        </div>
                        <div>
                          <label htmlFor={`note-${it.id}`} className={labelClass}>
                            {E.items.note}
                          </label>
                          <input id={`note-${it.id}`} name="note" defaultValue={it.reviewNote ?? ""} maxLength={500} placeholder={E.items.notePlaceholder} className={inputClass} />
                        </div>
                        <label className="flex items-start gap-1.5 text-xs">
                          <input type="checkbox" name="receiptVerified" className="mt-0.5 size-4 accent-ink" />
                          <span>{E.receiptVerified}</span>
                        </label>
                        {limits[it.category] === null ? <p className="text-xs font-semibold text-alert-700">{E.items.undefinedLimit}</p> : null}
                        <div className="flex flex-wrap gap-1.5">
                          <button type="submit" name="decision" value="APPROVED" disabled={limits[it.category] === null} className={`${buttonPrimary} min-h-8 px-2 text-xs`}>
                            {E.items.approve}
                          </button>
                          <button type="submit" name="decision" value="REJECTED" className={`${buttonSecondary} min-h-8 px-2 text-xs`}>
                            {E.items.reject}
                          </button>
                        </div>
                      </form>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-500">{E.totals.title}</h3>
      <div className="mb-4 overflow-x-auto rounded-md border border-line">
        <table className="w-full min-w-[520px] border-collapse text-left text-sm">
          <thead className="bg-paper-100 text-[11px] uppercase tracking-wider text-ink-500">
            <tr>
              <th className="px-2 py-2 font-semibold">{E.totals.category}</th>
              <th className="px-2 py-2 text-right font-semibold">{E.totals.claimed}</th>
              <th className="px-2 py-2 text-right font-semibold">{E.totals.approved}</th>
              <th className="px-2 py-2 text-right font-semibold">{E.totals.limit}</th>
              <th className="px-2 py-2 text-right font-semibold">{E.totals.reimbursable}</th>
            </tr>
          </thead>
          <tbody>
            {EXPENSE_CATEGORIES.map((cat) => {
              const t = totals.byCategory[cat];
              const over = t.limit !== null && t.claimed > t.limit;
              return (
                <tr key={cat} className="border-t border-line">
                  <td className="px-2 py-1.5">{EXPENSE_CATEGORY_LABELS[cat]}</td>
                  <td className={`px-2 py-1.5 text-right tabular-nums ${over ? "font-bold text-alert-700" : ""}`}>{formatClp(t.claimed)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatClp(t.approved)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{t.limit === null ? E.totals.undefinedLimit : formatClp(t.limit)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatClp(t.reimbursableEstimate)}</td>
                </tr>
              );
            })}
            <tr className="border-t border-line bg-paper-100 font-bold">
              <td className="px-2 py-1.5">{E.totals.total}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{formatClp(totals.claimed)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{formatClp(totals.approved)}</td>
              <td className="px-2 py-1.5" />
              <td className="px-2 py-1.5" />
            </tr>
          </tbody>
        </table>
      </div>

      {reviewable ? (
        <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
          <form action={finalizeExpenseReviewAction} className="grid content-start gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500">{E.review.title}</h3>
            <input type="hidden" name="caseId" value={caseId} />
            <input type="hidden" name="claimId" value={claim.id} />
            <label htmlFor="finalize-note" className={labelClass}>
              {E.review.finalizeNote}
            </label>
            <textarea id="finalize-note" name="note" rows={2} maxLength={1000} className={inputClass} />
            <p className="text-xs text-ink-500">{E.review.finalizeHint}</p>
            <div>
              <ConfirmSubmit message={E.review.finalizeConfirm} className={buttonPrimary}>
                {E.review.finalize}
              </ConfirmSubmit>
            </div>
          </form>
          <form action={returnExpenseClaimAction} className="grid content-start gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500">{E.review.returnTitle}</h3>
            <input type="hidden" name="caseId" value={caseId} />
            <input type="hidden" name="claimId" value={claim.id} />
            <label htmlFor="return-note" className={labelClass}>
              {E.review.returnNote}
            </label>
            <textarea id="return-note" name="note" rows={2} maxLength={1000} required className={inputClass} />
            <div>
              <ConfirmSubmit message={E.review.returnConfirm} className={buttonDanger}>
                {E.review.returnButton}
              </ConfirmSubmit>
            </div>
          </form>
        </div>
      ) : null}

      {payable ? (
        <form action={markExpenseClaimPaidAction} className="grid gap-2 border-t border-line pt-4 sm:max-w-md">
          <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500">{E.review.paidTitle}</h3>
          <input type="hidden" name="caseId" value={caseId} />
          <input type="hidden" name="claimId" value={claim.id} />
          <label htmlFor="payment-reference" className={labelClass}>
            {E.review.paymentReference}
          </label>
          <input id="payment-reference" name="paymentReference" required maxLength={120} placeholder={E.review.paymentReferencePlaceholder} className={inputClass} />
          <div>
            <ConfirmSubmit message={E.review.markPaidConfirm} className={buttonPrimary}>
              {E.review.markPaid}
            </ConfirmSubmit>
          </div>
        </form>
      ) : null}
    </Card>
  );
}

function accountTypeLabel(value: string | null): string {
  if (!value) return "—";
  return (BANK_ACCOUNT_TYPE_LABELS as Record<string, string>)[value] ?? value;
}

function ItemStatus({ status }: { status: ExpenseItemStatus }) {
  return <Badge variant={status === "REJECTED" ? "alert" : status === "APPROVED" ? "ok" : "caution"}>{E.itemStatus[status]}</Badge>;
}
