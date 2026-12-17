import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { raiseDeadlineReminders } from "@/lib/notifications/deadlines";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";

const tag = () => randomUUID().slice(0, 8);

describe("MITRS reminder (database)", () => {
  it("reminds the person in charge 30 days after the return is due, once it is filed", async () => {
    const id = tag();
    const senior = await db.staff.create({
      data: { staffId: `R-${id}`, name: "Mitrs Senior", email: `r-${id}@example.com`, role: "SENIOR_1", passwordHash: "x" },
    });
    const client = await db.client.create({
      data: { name: `Mitrs Co ${tag()}`, entityType: "PLT", fyeDay: 31, fyeMonth: 12, ownerId: senior.id, seniorId: senior.id, services: ["TAX"] },
    });
    const job = await db.taxJob.create({
      data: { clientId: client.id, form: "FORM_PT", periodEnd: new Date("2030-12-31"), dueDate: new Date("2031-07-31"), stage: "FILED", createdById: senior.id },
    });

    // E-filing cut-off 31 August 2031, so MITRS is due 30 September; a week before, the first reminder goes out.
    await raiseDeadlineReminders(new Date("2031-09-25T04:00:00Z"), DEFAULT_SETTINGS);
    const rows = await db.notification.findMany({ where: { taxJobId: job.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipientId: senior.id });
    expect(rows[0].message).toContain("MITRS for Form PT is due in 5 days");
  });
});
