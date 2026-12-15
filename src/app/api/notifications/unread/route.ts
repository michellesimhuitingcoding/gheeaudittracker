import { apiStaff, unreadPayload } from "@/lib/notifications/api";

// Polled by the browser every few seconds for the bell badge and popups.
export async function GET() {
  const viewer = await apiStaff();
  if (!viewer) return new Response("Unauthorized", { status: 401 });
  return Response.json(await unreadPayload(viewer), { headers: { "Cache-Control": "no-store" } });
}
