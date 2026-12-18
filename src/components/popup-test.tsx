"use client";

import { useState } from "react";
import { playChime, popupBlocker, showDesktopPopup } from "@/components/popup-tools";

// Lets anyone check, in one click, that the pop-up and the sound work on this computer.
export function PopupTest() {
  const [result, setResult] = useState<string | null>(null);

  async function run() {
    const lines: string[] = [];
    // The chime needs a click first, which this button is.
    if (typeof AudioContext !== "undefined") {
      const context = new AudioContext();
      await context.resume();
      playChime(context);
      lines.push("The chime played. If you heard nothing, check the volume and that the tab is not muted.");
    } else {
      lines.push("This browser cannot play the chime.");
    }
    const blocker = popupBlocker();
    if (!blocker && Notification.permission === "default") await Notification.requestPermission();
    const after = popupBlocker();
    if (after) {
      lines.push(after);
    } else if (Notification.permission !== "granted") {
      lines.push("Pop-ups were not allowed. Press the button again and choose Allow.");
    } else if (showDesktopPopup({ id: "ghee-test", title: "Test pop-up", message: "Pop-ups and sound work on this computer.", href: "/notifications" }, true)) {
      lines.push("A pop-up was sent to your screen. Look at the bottom right of Windows.");
    }
    setResult(lines.join(" "));
  }

  return (
    <div className="flex flex-col gap-2 text-sm text-navy">
      <button type="button" onClick={() => void run()} className="self-start rounded-md border border-gold bg-white px-3 py-1.5 font-semibold text-navy hover:bg-alabaster">
        Test pop-up and sound
      </button>
      {result && <p role="status">{result}</p>}
    </div>
  );
}
