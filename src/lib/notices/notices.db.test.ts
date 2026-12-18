import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { activeNotices, markNoticeRead, postNotice, removeNotice } from "@/lib/notices/service";

type Person = { id: string; role: Role };
let admin: Person, manager: Person, junior: Person;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `N-${id}`, name: `N ${role} ${id}`, email: `n-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const plus = (days: number) => new Date(Date.parse(`${todayInMyt()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  [admin, manager, junior] = await Promise.all([staff("MASTER_ADMIN"), staff("MANAGER"), staff("JUNIOR_1")]);
});

describe("notices (database)", () => {
  it("is posted and removed only by the Master Admin, and logged", async () => {
    const started = new Date();
    const text = `Office closed Friday ${randomUUID().slice(0, 6)}`;
    expect(await postNotice(manager, { text, endsOn: plus(3) })).toMatchObject({ ok: false });
    expect(await postNotice(admin, { text: "  ", endsOn: plus(3) })).toMatchObject({ ok: false });
    expect(await postNotice(admin, { text, endsOn: plus(-1) })).toMatchObject({ ok: false });
    expect(await postNotice(admin, { text, endsOn: plus(91) })).toMatchObject({ ok: false });
    expect(await postNotice(admin, { text: "x".repeat(301), endsOn: plus(3) })).toMatchObject({ ok: false });
    expect(await postNotice(admin, { text, endsOn: plus(3) })).toMatchObject({ ok: true });
    const notice = await db.notice.findFirstOrThrow({ where: { text } });
    expect(await db.auditLog.count({ where: { action: "NOTICE_POSTED", entityId: notice.id, at: { gte: started } } })).toBe(1);

    expect((await activeNotices(junior)).map((row) => row.id)).toContain(notice.id);
    await markNoticeRead(junior.id, notice.id);
    await markNoticeRead(junior.id, notice.id);
    expect((await activeNotices(junior)).map((row) => row.id)).not.toContain(notice.id);
    expect((await activeNotices(manager)).map((row) => row.id)).toContain(notice.id);
    expect((await activeNotices(admin)).find((row) => row.id === notice.id)).toMatchObject({ read: false });

    expect(await removeNotice(manager, notice.id)).toMatchObject({ ok: false });
    expect(await removeNotice(admin, notice.id)).toMatchObject({ ok: true });
    expect(await removeNotice(admin, notice.id)).toMatchObject({ ok: false });
    expect((await activeNotices(manager)).map((row) => row.id)).not.toContain(notice.id);
    expect(await db.auditLog.count({ where: { action: "NOTICE_REMOVED", entityId: notice.id, at: { gte: started } } })).toBe(1);
  });

  it("stops showing a notice after its last day", async () => {
    const old = await db.notice.create({ data: { text: "Old", endsOn: new Date(`${plus(-1)}T00:00:00Z`), postedById: admin.id } });
    const today = await db.notice.create({ data: { text: "Today", endsOn: new Date(`${plus(0)}T00:00:00Z`), postedById: admin.id } });
    const ids = (await activeNotices(manager)).map((row) => row.id);
    expect(ids).not.toContain(old.id);
    expect(ids).toContain(today.id);
  });
});
