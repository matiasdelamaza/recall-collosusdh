"use client";

import { useEffect, useRef, useState } from "react";
import { RETURN_ADDRESS, EXPENSE_CATEGORY_LABELS, EXPENSE_CLAIM_STATUS_LABELS, EXPENSE_ITEM_STATUS_LABELS, SHIPPING_CARRIER_LABELS } from "@/lib/copy/es";
import { PORTAL } from "@/lib/copy/es-portal";
import { formatClp } from "@/lib/format-clp";
import type { PublicPortalView } from "@/lib/recall/expenses";
import { formatRut, isValidRut } from "@/lib/rut";
import { ExpenseItemForm } from "./ExpenseItemForm";
import { ExpenseLimitsTable } from "./ExpenseLimitsTable";
import { PayoutForm } from "./PayoutForm";
import { callPortal, ReturnShipmentForm, type PortalAuth } from "./ReturnShipmentForm";
import { Badge, Button, Field, inputClass } from "./ui";

type Shipment = NonNullable<PublicPortalView["outbound"]>;

function formatDate(value: string | Date): string {
  const raw = typeof value === "string" ? value : value.toISOString();
  // Las fechas sin hora (YYYY-MM-DD) se muestran tal cual, sin desfase de zona horaria.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" }).format(d);
}

function carrierText(s: Pick<Shipment, "carrier" | "carrierOther">): string {
  return s.carrier === "OTHER" ? (s.carrierOther ?? SHIPPING_CARRIER_LABELS.OTHER) : SHIPPING_CARRIER_LABELS[s.carrier];
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
      <dt className="text-sm font-semibold text-ink-500 sm:w-44 sm:shrink-0">{label}</dt>
      <dd className="text-[15px] text-ink">{value}</dd>
    </div>
  );
}

function Card({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mb-8 rounded-sm border border-line bg-paper-100 p-5 sm:p-6">
      <h2 id={id} tabIndex={-1} className="headline mb-4 outline-none text-[24px] text-ink sm:text-[28px]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Gate({ onSubmit, error, busy }: { onSubmit: (rut: string) => void; error: string; busy: boolean }) {
  const [rut, setRut] = useState("");
  const [localError, setLocalError] = useState("");
  const shown = localError || error;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!rut.trim()) return setLocalError(PORTAL.gate.rutRequired);
        if (!isValidRut(rut)) return setLocalError(PORTAL.gate.rutInvalid);
        setLocalError("");
        onSubmit(rut);
      }}
      className="rounded-sm border border-line bg-paper p-5 sm:p-6"
    >
      <h2 className="headline mb-2 text-[24px] text-ink">{PORTAL.gate.title}</h2>
      <p className="mb-5 text-[15px] text-ink-700">{PORTAL.gate.intro}</p>
      <Field id="portal-rut" label={PORTAL.gate.rutLabel} required requiredLabel={PORTAL.required} error={shown || undefined}>
        <input
          id="portal-rut"
          type="text"
          autoComplete="off"
          inputMode="text"
          placeholder={PORTAL.gate.rutPlaceholder}
          value={rut}
          onChange={(e) => setRut(e.currentTarget.value)}
          onBlur={() => setRut((v) => (isValidRut(v) ? formatRut(v) : v))}
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? "portal-rut-error" : undefined}
          className={inputClass}
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? PORTAL.gate.submitting : PORTAL.gate.submit}
      </Button>
    </form>
  );
}

function SummarySection({ view }: { view: PublicPortalView }) {
  const S = PORTAL.summary;
  return (
    <Card id="resumen-titulo" title={S.title}>
      <dl className="space-y-2.5">
        <Row label={S.caseNumber} value={String(view.caseId)} />
        <Row label={S.serial} value={view.serialNumber} />
        <Row label={S.name} value={view.customerFirstName} />
      </dl>
      <h3 className="mb-2 mt-6 text-[17px] font-bold text-ink">{S.outboundTitle}</h3>
      {view.outbound ? (
        <dl className="space-y-2.5">
          <Row label={S.carrier} value={carrierText(view.outbound)} />
          <Row label={S.tracking} value={view.outbound.trackingNumber} />
          <Row label={S.date} value={formatDate(view.outbound.shippedAt)} />
        </dl>
      ) : (
        <p className="text-[15px] text-ink-700">{S.noOutbound}</p>
      )}
    </Card>
  );
}

function ReturnSection({ view, auth, onUpdated }: { view: PublicPortalView; auth: PortalAuth; onUpdated: (v: PublicPortalView) => void }) {
  const R = PORTAL.ret;
  const ret = view.return;
  const received = Boolean(ret?.receivedAt);
  const status = received ? R.statusReceived : ret ? R.statusInTransit : R.statusPending;
  return (
    <Card id="devolucion-titulo" title={R.title}>
      <p className="mb-4 text-[15px] leading-relaxed text-ink-700">{R.intro}</p>
      <div className="mb-4 rounded-sm border border-line bg-paper px-4 py-3">
        <p className="text-sm font-bold text-ink">{R.addressTitle}</p>
        <p className="text-[15px] text-ink-700">{RETURN_ADDRESS}</p>
      </div>
      <p className="mb-4 flex items-center gap-2 text-[15px] text-ink" aria-live="polite">
        <span className="font-semibold">{R.statusLabel}:</span>
        <Badge tone={received ? "ok" : ret ? "caution" : "neutral"}>{status}</Badge>
      </p>
      {ret ? (
        <dl className="space-y-2.5">
          <Row label={R.carrier} value={carrierText(ret)} />
          <Row label={R.tracking} value={ret.trackingNumber} />
          <Row label={R.shippedOn} value={formatDate(ret.shippedAt)} />
        </dl>
      ) : null}
      {received && ret?.receivedAt ? (
        <p className="mt-4 text-[15px] text-ink-700">
          {R.receivedOn(formatDate(ret.receivedAt))} {R.receivedBody}
        </p>
      ) : (
        <ReturnShipmentForm auth={auth} onUpdated={onUpdated} />
      )}
    </Card>
  );
}

function ExpensesSection({ view, auth, onUpdated }: { view: PublicPortalView; auth: PortalAuth; onUpdated: (v: PublicPortalView) => void }) {
  const E = PORTAL.expenses;
  const { claim } = view;
  const draft = claim.status === "DRAFT";
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState("");

  async function remove(itemId: string) {
    if (!window.confirm(E.removeConfirm)) return;
    setRemoving(itemId);
    setRemoveError("");
    const res = await callPortal("/api/portal/gastos/eliminar", { token: auth.token, rut: auth.rut, itemId });
    setRemoving(null);
    if (res.ok) onUpdated(res.view);
    else setRemoveError(res.error);
  }

  return (
    <Card id="gastos-titulo" title={E.title}>
      <p className="mb-4 text-[15px] leading-relaxed text-ink-700">{E.intro}</p>
      <p className="mb-2 flex items-center gap-2 text-[15px] text-ink" aria-live="polite">
        <span className="font-semibold">{E.statusLabel}:</span>
        <Badge tone={claim.status === "PAID" ? "ok" : claim.status === "REJECTED" ? "alert" : "neutral"}>{EXPENSE_CLAIM_STATUS_LABELS[claim.status]}</Badge>
      </p>
      {claim.paidAt ? <p className="mb-2 text-[15px] text-ink-700">{E.paidOn(formatDate(claim.paidAt))}</p> : null}
      {claim.reviewNote ? (
        <p className="mb-2 rounded-sm border border-line bg-paper px-4 py-3 text-[15px] text-ink-700">
          <span className="font-semibold text-ink">{E.reviewNote}: </span>
          {claim.reviewNote}
        </p>
      ) : null}
      {!draft ? <p className="mb-2 text-[15px] text-ink-700">{E.lockedNote}</p> : null}

      <ExpenseLimitsTable limits={view.limits} />

      <h3 className="mb-3 mt-7 text-[17px] font-bold text-ink">{E.listTitle}</h3>
      <div aria-live="polite">{removeError ? <p role="alert" className="mb-3 text-sm font-medium text-alert">{removeError}</p> : null}</div>
      {claim.items.length === 0 ? (
        <p className="text-[15px] text-ink-700">{E.empty}</p>
      ) : (
        <ul className="space-y-3">
          {claim.items.map((it) => (
            <li key={it.id} className="rounded-sm border border-line bg-paper p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[15px] font-bold text-ink">{EXPENSE_CATEGORY_LABELS[it.category]}</p>
                <Badge tone={it.status === "APPROVED" ? "ok" : it.status === "REJECTED" ? "alert" : "neutral"}>
                  {claim.status === "DRAFT" ? E.pendingReview : EXPENSE_ITEM_STATUS_LABELS[it.status]}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-ink-700">
                {it.providerName} · {formatDate(it.documentDate)}
              </p>
              <p className="mt-1 text-sm text-ink-700">{it.description}</p>
              <p className="mt-2 text-sm text-ink">
                <span className="font-semibold">{E.claimedAmount}:</span> {formatClp(it.amountClp)}
                {it.approvedAmountClp !== null ? (
                  <>
                    {" · "}
                    <span className="font-semibold">{E.approvedAmount}:</span> {formatClp(it.approvedAmountClp)}
                  </>
                ) : null}
              </p>
              {it.reviewNote ? <p className="mt-1 text-sm text-ink-500">{it.reviewNote}</p> : null}
              {it.fromReturn ? <p className="mt-1 text-xs text-ink-500">{E.fromReturn}</p> : null}
              {draft && !it.fromReturn ? (
                <div className="mt-3">
                  <Button
                    variant="secondary"
                    className="min-h-11 text-sm"
                    disabled={removing === it.id}
                    aria-label={E.removeAria(`${EXPENSE_CATEGORY_LABELS[it.category]} ${formatClp(it.amountClp)}`)}
                    onClick={() => void remove(it.id)}
                  >
                    {removing === it.id ? E.removing : E.remove}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-3 mt-7 text-[17px] font-bold text-ink">{E.totalsTitle}</h3>
      <dl className="space-y-2.5">
        <Row label={E.totalClaimed} value={formatClp(claim.totals.claimed)} />
        {!draft ? <Row label={E.totalApproved} value={formatClp(claim.totals.approved)} /> : null}
        <Row
          label={E.totalEstimate}
          value={formatClp(Object.values(claim.totals.byCategory).reduce((sum, c) => sum + c.reimbursableEstimate, 0))}
        />
      </dl>
      <p className="mt-2 text-sm text-ink-500">{E.estimateNote}</p>

      {draft ? (
        <>
          {view.allowedCategories.length > 0 ? <ExpenseItemForm auth={auth} view={view} onUpdated={onUpdated} /> : <p className="mt-5 text-[15px] text-ink-700">{E.noCategories}</p>}
          <PayoutForm auth={auth} hasItems={claim.items.length > 0} onUpdated={onUpdated} />
        </>
      ) : null}
    </Card>
  );
}

export function CasePortal() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [auth, setAuth] = useState<PortalAuth | null>(null);
  const [view, setView] = useState<PublicPortalView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // El token viaja en el fragmento (#): el navegador nunca lo envía al servidor en la URL.
  useEffect(() => {
    const raw = window.location.hash.replace(/^#/, "").trim();
    setToken((prev) => raw || prev || null);
    // El token solo queda en memoria: se quita de la barra de direcciones y del historial.
    if (raw) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const loggedIn = auth !== null;
  const summaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loggedIn) summaryRef.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [loggedIn]);

  async function access(rut: string) {
    if (!token) return;
    setBusy(true);
    setError("");
    const res = await callPortal("/api/portal/acceso", { token, rut });
    setBusy(false);
    if (res.ok) {
      setAuth({ token, rut });
      setView(res.view);
    } else {
      setError(res.error || PORTAL.gate.genericError);
    }
  }

  if (token === undefined) return <p className="text-[15px] text-ink-500">{PORTAL.loading}</p>;

  if (token === null) {
    return (
      <div role="status" className="rounded-sm border border-line bg-paper-100 p-5">
        <p className="text-[16px] font-semibold text-ink">{PORTAL.noToken}</p>
        <p className="mt-2 text-[15px] text-ink-700">{PORTAL.noTokenHelp}</p>
      </div>
    );
  }

  if (!auth || !view) return <Gate onSubmit={(r) => void access(r)} error={error} busy={busy} />;

  return (
    <div>
      <div ref={summaryRef}>
        <SummarySection view={view} />
      </div>
      <ReturnSection view={view} auth={auth} onUpdated={setView} />
      <ExpensesSection view={view} auth={auth} onUpdated={setView} />
    </div>
  );
}
