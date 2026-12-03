/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef, useState } from "react";

export const LOGO_SRC = "/logo.png";
export const FIRM_NAME = "G.H.EE DAN RAKAN RAKAN";
export const PRODUCT_NAME = "GHEE SPACE";

type LogoStatus = "loading" | "loaded" | "missing";

// The firm's logo from public/logo.png. Until that file is uploaded the image
// is hidden and its slot stays blank — no placeholder graphic.
export function LogoImage({ className, onStatus }: { className: string; onStatus?: (status: LogoStatus) => void }) {
  const ref = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<LogoStatus>("loading");

  const update = (next: LogoStatus) => {
    setStatus(next);
    onStatus?.(next);
  };

  // The image may finish (or fail) before React attaches its handlers.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete) update(img.naturalWidth > 0 ? "loaded" : "missing");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === "missing") return null;
  return (
    <img
      ref={ref}
      src={LOGO_SRC}
      alt={FIRM_NAME}
      onLoad={() => update("loaded")}
      onError={() => update("missing")}
      style={status === "loaded" ? undefined : { visibility: "hidden" }}
      className={className}
    />
  );
}

export function BrandLogo({ variant }: { variant: "login" | "sidebar" }) {
  if (variant === "login") return <LoginBrand />;
  return <SidebarBrand />;
}

// Sidebar wordmark on a white panel. The logo slot only takes space once
// public/logo.png has loaded, so the name stays centred until then.
function SidebarBrand() {
  const [status, setStatus] = useState<LogoStatus>("loading");
  const hasLogo = status === "loaded";
  return (
    <div
      className={`flex items-center gap-2.5 rounded-md bg-white px-2.5 py-2 text-navy ${hasLogo ? "" : "justify-center"}`}
    >
      <div className={hasLogo ? "flex h-9 w-9 shrink-0 items-center justify-center" : "hidden"}>
        <LogoImage className="h-9 w-9 object-contain" onStatus={setStatus} />
      </div>
      <span className="font-brand text-lg font-bold tracking-[0.18em]">{PRODUCT_NAME}</span>
    </div>
  );
}

// Login wordmark for the navy panel. The logo sits on a white tile, which only
// appears once public/logo.png has loaded — otherwise nothing is shown.
function LoginBrand() {
  const [status, setStatus] = useState<LogoStatus>("loading");
  return (
    <div className="flex flex-col items-center gap-6 text-center md:items-start md:text-left">
      <div className={status === "loaded" ? "rounded-xl bg-white p-3 shadow-sm" : "hidden"}>
        <LogoImage className="h-16 w-auto object-contain md:h-20" onStatus={setStatus} />
      </div>
      <div className="flex flex-col items-center gap-4 md:items-start">
        <span className="font-brand text-5xl font-bold leading-[1.05] tracking-[0.18em] text-white md:text-6xl">
          <span className="block">GHEE </span>
          <span className="block text-gold">SPACE</span>
        </span>
        <span className="h-1 w-20 rounded-full bg-gold" aria-hidden />
      </div>
    </div>
  );
}
