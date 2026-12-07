"use client";

import { useEffect, useRef, useState } from "react";
import type { ExpenseCategory } from "@/db/schema";
import { EXPENSE_CATEGORY_LABELS } from "@/lib/copy/es";
import { PORTAL } from "@/lib/copy/es-portal";
import { formatClp } from "@/lib/format-clp";
import { EXPENSE_AMOUNT_MAX_CLP } from "@/lib/recall/expenses-shared";
import type { PublicPortalView } from "@/lib/recall/expenses";
import { CarrierFields, ReceiptInput, callPortal, prepareReceipt, todayIso, type PortalAuth } from "./ReturnShipmentForm";
import { Button, Field, FieldError, SELECT_ARROW_STYLE, inputClass, selectClass } from "./ui";

export function ExpenseItemForm({
  auth,
  view,
  onUpdated,
}: {
  auth: PortalAuth;
  view: PublicPortalView;
  onUpdated: (view: PublicPortalView) => void;
}) {
  const [category, setCategory] = useState("");
  const [carrier, setCarrier] = useState("");
  const [carrierOther, setCarrierOther] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  useEffect(() => {
    if (formError) errorRef.current?.focus();
  }, [formError]);
  const [formKey, setFormKey] = useState(0);
  const today = todayIso();
  const T = PORTAL.itemForm;

  const selected = category ? (category as ExpenseCategory) : null;
  const info = selected ? view.claim.totals.byCategory[selected] : undefined;
  const limit = selected ? view.limits[selected] : null;
  const claimed = info?.claimed ?? 0;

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
    const errs: Record<string, string> = {};
    if (!category) errs.category = T.errors.category;
    const amount = String(fd.get("amountClp") ?? "").trim();
    if (!/^\d{1,9}$/.test(amount) || Number(amount) <= 0) errs.amountClp = T.errors.amount;
    else if (Number(amount) > EXPENSE_AMOUNT_MAX_CLP) errs.amountClp = T.errors.amountMax;
    { const v = String(fd.get("providerName") ?? "").trim(); if (v.length < 2 || v.length > 120) errs.providerName = T.errors.provider; }
    const date = String(fd.get("documentDate") ?? "");
    if (!date) errs.documentDate = T.errors.documentDate;
    else if (date > today) errs.documentDate = T.errors.documentDateFuture;
    { const v = String(fd.get("description") ?? "").trim(); if (v.length < 3 || v.length > 300) errs.description = T.errors.description; }
    if (category === "SHIPPING") {
      if (!carrier) errs.carrier = T.errors.carrier;
      if (carrier === "OTHER" && carrierOther.trim().length < 2) errs.carrierOther = T.errors.carrierOther;
    }
    if (fd.get("receiptInCustomerName") !== "on") errs.receiptInCustomerName = T.errors.ownName;
    const raw = fd.get("receipt");
    const receipt = raw instanceof File && raw.size > 0 ? raw : null;
    if (!receipt) errs.receipt = T.errors.receipt;
    else {
      const prepared = await prepareReceipt(receipt);
      if ("error" in prepared) errs.receipt = prepared.error;
      else fd.set("receipt", prepared.file, prepared.file.name);
    }
    setErrors(errs);
    setSuccess("");
    if (Object.keys(errs).length > 0) {
      setFormError(PORTAL.api.fixFields);
      return;
    }
    setFormError("");
    fd.set("token", auth.token);
    fd.set("rut", auth.rut);
    fd.set("category", category);
    if (category === "SHIPPING") {
      fd.set("carrier", carrier);
      if (carrier === "OTHER") fd.set("carrierOther", carrierOther.trim());
      else fd.delete("carrierOther");
    } else {
      fd.delete("carrier");
      fd.delete("carrierOther");
    }
    const res = await callPortal("/api/portal/gastos", fd);
    if (res.ok) {
      setSuccess(T.success);
      setCategory("");
      setCarrier("");
      setCarrierOther("");
      setFormKey((k) => k + 1); // limpia el formulario, incluido el archivo
      onUpdated(res.view);
      return;
    }
    setErrors(res.fieldErrors);
    setFormError(res.error);
  }

  const err = (k: string) => errors[k];
  const aria = (k: string) => ({ "aria-invalid": err(k) ? (true as const) : undefined, "aria-describedby": err(k) ? `exp-${k}-error` : undefined });

  return (
    <form key={formKey} onSubmit={onSubmit} noValidate className="mt-5 rounded-sm border border-line bg-paper p-5">
      <h4 className="mb-4 text-[17px] font-bold text-ink">{T.title}</h4>
      <div aria-live="polite">
        {formError ? (
          <div ref={errorRef} tabIndex={-1} role="alert" className="mb-5 outline-none rounded-sm border border-alert bg-alert-50 px-4 py-3 text-sm font-medium text-alert-700">
            {formError}
          </div>
        ) : null}
        {success ? <p className="mb-5 rounded-sm border border-ok bg-ok-50 px-4 py-3 text-sm font-medium text-ok-700">{success}</p> : null}
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <input name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <Field id="exp-category" label={T.category} required requiredLabel={PORTAL.required} error={err("category")}>
        <select
          id="exp-category"
          value={category}
          onChange={(e) => setCategory(e.currentTarget.value)}
          className={selectClass}
          style={SELECT_ARROW_STYLE}
          {...aria("category")}
        >
          <option value="">{T.categoryPlaceholder}</option>
          {view.allowedCategories.map((c) => (
            <option key={c} value={c}>
              {EXPENSE_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        {selected ? (
          <p className="mt-1.5 text-sm text-ink-500" aria-live="polite">
            {limit === null
              ? T.noLimit
              : `${T.limitFor(formatClp(limit))} ${T.remaining(formatClp(Math.max(0, limit - claimed)))}`}
          </p>
        ) : null}
      </Field>
      {category === "SHIPPING" ? (
        <CarrierFields
          idPrefix="exp"
          value={carrier}
          other={carrierOther}
          onChange={(c, o) => {
            setCarrier(c);
            setCarrierOther(o);
          }}
          errors={errors}
        />
      ) : null}
      <Field id="exp-amountClp" label={T.amount} hint={T.amountHint} required requiredLabel={PORTAL.required} error={err("amountClp")}>
        <input id="exp-amountClp" name="amountClp" type="text" inputMode="numeric" autoComplete="off" className={inputClass} {...aria("amountClp")} />
      </Field>
      <Field id="exp-providerName" label={T.provider} required requiredLabel={PORTAL.required} error={err("providerName")}>
        <input id="exp-providerName" name="providerName" type="text" maxLength={120} autoComplete="off" className={inputClass} {...aria("providerName")} />
      </Field>
      <Field id="exp-documentDate" label={T.documentDate} required requiredLabel={PORTAL.required} error={err("documentDate")}>
        <input id="exp-documentDate" name="documentDate" type="date" max={today} className={inputClass} {...aria("documentDate")} />
      </Field>
      <Field id="exp-description" label={T.description} hint={T.descriptionHint} required requiredLabel={PORTAL.required} error={err("description")}>
        <input id="exp-description" name="description" type="text" maxLength={300} autoComplete="off" className={inputClass} {...aria("description")} />
      </Field>
      <div className="mb-5">
        <label htmlFor="exp-receipt" className="mb-1.5 block text-sm font-semibold text-ink">
          {T.receipt}
          <span className="ml-1.5 text-xs font-medium uppercase tracking-wide text-ink-500">{PORTAL.required}</span>
        </label>
        <p className="mb-1.5 text-sm text-ink-500">{T.receiptHint}</p>
        <ReceiptInput id="exp-receipt" name="receipt" invalid={!!err("receipt")} describedBy={err("receipt") ? "exp-receipt-error" : undefined} />
        <FieldError id="exp-receipt-error" message={err("receipt")} />
      </div>
      <div className="mb-5">
        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-relaxed text-ink">
          <input
            type="checkbox"
            name="receiptInCustomerName"
            className="mt-1 size-5 shrink-0 accent-[var(--color-ink)]"
            {...aria("receiptInCustomerName")}
          />
          <span>{T.ownName}</span>
        </label>
        <FieldError id="exp-receiptInCustomerName-error" message={err("receiptInCustomerName")} />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? T.submitting : T.submit}
      </Button>
    </form>
  );
}
