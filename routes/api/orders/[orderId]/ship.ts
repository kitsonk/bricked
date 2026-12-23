import type { APIContext } from "astro";
import { BricklinkClient } from "@/utils/bricklink.ts";
import { getCredentials } from "@/utils/credentials.ts";

export async function PUT({ request, params }: APIContext): Promise<Response> {
  const creds = getCredentials();
  if (!creds) return Response.json({ error: "Not configured" }, { status: 401 });

  const orderId = Number(params.orderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return Response.json({ error: "Invalid order id" }, { status: 400 });
  }

  let body: { dateShipped?: string; trackingNo?: string; trackingLink?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }
  const { dateShipped, trackingNo, trackingLink } = body;
  if (!dateShipped) {
    return Response.json({ error: "dateShipped is required" }, { status: 400 });
  }
  const shippedAt = new Date(dateShipped);
  if (Number.isNaN(shippedAt.getTime())) {
    return Response.json({ error: "dateShipped is invalid" }, { status: 400 });
  }

  try {
    const client = new BricklinkClient(creds);
    // Tracking first: if this fails the order stays unshipped. Marking
    // shipped first would leave a shipped order with no tracking record.
    await client.updateOrderShipping(orderId, {
      date_shipped: shippedAt.toISOString(),
      tracking_no: trackingNo ?? "",
      tracking_link: trackingLink ?? "",
    });
    await client.updateOrderStatus(orderId, "SHIPPED");
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}
