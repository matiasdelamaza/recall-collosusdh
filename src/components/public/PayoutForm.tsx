"use client";

import { useEffect, useRef, useState } from "react";
import { BANK_ACCOUNT_TYPE_LABELS } from "@/lib/copy/es";
import { PORTAL, PORTAL_BANKS } from "@/lib/copy/es-portal";
import type { PublicPortalView } from "@/lib/recall/expenses";
import { formatRut, isValidRut, normalizeRut } from "@/lib/rut";
import { callPortal, type PortalAuth } from "./ReturnShipmentForm";
import { Button, Field, FieldError, SELECT_ARROW_STYLE, inputClass, selectClass } from "./ui";

export function PayoutForm({
  auth,
  hasItems,
  onUpdated,
}: {
  auth: PortalAuth;
  hasItems: boolean;
  onUpdated: (view: PublicPortalView) => void;
}) {
  const [payeeRut, setPayeeRut] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  useEffect(() => {
    if (formError) errorRef.current?.focus();
  }, [formError]);
  const T = PORTAL.payout;

  const differs = isValidRut(payeeRut) && normalizeRut(payeeRut) !== normalizeRut(auth.rut);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await submit(e.currentTarget);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const get = (k: string) => String(fd.get(k) ?? "").trim();
    const errs: Record<string, string> = {};
    if (get("payeeName").length < 3) errs.payeeName = T.errors.payeeName;
    if (!isValidRut(payeeRut)) errs.payeeRut = T.errors.payeeRut;
    if (get("bankName").length < 2) errs.bankName = T.errors.bankName;
    if (!get("bankAccountType")) errs.bankAccountType = T.errors.accountType;
    if (!/^\d{4,30}$/.test(get("bankAccountNumber").replace(/[\s.-]/g, ""))) errs.bankAccountNumber = T.errors.accountNumber;
    if (fd.get("acceptTerms") !== "on") errs.acceptTerms = T.errors.confirm;
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFormError(PORTAL.api.fixFields);
      return;
    }
    setFormError("");
    const res = await callPortal("/api/portal/gastos/enviar", {
      token: auth.token,
      rut: auth.rut,
      payeeName: get("payeeName"),
      payeeRut: normalizeRut(payeeRut),
      bankName: get("bankName"),
      bankAccountType: get("bankAccountType"),
      bankAccountNumber: get("bankAccountNumber").replace(/[\s.-]/g, ""),
      comment: get("comment") || undefined,
      acceptTerms: true,
    });
    if (res.ok) {
      onUpdated(res.view);
      return;
    }
    setErrors(res.fieldErrors);
    setFormError(res.error);
  }

  const err = (k: string) => errors[k];
  const aria = (k: string) => ({ "aria-invalid": err(k) ? (true as const) : undefined, "aria-describedby": err(k) ? `pay-${k}-error` : undefined });

  return (
    <form onSubmit={onSubmit} noValidate className="mt-5 rounded-sm border border-line bg-paper p-5">
      <h4 className="mb-2 text-[17px] font-bold text-ink">{T.title}</h4>
      <p className="mb-5 text-[15px] leading-relaxed text-ink-700">{T.intro}</p>
      <div aria-live="polite">
        {formError ? (
          <div ref={errorRef} tabIndex={-1} role="alert" className="mb-5 outline-none rounded-sm border border-alert bg-alert-50 px-4 py-3 text-sm font-medium text-alert-700">
            {formError}
          </div>
        ) : null}
        {!hasItems ? <p className="mb-5 text-sm font-medium text-caution">{T.needItems}</p> : null}
      </div>
      <Field id="pay-payeeName" label={T.payeeName} required requiredLabel={PORTAL.required} error={err("payeeName")}>
        <input id="pay-payeeName" name="payeeName" type="text" maxLength={120} autoComplete="off" className={inputClass} {...aria("payeeName")} />
      </Field>
      <Field id="pay-payeeRut" label={T.payeeRut} required requiredLabel={PORTAL.required} error={err("payeeRut")}>
        <input
          id="pay-payeeRut"
          name="payeeRut"
          type="text"
          autoComplete="off"
          value={payeeRut}
          onChange={(e) => setPayeeRut(e.currentTarget.value)}
          onBlur={() => setPayeeRut((v) => (isValidRut(v) ? formatRut(v) : v))}
          className={inputClass}
          {...aria("payeeRut")}
        />
      </Field>
      {differs ? (
        <p role="status" className="-mt-2 mb-5 rounded-sm border border-caution bg-caution-50 px-4 py-3 text-sm text-caution">
          {T.differs}
        </p>
      ) : null}
      <Field id="pay-bankName" label={T.bank} required requiredLabel={PORTAL.required} error={err("bankName")}>
        <input id="pay-bankName" name="bankName" type="text" list="pay-banks" maxLength={80} autoComplete="off" className={inputClass} {...aria("bankName")} />
        <datalist id="pay-banks">
          {PORTAL_BANKS.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
      </Field>
      <Field id="pay-bankAccountType" label={T.accountType} required requiredLabel={PORTAL.required} error={err("bankAccountType")}>
        <select id="pay-bankAccountType" name="bankAccountType" defaultValue="" className={selectClass} style={SELECT_ARROW_STYLE} {...aria("bankAccountType")}>
          <option value="">{T.accountTypePlaceholder}</option>
          {(Object.keys(BANK_ACCOUNT_TYPE_LABELS) as (keyof typeof BANK_ACCOUNT_TYPE_LABELS)[]).map((k) => (
            <option key={k} value={k}>
              {BANK_ACCOUNT_TYPE_LABELS[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field id="pay-bankAccountNumber" label={T.accountNumber} required requiredLabel={PORTAL.required} error={err("bankAccountNumber")}>
        <input id="pay-bankAccountNumber" name="bankAccountNumber" type="text" inputMode="numeric" autoComplete="off" className={inputClass} {...aria("bankAccountNumber")} />
      </Field>
      <Field id="pay-comment" label={T.comment} optionalLabel={PORTAL.optional}>
        <textarea id="pay-comment" name="comment" rows={3} maxLength={500} className={`${inputClass} py-3`} />
      </Field>
      <div className="mb-5">
        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-relaxed text-ink">
          <input type="checkbox" name="acceptTerms" className="mt-1 size-5 shrink-0 accent-[var(--color-ink)]" {...aria("acceptTerms")} />
          <span>{T.confirm}</span>
        </label>
        <FieldError id="pay-acceptTerms-error" message={err("acceptTerms")} />
      </div>
      <Button type="submit" disabled={busy || !hasItems}>
        {busy ? T.submitting : T.submit}
      </Button>
    </form>
  );
}
