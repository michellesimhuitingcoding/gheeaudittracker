import { requireStaff } from "@/lib/current-staff";
import { feedbackCsv } from "@/lib/pilot/feedback";

// Private CSV for management and named reviewers. Anyone else gets 403. Never cached, never sent anywhere.
export async function GET(request: Request) {
  const viewer = await requireStaff();
  const p = new URL(request.url).searchParams;
  const csv = await feedbackCsv(viewer, { status: p.get("status") ?? undefined, module: p.get("module") ?? undefined, category: p.get("category") ?? undefined, impact: p.get("impact") ?? undefined, role: p.get("role") ?? undefined, tester: p.get("tester") ?? undefined });
  if (csv === null) return new Response("Not allowed", { status: 403 });
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="pilot-feedback.csv"', "cache-control": "private, no-store" } });
}
