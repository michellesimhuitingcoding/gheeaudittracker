"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { playChime, showDesktopPopup } from "@/components/popup-tools";

type Popup = { id: string; kind: string; title: string; message: string; href: string; createdAt: string };
type Counts = { action: number; fyi: number };

const POLL_MS = 8000;
const MAX_TOASTS = 4;

// The bell with a live count, plus a popup (bottom right) for each new notification:
// a white card with a gold bar, a navy heading, a cobalt button and a close ×.
// It asks the server every few seconds; each popup is shown once.
export function NotificationCenter({ initial }: { initial: Counts }) {
  const [counts, setCounts] = useState<Counts>(initial);
  const [toasts, setToasts] = useState<Popup[]>([]);
  const seen = useRef(new Set<string>());
  const audio = useRef<AudioContext | null>(null);

  // Whether to offer the Windows pop-ups. Browsers offer them only on https, localhost or an address the
  // computer has been told to trust, and ask the person once, from a click.
  const [canAsk, setCanAsk] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setCanAsk(window.isSecureContext && typeof Notification !== "undefined" && Notification.permission === "default");
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Allow sound after the first click or key press.
  useEffect(() => {
    const arm = () => {
      if (!audio.current && typeof AudioContext !== "undefined") audio.current = new AudioContext();
      void audio.current?.resume();
    };
    window.addEventListener("pointerdown", arm, { once: true });
    window.addEventListener("keydown", arm, { once: true });
    return () => {
      window.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", arm);
    };
  }, []);

  // 4.30pm on a working day with nothing logged: one pop-up a day, here and on the desktop.
  function remindTimesheet(timesheet: { due: boolean; key: string } | undefined) {
    if (!timesheet?.due) return;
    const key = "ghee-timesheet-popup";
    try {
      if (window.localStorage.getItem(key) === timesheet.key) return;
      window.localStorage.setItem(key, timesheet.key);
    } catch {
      // Storage blocked: the popup then shows once per page load.
    }
    const item: Popup = {
      id: `timesheet-${timesheet.key}`,
      kind: "TIMESHEET_DUE",
      title: "Timesheet",
      message: "It is past 4.30pm and you have not logged any time today. Please fill in your timesheet.",
      href: "/timesheet#log-entry",
      createdAt: new Date().toISOString(),
    };
    showDesktopPopup(item);
    setToasts((current) => [item, ...current].slice(0, MAX_TOASTS));
    if (audio.current?.state === "running") playChime(audio.current);
  }

  useEffect(() => {
    let stopped = false;
    async function poll() {
      try {
        const response = await fetch("/api/notifications/unread", { cache: "no-store" });
        if (!response.ok || !response.headers.get("content-type")?.includes("json")) return;
        const data = (await response.json()) as { counts: Counts; items: Popup[]; timesheet?: { due: boolean; key: string } };
        if (stopped) return;
        setCounts(data.counts);
        remindTimesheet(data.timesheet);
        const fresh = data.items.filter((item) => !seen.current.has(item.id));
        if (fresh.length === 0) return;
        for (const item of fresh) {
          seen.current.add(item.id);
          showDesktopPopup(item);
        }
        setToasts((current) => [...fresh.reverse(), ...current].slice(0, MAX_TOASTS));
        void fetch("/api/notifications/shown", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: fresh.map((item) => item.id) }),
        });
        if (audio.current?.state === "running") playChime(audio.current);
      } catch {
        // Offline or signed out: try again at the next poll.
      }
    }
    const first = setTimeout(poll, 0);
    const timer = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // Flash the tab title while a popup is waiting, so it is noticed from another tab.
  const waiting = toasts.length;
  useEffect(() => {
    if (waiting === 0) return;
    const base = document.title;
    let on = false;
    const timer = setInterval(() => {
      on = !on;
      document.title = on ? `(${waiting}) New notification` : base;
    }, 1000);
    return () => {
      clearInterval(timer);
      document.title = base;
    };
  }, [waiting]);

  const total = counts.action + counts.fyi;
  const tab = counts.action === 0 && counts.fyi > 0 ? "?tab=fyi" : "";

  return (
    <>
      {canAsk && (
        <button
          type="button"
          onClick={() => void Notification.requestPermission().then(() => setCanAsk(false))}
          className="rounded-md border border-gold bg-white px-3 py-1 text-xs font-semibold text-navy hover:bg-alabaster"
        >
          Turn on pop-ups
        </button>
      )}
      <Link
        href={`/notifications${tab}`}
        aria-label={total > 0 ? `Notifications: ${total} open` : "Notifications: nothing needs attention"}
        className="relative inline-flex text-navy"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-6 w-6" aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {total > 0 && (
          <span
            className={`absolute -right-2 -top-1 rounded-full px-1.5 text-xs font-semibold ${
              counts.action > 0 ? "bg-gold text-navy" : "bg-navy/60 text-white"
            }`}
          >
            {total}
          </span>
        )}
      </Link>

      {toasts.length > 0 && (
        <div aria-live="polite" className="pointer-events-none fixed right-4 top-16 z-50 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 [&>*]:pointer-events-auto">
          {toasts.map((toast) => (
            <div key={toast.id} role="status" className="overflow-hidden rounded-md border border-l-4 border-line border-l-gold bg-white shadow-lg">
              <div className="flex items-center justify-between gap-2 bg-navy px-3 py-2 text-xs font-bold uppercase tracking-wider text-white">
                <span className="truncate">{toast.title}</span>
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
                  className="text-lg leading-none hover:text-gold"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-col gap-3 p-3">
                <p className="text-sm text-navy">{toast.message}</p>
                <Link
                  href={toast.href}
                  onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
                  className="self-start rounded-md bg-cobalt px-4 py-1.5 text-sm font-semibold text-white hover:bg-navy"
                >
                  Open
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
