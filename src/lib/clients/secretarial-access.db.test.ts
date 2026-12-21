import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientListWhere } from "@/lib/clients/list";
import { secretarialListingWhere } from "@/lib/clients/permissions";
import { secretarialMaySeeClient, secretarialWorksOnClient } from "@/lib/clients/secretarial-access";
import { db } from "@/lib/db";

const tag = () => randomUUID().slice(0, 8);

describe("which companies Secretarial see", () => {
  it("lists only Sdn Bhd companies with the Secretarial service, and opens those and any with a job at Final review", async () => {
    const t = tag();
    const person = await db.staff.create({ data: { staffId: `S-${t}`, name: `Person ${t}`, email: `s-${t}@example.com`, role: "MANAGER", passwordHash: "x" } });
    const make = async (entityType: "SDN_BHD" | "PLT", services: ("AUDIT" | "SECRETARIAL")[], stage?: "IN_PROGRESS" | "FINAL_REVIEW") => {
      const client = await db.client.create({
        data: { name: `Co ${tag()}`, entityType, regNo: `R${tag()}`, fyeDay: 31, fyeMonth: 12, ownerId: person.id, services },
      });
      if (stage) await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage, createdById: person.id } });
      return client;
    };
    const ours = await make("SDN_BHD", ["AUDIT", "SECRETARIAL"], "IN_PROGRESS");
    const auditOnly = await make("SDN_BHD", ["AUDIT"], "IN_PROGRESS");
    const llp = await make("PLT", ["SECRETARIAL"]);
    const jobAtFinal = await make("SDN_BHD", ["AUDIT"], "FINAL_REVIEW");

    const ids = (
      await db.client.findMany({ where: clientListWhere(secretarialListingWhere, { state: "all" } as never, { includeTin: false }), select: { id: true } })
    ).map((row) => row.id);
    expect(ids).toContain(ours.id);
    expect(ids).not.toContain(auditOnly.id);
    expect(ids).not.toContain(llp.id);

    expect(await secretarialMaySeeClient(ours.id)).toBe(true);
    expect(await secretarialMaySeeClient(jobAtFinal.id)).toBe(true);
    // C1: every staff member reads a company's ordinary details, so these open too.
    expect(await secretarialMaySeeClient(auditOnly.id)).toBe(true);
    expect(await secretarialMaySeeClient(llp.id)).toBe(true);
    expect(await secretarialMaySeeClient("no-such-client")).toBe(false);
    expect(await secretarialWorksOnClient(auditOnly.id)).toBe(false);
    expect(await secretarialWorksOnClient(ours.id)).toBe(true);
  });
});
