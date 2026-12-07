/**
 * Envíos del caso (SOLO servidor): despacho del cuadro nuevo (OUTBOUND, lo registra el admin) y
 * devolución del cuadro dañado (RETURN, la registra el cliente). La recepción del cuadro dañado
 * cierra el caso. Estas funciones no envían el correo de despacho: eso lo decide la acción del panel.
 */
import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { caseShipments, expenseClaims, expenseItems, recallCases, type CaseShipment, type RecallCase, type ShipmentDirection, type ShippingCarrier } from "@/db/schema";
import { EXPENSE_ERRORS, EXPENSE_VALIDATION } from "@/lib/copy/es";
import { logAudit } from "@/lib/server/audit";
import { buildShipmentReceiptStorageKey, type ValidatedReceipt } from "@/lib/server/uploads";
import { getStorage } from "@/lib/storage";
import { changeCaseStatus } from "./case-status";
import { ExpenseRuleError, carrierDisplayName, ensureClaimTx, type ShipmentPair, type Tx } from "./expenses";
import { sendReturnReceivedEmail } from "./notifications";
import { normalizeTracking, parseCarrierInput } from "./shipping";

export interface ShipmentDataInput {
  carrier: ShippingCarrier;
  carrierOther?: string | null;
  trackingNumber: string;
  /** "YYYY-MM-DD". */
  shippedAt: string;
  costClp?: number | null;
}

/** Descripción del ítem SHIPPING creado desde la devolución. */
export const RETURN_SHIPPING_ITEM_DESCRIPTION = "Envío del cuadro dañado a Cross Mountain";

function cleanInput(input: ShipmentDataInput) {
  const carrier = parseCarrierInput({ carrier: input.carrier, carrierOther: input.carrierOther ?? undefined });
  if (!carrier.ok) throw new ExpenseRuleError("INVALID", carrier.error);
  const trackingNumber = normalizeTracking(input.trackingNumber ?? "");
  if (!trackingNumber) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.tracking);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.shippedAt ?? "")) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.shippedAt);
  const cost = input.costClp ?? null;
  if (cost !== null && (!Number.isInteger(cost) || cost < 0)) throw new ExpenseRuleError("INVALID", EXPENSE_VALIDATION.cost);
  return { carrier: carrier.carrier, carrierOther: carrier.carrierOther, trackingNumber, shippedAt: input.shippedAt, costClp: cost };
}

async function storeReceipt(caseUuid: string, direction: ShipmentDirection, receipt: ValidatedReceipt): Promise<string> {
  const key = buildShipmentReceiptStorageKey(caseUuid, direction, receipt.extension);
  await getStorage().put(key, receipt.data, receipt.mimeType);
  return key;
}

async function deleteBlob(key: string | null | undefined): Promise<void> {
  if (!key) return;
  try {
    await getStorage().delete(key);
  } catch (err) {
    console.error("[envíos] no se pudo borrar el comprobante", key, err);
  }
}

/** Comprobante anterior que ya nadie usa (ni el envío ni un ítem de gasto): se puede borrar. */
async function orphanedKey(tx: Tx, key: string | null, newKey: string | null): Promise<string | null> {
  if (!key || key === newKey) return null;
  const users = await tx.select({ id: expenseItems.id }).from(expenseItems).where(eq(expenseItems.receiptStorageKey, key)).limit(1);
  return users.length > 0 ? null : key;
}

/** Registra o actualiza el despacho del cuadro nuevo. Sin comprobante nuevo, conserva el anterior. */
export async function registerOutboundShipment(
  caseUuid: string,
  input: ShipmentDataInput,
  receipt: ValidatedReceipt | null,
  actor: string,
): Promise<CaseShipment> {
  const data = cleanInput(input);
  const newKey = receipt ? await storeReceipt(caseUuid, "OUTBOUND", receipt) : null;
  let result: { shipment: CaseShipment; oldKey: string | null };
  try {
    const db = await getDb();
    result = await db.transaction(async (tx) => {
      const [previous] = await tx
        .select()
        .from(caseShipments)
        .where(and(eq(caseShipments.caseId, caseUuid), eq(caseShipments.direction, "OUTBOUND")))
        .for("update");
      const now = new Date();
      const receiptFields = receipt
        ? { receiptStorageKey: newKey, receiptOriginalName: receipt.originalName, receiptMimeType: receipt.mimeType, receiptSizeBytes: receipt.size }
        : {};
      const [shipment] = await tx
        .insert(caseShipments)
        .values({ caseId: caseUuid, direction: "OUTBOUND", ...data, ...receiptFields, registeredBy: "admin" })
        .onConflictDoUpdate({
          target: [caseShipments.caseId, caseShipments.direction],
          set: { ...data, ...receiptFields, registeredBy: "admin", updatedAt: now },
        })
        .returning();
      await tx.update(recallCases).set({ updatedAt: now }).where(eq(recallCases.id, caseUuid));
      const oldKey = receipt ? await orphanedKey(tx, previous?.receiptStorageKey ?? null, newKey) : null;
      return { shipment: shipment!, oldKey };
    });
  } catch (err) {
    await deleteBlob(newKey);
    throw err;
  }
  await deleteBlob(result.oldKey);
  await logAudit({
    type: "SHIPMENT_SET",
    actor,
    caseId: caseUuid,
    payload: { direction: "OUTBOUND", carrier: data.carrier, trackingNumber: data.trackingNumber, shippedAt: data.shippedAt, costClp: data.costClp, receipt: Boolean(receipt) },
  });
  return result.shipment;
}

/**
 * El cliente registra la devolución del cuadro dañado (exige el despacho previo y que aún no se haya
 * recibido). Si declara un costo > 0 y la rendición está en DRAFT, crea en la misma transacción un
 * ítem SHIPPING ligado al envío, con el mismo comprobante. Re-registrar reemplaza los datos y el ítem.
 */
export async function registerReturnShipment(caseRow: RecallCase, input: ShipmentDataInput, receipt: ValidatedReceipt): Promise<CaseShipment> {
  const data = cleanInput(input);
  const newKey = await storeReceipt(caseRow.id, "RETURN", receipt);
  let result: { shipment: CaseShipment; oldKeys: string[]; itemCreated: boolean };
  try {
    const db = await getDb();
    result = await db.transaction(async (tx) => {
      const rows = await tx.select().from(caseShipments).where(eq(caseShipments.caseId, caseRow.id)).for("update");
      if (!rows.some((r) => r.direction === "OUTBOUND")) throw new ExpenseRuleError("NO_OUTBOUND", EXPENSE_ERRORS.noOutbound);
      const previous = rows.find((r) => r.direction === "RETURN");
      if (previous?.receivedAt) throw new ExpenseRuleError("RETURN_RECEIVED", EXPENSE_ERRORS.returnAlreadyReceived);

      // La rendición solo se crea si hay un costo que rendir (no se crean rendiciones vacías).
      const hasCost = data.costClp !== null && data.costClp > 0;
      const claim = hasCost
        ? await ensureClaimTx(tx, caseRow.id)
        : ((await tx.select().from(expenseClaims).where(eq(expenseClaims.caseId, caseRow.id)).for("update"))[0] ?? null);
      if (claim && claim.status !== "DRAFT" && previous) {
        // Con la rendición enviada, el ítem del envío ya está en revisión: no se puede cambiar su monto ni comprobante.
        const linked = await tx
          .select({ id: expenseItems.id })
          .from(expenseItems)
          .where(and(eq(expenseItems.claimId, claim.id), eq(expenseItems.shipmentId, previous.id)))
          .limit(1);
        if (linked.length > 0) throw new ExpenseRuleError("RETURN_LOCKED", EXPENSE_ERRORS.returnLocked);
      }

      const now = new Date();
      const receiptFields = { receiptStorageKey: newKey, receiptOriginalName: receipt.originalName, receiptMimeType: receipt.mimeType, receiptSizeBytes: receipt.size };
      const [shipment] = await tx
        .insert(caseShipments)
        .values({ caseId: caseRow.id, direction: "RETURN", ...data, ...receiptFields, registeredBy: "customer" })
        .onConflictDoUpdate({
          target: [caseShipments.caseId, caseShipments.direction],
          set: { ...data, ...receiptFields, registeredBy: "customer", updatedAt: now },
        })
        .returning();

      let itemCreated = false;
      const oldItemKeys: string[] = [];
      if (claim && claim.status === "DRAFT") {
        // Reemplaza el ítem ligado a la devolución (una sola vez por envío).
        const removed = await tx
          .delete(expenseItems)
          .where(and(eq(expenseItems.claimId, claim.id), eq(expenseItems.shipmentId, shipment!.id)))
          .returning();
        oldItemKeys.push(...removed.map((r) => r.receiptStorageKey));
        if (hasCost && data.costClp !== null) {
          await tx.insert(expenseItems).values({
            claimId: claim.id,
            category: "SHIPPING",
            amountClp: data.costClp,
            description: RETURN_SHIPPING_ITEM_DESCRIPTION,
            providerName: carrierDisplayName(data.carrier, data.carrierOther),
            documentDate: data.shippedAt,
            carrier: data.carrier,
            carrierOther: data.carrierOther,
            ...receiptFields,
            receiptInCustomerName: true,
            shipmentId: shipment!.id,
          });
          itemCreated = true;
        }
        await tx.update(expenseClaims).set({ updatedAt: now }).where(eq(expenseClaims.id, claim.id));
      }
      await tx.update(recallCases).set({ updatedAt: now }).where(eq(recallCases.id, caseRow.id));

      const candidates = [...new Set([previous?.receiptStorageKey ?? null, ...oldItemKeys])];
      const oldKeys: string[] = [];
      for (const k of candidates) {
        const orphan = await orphanedKey(tx, k, newKey);
        if (orphan) oldKeys.push(orphan);
      }
      return { shipment: shipment!, oldKeys, itemCreated };
    });
  } catch (err) {
    await deleteBlob(newKey);
    throw err;
  }
  for (const k of result.oldKeys) await deleteBlob(k);
  await logAudit({
    type: "RETURN_REGISTERED",
    actor: "customer",
    caseId: caseRow.id,
    payload: { carrier: data.carrier, trackingNumber: data.trackingNumber, shippedAt: data.shippedAt, costClp: data.costClp, shippingItemCreated: result.itemCreated },
  });
  return result.shipment;
}

/**
 * Cross Mountain recibió el cuadro dañado: marca la recepción, cierra el caso (sin aviso de etapa) y
 * confirma al cliente. Si ya estaba recibida, solo asegura el cierre. La rendición sigue su curso.
 */
export async function markReturnReceived(caseUuid: string, actor: string): Promise<{ closed: boolean; notified: boolean }> {
  const db = await getDb();
  const [row] = await db.select().from(recallCases).where(eq(recallCases.id, caseUuid));
  if (!row) throw new ExpenseRuleError("INVALID", EXPENSE_ERRORS.noReturn);
  const now = new Date();
  const updated = await db
    .update(caseShipments)
    .set({ receivedAt: now, receivedBy: actor, updatedAt: now })
    .where(and(eq(caseShipments.caseId, caseUuid), eq(caseShipments.direction, "RETURN"), isNull(caseShipments.receivedAt)))
    .returning();
  const firstTime = updated.length > 0;
  if (!firstTime) {
    const [ret] = await db.select({ id: caseShipments.id }).from(caseShipments).where(and(eq(caseShipments.caseId, caseUuid), eq(caseShipments.direction, "RETURN")));
    if (!ret) throw new ExpenseRuleError("NO_RETURN", EXPENSE_ERRORS.noReturn);
  } else {
    await logAudit({ type: "RETURN_RECEIVED", actor, caseId: caseUuid, payload: { shipmentId: updated[0]!.id } });
  }
  const res = await changeCaseStatus(row, "CLOSED", { actor, notify: false });
  // Se avisa la primera recepción y también si el caso se cerró recién ahora (p. ej. tras reabrirlo).
  const notified = firstTime || res.changed ? await sendReturnReceivedEmail(res.row) : false;
  return { closed: res.row.caseStatus === "CLOSED", notified };
}

/** Despacho y devolución por caso (uuid interno). */
export async function getShipmentsByCaseIds(ids: string[]): Promise<Map<string, ShipmentPair>> {
  const out = new Map<string, ShipmentPair>();
  if (ids.length === 0) return out;
  const db = await getDb();
  const rows = await db.select().from(caseShipments).where(inArray(caseShipments.caseId, ids));
  for (const r of rows) {
    const pair = out.get(r.caseId) ?? {};
    if (r.direction === "OUTBOUND") pair.outbound = r;
    else pair.return = r;
    out.set(r.caseId, pair);
  }
  return out;
}
