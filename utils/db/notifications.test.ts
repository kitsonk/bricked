import { expect, test } from "vitest";
import { saveNotificationIfNew } from "@/utils/db/notifications.ts";
import type { StoredNotification } from "@/utils/types.ts";

// Random per run and distinct per test so the shared test database never
// carries state between runs or between tests.
function notification(resourceId: number, receivedAt: string): StoredNotification {
  return {
    resource_id: resourceId,
    resource_type: "ORDER",
    notification_type: "ORDER_UPDATED",
    id: `ORDER:${resourceId}:ORDER_UPDATED`,
    receivedAt,
  };
}

test("saveNotificationIfNew: first save stores, repeat of the same event does not", async () => {
  const id = Math.floor(Math.random() * 1_000_000_000);
  expect(await saveNotificationIfNew(notification(id, "2026-01-01T00:00:00.000Z"))).toEqual(true);
  // A later ping re-sends the same event with a new receipt time.
  expect(await saveNotificationIfNew(notification(id, "2026-01-02T00:00:00.000Z"))).toEqual(false);
});

test("saveNotificationIfNew: concurrent saves of the same event store exactly once", async () => {
  const id = Math.floor(Math.random() * 1_000_000_000);
  const [a, b] = await Promise.all([
    saveNotificationIfNew(notification(id, "2026-01-03T00:00:00.000Z")),
    saveNotificationIfNew(notification(id, "2026-01-03T00:00:00.001Z")),
  ]);
  expect([a, b].filter(Boolean)).toHaveLength(1);
});
