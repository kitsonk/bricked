import type { APIContext } from "astro";
import { BricklinkClient } from "@/utils/bricklink.ts";
import { getCredentials } from "@/utils/credentials.ts";
import { patchOrderShipping } from "@/utils/orders.ts";

export async function GET({ params }: APIContext): Promise<Response> {
  const creds = getCredentials();
  if (!creds) return Response.json({ error: "Not configured" }, { status: 401 });

  const orderId = Number(params.orderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return Response.json({ error: "Invalid order id" }, { status: 400 });
  }

  try {
    const client = new BricklinkClient(creds);
    const order = await client.getOrder(orderId);
    await patchOrderShipping(order);
    return Response.json(order);
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}
