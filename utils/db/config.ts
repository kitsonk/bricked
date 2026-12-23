import { getSetting, setSetting } from "@/utils/db/settings.ts";
import type { AusPostAddress, PricingSettings } from "@/utils/types.ts";

export async function getSenderAddress(): Promise<AusPostAddress | null> {
  return await getSetting<AusPostAddress>("sender_address");
}

export async function saveSenderAddress(address: AusPostAddress): Promise<void> {
  await setSetting("sender_address", address);
}

export async function getPricingSettings(): Promise<PricingSettings | null> {
  return await getSetting<PricingSettings>("pricing_settings");
}

export async function savePricingSettings(settings: PricingSettings): Promise<void> {
  await setSetting("pricing_settings", settings);
}
