import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { packageTypes } from "@/utils/db/schema.ts";
import type { PackageType } from "@/utils/types.ts";

export async function listPackageTypes(): Promise<PackageType[]> {
  return db()
    .select()
    .from(packageTypes)
    .all()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getPackageType(id: string): Promise<PackageType | null> {
  const row = db().select().from(packageTypes).where(eq(packageTypes.id, id)).get();
  return row ?? null;
}

export async function savePackageType(packageType: PackageType): Promise<void> {
  db()
    .insert(packageTypes)
    .values(packageType)
    .onConflictDoUpdate({
      target: packageTypes.id,
      set: {
        label: packageType.label,
        lengthCm: packageType.lengthCm,
        widthCm: packageType.widthCm,
        heightCm: packageType.heightCm,
        createdAt: packageType.createdAt,
        updatedAt: packageType.updatedAt,
      },
    })
    .run();
}

export async function deletePackageType(id: string): Promise<void> {
  db().delete(packageTypes).where(eq(packageTypes.id, id)).run();
}
