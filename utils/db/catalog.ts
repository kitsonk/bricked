import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { colors } from "@/utils/db/schema.ts";
import { getSetting, setSetting } from "@/utils/db/settings.ts";
import type { BLColor, ColorsMeta } from "@/utils/types.ts";

function toColor(row: typeof colors.$inferSelect): BLColor {
  return {
    color_id: row.colorId,
    color_name: row.colorName,
    color_code: row.colorCode,
    color_type: row.colorType,
  };
}

export async function saveColor(color: BLColor): Promise<void> {
  db()
    .insert(colors)
    .values({
      colorId: color.color_id,
      colorName: color.color_name,
      colorCode: color.color_code,
      colorType: color.color_type,
    })
    .onConflictDoUpdate({
      target: colors.colorId,
      set: {
        colorName: color.color_name,
        colorCode: color.color_code,
        colorType: color.color_type,
      },
    })
    .run();
}

export async function getColor(colorId: number): Promise<BLColor | null> {
  const row = db().select().from(colors).where(eq(colors.colorId, colorId)).get();
  return row ? toColor(row) : null;
}

export async function listColors(): Promise<BLColor[]> {
  return db()
    .select()
    .from(colors)
    .all()
    .map(toColor)
    .sort((a, b) => a.color_id - b.color_id);
}

export async function getColorsMeta(): Promise<ColorsMeta | null> {
  return await getSetting<ColorsMeta>("colors_meta");
}

export async function saveColorsMeta(meta: ColorsMeta): Promise<void> {
  await setSetting("colors_meta", meta);
}
