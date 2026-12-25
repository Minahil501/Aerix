"use client";

// Sidebar collapse lives on <html data-sidebar>, set before paint by an inline script in the
// root layout, so a collapsed sidebar never flashes open. CSS (the `rail:` variant) reads the
// attribute; this store only tells React components (tooltips, toggle label) about it.
import { useSyncExternalStore } from "react";

import { SIDEBAR_KEY as KEY } from "./sidebar-script";

const EVENT = "aerix:sidebar";
const TABLET = "(48rem <= width < 64rem)"; // the sidebar is always the icon rail here
const DESKTOP = "(width >= 64rem)"; // here the user chooses

const isCollapsed = () => document.documentElement.dataset.sidebar === "collapsed";

function subscribe(onChange: () => void) {
  const queries = [window.matchMedia(TABLET), window.matchMedia(DESKTOP)];
  queries.forEach((q) => q.addEventListener("change", onChange));
  window.addEventListener(EVENT, onChange);
  return () => {
    queries.forEach((q) => q.removeEventListener("change", onChange));
    window.removeEventListener(EVENT, onChange);
  };
}

/** Whether the user collapsed the sidebar (desktop setting). */
export const useCollapsed = () => useSyncExternalStore(subscribe, isCollapsed, () => false);

const isRail = () =>
  window.matchMedia(TABLET).matches || (isCollapsed() && window.matchMedia(DESKTOP).matches);

/** Whether the sidebar shows icons only: a tablet-width screen, or collapsed by the user. */
export const useRail = () => useSyncExternalStore(subscribe, isRail, () => false);

export function toggleCollapsed() {
  const next = !isCollapsed();
  if (next) document.documentElement.dataset.sidebar = "collapsed";
  else delete document.documentElement.dataset.sidebar;
  try {
    localStorage.setItem(KEY, next ? "collapsed" : "expanded");
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}
