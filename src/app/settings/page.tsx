import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { hasRole } from "@/lib/permissions";
import { MANAGE_SETTINGS } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import { saveSettingsAction } from "./actions";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

async function SettingsDetails() {
  const viewer = await requireStaff();
  if (!hasRole(viewer.role, MANAGE_SETTINGS)) return <NoPermission />;
  return <SettingsForm action={saveSettingsAction} settings={await getSettings()} />;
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
