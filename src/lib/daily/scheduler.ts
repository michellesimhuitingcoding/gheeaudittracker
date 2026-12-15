import { todayInMyt } from "@/lib/format";

// How often to check whether a new day has started. A failed run is retried
// at the next check.
export const CHECK_EVERY_MS = 15 * 60 * 1000;

// Runs `task` straight away and then once per Malaysian day, for as long as
// the server is running. Returns a function that stops it.
export function startDaily(task: () => Promise<unknown>): () => void {
  let doneFor: string | null = null;
  let running = false;

  async function check() {
    const today = todayInMyt();
    if (running || doneFor === today) return;
    running = true;
    try {
      await task();
      doneFor = today;
    } catch (error) {
      process.emitWarning(`Daily tasks failed; will try again shortly. ${error}`);
    } finally {
      running = false;
    }
  }

  // Not awaited: the server must not wait for the database before it starts.
  const first = setTimeout(check, 0);
  const repeat = setInterval(check, CHECK_EVERY_MS);
  return () => {
    clearTimeout(first);
    clearInterval(repeat);
  };
}
