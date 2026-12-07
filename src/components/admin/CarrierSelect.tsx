"use client";

import { useState } from "react";
import { SHIPPING_CARRIERS, type ShippingCarrier } from "@/db/schema";
import { ADMIN } from "@/lib/copy/es-admin";
import { SHIPPING_CARRIER_LABELS } from "@/lib/copy/es";
import { inputClass, labelClass, selectClass } from "./ui";

const F = ADMIN.shipping.fields;

/** Transportista sin preselección; el nombre del transportista solo aparece (y es obligatorio) con "Otro". */
export function CarrierSelect({ defaultCarrier, defaultOther }: { defaultCarrier: ShippingCarrier | null; defaultOther: string | null }) {
  const [carrier, setCarrier] = useState<string>(defaultCarrier ?? "");
  return (
    <>
      <div>
        <label htmlFor="ship-carrier" className={labelClass}>
          {F.carrier}
        </label>
        <select id="ship-carrier" name="carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} className={selectClass} required>
          <option value="">{F.carrierPlaceholder}</option>
          {SHIPPING_CARRIERS.map((c) => (
            <option key={c} value={c}>
              {SHIPPING_CARRIER_LABELS[c]}
            </option>
          ))}
        </select>
      </div>
      {carrier === "OTHER" ? (
        <div>
          <label htmlFor="ship-carrier-other" className={labelClass}>
            {F.carrierOther}
          </label>
          <input id="ship-carrier-other" name="carrierOther" defaultValue={defaultOther ?? ""} placeholder={F.carrierOtherPlaceholder} required minLength={2} maxLength={60} className={inputClass} />
        </div>
      ) : null}
    </>
  );
}
