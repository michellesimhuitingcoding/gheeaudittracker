import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable } from "@/components/ui";
import { KEEP_BACKUPS, STALE_DAYS, restorePhrase } from "@/lib/backup/files";
import { MANAGE_BACKUPS } from "@/lib/backup/permissions";
import { backupDir, listBackups } from "@/lib/backup/service";
import { requireStaff } from "@/lib/current-staff";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { hasRole } from "@/lib/permissions";
import { getSettings } from "@/lib/settings/service";
import { daysUntil } from "@/lib/tax/forms";
import { backUpNowAction, restoreAction, testRestoreAction } from "./actions";
import { BackupButton } from "./backup-button";
import { RestoreForm, TestRestoreButton } from "./restore-forms";

export const metadata: Metadata = { title: "Backup" };

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

async function Backups() {
  const viewer = await requireStaff();
  if (!hasRole(viewer.role, MANAGE_BACKUPS)) return <NoPermission />;

  const backups = await listBackups();
  const latest = backups[0];
  const { dailyBackup } = await getSettings();
  const overdue = !latest || -daysUntil(latest.day, todayInMyt()) > STALE_DAYS;

  return (
    <div className="flex flex-col gap-6">
      <Card title="Database backup">
        <p className={overdue ? "text-sm font-semibold text-gold-ink" : "text-sm text-navy"}>
          {latest ? `Last backup: ${formatDate(new Date(`${latest.day}T00:00:00Z`))}.` : "No backup has been made yet."}
          {overdue && " Check the backup steps in OFFICE-SETUP.md."}
        </p>
        <p className="text-sm text-navy/80">
          {dailyBackup ? "The app makes one each day while it is running" : "The daily backup is switched off on the Settings page. The app"} and keeps the newest {KEEP_BACKUPS}, in <span className="break-all">{backupDir()}</span> on the
          office computer. Copy them to another drive now and then: a backup on the same disk is lost with the disk.
        </p>
        <BackupButton action={backUpNowAction} />
      </Card>
      {backups.length > 0 && (
        <DataTable className="max-w-4xl">
          <thead>
            <tr>
              <th>File</th>
              <th>Date</th>
              <th>Size</th>
              <th>Restore</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((backup) => (
              <tr key={backup.name}>
                <td>{backup.name}</td>
                <td>{formatDate(new Date(`${backup.day}T00:00:00Z`))}</td>
                <td>{size(backup.bytes)}</td>
                <td>
                  <div className="flex flex-col gap-3">
                    <TestRestoreButton action={testRestoreAction.bind(null, backup.name)} />
                    <details>
                      <summary className="cursor-pointer text-sm font-medium text-cobalt">Restore this backup…</summary>
                      <div className="mt-2">
                        <RestoreForm action={restoreAction.bind(null, backup.name)} phrase={restorePhrase(backup.name)} day={formatDate(new Date(`${backup.day}T00:00:00Z`))} />
                      </div>
                    </details>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}

export default function BackupPage() {
  return (
    <PageShell title="Backup">
      <Suspense fallback={<p className="text-sm text-navy/80">Loading…</p>}>
        <Backups />
      </Suspense>
    </PageShell>
  );
}
