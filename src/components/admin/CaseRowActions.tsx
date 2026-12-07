import type { RecallCase } from "@/db/schema";
import { closeCaseFromListAction, receiveReturnFromListAction } from "@/lib/admin/actions";
import { ADMIN } from "@/lib/copy/es-admin";
import type { CaseListExtra } from "@/lib/recall/cases";
import { ConfirmSubmit } from "./ConfirmSubmit";
import { buttonPrimary, buttonSecondary } from "./ui";

const A = ADMIN.cases.rowActions;
const compact = "min-h-8 px-2 text-xs";

/** Acciones rápidas de una fila del listado: recibir devolución y cerrar, o solo cerrar. */
export function CaseRowActions({ c, extra, back }: { c: RecallCase; extra?: CaseListExtra; back: string }) {
  const returnInTransit = Boolean(extra?.return && !extra.return.receivedAt);
  const isClosed = c.caseStatus === "CLOSED";
  const claimPending = extra?.claim?.status === "SUBMITTED";
  const warning = claimPending ? `\n\n${A.claimPendingWarning}` : "";
  if (!returnInTransit && isClosed) return <span className="text-ink-500">—</span>;
  return (
    <div className="flex flex-col items-start gap-1.5">
      {returnInTransit ? (
        <form action={receiveReturnFromListAction}>
          <input type="hidden" name="caseId" value={c.caseId} />
          <input type="hidden" name="back" value={back} />
          <ConfirmSubmit message={`${A.receiveConfirm(c.caseId)}${warning}`} className={`${buttonPrimary} ${compact}`}>
            {A.receiveAndClose}
          </ConfirmSubmit>
        </form>
      ) : null}
      {!isClosed ? (
        <form action={closeCaseFromListAction}>
          <input type="hidden" name="caseId" value={c.caseId} />
          <input type="hidden" name="back" value={back} />
          <ConfirmSubmit message={`${A.closeConfirm(c.caseId)}${warning}`} className={`${buttonSecondary} ${compact}`}>
            {A.close}
          </ConfirmSubmit>
        </form>
      ) : null}
    </div>
  );
}
