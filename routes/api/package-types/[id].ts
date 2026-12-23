import type { APIContext } from "astro";
import { deletePackageType, getPackageType, savePackageType } from "@/utils/db/packageTypes.ts";

export async function PUT({ request, params }: APIContext): Promise<Response> {
  const id = params.id ?? "";
  const existing = await getPackageType(id);
  if (!existing) return Response.json({ error: "Not found" }, { status: 404 });
  const body = await request.json();
  const { label, lengthCm, widthCm, heightCm } = body;
  if (!label || typeof lengthCm !== "number" || typeof widthCm !== "number" || typeof heightCm !== "number") {
    return Response.json({ error: "Invalid input" }, { status: 400 });
  }
  const updated = {
    ...existing,
    label: String(label).trim(),
    lengthCm: Math.round(lengthCm * 10) / 10,
    widthCm: Math.round(widthCm * 10) / 10,
    heightCm: Math.round(heightCm * 10) / 10,
    updatedAt: new Date().toISOString(),
  };
  await savePackageType(updated);
  return Response.json(updated);
}

export async function DELETE({ params }: APIContext): Promise<Response> {
  await deletePackageType(params.id ?? "");
  return new Response(null, { status: 204 });
}
