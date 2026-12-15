"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/current-staff";
import { dismissBriefing } from "@/lib/notifications/briefing";

export async function dismissBriefingAction() {
  const staff = await requireStaff();
  await dismissBriefing(staff.id);
  revalidatePath("/");
}
