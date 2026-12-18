/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef, useState } from "react";

// The full logo with the firm's name, and the GHE letters on their own for small spaces.
export const LOGO_SRC = "/logo.png";
export const LOGO_MARK_SRC = "/logo-mark.png";
export const FIRM_NAME = "G.H.EE DAN RAKAN RAKAN";
export const PRODUCT_NAME = "GHEE SPACE";

type LogoStatus = "loading" | "loaded" | "missing";

// The firm's logo from the public folder. Until that file is there the image
// is hidden and its slot stays blank — no placeholder graphic.
export function LogoImage({
  src = LOGO_MARK_SRC,
  className,
  onStatus,
}: {
  src?: string;
  className: string;
  onStatus?: (status: LogoStatus) => void;
}) {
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
      src={src}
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

// "GHEE" large and "SPACE" a little smaller, side by side.
function WordMark() {
  return (
    <span aria-label={PRODUCT_NAME} className="font-brand font-bold leading-none tracking-[0.18em]">
      <span className="text-xl">GHEE</span> <span className="text-xs">SPACE</span>
    </span>
  );
}

// Sidebar wordmark on a white panel: the GHE letters above the product name.
function SidebarBrand() {
  const [status, setStatus] = useState<LogoStatus>("loading");
  return (
    <div className="flex flex-col items-center gap-1 rounded-md bg-white px-2.5 py-2 text-navy">
      <div className={status === "loaded" ? "flex justify-center" : "hidden"}>
        <LogoImage className="h-12 w-auto object-contain" onStatus={setStatus} />
      </div>
      {/* The logo is enough; the name shows only if the logo file cannot be found. */}
      {status === "missing" && <WordMark />}
    </div>
  );
}

// The firm's full logo across the top of the login and password pages.
export function FirmLogoBanner() {
  const [status, setStatus] = useState<LogoStatus>("loading");
  return (
    <div className={status === "loaded" ? "w-full max-w-4xl rounded-2xl border border-line bg-white px-6 py-4" : "hidden"}>
      <LogoImage src={LOGO_SRC} className="mx-auto h-auto w-full max-w-2xl" onStatus={setStatus} />
    </div>
  );
}

// Login wordmark for the navy panel.
function LoginBrand() {
  return (
    <div className="flex flex-col items-center gap-4 text-center md:items-start md:text-left">
      <span aria-label={PRODUCT_NAME} className="font-brand font-bold leading-[1.05] tracking-[0.18em] text-white">
        <span className="block text-6xl md:text-7xl">GHEE</span>
        <span className="block text-4xl text-gold md:text-5xl">SPACE</span>
      </span>
      <span className="h-1 w-20 rounded-full bg-gold" aria-hidden />
    </div>
  );
}
