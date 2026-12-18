import type { Role } from "@/generated/prisma/enums";
import { markNoticeReadAction, postNoticeAction, removeNoticeAction } from "@/app/notice-actions";
import { NoticeForm } from "@/app/notice-form";
import { secondaryButtonClass } from "@/components/ui";
import { formatDate, todayDate } from "@/lib/deadlines";
import { NOTICE_MAX_DAYS, activeNotices, canPostNotices } from "@/lib/notices/service";

// Messages from the Master Admin, at the top of Home. Staff mark a notice as read to put it away;
// the Master Admin sees every notice that is up, can remove one, and writes a new one here.
export async function Notices({ viewer }: { viewer: { id: string; role: Role } }) {
  const notices = await activeNotices(viewer);
  const admin = canPostNotices(viewer.role);
  if (notices.length === 0 && !admin) return null;
  const today = todayDate();

  return (
    <section aria-label="Notices" className="flex flex-col gap-3">
      {notices.map((notice) => (
        <div key={notice.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border-2 border-gold bg-gold/15 px-4 py-3 text-navy">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs font-bold uppercase tracking-wider text-gold-ink">Notice from {notice.postedBy}</span>
            <p className="whitespace-pre-line break-words text-sm font-medium">{notice.text}</p>
            <span className="text-xs text-navy/70">Shown until {formatDate(notice.endsOn)}</span>
          </div>
          {admin ? (
            <form action={removeNoticeAction.bind(null, notice.id)}>
              <button type="submit" className={secondaryButtonClass}>
                Remove
              </button>
            </form>
          ) : (
            <form action={markNoticeReadAction.bind(null, notice.id)}>
              <button type="submit" className={secondaryButtonClass}>
                Got it
              </button>
            </form>
          )}
        </div>
      ))}
      {admin && (
        <details className="rounded-lg border border-line bg-white p-3 text-sm text-navy">
          <summary className="cursor-pointer font-medium text-cobalt underline">Post a notice for everyone</summary>
          <div className="mt-3">
            <NoticeForm action={postNoticeAction} today={today.toISOString().slice(0, 10)} last={new Date(today.getTime() + NOTICE_MAX_DAYS * 86_400_000).toISOString().slice(0, 10)} />
          </div>
        </details>
      )}
    </section>
  );
}
