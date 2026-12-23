import { getCredentials } from "@/utils/credentials.ts";
import { saveNotificationIfNew } from "@/utils/db/notifications.ts";
import { BricklinkClient } from "@/utils/bricklink.ts";
import type { BLNotification } from "@/utils/types.ts";
import { getLogger } from "@/utils/log.ts";

const logger = getLogger(["bricked", "api", "notifications"]);

// BrickLink sends an empty POST as a ping when notifications are available.
// We respond by fetching the current notification list from the API and
// persisting each entry to KV for later use.
export async function POST(): Promise<Response> {
  const creds = getCredentials();
  if (!creds) {
    logger.warn`Received notification ping but no credentials are configured`;
    return new Response(null, { status: 503 });
  }

  const client = new BricklinkClient(creds);
  let notifications: BLNotification[];
  try {
    notifications = await client.getNotifications();
  } catch (err) {
    logger.error`Failed to fetch notifications from BrickLink: ${err}`;
    return new Response(null, { status: 502 });
  }

  const receivedAt = new Date().toISOString();
  // saveNotificationIfNew collapses repeat pings for the same event, so
  // a BrickLink retry storm stores each notification once.
  let stored = 0;
  await Promise.all(
    notifications.map(async (n) => {
      const isNew = await saveNotificationIfNew({
        ...n,
        id: `${n.resource_type}:${n.resource_id}:${n.notification_type}`,
        receivedAt,
      });
      if (isNew) stored++;
    }),
  );

  logger.info`Persisted ${stored} new notification(s) from BrickLink (${notifications.length} received)`;

  return new Response(null, { status: 204 });
}
