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

export function HomeHeader({ viewer, todo, festive, now = new Date() }: { viewer: { name: string }; todo: number; festive?: Festive | null; now?: Date }) {
  return (
    <section aria-label="Welcome" className="flex flex-col gap-4">
      {festive && (
        <div className="flex items-center gap-4 rounded-xl border-2 border-gold bg-gradient-to-r from-gold/25 to-white px-5 py-4 text-navy">
          <span aria-hidden className="text-4xl">
            {festive.icon}
          </span>
          <div>
            <p className="text-xl font-bold">{festive.wish}!</p>
            <p className="text-sm text-navy/80">{festive.line}</p>
          </div>
        </div>
      )}
      <div>
        <h2 className="text-2xl font-bold text-navy">
          {greeting(hourInMyt(now))}, {viewer.name.split(" ")[0]}
        </h2>
        <p className="text-base text-navy/75">
          {dateLabel(now)} · {dayLine(todo)}
        </p>
      </div>
    </section>
  );
}
