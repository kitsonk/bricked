import { useSignal, type Signal } from "@preact/signals";
import type { AusPostAddress, BLOrder } from "@/utils/types.ts";

export const EMPTY_ADDRESS: AusPostAddress = {
  recipientName: "",
  addressLine1: "",
  addressLine2: "",
  addressLine3: "",
  suburb: "",
  state: "",
  postcode: "",
};

export function isExportable(order: BLOrder, trackingMethodIds: Set<number>): boolean {
  if (order.shipping?.address?.country_code !== "AU") return false;
  if (!trackingMethodIds.has(order.shipping?.method_id)) return false;
  return true;
}

export function isPrintLabel(order: BLOrder, printLabelMethodIds: Set<number>): boolean {
  return printLabelMethodIds.has(order.shipping?.method_id);
}

type VerifyStatus = "verifying" | "success" | "unmatched" | "error";

/**
 * Address editing and verification state for the ship-list island: the edit
 * dialog, single-address verify/save, and verify-all. Render stays in the
 * component; this hook owns the address data job.
 */
export function useAddressVerification(
  localOrders: Signal<BLOrder[]>,
  initialAddresses: Record<number, AusPostAddress>,
  trackingMethodSet: Set<number>,
  printLabelMethodSet: Set<number>,
  dialogRef: { current: HTMLDialogElement | null },
) {
  const addresses = useSignal<Record<number, AusPostAddress>>(initialAddresses);
  const verifyStatuses = useSignal<Record<number, VerifyStatus>>({});
  const verifyingAll = useSignal(false);
  const editingOrderId = useSignal<number | null>(null);
  const editingCountryCode = useSignal<string>("");
  const formAddress = useSignal<AusPostAddress>(EMPTY_ADDRESS);
  const saving = useSignal(false);
  const verifying = useSignal(false);
  const verifyResult = useSignal<"success" | "unmatched" | null>(null);
  const addressError = useSignal<string | null>(null);

  function openAddressDialog(orderId: number) {
    const order = localOrders.value.find((o) => o.order_id === orderId);
    editingOrderId.value = orderId;
    editingCountryCode.value = order?.shipping?.address?.country_code ?? "";
    formAddress.value = { ...addresses.value[orderId] };
    addressError.value = null;
    verifyResult.value = null;
    dialogRef.current?.showModal();
  }

  function closeAddressDialog() {
    dialogRef.current?.close();
    editingOrderId.value = null;
  }

  function updateForm(field: keyof AusPostAddress, value: string) {
    formAddress.value = { ...formAddress.value, [field]: value };
    verifyResult.value = null;
  }

  async function verifyAddress() {
    verifying.value = true;
    addressError.value = null;
    verifyResult.value = null;
    try {
      const resp = await fetch("/api/ship-list/verify-address", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formAddress.value),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
      if (!json.matched) {
        verifyResult.value = "unmatched";
      } else {
        formAddress.value = {
          ...formAddress.value,
          addressLine1: json.addressLine1,
          addressLine2: json.addressLine2 ?? "",
          addressLine3: json.addressLine3 ?? "",
          suburb: json.suburb,
          state: json.state,
          postcode: json.postcode,
        };
        verifyResult.value = "success";
      }
    } catch (err) {
      addressError.value = String(err);
    } finally {
      verifying.value = false;
    }
  }

  async function saveAddress(e: Event) {
    e.preventDefault();
    const orderId = editingOrderId.value;
    if (orderId === null) return;
    saving.value = true;
    addressError.value = null;
    try {
      const resp = await fetch(`/api/ship-list/${orderId}/address`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formAddress.value),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      addresses.value = { ...addresses.value, [orderId]: { ...formAddress.value } };
      closeAddressDialog();
    } catch (err) {
      addressError.value = String(err);
    } finally {
      saving.value = false;
    }
  }

  async function verifyAllAddresses() {
    verifyingAll.value = true;
    const verifyOrders = localOrders.value.filter(
      (o) =>
        isExportable(o, trackingMethodSet) ||
        (printLabelMethodSet.has(o.shipping?.method_id) && o.shipping?.address?.country_code === "AU"),
    );
    verifyStatuses.value = Object.fromEntries(verifyOrders.map((o) => [o.order_id, "verifying" as const]));

    await Promise.all(
      verifyOrders.map(async (order) => {
        const addr = addresses.value[order.order_id];
        try {
          const resp = await fetch("/api/ship-list/verify-address", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(addr),
          });
          const json = await resp.json();
          if (!resp.ok) throw new Error(json.error ?? `HTTP ${resp.status}`);
          if (!json.matched) {
            verifyStatuses.value = { ...verifyStatuses.value, [order.order_id]: "unmatched" };
          } else {
            const updatedAddr: AusPostAddress = {
              ...addr,
              addressLine1: json.addressLine1,
              addressLine2: json.addressLine2 ?? "",
              addressLine3: json.addressLine3 ?? "",
              suburb: json.suburb,
              state: json.state,
              postcode: json.postcode,
            };
            const saveResp = await fetch(`/api/ship-list/${order.order_id}/address`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(updatedAddr),
            });
            if (!saveResp.ok) throw new Error(`HTTP ${saveResp.status}`);
            addresses.value = { ...addresses.value, [order.order_id]: updatedAddr };
            verifyStatuses.value = { ...verifyStatuses.value, [order.order_id]: "success" };
          }
        } catch {
          verifyStatuses.value = { ...verifyStatuses.value, [order.order_id]: "error" };
        }
      }),
    );

    verifyingAll.value = false;
  }

  return {
    addresses,
    verifyStatuses,
    verifyingAll,
    editingOrderId,
    editingCountryCode,
    formAddress,
    saving,
    verifying,
    verifyResult,
    addressError,
    openAddressDialog,
    closeAddressDialog,
    updateForm,
    verifyAddress,
    saveAddress,
    verifyAllAddresses,
  };
}
