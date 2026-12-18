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

export type LatexEditorHandle = {
  goToLine: (line: number) => void;
  setErrorLines: (lines: number[]) => void;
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
      backgroundColor: "#0f172a",
      color: "#e2e8f0",
    },
    ".cm-panel.cm-search": {
      padding: "7px 10px",
      fontSize: "12px",
      borderBottom: "1px solid rgba(148, 163, 184, 0.18)",
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      gap: "6px",
    },
    ".cm-panel.cm-search label": {
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      color: "#94a3b8",
      fontSize: "11px",
      whiteSpace: "nowrap",
    },
    ".cm-panel.cm-search br": {
      display: "none",
    },
    ".cm-panel.cm-search .cm-textfield": {
      backgroundColor: "#1e293b",
      color: "#e2e8f0",
      border: "1px solid rgba(148, 163, 184, 0.3)",
      borderRadius: "6px",
      padding: "3px 7px",
      fontSize: "12px",
      outline: "none",
    },
    ".cm-panel.cm-search .cm-textfield:focus": {
      borderColor: "#38bdf8",
      boxShadow: "0 0 0 2px rgba(56, 189, 248, 0.18)",
    },
    ".cm-panel.cm-search .cm-button": {
      backgroundImage: "none",
      backgroundColor: "rgba(148, 163, 184, 0.14)",
      color: "#e2e8f0",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      borderRadius: "6px",
      padding: "3px 8px",
      fontSize: "11px",
      cursor: "pointer",
    },
    ".cm-panel.cm-search .cm-button:hover": {
      backgroundColor: "rgba(148, 163, 184, 0.24)",
    },
    ".cm-panel.cm-search [name=close]": {
      color: "#94a3b8",
      fontSize: "16px",
      padding: "0 4px",
    },
    ".cm-panel.cm-search [name=close]:hover": {
      color: "#e2e8f0",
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

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          search({ top: true }),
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
      focus: () => viewRef.current?.focus(),
    };

    return () => {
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

  return (
    <div
      ref={hostRef}
      data-latex-editor
      className="h-full w-full overflow-hidden text-left [&_.cm-editor]:h-full [&_.cm-focused]:outline-none"
    />
  );
}
