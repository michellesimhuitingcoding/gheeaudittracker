// Shared by the live notifications and the "Test pop-up" button.

// Two short tones, high then lower. Browsers allow sound only after the page
// has been clicked or typed in, so until then the popup is silent.
export function playChime(context: AudioContext) {
  const start = context.currentTime;
  for (const [frequency, offset] of [
    [880, 0],
    [660, 0.18],
  ]) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.2, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.3);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + 0.32);
  }
}

export type DesktopPopup = { id: string; title: string; message: string; href: string };

// A Windows pop-up, for when the app is behind another window or minimised. It stays until the person
// clicks or closes it; clicking brings the app forward and opens the record. `force` shows it even
// when the app is in front (used by the test button). Windows plays its own sound with it.
export function showDesktopPopup(item: DesktopPopup, force = false): boolean {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  if (!force && !document.hidden && document.hasFocus()) return false;
  try {
    const popup = new Notification(`Ghee Space: ${item.title}`, {
      body: item.message,
      tag: item.id,
      requireInteraction: true,
      silent: false,
      icon: "/logo-mark.png",
    });
    popup.onclick = () => {
      window.focus();
      popup.close();
      window.location.assign(item.href);
    };
    return true;
  } catch {
    // Some phones allow these only from a background worker; the in-app popup still shows.
    return false;
  }
}

// What is stopping pop-ups on this computer, in plain words; null when they can work.
export function popupBlocker(): string | null {
  if (typeof Notification === "undefined") return "This browser cannot show pop-ups.";
  if (!window.isSecureContext) {
    return "This address is not secure (http), so Chrome will not show pop-ups. Pop-ups work on localhost, or once the app is on https.";
  }
  if (Notification.permission === "denied") {
    return "Chrome is blocking pop-ups for this site. Click the padlock beside the address, set Notifications to Allow, then reload.";
  }
  return null;
}
