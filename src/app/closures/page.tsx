import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ClosureBadge } from "@/components/closure-badge";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable } from "@/components/ui";
import { canManageClosures, canViewClosures } from "@/lib/closures/permissions";
import {
  CLOSURE_FILTERS,
  CLOSURE_FILTER_LABELS,
  CLOSURE_TYPE_LABELS,
  closureStageLabel,
  inClosureFilter,
  parseClosureFilter,
} from "@/lib/closures/stages";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { createClosureAction } from "./actions";
import { CreateClosureForm } from "./closure-forms";

export const metadata: Metadata = { title: "Strike off & winding up" };

type Search = { filter?: string | string[] };
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function Closures({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await requireStaff();
  if (!canViewClosures(viewer.role)) return <NoPermission />;
  const filter = parseClosureFilter(first((await searchParams).filter));
  const canManage = canManageClosures(viewer.role);

  const all = await db.closureCase.findMany({
    include: { client: { select: { id: true, name: true, regNo: true } }, updatedBy: { select: { name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  const rows = all.filter((row) => inClosureFilter(filter, row));
  const count = (key: (typeof CLOSURE_FILTERS)[number]) => all.filter((row) => inClosureFilter(key, row)).length;

  const free = canManage
    ? await db.client.findMany({
        where: { closureCase: { isNot: { withdrawnAt: null } } },
        orderBy: { name: "asc" },
        select: { id: true, name: true, regNo: true },
      })
    : [];

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Case filters">
        {CLOSURE_FILTERS.map((key) => (
          <Link
            key={key}
            href={`/closures?filter=${key}`}
            className={`rounded-full border px-4 py-1.5 font-medium ${
              filter === key ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"
            }`}
          >
            {CLOSURE_FILTER_LABELS[key]} · {count(key)}
          </Link>
        ))}
      </nav>

      <DataTable>
        <thead>
          <tr>
            <th>Client</th>
            <th>Type</th>
            <th>Stage</th>
            <th>Applied</th>
            <th>SSM reference</th>
            <th>LHDN clearance</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.withdrawnAt || row.stage === "DISSOLVED_STRUCK_OFF" ? "!bg-line text-navy/80" : ""}>
              <td>
                <Link href={`/closures/${row.id}`} className="font-medium underline">
                  {row.client.name}
                </Link>{" "}
                {!row.withdrawnAt && <ClosureBadge closure={row} />}
              </td>
              <td>{CLOSURE_TYPE_LABELS[row.type]}</td>
              <td>{row.withdrawnAt ? "Withdrawn" : closureStageLabel(row.type, row.stage)}</td>
              <td className="whitespace-nowrap">{formatDate(row.applicationDate)}</td>
              <td>{row.ssmReference ?? "—"}</td>
              <td>{row.lhdnClearanceRef ?? "—"}</td>
              <td className="whitespace-nowrap">
                {formatDate(row.updatedAt)} · {row.updatedBy.name}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="text-center text-navy/80">
                No cases here.
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>

      {canManage && (
        <Card title="Open a case">
          <CreateClosureForm
            action={createClosureAction}
            clients={free.map((client) => ({ value: client.id, label: client.regNo ? `${client.name} (${client.regNo})` : client.name }))}
            types={[
              { value: "STRIKE_OFF", label: "Strike off (Section 550, Companies Act 2016)" },
              { value: "WINDING_UP", label: "Winding up (members' voluntary, creditors' or court)" },
            ]}
            today={todayInMyt()}
          />
        </Card>
      )}
    </div>
  );
}

export default function ClosuresPage({ searchParams }: PageProps<"/closures">) {
  return (
    <PageShell title="Strike off & winding up">
      <Suspense fallback={null}>
        <Closures searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
