import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/lib/password";

const findUnique = vi.fn();
const create = vi.fn();
const recordFailedLogin = vi.fn();
const clearFailedLogins = vi.fn();
vi.mock("@/lib/db", () => ({ db: { staff: { findUnique }, auditLog: { create } } }));
vi.mock("@/lib/login-lock", () => ({ LOCKED_CODE: "ACCOUNT_LOCKED", recordFailedLogin, clearFailedLogins }));

const { authOptions } = await import("@/lib/auth");
const provider = authOptions.providers[0] as unknown as {
  options: { authorize: (credentials: Record<string, string>) => Promise<unknown> };
};
const authorize = provider.options.authorize;

beforeEach(async () => {
  recordFailedLogin.mockReset().mockResolvedValue(false);
  clearFailedLogins.mockReset();
  create.mockReset();
  findUnique.mockReset();
  findUnique.mockResolvedValue({
    id: "s1",
    name: "Aisyah",
    email: "aisyah@example.com",
    role: "MANAGER",
    active: true,
    passwordHash: await hashPassword("correct horse battery"),
  });
});

describe("login audit", () => {
  it("records a successful login against the staff member", async () => {
    await authorize({ email: "aisyah@example.com", password: "correct horse battery" });
    expect(create).toHaveBeenCalledWith({
      data: { action: "LOGIN_SUCCEEDED", actorId: "s1", entityType: "Staff", entityId: "s1", changes: undefined },
    });
  });

  it("records a failed login with the attempted email and no password", async () => {
    await authorize({ email: " Aisyah@Example.com ", password: "wrong-password" });
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({ action: "LOGIN_FAILED", detail: "aisyah@example.com" });
    expect(JSON.stringify(data)).not.toContain("wrong-password");
  });

  it("counts a wrong password against the account, and starts the count again after a right one", async () => {
    await authorize({ email: "aisyah@example.com", password: "wrong-password" });
    expect(recordFailedLogin).toHaveBeenCalledWith("s1");
    await authorize({ email: "aisyah@example.com", password: "correct horse battery" });
    expect(clearFailedLogins).toHaveBeenCalledWith("s1");
  });

  it("tells the person when the wrong password locks the account, or when it is already locked", async () => {
    recordFailedLogin.mockResolvedValue(true);
    await expect(authorize({ email: "aisyah@example.com", password: "wrong-password" })).rejects.toThrow("ACCOUNT_LOCKED");
    findUnique.mockResolvedValue({ id: "s1", name: "A", email: "a@example.com", role: "MANAGER", active: true, passwordHash: await hashPassword("correct horse battery"), lockedAt: new Date() });
    await expect(authorize({ email: "aisyah@example.com", password: "correct horse battery" })).rejects.toThrow("ACCOUNT_LOCKED");
  });
});
