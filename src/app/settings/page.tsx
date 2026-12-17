import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { TAX_FORM_GROUPS, TAX_FORM_LABELS } from "@/lib/tax/forms";
import { requireStaff } from "@/lib/current-staff";
import { hasRole } from "@/lib/permissions";
import { MANAGE_SETTINGS } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import { removeTaxExtensionAction, saveSettingsAction, saveTaxExtensionAction } from "./actions";
import { RemoveExtensionButton, TaxExtensionForm } from "./extension-forms";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

async function SettingsDetails() {
  const viewer = await requireStaff();
  if (!hasRole(viewer.role, MANAGE_SETTINGS)) return <NoPermission />;
  const extensions = await db.taxExtension.findMany({ orderBy: [{ originalDue: "desc" }, { form: "asc" }] });
  return (
    <div className="flex flex-col gap-6">
      <SettingsForm action={saveSettingsAction} settings={await getSettings()} />
      <Card title="Tax due date extensions">
        <p className="text-sm text-navy/70">
          For a government announcement. Every open job of that form normally due on that date moves to the new date, and jobs opened later get it too.
        </p>
        {extensions.length > 0 && (
          <ul className="flex flex-col divide-y divide-line text-sm text-navy">
            {extensions.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold">{TAX_FORM_LABELS[row.form]}</span>: {formatDate(row.originalDue)} → {formatDate(row.newDue)} · {row.reason}
                </span>
                <RemoveExtensionButton action={removeTaxExtensionAction.bind(null, row.id)} />
              </li>
            ))}
          </ul>
        )}
        <TaxExtensionForm action={saveTaxExtensionAction} forms={TAX_FORM_GROUPS.flatMap((group) => group.forms).map((form) => ({ value: form, label: TAX_FORM_LABELS[form] }))} />
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <PageShell title="Settings">
      <Suspense fallback={<p className="text-sm text-navy/70">Loading…</p>}>
        <SettingsDetails />
      </Suspense>
    </PageShell>
  );
}
