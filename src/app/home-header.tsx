import type { Festive } from "@/lib/home/festive";

const hourInMyt = (now: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", hour12: false }).format(now)) % 24;
const dateLabel = (now: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "long", day: "numeric", month: "long" }).format(now);

export const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

// One friendly sentence about the day.
export function dayLine(todo: number): string {
  if (todo === 0) return "All clear today.";
  if (todo === 1) return "One thing to do first.";
  return `${todo} things to do first.`;
}

export function HomeHeader({ viewer, todo, note, festive, now = new Date() }: { viewer: { name: string }; todo: number; note?: string; festive?: Festive | null; now?: Date }) {
  return (
    <section aria-label="Welcome">
      <div>
        <h2 className="text-2xl font-bold text-navy">
          {greeting(hourInMyt(now))}, {viewer.name}
        </h2>
        <p className="text-base text-navy/80">
          {dateLabel(now)} · {note ?? dayLine(todo)}
        </p>
        {festive && (
          <p className="mt-2 inline-flex flex-wrap items-center gap-x-2 rounded-full border border-gold bg-gold/15 px-4 py-1.5 text-sm text-navy">
            <span aria-hidden>{festive.icon}</span>
            <strong>{festive.wish}!</strong>
            <span className="text-navy/80">{festive.line}</span>
          </p>
        )}
      </div>
    </section>
  );
}
