// A festive greeting for Home, taken from the firm's own public holiday list (Rates & holidays), so the
// moving lunar dates are never typed in twice. It shows from three days before a festival until the day itself.
export type Festive = { icon: string; wish: string; line: string };

const FESTIVALS: { match: RegExp; icon: string; wish: string }[] = [
  { match: /chinese new year|tahun baru cina/i, icon: "🧧", wish: "Gong Xi Fa Cai" },
  { match: /aidilfitri|hari raya puasa|hari raya aidil fitri/i, icon: "🌙", wish: "Selamat Hari Raya" },
  { match: /aidiladha|hari raya haji|hari raya korban/i, icon: "🕌", wish: "Selamat Hari Raya Aidiladha" },
  { match: /deepavali|diwali/i, icon: "🪔", wish: "Happy Deepavali" },
  { match: /christmas|krismas/i, icon: "🎄", wish: "Merry Christmas" },
  { match: /gawai/i, icon: "🌾", wish: "Selamat Hari Gawai" },
  { match: /malaysia day|hari malaysia/i, icon: "🇲🇾", wish: "Selamat Hari Malaysia" },
  { match: /merdeka|national day|hari kebangsaan/i, icon: "🇲🇾", wish: "Selamat Hari Merdeka" },
  { match: /wesak|vesak/i, icon: "🪷", wish: "Happy Wesak Day" },
  { match: /new year'?s day|tahun baru(?! cina)/i, icon: "🎆", wish: "Happy New Year" },
];
const AHEAD_DAYS = 3;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function festiveFor(holidays: { date: string; name: string }[], today: string): Festive | null {
  const upcoming = holidays
    .map((holiday) => ({ ...holiday, in: daysBetween(today, holiday.date) }))
    .filter((holiday) => holiday.in >= 0 && holiday.in <= AHEAD_DAYS)
    .sort((a, b) => a.in - b.in);
  for (const holiday of upcoming) {
    const festival = FESTIVALS.find((entry) => entry.match.test(holiday.name));
    if (!festival) continue;
    const line =
      holiday.in === 0
        ? `Today is ${holiday.name}. Enjoy it.`
        : `${holiday.name} is ${holiday.in === 1 ? "tomorrow" : `in ${holiday.in} days`}. Plan your jobs around it.`;
    return { icon: festival.icon, wish: festival.wish, line };
  }
  return null;
}
