import { eq } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { notifications } from "@/utils/db/schema.ts";
import type { StoredNotification } from "@/utils/types.ts";

/**
 * Store a notification only if this exact event was never stored before.
 * Uses an immediate transaction so concurrent pings cannot both write.
 * Returns true when the notification was stored, false when it was a repeat.
 */
export async function saveNotificationIfNew(notification: StoredNotification): Promise<boolean> {
  return db().transaction(
    (tx) => {
      const existing = tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(eq(notifications.id, notification.id))
        .get();
      if (existing) return false;
      tx.insert(notifications)
        .values({
          id: notification.id,
          resourceId: notification.resource_id,
          resourceType: notification.resource_type,
          notificationType: notification.notification_type,
          receivedAt: notification.receivedAt,
        })
        .run();
      return true;
    },
    { behavior: "immediate" },
  );
}
