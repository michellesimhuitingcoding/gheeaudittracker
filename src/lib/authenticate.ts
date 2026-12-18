import type { Role } from "@/generated/prisma/enums";
import { verifyPassword } from "@/lib/password";

export type StaffRecord = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  passwordHash: string;
  lockedAt?: Date | null;
};

export type AuthenticatedStaff = Pick<StaffRecord, "id" | "name" | "email" | "role">;

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type CredentialCheck =
  | { ok: true; staff: AuthenticatedStaff }
  // `staffId` is set when the email belongs to an active account, so a wrong password can be counted.
  | { ok: false; reason: "invalid" | "locked"; staffId?: string };

// A locked account is refused before the password is looked at, so a right password does not open it.
export async function checkCredentials(
  credentials: { email?: unknown; password?: unknown } | undefined,
  findStaffByEmail: (email: string) => Promise<StaffRecord | null>,
): Promise<CredentialCheck> {
  const email = credentials?.email;
  const password = credentials?.password;
  if (typeof email !== "string" || typeof password !== "string") return { ok: false, reason: "invalid" };
  if (email.trim() === "" || password === "") return { ok: false, reason: "invalid" };

  const staff = await findStaffByEmail(normaliseEmail(email));
  if (!staff || !staff.active) return { ok: false, reason: "invalid" };
  if (staff.lockedAt) return { ok: false, reason: "locked", staffId: staff.id };
  if (!(await verifyPassword(password, staff.passwordHash))) return { ok: false, reason: "invalid", staffId: staff.id };

  return { ok: true, staff: { id: staff.id, name: staff.name, email: staff.email, role: staff.role } };
}

// Returns the staff member for valid credentials, or null. Callers must not
// reveal which part failed.
export async function authenticate(
  credentials: { email?: unknown; password?: unknown } | undefined,
  findStaffByEmail: (email: string) => Promise<StaffRecord | null>,
): Promise<AuthenticatedStaff | null> {
  const result = await checkCredentials(credentials, findStaffByEmail);
  return result.ok ? result.staff : null;
}
