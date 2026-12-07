"use client";

import { useEffect, useRef, useState } from "react";
import type { ShippingCarrier } from "@/db/schema";
import { PORTAL } from "@/lib/copy/es-portal";
import { SHIPPING_CARRIER_LABELS } from "@/lib/copy/es";
import { compressImage } from "@/lib/image-compress";
import { EXPENSE_AMOUNT_MAX_CLP } from "@/lib/recall/expenses-shared";
import type { PublicPortalView } from "@/lib/recall/expenses";
import { Button, Field, FieldError, SELECT_ARROW_STYLE, cx, inputClass, selectClass } from "./ui";

/** Credenciales del portal: solo viven en memoria (estado de React). */
export type PortalAuth = { token: string; rut: string };

export type ApiOutcome =
  | { ok: true; view: PublicPortalView }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

export const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;
const ALLOWED_EXT = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"];
const ACCEPT = [...ALLOWED_EXT, "application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].join(",");

/** Envía el cuerpo (multipart o JSON) y normaliza la respuesta. */
export async function callPortal(url: string, body: FormData | Record<string, unknown>): Promise<ApiOutcome> {
  try {
    const isForm = body instanceof FormData;
    const res = await fetch(url, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body),
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      cache: "no-store",
    });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok && data && typeof data === "object") {
      if ("claim" in data) return { ok: true, view: data as PublicPortalView };
      // Respuesta sin vista (p. ej. { submitted: true }): se recarga con las credenciales en memoria.
      const token = isForm ? body.get("token") : body.token;
      const rut = isForm ? body.get("rut") : body.rut;
      if (typeof token === "string" && typeof rut === "string" && !url.endsWith("/acceso")) {
        return callPortal("/api/portal/acceso", { token, rut });
      }
    }
    const obj = (data && typeof data === "object" ? data : {}) as { error?: unknown; fieldErrors?: unknown };
    const fieldErrors: Record<string, string> = {};
    if (obj.fieldErrors && typeof obj.fieldErrors === "object") {
      for (const [k, v] of Object.entries(obj.fieldErrors as Record<string, unknown>)) {
        if (typeof v === "string") fieldErrors[k] = v;
      }
    }
    return { ok: false, error: typeof obj.error === "string" ? obj.error : PORTAL.api.genericError, fieldErrors };
  } catch {
    return { ok: false, error: PORTAL.api.networkError, fieldErrors: {} };
  }
}

/** Valida extensión y tamaño de un comprobante; devuelve el mensaje de error o null. */
export function validateReceiptFile(file: File | null | undefined): string | null {
  if (!file || file.size === 0) return null;
  const name = file.name.toLowerCase();
  if (!ALLOWED_EXT.some((e) => name.endsWith(e))) return PORTAL.file.type;
  if (file.size > MAX_RECEIPT_BYTES) return PORTAL.file.size;
  return null;
}

/** Comprime la imagen (si lo es) y valida el tamaño final. Devuelve el archivo listo o un error. */
export async function prepareReceipt(file: File): Promise<{ file: File } | { error: string }> {
  const typeError = validateReceiptFile(file);
  if (typeError && typeError !== PORTAL.file.size) return { error: typeError };
  const isImage = !file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf";
  const out = isImage ? await compressImage(file) : file;
  if (out.size > MAX_RECEIPT_BYTES) return { error: PORTAL.file.size };
  return { file: out };
}

export function ReceiptInput({
  id,
  name,
  invalid,
  describedBy,
}: {
  id: string;
  name: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [fileName, setFileName] = useState("");
  return (
    <div className={cx("rounded-sm border border-line bg-paper p-3", invalid && "border-alert")}>
      <input
        id={id}
        name={name}
        type="file"
        accept={ACCEPT}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => setFileName(e.currentTarget.files?.[0]?.name ?? "")}
        className="peer sr-only"
      />
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor={id}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-sm border border-ink bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-100 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink"
        >
          {PORTAL.file.choose}
        </label>
        <span className="min-w-0 truncate text-xs text-ink-500">{fileName || PORTAL.file.none}</span>
      </div>
    </div>
  );
}

const CARRIER_KEYS = Object.keys(SHIPPING_CARRIER_LABELS) as ShippingCarrier[];

/** Select de transportista + campo "Otro". Controlado por el padre vía `value`/`other`. */
export function CarrierFields({
  idPrefix,
  value,
  other,
  onChange,
  errors,
}: {
  idPrefix: string;
  value: string;
  other: string;
  onChange: (carrier: string, other: string) => void;
  errors: Record<string, string>;
}) {
  return (
    <>
      <Field id={`${idPrefix}-carrier`} label={PORTAL.shipForm.carrier} required requiredLabel={PORTAL.required} error={errors.carrier}>
        <select
          id={`${idPrefix}-carrier`}
          name="carrier"
          value={value}
          onChange={(e) => onChange(e.currentTarget.value, other)}
          className={selectClass}
          style={SELECT_ARROW_STYLE}
          aria-invalid={errors.carrier ? true : undefined}
          aria-describedby={errors.carrier ? `${idPrefix}-carrier-error` : undefined}
        >
          <option value="">{PORTAL.shipForm.carrierPlaceholder}</option>
          {CARRIER_KEYS.map((c) => (
            <option key={c} value={c}>
              {SHIPPING_CARRIER_LABELS[c]}
            </option>
          ))}
        </select>
      </Field>
      {value === "OTHER" ? (
        <Field id={`${idPrefix}-carrierOther`} label={PORTAL.shipForm.carrierOther} required requiredLabel={PORTAL.required} error={errors.carrierOther}>
          <input
            id={`${idPrefix}-carrierOther`}
            name="carrierOther"
            type="text"
            maxLength={60}
            value={other}
            placeholder={PORTAL.shipForm.carrierOtherPlaceholder}
            onChange={(e) => onChange(value, e.currentTarget.value)}
            className={inputClass}
            aria-invalid={errors.carrierOther ? true : undefined}
            aria-describedby={errors.carrierOther ? `${idPrefix}-carrierOther-error` : undefined}
          />
        </Field>
      ) : null}
    </>
  );
}

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria del navegador, para limitar los input date. */
export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ReturnShipmentForm({ auth, onUpdated }: { auth: PortalAuth; onUpdated: (view: PublicPortalView) => void }) {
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
  const formRef = useRef<HTMLFormElement>(null);
  const today = todayIso();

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
    const E = PORTAL.shipForm.errors;
    if (!carrier) errs.carrier = E.carrier;
    if (carrier === "OTHER" && carrierOther.trim().length < 2) errs.carrierOther = E.carrierOther;
    if (!String(fd.get("trackingNumber") ?? "").trim()) errs.trackingNumber = E.tracking;
    const shippedAt = String(fd.get("shippedAt") ?? "");
    if (!shippedAt) errs.shippedAt = E.shippedAt;
    else if (shippedAt > today) errs.shippedAt = E.shippedAtFuture;
    const cost = String(fd.get("costClp") ?? "").trim();
    if (cost && (!/^\d{1,9}$/.test(cost) || Number(cost) > EXPENSE_AMOUNT_MAX_CLP)) errs.costClp = E.cost;
    const raw = fd.get("receipt");
    const receipt = raw instanceof File && raw.size > 0 ? raw : null;
    if (!receipt) errs.receipt = E.receipt;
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
    if (carrier !== "OTHER") fd.delete("carrierOther");
    if (!cost) fd.delete("costClp");
    const res = await callPortal("/api/portal/devolucion", fd);
    if (res.ok) {
      setSuccess(PORTAL.shipForm.success);
      onUpdated(res.view);
      return;
    }
    setErrors(res.fieldErrors);
    setFormError(res.error);
  }

  const err = (k: string) => errors[k];
  const aria = (k: string) => ({ "aria-invalid": err(k) ? (true as const) : undefined, "aria-describedby": err(k) ? `ret-${k}-error` : undefined });

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="mt-5 rounded-sm border border-line bg-paper p-5">
      <h4 className="mb-4 text-[17px] font-bold text-ink">{PORTAL.ret.formTitle}</h4>
      <div aria-live="polite">
        {formError ? (
          <div ref={errorRef} tabIndex={-1} role="alert" className="mb-5 outline-none rounded-sm border border-alert bg-alert-50 px-4 py-3 text-sm font-medium text-alert-700">
            {formError}
          </div>
        ) : null}
        {success ? <p className="mb-5 rounded-sm border border-ok bg-ok-50 px-4 py-3 text-sm font-medium text-ok-700">{success}</p> : null}
      </div>
      {/* Honeypot: invisible para personas. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <input name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <CarrierFields
        idPrefix="ret"
        value={carrier}
        other={carrierOther}
        onChange={(c, o) => {
          setCarrier(c);
          setCarrierOther(o);
        }}
        errors={errors}
      />
      <Field id="ret-trackingNumber" label={PORTAL.shipForm.tracking} required requiredLabel={PORTAL.required} error={err("trackingNumber")}>
        <input id="ret-trackingNumber" name="trackingNumber" type="text" maxLength={60} autoComplete="off" className={inputClass} {...aria("trackingNumber")} />
      </Field>
      <Field id="ret-shippedAt" label={PORTAL.shipForm.shippedAt} required requiredLabel={PORTAL.required} error={err("shippedAt")}>
        <input id="ret-shippedAt" name="shippedAt" type="date" max={today} className={inputClass} {...aria("shippedAt")} />
      </Field>
      <Field id="ret-costClp" label={PORTAL.shipForm.cost} hint={PORTAL.shipForm.costHint} optionalLabel={PORTAL.optional} error={err("costClp")}>
        <input id="ret-costClp" name="costClp" type="text" inputMode="numeric" autoComplete="off" className={inputClass} aria-describedby={err("costClp") ? "ret-costClp-error ret-costClp-hint" : "ret-costClp-hint"} aria-invalid={err("costClp") ? true : undefined} />
      </Field>
      <div className="mb-5">
        <label htmlFor="ret-receipt" className="mb-1.5 block text-sm font-semibold text-ink">
          {PORTAL.shipForm.receipt}
          <span className="ml-1.5 text-xs font-medium uppercase tracking-wide text-ink-500">{PORTAL.required}</span>
        </label>
        <p className="mb-1.5 text-sm text-ink-500">{PORTAL.shipForm.receiptHint}</p>
        <ReceiptInput id="ret-receipt" name="receipt" invalid={!!err("receipt")} describedBy={err("receipt") ? "ret-receipt-error" : undefined} />
        <FieldError id="ret-receipt-error" message={err("receipt")} />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? PORTAL.shipForm.submitting : PORTAL.shipForm.submit}
      </Button>
    </form>
  );
}
