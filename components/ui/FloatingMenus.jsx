"use client";

import { useEffect } from "react";

const MARGIN = 8; // never closer than this to a screen edge
const GAP = 6; // space between the toggle and the menu
const MIN_HEIGHT = 120;

/** The element the menu used to sit against: its nearest positioned ancestor (what `absolute` measured from). */
function anchorOf(menu) {
  let node = menu.parentElement;
  while (node && node !== document.body && getComputedStyle(node).position === "static") node = node.parentElement;
  return node && node !== document.body ? node : menu.parentElement;
}

/**
 * `position: fixed` is measured from the viewport, unless an ancestor has a transform / filter / backdrop-filter
 * (then from that ancestor). Returns that ancestor's offset so the coordinates can be corrected.
 */
function fixedOrigin(menu) {
  for (let node = menu.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    const s = getComputedStyle(node);
    const makesBlock =
      s.transform !== "none" ||
      s.filter !== "none" ||
      (s.backdropFilter && s.backdropFilter !== "none") ||
      s.perspective !== "none" ||
      /transform|filter|perspective/.test(s.willChange) ||
      /paint|layout|strict|content/.test(s.contain);
    if (makesBlock) {
      const rect = node.getBoundingClientRect();
      return { x: rect.left + node.clientLeft, y: rect.top + node.clientTop };
    }
  }
  return { x: 0, y: 0 };
}

const set = (el, prop, value) => el.style.setProperty(prop, value, "important");

/** Places one open menu below its toggle (or above when there is more room there), inside the screen. */
function place(menu) {
  const anchor = anchorOf(menu);
  if (!anchor) return;
  const a = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;

  set(menu, "position", "fixed");
  set(menu, "right", "auto");
  set(menu, "bottom", "auto");
  set(menu, "margin", "0");
  set(menu, "max-width", `${vw - MARGIN * 2}px`);
  set(menu, "overflow-y", "auto");
  set(menu, "overscroll-behavior", "contain");

  const width = Math.min(menu.offsetWidth, vw - MARGIN * 2);
  const natural = menu.scrollHeight;
  const below = vh - a.bottom - GAP - MARGIN;
  const above = a.top - GAP - MARGIN;
  const up = natural > below && above > below;
  const maxHeight = Math.max(MIN_HEIGHT, up ? above : below);
  const height = Math.min(natural, maxHeight);

  // Menus open from the toggle's right edge unless they were written to open from the left (left-0).
  const fromLeft = menu.classList.contains("left-0") && !menu.classList.contains("right-0");
  let left = fromLeft ? a.left : a.right - width;
  left = Math.min(Math.max(MARGIN, left), vw - width - MARGIN);
  const top = up ? a.top - GAP - height : a.bottom + GAP;

  const origin = fixedOrigin(menu);
  set(menu, "top", `${top - origin.y}px`);
  set(menu, "left", `${left - origin.x}px`);
  set(menu, "max-height", `${maxHeight}px`);
  set(menu, "transform-origin", `${fromLeft ? "left" : "right"} ${up ? "bottom" : "top"}`);
}

/**
 * Every dropdown and ⋯ menu in the app uses the `.menu-popover` style. Positioned in the normal way they get cut
 * off by any parent with overflow hidden/auto (tables, Kanban columns, panels) and by the screen edges. This keeps
 * each open one fixed to the screen instead: it flips up when there is no room below, stays inside the screen and
 * scrolls when it is taller than the space. Mounted once in the app shell; menus need no changes.
 */
export default function FloatingMenus() {
  useEffect(() => {
    let frame = 0;
    const placeAll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => document.querySelectorAll(".menu-popover").forEach(place));
    };

    const observer = new MutationObserver((mutations) => {
      const opened = mutations.some((m) =>
        [...m.addedNodes].some((n) => n.nodeType === 1 && (n.classList.contains("menu-popover") || n.querySelector?.(".menu-popover"))),
      );
      if (opened) placeAll();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", placeAll);
    window.addEventListener("scroll", placeAll, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", placeAll);
      window.removeEventListener("scroll", placeAll, true);
    };
  }, []);

  return null;
}
