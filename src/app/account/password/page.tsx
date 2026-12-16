import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { PageShell } from "@/components/page-shell";
import { Card } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { AuthCard } from "../../login/auth-card";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

// No notification bell here: staff on a temporary password can open only this page.
async function ChangePassword() {
  const staff = await requireStaff(undefined, { passwordChange: true });

  // On a temporary password the person can open only this page, so it keeps the plain card with Log out.
  if (staff.mustChangePassword) {
    return (
      <AuthCard title="Change password">
        <div className="flex flex-col gap-4">
          <ChangePasswordForm temporary />
          <div className="flex justify-end">
            <LogoutButton />
          </div>
        </div>
      </AuthCard>
    );
  }

  return (
    <PageShell title="Change password">
      <div className="max-w-md">
        <Card title="Change password">
          <ChangePasswordForm temporary={false} />
        </Card>
      </div>
    </PageShell>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={null}>
      <ChangePassword />
    </Suspense>
  );
}
