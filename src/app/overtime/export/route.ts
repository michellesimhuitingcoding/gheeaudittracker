import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/deadlines";
import { type ClaimLine, canViewApprovedClaims, payrollCsv } from "@/lib/overtime/rules";

// The approved claims of one month (?month=YYYY-MM) as a file that opens in Excel.
export async function GET(request: Request) {
  const viewer = await requireStaff();
  if (!canViewApprovedClaims(viewer.role)) return new Response("You do not have permission to do this.", { status: 403 });
  const match = /^(\d{4})-(\d{2})$/.exec(new URL(request.url).searchParams.get("month") ?? "");
  if (!match) return new Response("Choose a month.", { status: 400 });

  const claims = await db.overtimeClaim.findMany({
    where: { status: "SIGNED", year: Number(match[1]), month: Number(match[2]) },
    include: { staff: { select: { staffId: true, name: true } }, manager: { select: { name: true } }, signedBy: { select: { name: true } } },
    orderBy: { staff: { name: "asc" } },
  });
  const csv = payrollCsv(
    claims.map((claim) => ({
      staffId: claim.staff.staffId,
      name: claim.staff.name,
      year: claim.year,
      month: claim.month,
      hours: Number(claim.hours),
      lines: claim.lines as ClaimLine[],
      manager: claim.manager.name,
      partner: claim.signedBy?.name ?? "",
      approvedOn: claim.signedAt ? isoDate(claim.signedAt) : "",
    })),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="overtime-${match[1]}-${match[2]}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
