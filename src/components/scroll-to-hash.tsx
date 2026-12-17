"use client";

import { useEffect } from "react";

export function ScrollToHash() {
  useEffect(() => {
    const go = () => window.location.hash && document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  return null;
}
