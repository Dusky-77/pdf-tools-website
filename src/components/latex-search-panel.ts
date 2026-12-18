import type { EditorState } from "@codemirror/state";
import {
  runScopeHandlers,
  type EditorView,
  type Panel,
  type ViewUpdate,
} from "@codemirror/view";
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";

/**
 * Custom, fully animated search/replace panel for the LaTeX editor (Mod-f).
 *
 * CodeMirror's stock panel snaps in and out with no motion and its layout is
 * a single cramped row. This implementation keeps CodeMirror's search state
 * and commands as the source of truth (so regex, match case, whole word,
 * select-all, replace, replace-all and F3 / Mod-g all behave identically)
 * but renders its own DOM so the whole panel, rows, buttons and option chips
 * can animate smoothly — including a height collapse on close instead of
 * vanishing instantly.
 */

type IconName = "search" | "replace" | "up" | "down" | "close" | "check";

const ICON_PATHS: Record<IconName, string> = {
  search:
    '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>',
  replace:
    '<path d="M4 8h12"/><path d="m12 4 4 4-4 4"/><path d="M20 16H8"/><path d="m12 12-4 4 4 4"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};

function icon(name: IconName, className = "lp-icon"): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = className;
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
  return span;
}

type ButtonOptions = {
  name: string;
  className?: string;
  text?: string;
  icon?: IconName;
  ariaLabel?: string;
  tooltip?: string;
};

function button({
  name,
  className = "lp-btn",
  text,
  icon: iconName,
  ariaLabel,
  tooltip,
}: ButtonOptions): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.name = name;
  el.className = className;
  if (ariaLabel) el.setAttribute("aria-label", ariaLabel);
  if (tooltip) el.dataset.tooltip = tooltip;
  if (iconName) el.appendChild(icon(iconName));
  if (text) {
    const label = document.createElement("span");
    label.textContent = text;
    el.appendChild(label);
  }
  return el;
}

type MatchInfo =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "none" }
  | { kind: "some"; current: number; total: number; capped: boolean };

// Counting every match in a 400 KB document on every keystroke would be
// wasteful, so stop at this many and show "500+".
const MATCH_COUNT_CAP = 500;

function getMatchInfo(state: EditorState, query: SearchQuery): MatchInfo {
  if (!query.search) return { kind: "empty" };
  if (!query.valid) return { kind: "invalid" };
  const selection = state.selection.main;
  let total = 0;
  let current = 0;
  let capped = false;
  try {
    const iter = query.getCursor(state);
    for (let next = iter.next(); !next.done; next = iter.next()) {
      total += 1;
      if (next.value.from === selection.from && next.value.to === selection.to) {
        current = total;
      }
      if (total >= MATCH_COUNT_CAP) {
        capped = true;
        break;
      }
    }
  } catch {
    return { kind: "invalid" };
  }
  if (total === 0) return { kind: "none" };
  return { kind: "some", current, total, capped };
}

function statusTextFor(info: MatchInfo): string {
  switch (info.kind) {
    case "empty":
      return "";
    case "invalid":
      return "Invalid regex";
    case "none":
      return "No matches";
    case "some":
      if (info.capped) return `${info.total}+ matches`;
      if (info.current > 0) return `${info.current} of ${info.total}`;
      return `${info.total} ${info.total === 1 ? "match" : "matches"}`;
  }
}

export function createLatexSearchPanel(
  view: EditorView,
  registerClose: (close: (() => void) | null) => void
): Panel {
  let query = getSearchQuery(view.state);
  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canAnimate =
    !prefersReduced && typeof HTMLElement.prototype.animate === "function";

  let destroyed = false;
  let closing = false;
  let openAnimations: Animation[] = [];
  let lastStatusText = "";
  let lastInvalid = false;

  const dom = document.createElement("div");
  dom.className = "cm-search lp-search";
  dom.setAttribute("role", "search");
  dom.setAttribute("aria-label", "Find and replace");

  // ── Find row ──────────────────────────────────────────────────────────
  const searchField = document.createElement("input");
  searchField.type = "text";
  searchField.className = "lp-search-input";
  searchField.name = "search";
  searchField.placeholder = "Find";
  searchField.setAttribute("aria-label", "Find");
  searchField.setAttribute("main-field", "true");
  searchField.setAttribute("autocomplete", "off");
  searchField.setAttribute("autocorrect", "off");
  searchField.setAttribute("autocapitalize", "off");
  searchField.setAttribute("spellcheck", "false");
  searchField.value = query.search;

  const statusEl = document.createElement("span");
  statusEl.className = "lp-search-status";
  statusEl.setAttribute("aria-live", "polite");

  const findField = document.createElement("div");
  findField.className = "lp-search-field";
  findField.dataset.lpAnim = "";
  findField.append(icon("search", "lp-icon lp-search-field-icon"), searchField, statusEl);

  const prevBtn = button({
    name: "prev",
    icon: "up",
    ariaLabel: "Previous match",
    tooltip: "Previous match (Shift+Enter)",
  });
  const nextBtn = button({
    name: "next",
    icon: "down",
    ariaLabel: "Next match",
    tooltip: "Next match (Enter)",
  });
  const selectBtn = button({
    name: "select",
    text: "All",
    ariaLabel: "Select all matches",
    tooltip: "Select all matches",
  });
  const navGroup = document.createElement("div");
  navGroup.className = "lp-search-group";
  navGroup.dataset.lpAnim = "";
  navGroup.append(prevBtn, nextBtn, selectBtn);

  const closeBtn = button({
    name: "close",
    icon: "close",
    className: "lp-btn lp-btn-close",
    ariaLabel: "Close search",
    tooltip: "Close (Esc)",
  });
  closeBtn.dataset.lpAnim = "";

  const findRow = document.createElement("div");
  findRow.className = "lp-search-row";
  findRow.append(findField, navGroup, closeBtn);

  // ── Replace row ───────────────────────────────────────────────────────
  const replaceField = document.createElement("input");
  replaceField.type = "text";
  replaceField.className = "lp-search-input";
  replaceField.name = "replace";
  replaceField.placeholder = "Replace with…";
  replaceField.setAttribute("aria-label", "Replace with");
  replaceField.setAttribute("autocomplete", "off");
  replaceField.setAttribute("autocorrect", "off");
  replaceField.setAttribute("autocapitalize", "off");
  replaceField.setAttribute("spellcheck", "false");
  replaceField.value = query.replace;

  const replaceFieldWrap = document.createElement("div");
  replaceFieldWrap.className = "lp-search-field";
  replaceFieldWrap.dataset.lpAnim = "";
  replaceFieldWrap.append(
    icon("replace", "lp-icon lp-search-field-icon"),
    replaceField
  );

  const replaceBtn = button({
    name: "replace",
    text: "Replace",
    tooltip: "Replace current match (Enter in replace field)",
  });
  const replaceAllBtn = button({
    name: "replaceAll",
    text: "Replace all",
    className: "lp-btn lp-btn-primary",
    tooltip: "Replace every match",
  });
  const replaceGroup = document.createElement("div");
  replaceGroup.className = "lp-search-group";
  replaceGroup.dataset.lpAnim = "";
  replaceGroup.append(replaceBtn, replaceAllBtn);

  const replaceRow = document.createElement("div");
  replaceRow.className = "lp-search-row";
  replaceRow.append(replaceFieldWrap, replaceGroup);

  // ── Option chips ──────────────────────────────────────────────────────
  function makeChip(
    name: string,
    label: string,
    checked: boolean
  ): { wrap: HTMLLabelElement; input: HTMLInputElement } {
    const wrap = document.createElement("label");
    wrap.className = "lp-chip";
    wrap.dataset.lpAnim = "";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = name;
    input.checked = checked;
    const box = document.createElement("span");
    box.className = "lp-chip-box";
    box.appendChild(icon("check"));
    const text = document.createElement("span");
    text.className = "lp-chip-text";
    text.textContent = label;
    wrap.append(input, box, text);
    return { wrap, input };
  }

  const caseChip = makeChip("case", "Match case", query.caseSensitive);
  const regexChip = makeChip("re", "Regex", query.regexp);
  const wordChip = makeChip("word", "Whole word", query.wholeWord);

  const optionsRow = document.createElement("div");
  optionsRow.className = "lp-search-options";
  optionsRow.append(caseChip.wrap, regexChip.wrap, wordChip.wrap);

  dom.append(findRow, replaceRow, optionsRow);

  // ── State sync + status ───────────────────────────────────────────────
  function syncFields() {
    if (searchField.value !== query.search) searchField.value = query.search;
    if (replaceField.value !== query.replace) {
      replaceField.value = query.replace;
    }
    caseChip.input.checked = query.caseSensitive;
    regexChip.input.checked = query.regexp;
    wordChip.input.checked = query.wholeWord;
  }

  function refreshStatus(state: EditorState, animateChange = true) {
    const info = getMatchInfo(state, query);
    const text = statusTextFor(info);
    const invalid = info.kind === "invalid";

    if (invalid !== lastInvalid) {
      lastInvalid = invalid;
      searchField.setAttribute("aria-invalid", invalid ? "true" : "false");
      if (
        invalid &&
        animateChange &&
        canAnimate &&
        typeof findField.animate === "function"
      ) {
        findField.animate(
          [
            { transform: "translateX(0)" },
            { transform: "translateX(-4px)" },
            { transform: "translateX(4px)" },
            { transform: "translateX(-2px)" },
            { transform: "translateX(2px)" },
            { transform: "translateX(0)" },
          ],
          { duration: 280, easing: "ease-out" }
        );
      }
    }

    if (text !== lastStatusText) {
      lastStatusText = text;
      statusEl.textContent = text;
      if (text) statusEl.dataset.kind = info.kind;
      else delete statusEl.dataset.kind;
      if (text && animateChange && canAnimate) {
        statusEl.animate(
          [
            { opacity: 0, transform: "translateY(3px) scale(0.9)" },
            { opacity: 1, transform: "translateY(0) scale(1)" },
          ],
          { duration: 240, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }
        );
      }
    }
  }

  function commit() {
    const next = new SearchQuery({
      search: searchField.value,
      caseSensitive: caseChip.input.checked,
      regexp: regexChip.input.checked,
      wholeWord: wordChip.input.checked,
      replace: replaceField.value,
    });
    if (!next.eq(query)) {
      query = next;
      view.dispatch({ effects: setSearchQuery.of(next) });
    }
    refreshStatus(view.state);
  }

  // Paint the initial status before the panel appears, without a pop.
  refreshStatus(view.state, false);

  // ── Motion ────────────────────────────────────────────────────────────
  function focusInput(input: HTMLInputElement) {
    input.focus({ preventScroll: true });
    const end = input.value.length;
    try {
      input.setSelectionRange(end, end);
    } catch {
      // Some input types (or detached nodes) do not support selection ranges.
    }
  }

  function animateOpen() {
    if (!canAnimate) return;
    const fullHeight = dom.getBoundingClientRect().height;
    dom.style.overflow = "hidden";
    const panelAnimation = dom.animate(
      [
        { height: "0px", opacity: 0, transform: "translateY(-10px)" },
        {
          height: `${fullHeight}px`,
          opacity: 1,
          transform: "translateY(0)",
        },
      ],
      {
        duration: 420,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "both",
      }
    );
    openAnimations.push(panelAnimation);
    panelAnimation.finished
      .then(() => {
        if (destroyed || closing) return;
        panelAnimation.cancel();
        dom.style.overflow = "";
      })
      .catch(() => {
        // Cancelled (closing or destroyed) — nothing to clean up.
      });

    const items = Array.from(
      dom.querySelectorAll<HTMLElement>("[data-lp-anim]")
    );
    items.forEach((item, index) => {
      const animation = item.animate(
        [
          { opacity: 0, transform: "translateY(-6px) scale(0.97)" },
          { opacity: 1, transform: "translateY(0) scale(1)" },
        ],
        {
          duration: 360,
          delay: 70 + index * 30,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        }
      );
      openAnimations.push(animation);
    });
  }

  function closeNow() {
    if (destroyed) return;
    closeSearchPanel(view);
  }

  function animateClose() {
    if (closing || destroyed) return;
    closing = true;
    for (const animation of openAnimations) {
      try {
        animation.cancel();
      } catch {
        // Ignore already-finished animations.
      }
    }
    openAnimations = [];

    if (!canAnimate) {
      closeNow();
      return;
    }

    const height = dom.getBoundingClientRect().height;
    dom.style.overflow = "hidden";
    const animation = dom.animate(
      [
        {
          height: `${height}px`,
          opacity: 1,
          transform: "translateY(0) scale(1)",
        },
        {
          height: "0px",
          opacity: 0,
          transform: "translateY(-8px) scale(0.985)",
        },
      ],
      {
        duration: 230,
        easing: "cubic-bezier(0.4, 0, 1, 1)",
        fill: "forwards",
      }
    );
    animation.finished
      .then(closeNow)
      .catch(() => {
        if (!destroyed) closeNow();
      });
  }

  // ── Events ────────────────────────────────────────────────────────────
  searchField.addEventListener("input", commit);
  replaceField.addEventListener("input", commit);
  caseChip.input.addEventListener("change", commit);
  regexChip.input.addEventListener("change", commit);
  wordChip.input.addEventListener("change", commit);

  prevBtn.addEventListener("click", () => {
    findPrevious(view);
    focusInput(searchField);
  });
  nextBtn.addEventListener("click", () => {
    findNext(view);
    focusInput(searchField);
  });
  selectBtn.addEventListener("click", () => {
    selectMatches(view);
    focusInput(searchField);
  });
  replaceBtn.addEventListener("click", () => {
    replaceNext(view);
    focusInput(replaceField);
  });
  replaceAllBtn.addEventListener("click", () => {
    replaceAll(view);
    focusInput(replaceField);
  });
  closeBtn.addEventListener("click", animateClose);

  dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      animateClose();
      return;
    }
    if (event.isComposing) return;
    if (event.key === "Enter") {
      if (event.target === searchField) {
        event.preventDefault();
        (event.shiftKey ? findPrevious : findNext)(view);
        return;
      }
      if (event.target === replaceField) {
        event.preventDefault();
        replaceNext(view);
        return;
      }
    }
    if (runScopeHandlers(view, event, "search-panel")) {
      event.preventDefault();
    }
  });

  registerClose(animateClose);

  return {
    dom,
    top: true,
    mount() {
      animateOpen();
      searchField.focus({ preventScroll: true });
      searchField.select();
    },
    update(update: ViewUpdate) {
      for (const tr of update.transactions) {
        for (const effect of tr.effects) {
          if (effect.is(setSearchQuery) && !effect.value.eq(query)) {
            query = effect.value;
            syncFields();
          }
        }
      }
      refreshStatus(update.state);
    },
    destroy() {
      destroyed = true;
      for (const animation of openAnimations) {
        try {
          animation.cancel();
        } catch {
          // Ignore.
        }
      }
      openAnimations = [];
      registerClose(null);
    },
  };
}
