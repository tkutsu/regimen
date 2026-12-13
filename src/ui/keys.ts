import { useEffect } from "react";

/**
 * Keyboard use, the same on every screen: Tab and Shift+Tab, or End and Home, switch screens, the arrows
 * move between the controls on the screen by where they are. Up and Down go to the
 * nearest row above or below, staying in the same column; Left and Right move along
 * the row and on past its ends to the next or previous row, and leave a text field only
 * from its start or end; in a note, so do Up and Down. Down past the last control comes
 * to the screen's tab, where Left and Right switch screens, then to the first control
 * again; Up goes round the other way. Left and Right past the ends go straight to the
 * other end. A select passes the arrows on too, and opens with Space or
 * Enter to change its value. An open dialog keeps the arrows looping inside it and Tab to
 * itself. Enter with nothing selected
 * presses the screen's [data-enter] control. Page Up and Down scroll the screen or dialog
 * by half its height and select the first control wholly in view, or at the bottom the last.
 */

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])";
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/** The dialog on top, or the screen with its tabs. */
function scope() {
  const dialogs = document.querySelectorAll<HTMLElement>("[aria-modal='true']");
  return dialogs[dialogs.length - 1] ?? document.querySelector<HTMLElement>("[data-app]");
}

/** Arrows that the focused control needs for itself. */
function ownsArrow(el: Element, key: string) {
  // A select opens with Space or Enter and takes its arrows in the open list.
  const note = el instanceof HTMLTextAreaElement;
  if (!note && !(el instanceof HTMLInputElement)) return false;
  const sideways = key === "ArrowLeft" || key === "ArrowRight";
  if (!note && el.type === "range") return sideways;
  // A text field keeps the arrows that move its caret, until the caret is at that end. Up on
  // a note's first line moves the caret to its start, so the next Up leaves; Down likewise.
  const { selectionStart: start, selectionEnd: end } = el;
  if (start === null || (!sideways && !note)) return false;
  if (start !== end) return true;
  return key === "ArrowLeft" || key === "ArrowUp" ? start > 0 : start < el.value.length;
}

/** A control in focus, counting the charts, which are SVG. */
function control(el: EventTarget | null): el is HTMLElement | SVGElement {
  return (el instanceof HTMLElement || el instanceof SVGElement) && el !== document.body;
}

/** Enter landed on nothing the arrows selected: no focus, or a button the mouse left it on. */
function unselected(el: EventTarget | null) {
  return el === document.body || (el instanceof HTMLButtonElement && !document.documentElement.hasAttribute("data-keys"));
}

/** What Page Up and Down scroll: the scrolling area holding the focus, or else the screen's tallest. */
function scroller(root: HTMLElement) {
  const boxes = [...root.querySelectorAll<HTMLElement>("*")].filter((el) => {
    const { overflowY } = getComputedStyle(el);
    return (overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight && !el.closest("[role='listbox']");
  });
  return boxes.findLast((el) => el.contains(document.activeElement)) ?? boxes.sort((a, b) => b.clientHeight - a.clientHeight)[0];
}

type Box = { el: HTMLElement; r: DOMRect };
const midX = (r: DOMRect) => r.left + r.width / 2;
/** The box closest to column `x`. */
const nearest = (boxes: Box[], x: number) => boxes.sort((p, q) => Math.abs(midX(p.r) - x) - Math.abs(midX(q.r) - x))[0]?.el;

/** The nearest row of boxes below `a`, or above it. */
function rowBeyond(boxes: Box[], a: DOMRect, down: boolean) {
  const beyond = boxes.filter(({ r }) => (down ? r.top >= a.bottom - 4 : r.bottom <= a.top + 4));
  if (!beyond.length) return [];
  const edge = down ? Math.min(...beyond.map(({ r }) => r.top)) : Math.max(...beyond.map(({ r }) => r.bottom));
  return beyond.filter(({ r }) => (down ? r.top <= edge + 12 : r.bottom >= edge - 12));
}

/** The control the arrow points at from `from`'s box, or the first or last without one. */
function target(items: HTMLElement[], from: Element | undefined, key: string) {
  const boxes = items.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && r.height > 0);
  const forward = key === "ArrowDown" || key === "ArrowRight";
  if (!from) return (forward ? boxes[0] : boxes.at(-1))?.el;
  const a = from.getBoundingClientRect();
  const others = boxes.filter(({ el }) => el !== from);

  if (key === "ArrowLeft" || key === "ArrowRight") {
    // Same row: boxes that overlap this one vertically.
    const row = others.filter(({ r }) => r.top < a.bottom - 2 && r.bottom > a.top + 2);
    const side = row.filter(({ r }) => (forward ? midX(r) > midX(a) : midX(r) < midX(a)));
    if (side.length) return nearest(side, midX(a));
    // Past the row's end, on to the next row's start; before its start, back to the previous row's end.
    return nearest(rowBeyond(others, a, forward), forward ? -Infinity : Infinity);
  }
  return nearest(rowBeyond(others, a, forward), midX(a));
}

export function useKeys<T extends string>(tabs: readonly T[], tab: T, setTab: (tab: T) => void) {
  useEffect(() => {
    // Where the arrows start from after Enter blurs a field.
    let last: HTMLElement | SVGElement | undefined;
    const onFocus = (e: FocusEvent) => {
      if (control(e.target)) last = e.target;
    };
    const onPointer = () => document.documentElement.removeAttribute("data-keys");

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const root = scope();
      if (!root) return;
      const dialog = root.getAttribute("aria-modal") === "true";

      if (e.key === "Tab") {
        e.preventDefault();
        document.documentElement.setAttribute("data-keys", "");
        if (dialog) {
          // Around the dialog's own controls, never out to the screen behind it.
          const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length);
          const i = items.indexOf(document.activeElement as HTMLElement);
          const next = i < 0 ? (e.shiftKey ? items.at(-1) : items[0]) : items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length];
          next?.focus();
          return;
        }
        const i = tabs.indexOf(tab);
        (document.activeElement as HTMLElement | null)?.blur();
        setTab(tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]);
        return;
      }
      if ((e.key === "PageUp" || e.key === "PageDown") && !(e.target instanceof HTMLTextAreaElement)) {
        const box = scroller(root);
        if (!box) return;
        e.preventDefault();
        // Where the half-page scroll will end, and the first control wholly in view there.
        const top = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + (e.key === "PageUp" ? -0.5 : 0.5) * box.clientHeight));
        const shift = top - box.scrollTop;
        const view = box.getBoundingClientRect();
        const shown = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0 && r.top - shift >= view.top && r.bottom - shift <= view.bottom)
          .sort((p, q) => p.r.top - q.r.top || p.r.left - q.r.left);
        // Already at the bottom, Page Down goes on to the last control instead.
        const next = (e.key === "PageDown" && shift === 0 ? shown.at(-1) : shown[0])?.el;
        if (next) {
          document.documentElement.setAttribute("data-keys", "");
          next.focus({ preventScroll: true });
        }
        box.scrollTo({ top, behavior: e.repeat ? "instant" : "smooth" });
        return;
      }
      // Home and End step to the previous and next screen, but stay a text field's or select's own.
      const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if ((e.key === "Home" || e.key === "End") && !dialog && !field && !e.shiftKey) {
        e.preventDefault();
        const next = tabs[(tabs.indexOf(tab) + (e.key === "Home" ? tabs.length - 1 : 1)) % tabs.length];
        const onTab = Boolean((document.activeElement as HTMLElement | null)?.dataset?.tab);
        if (!onTab) (document.activeElement as HTMLElement | null)?.blur();
        setTab(next);
        if (onTab) document.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
        return;
      }
      if (e.key === "Enter" && !dialog && !e.repeat && unselected(e.target)) {
        const primary = root.querySelector<HTMLElement>("[data-enter]");
        if (!primary) return;
        e.preventDefault();
        primary.click();
        return;
      }
      if (!ARROWS.includes(e.key) || e.shiftKey) return;

      const active = document.activeElement;
      const focused = control(active) ? active : undefined;
      if (focused && ownsArrow(focused, e.key)) return;
      if (focused?.dataset.tab && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const next = tabs[(tabs.indexOf(tab) + (e.key === "ArrowLeft" ? tabs.length - 1 : 1)) % tabs.length];
        setTab(next);
        document.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
        return;
      }
      // The tabs sit at the page's bottom edge, so they'd be nearer than rows scrolled out
      // of view below: the arrows reach them only past the screen's end.
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[data-tabs]"));
      const onTab = Boolean(focused?.dataset.tab);
      const from = !onTab && focused && root.contains(focused) ? focused : !onTab && last?.isConnected && root.contains(last) && !last.dataset.tab ? last : undefined;
      // The controls loop: past either end, Up and Down pass the screen's tab, below them all,
      // on the way round; Left and Right go straight to the other end. A dialog has no tab.
      const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
      const tabButton = dialog || !vertical ? undefined : document.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
      const next = !from ? target(items, undefined, e.key) : (target(items, from, e.key) ?? tabButton ?? target(items, undefined, e.key));
      if (!next) return;
      e.preventDefault();
      document.documentElement.setAttribute("data-keys", "");
      next.focus();
      next.scrollIntoView({ block: "nearest" });
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [tabs, tab, setTab]);
}
