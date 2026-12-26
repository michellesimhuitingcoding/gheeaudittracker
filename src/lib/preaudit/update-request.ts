import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { isManagerRole } from "@/lib/roles";

// Who may ask the person in charge why a Pre-Audit has not moved: the client's Partner, a signing partner, or its Manager.
// It is a one-off message a person sends. Nothing chases anyone on its own, and it changes no stage or approval.
export const UPDATE_REQUEST_MARK = "asks for an update";

export const updateRequestSchema = z.object({
  question: z.string({ error: "Say what you want to know." }).trim().min(1, "Say what you want to know.").max(300, "Keep it under 300 characters."),
});

export const canRequestUpdate = (
  actor: { id: string; role: Role },
  people: { managerId: string | null; jointManagerIds: string[]; partnerId: string | null; signingPartnerIds: string[] },
) =>
  (actor.role === "PARTNER" && (people.partnerId === actor.id || people.signingPartnerIds.includes(actor.id))) ||
  (isManagerRole(actor.role) && (people.managerId === actor.id || people.jointManagerIds.includes(actor.id)));

export const updateStillWanted = (stage: string | null) => stage === null || stage === "DOCUMENTS_RECEIVED" || stage === "PRE_AUDIT";
