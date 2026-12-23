import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { settings } from "@/utils/db/schema.ts";

export async function getSetting<T>(key: string): Promise<T | null> {
  const row = db().select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return (row?.value as T | undefined) ?? null;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  db().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}
