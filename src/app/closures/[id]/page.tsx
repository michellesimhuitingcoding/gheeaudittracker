import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClosureBadge } from "@/components/closure-badge";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { canManageClosures, canMoveClosureTo, canViewClosures, canWithdrawClosure } from "@/lib/closures/permissions";
import { CLOSURE_STAGES, CLOSURE_TYPE_NAMES, closureStageLabel, nextClosureStage } from "@/lib/closures/stages";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime } from "@/lib/format";
import { moveClosureStageAction, updateClosureDetailsAction, withdrawClosureAction } from "../actions";
import { ClosureDetailsForm, ClosureMoveForm, WithdrawClosureForm } from "../closure-forms";

export const metadata: Metadata = { title: "Strike off & winding up" };

const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");

async function ClosureDetail({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  if (!canViewClosures(viewer.role)) return <NoPermission />;
  const { id } = await params;
  const row = await db.closureCase.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, regNo: true } },
      initiatedBy: { select: { name: true } },
      updates: { orderBy: { at: "desc" }, include: { by: { select: { name: true } } } },
    },
  });
  if (!row) notFound();

  const withdrawn = row.withdrawnAt !== null;
  const canManage = !withdrawn && canManageClosures(viewer.role);
  const next = nextClosureStage(row.stage);
  const currentIndex = CLOSURE_STAGES.indexOf(row.stage);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-t-4 border-line border-t-cobalt bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link href={`/clients/${row.client.id}`} className="text-lg font-semibold text-navy hover:text-cobalt hover:underline">
              {row.client.name}
            </Link>
            <span className="text-sm text-navy/80">
              {CLOSURE_TYPE_NAMES[row.type]}
              {row.client.regNo && ` · ${row.client.regNo}`}
            </span>
            <span className="text-sm text-navy/80">
              Opened by {row.initiatedBy.name} on {formatDate(row.createdAt)}
            </span>
          </div>
          {withdrawn ? <StatusPill tone="muted">Withdrawn {formatDate(row.withdrawnAt!)}</StatusPill> : <ClosureBadge closure={row} />}
        </div>
        <ol className="flex flex-wrap gap-2 text-xs">
          {CLOSURE_STAGES.map((stage, index) => (
            <li
              key={stage}
              aria-current={index === currentIndex ? "step" : undefined}
              className={`rounded-full border px-2.5 py-0.5 font-semibold ${
                index < currentIndex
                  ? "border-cobalt/30 bg-cobalt/10 text-cobalt"
                  : index === currentIndex
                    ? "border-cobalt bg-cobalt text-white"
                    : "border-line bg-alabaster text-navy/80"
              }`}
            >
              {closureStageLabel(row.type, stage)}
            </li>
          ))}
        </ol>
        {!withdrawn && row.stage !== "DISSOLVED_STRUCK_OFF" && (
          <p className="text-xs text-navy/80">
            While this case is running, the system no longer opens Form E jobs or CP204 reminders for this client on its own.
          </p>
        )}
      </section>

      <Card title="Details">
        <ClosureDetailsForm
          action={updateClosureDetailsAction.bind(null, row.id)}
          editable={canManage}
          windingUp={row.type === "WINDING_UP"}
          values={{
            applicationDate: iso(row.applicationDate),
            cessationDate: iso(row.cessationDate),
            ssmReference: row.ssmReference ?? "",
            lhdnClearanceRef: row.lhdnClearanceRef ?? "",
            gazetteDate: iso(row.gazetteDate),
            liquidatorName: row.liquidatorName ?? "",
            notes: row.notes ?? "",
          }}
        />
      </Card>

      <Card title="Move stage">
        {withdrawn ? (
          <p className="text-sm text-navy/80">This case was withdrawn.</p>
        ) : !next ? (
          <p className="text-sm text-navy/80">This case is finished.</p>
        ) : canManage && canMoveClosureTo(viewer.role, next) ? (
          <ClosureMoveForm
            action={moveClosureStageAction.bind(null, row.id)}
            fromStage={row.stage}
            toLabel={closureStageLabel(row.type, next)}
          />
        ) : (
          <p className="text-sm text-navy/80">Managers, Audit Administrative or Admin move the case to this stage.</p>
        )}
      </Card>

      {!withdrawn && next && canWithdrawClosure(viewer.role) && (
        <Card title="Withdraw">
          <p className="text-sm text-navy/80">The client becomes active again. The history of this case stays.</p>
          <WithdrawClosureForm action={withdrawClosureAction.bind(null, row.id)} />
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-navy/80">History</h2>
        <DataTable>
          <thead>
            <tr>
              <th>When (MYT)</th>
              <th>Who</th>
              <th>Stage</th>
              <th>What</th>
            </tr>
          </thead>
          <tbody>
            {row.updates.map((update) => (
              <tr key={update.id}>
                <td className="whitespace-nowrap">{formatDateTime(update.at)}</td>
                <td>{update.by.name}</td>
                <td>{closureStageLabel(row.type, update.toStage)}</td>
                <td>{update.summary}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

export default function ClosurePage({ params }: PageProps<"/closures/[id]">) {
  return (
    <PageShell title="Strike off & winding up" parent={{ label: "Strike off & winding up", href: "/closures" }}>
      <Suspense fallback={null}>
        <ClosureDetail params={params} />
      </Suspense>
    </PageShell>
  );
}
