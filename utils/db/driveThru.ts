import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { driveThruRules, driveThruSent, driveThruTemplates } from "@/utils/db/schema.ts";
import { getSetting, setSetting } from "@/utils/db/settings.ts";
import type { DriveThruSentRecord, DriveThruTemplate, TemplateRule } from "@/utils/types.ts";

export async function listDriveThruTemplates(): Promise<DriveThruTemplate[]> {
  return db()
    .select()
    .from(driveThruTemplates)
    .all()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getDriveThruTemplate(id: string): Promise<DriveThruTemplate | null> {
  const row = db().select().from(driveThruTemplates).where(eq(driveThruTemplates.id, id)).get();
  return row ?? null;
}

export async function saveDriveThruTemplate(template: DriveThruTemplate): Promise<void> {
  db()
    .insert(driveThruTemplates)
    .values(template)
    .onConflictDoUpdate({
      target: driveThruTemplates.id,
      set: {
        name: template.name,
        body: template.body,
        createdAt: template.createdAt,
        updatedAt: template.updatedAt,
      },
    })
    .run();
}

export async function deleteDriveThruTemplate(id: string): Promise<void> {
  db().delete(driveThruTemplates).where(eq(driveThruTemplates.id, id)).run();
}

export async function recordDriveThruSent(record: DriveThruSentRecord): Promise<void> {
  db()
    .insert(driveThruSent)
    .values(record)
    .onConflictDoUpdate({
      target: driveThruSent.orderId,
      set: {
        templateId: record.templateId,
        templateName: record.templateName,
        sentAt: record.sentAt,
      },
    })
    .run();
}

export async function getDriveThruSent(orderId: number): Promise<DriveThruSentRecord | null> {
  const row = db().select().from(driveThruSent).where(eq(driveThruSent.orderId, orderId)).get();
  return row ?? null;
}

export async function listDriveThruSentOrderIds(): Promise<number[]> {
  return db()
    .select({ orderId: driveThruSent.orderId })
    .from(driveThruSent)
    .all()
    .map((row) => row.orderId);
}

export async function listTemplateRules(): Promise<TemplateRule[]> {
  return db()
    .select()
    .from(driveThruRules)
    .all()
    .sort((a, b) => a.priority - b.priority);
}

export async function getTemplateRule(id: string): Promise<TemplateRule | null> {
  const row = db().select().from(driveThruRules).where(eq(driveThruRules.id, id)).get();
  return row ?? null;
}

export async function saveTemplateRule(rule: TemplateRule): Promise<void> {
  db()
    .insert(driveThruRules)
    .values(rule)
    .onConflictDoUpdate({
      target: driveThruRules.id,
      set: {
        name: rule.name,
        templateId: rule.templateId,
        conditions: rule.conditions,
        priority: rule.priority,
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      },
    })
    .run();
}

export async function deleteTemplateRule(id: string): Promise<void> {
  db().delete(driveThruRules).where(eq(driveThruRules.id, id)).run();
}

export async function getDefaultTemplateId(): Promise<string | null> {
  return await getSetting<string>("drive_thru_default_template");
}

export async function setDefaultTemplateId(id: string): Promise<void> {
  await setSetting("drive_thru_default_template", id);
}
