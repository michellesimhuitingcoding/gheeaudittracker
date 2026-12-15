import { apiStaff, markShownFromBody } from "@/lib/notifications/api";

// Marks popups as shown so each appears only once.
export async function POST(request: Request) {
  const viewer = await apiStaff();
  if (!viewer) return new Response("Unauthorized", { status: 401 });
  const marked = await markShownFromBody(viewer.id, await request.json().catch(() => null));
  if (marked === null) return new Response("Bad request", { status: 400 });
  return Response.json({ marked }, { headers: { "Cache-Control": "no-store" } });
}
