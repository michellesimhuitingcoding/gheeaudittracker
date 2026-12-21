import { requireStaff } from "@/lib/current-staff";
import { feedbackAccess } from "@/lib/pilot/feedback";
import { PilotFeedbackLauncher } from "@/components/pilot-feedback-launcher";

// Shown only while the Master Admin has pilot mode on. Otherwise it renders nothing at all.
export async function PilotFeedbackMount() {
  const viewer = await requireStaff();
  const a = await feedbackAccess(viewer);
  if (!a.enabled) return null;
  return <PilotFeedbackLauncher viewAll={a.view === "ALL"} />;
}
