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
  if (variant === "login") {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-16 items-center justify-center">
          <LogoImage className="h-16 w-auto object-contain" />
        </div>
        <div className="flex flex-col gap-0.5 text-navy">
          <span className="text-sm font-semibold tracking-wide">{FIRM_NAME}</span>
          <span className="text-lg font-bold tracking-[0.2em]">{PRODUCT_NAME}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 rounded-md bg-white px-2.5 py-2 text-navy">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center">
        <LogoImage className="h-9 w-9 object-contain" />
      </div>
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[11px] font-semibold tracking-wide">{FIRM_NAME}</span>
        <span className="text-sm font-bold tracking-[0.18em]">{PRODUCT_NAME}</span>
      </div>
    </div>
  );
}
