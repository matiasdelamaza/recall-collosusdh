import type { CaseShipment } from "@/db/schema";
import { sendPortalLinkAction, setOutboundShipmentAction } from "@/lib/admin/expense-actions";
import { ADMIN } from "@/lib/copy/es-admin";
import { CarrierSelect } from "./CarrierSelect";
import { ConfirmSubmit } from "./ConfirmSubmit";
import { PendingButton } from "./PendingButton";
import { buttonPrimary, buttonSecondary, inputClass, labelClass } from "./ui";

const S = ADMIN.shipping;
const F = S.fields;

/** Formulario del despacho del cuadro nuevo (multipart) y reenvío del enlace personal. */
export function ShipmentForm({ caseId, outbound }: { caseId: string; outbound: CaseShipment | null }) {
  return (
    <div className="grid gap-3">
      <form action={setOutboundShipmentAction} encType="multipart/form-data" className="grid gap-3">
        <input type="hidden" name="caseId" value={caseId} />
        <div className="grid gap-3 sm:grid-cols-2">
          <CarrierSelect defaultCarrier={outbound?.carrier ?? null} defaultOther={outbound?.carrierOther ?? null} />
          <div>
            <label htmlFor="ship-tracking" className={labelClass}>
              {F.tracking}
            </label>
            <input id="ship-tracking" name="trackingNumber" defaultValue={outbound?.trackingNumber ?? ""} required maxLength={60} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <label htmlFor="ship-date" className={labelClass}>
              {F.shippedAt}
            </label>
            <input id="ship-date" name="shippedAt" type="date" defaultValue={outbound?.shippedAt ?? ""} required className={inputClass} />
          </div>
          <div>
            <label htmlFor="ship-cost" className={labelClass}>
              {F.cost}
            </label>
            <input id="ship-cost" name="costClp" type="number" min={0} max={5000000} step={1} inputMode="numeric" defaultValue={outbound?.costClp ?? ""} className={inputClass} />
            <p className="mt-1 text-xs text-ink-500">{F.costHint}</p>
          </div>
          <div>
            <label htmlFor="ship-receipt" className={labelClass}>
              {F.receipt}
            </label>
            <input id="ship-receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className={inputClass} />
            <p className="mt-1 text-xs text-ink-500">{F.receiptHint}</p>
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="notifyCustomer" defaultChecked={!outbound} className="mt-0.5 size-4 accent-ink" />
          <span>
            {F.notify}
            <span className="block text-xs text-ink-500">{outbound ? F.notifyResendWarning : F.notifyHint}</span>
          </span>
        </label>
        <div>
          <PendingButton pendingLabel={S.saving} className={buttonPrimary}>
            {S.save}
          </PendingButton>
        </div>
      </form>

      <form action={sendPortalLinkAction} className="border-t border-line pt-3">
        <input type="hidden" name="caseId" value={caseId} />
        <ConfirmSubmit message={S.sendLinkConfirm} className={buttonSecondary}>
          {S.sendLink}
        </ConfirmSubmit>
        <p className="mt-1 text-xs text-ink-500">{S.sendLinkHint}</p>
      </form>
    </div>
  );
}
