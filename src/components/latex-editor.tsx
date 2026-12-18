"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  EditorState,
  StateEffect,
  StateField,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  type DecorationSet,
} from "@codemirror/view";
import { basicSetup } from "codemirror";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { oneDark } from "@codemirror/theme-one-dark";
import { openSearchPanel, search } from "@codemirror/search";
import { createLatexSearchPanel } from "@/components/latex-search-panel";

export type LatexEditorHandle = {
  goToLine: (line: number) => void;
  setErrorLines: (lines: number[]) => void;
  insertText: (text: string) => void;
  focus: () => void;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  onCompile: () => void;
  apiRef: RefObject<LatexEditorHandle | null>;
};

const setErrorLines = StateEffect.define<number[]>();

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setErrorLines)) continue;
      const marks: Range<Decoration>[] = [];
      for (const lineNumber of effect.value) {
        if (lineNumber < 1 || lineNumber > tr.state.doc.lines) continue;
        const line = tr.state.doc.line(lineNumber);
        marks.push(
          Decoration.line({ class: "cm-latex-error-line" }).range(line.from)
        );
      }
      next = Decoration.set(marks, true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * The editor is deliberately always dark (like a classic IDE) regardless of
 * the site theme, so the syntax colours stay consistent and readable.
 */
const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "#0b1220",
      color: "#e2e8f0",
      fontSize: "13px",
    },
    ".cm-scroller": {
      fontFamily:
        "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
      lineHeight: "1.65",
      overflow: "auto",
      // Keep wheel/touch scrolling inside the editor: without this, scrolling
      // past the last line chains to the page behind it.
      overscrollBehavior: "contain",
    },
    ".cm-content": {
      padding: "14px 0 28px",
      caretColor: "#38bdf8",
    },
    ".cm-gutters": {
      backgroundColor: "#0b1220",
      color: "#475569",
      border: "none",
      paddingRight: "6px",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(148, 163, 184, 0.09)",
      color: "#94a3b8",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(148, 163, 184, 0.07)",
    },
    "&.cm-focused": {
      outline: "none",
    },
    "&.cm-focused .cm-cursor": {
      borderLeftColor: "#38bdf8",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
      {
        backgroundColor: "rgba(56, 189, 248, 0.24) !important",
      },
    ".cm-searchMatch": {
      backgroundColor: "rgba(250, 204, 21, 0.25)",
      outline: "1px solid rgba(250, 204, 21, 0.5)",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(250, 204, 21, 0.4)",
    },
    ".cm-panels": {
      backgroundColor: "#0b1220",
      color: "#e2e8f0",
    },
    // The search panel supplies its own border; don't stack CodeMirror's.
    ".cm-panels.cm-panels-top": {
      borderBottom: "none",
    },
    ".cm-tooltip": {
      backgroundColor: "#0f172a",
      border: "1px solid rgba(148, 163, 184, 0.25)",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "rgba(56, 189, 248, 0.18)",
      color: "#e2e8f0",
    },
    ".cm-latex-error-line": {
      backgroundColor: "rgba(239, 68, 68, 0.13)",
      boxShadow: "inset 2px 0 0 #ef4444",
    },
  },
  { dark: true }
);

export function LatexEditor({ value, onChange, onCompile, apiRef }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onCompileRef = useRef(onCompile);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onCompileRef.current = onCompile;
  }, [onCompile]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Lets the Escape handler below trigger the panel's animated close
    // instead of letting CodeMirror remove it instantly.
    let closeActiveSearchPanel: (() => void) | null = null;

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          search({
            top: true,
            createPanel: (editorView) =>
              createLatexSearchPanel(editorView, (close) => {
                closeActiveSearchPanel = close;
              }),
          }),
          StreamLanguage.define(stex),
          oneDark,
          editorTheme,
          errorLineField,
          EditorView.lineWrapping,
          keymap.of([
            {
              key: "Mod-f",
              preventDefault: true,
              run: openSearchPanel,
            },
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                onCompileRef.current();
                return true;
              },
            },
            {
              key: "Mod-Enter",
              preventDefault: true,
              run: () => {
                onCompileRef.current();
                return true;
              },
            },
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
      parent: host,
    });

    viewRef.current = view;

    // Escape anywhere in the editor (search input, replace input, or the
    // code area) collapses the search panel smoothly. Capture phase so
    // CodeMirror's own Escape → closeSearchPanel binding never fires first.
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !closeActiveSearchPanel) return;
      event.preventDefault();
      event.stopPropagation();
      closeActiveSearchPanel();
    };
    host.addEventListener("keydown", onKeyDownCapture, true);

    apiRef.current = {
      goToLine: (lineNumber: number) => {
        const current = viewRef.current;
        if (!current) return;
        const total = current.state.doc.lines;
        const line = current.state.doc.line(
          Math.max(1, Math.min(lineNumber, total))
        );
        current.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: "center" }),
        });
        current.focus();
      },
      setErrorLines: (lines: number[]) => {
        viewRef.current?.dispatch({ effects: setErrorLines.of(lines) });
      },
      insertText: (text: string) => {
        const current = viewRef.current;
        if (!current) return;
        const { from, to } = current.state.selection.main;
        current.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: from + text.length },
        });
        current.focus();
      },
      focus: () => viewRef.current?.focus(),
    };

    return () => {
      host.removeEventListener("keydown", onKeyDownCapture, true);
      view.destroy();
      viewRef.current = null;
      apiRef.current = null;
    };
    // The editor is created once. `value` is synced by the effect below and
    // callbacks are read through refs, so it must not be a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiRef]);

  // Sync external edits (load example, revert to saved draft).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Keep wheel scrolling inside the editor. `overscroll-behavior` alone is
  // not enough: when the document is shorter than the editor (or the scroller
  // is already at the top/bottom edge), the browser hands the leftover scroll
  // to the page. A non-passive listener lets us cancel exactly those events,
  // while an inner scroll that can still move keeps working natively.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.deltaY === 0) return;
      const scroller = host.querySelector<HTMLElement>(".cm-scroller");
      if (!scroller) {
        event.preventDefault();
        return;
      }
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
      const goingDown = event.deltaY > 0;
      const atTop = scroller.scrollTop <= 0;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if (!canScroll || (goingDown && atBottom) || (!goingDown && atTop)) {
        event.preventDefault();
      }
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={hostRef}
      data-latex-editor
      className="h-full w-full overflow-hidden text-left [&_.cm-editor]:h-full [&_.cm-focused]:outline-none"
    />
  );
}
