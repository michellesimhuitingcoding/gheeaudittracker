// Next.js calls this once when the server starts. On the office computer there
// is no outside scheduler, so the app runs its own daily tasks. On Vercel the
// cron in vercel.json does it instead.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    const [{ startDaily }, { runDailyTasks }] = await Promise.all([
      import("@/lib/daily/scheduler"),
      import("@/lib/daily/tasks"),
    ]);
    startDaily(runDailyTasks);
  }
}
