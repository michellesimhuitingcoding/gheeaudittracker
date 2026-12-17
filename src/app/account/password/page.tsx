import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

// The Master Admin's own password. Everyone else asks the Master Admin.
async function ChangePassword() {
  const staff = await requireStaff();
  if (staff.role !== "MASTER_ADMIN") return <NoPermission />;

  return (
    <div className="max-w-md">
      <Card title="Change password">
        <ChangePasswordForm />
      </Card>
    </div>
  );
}

export default function ChangePasswordPage() {
  return (
    <PageShell title="Change password">
      <Suspense fallback={null}>
        <ChangePassword />
      </Suspense>
    </PageShell>
  );
}
