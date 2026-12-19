import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { indentWithTab } from "@codemirror/commands";
import { go } from "@codemirror/lang-go";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { rust } from "@codemirror/lang-rust";
import { oneDark } from "@codemirror/theme-one-dark";

export interface CodeEditorHandle {
  /** Put the cursor on a 1-based line and scroll it into view. */
  jumpToLine: (line: number) => void;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  language: string;
  dark: boolean;
  readOnly?: boolean;
  onRun?: () => void;
  onSubmit?: () => void;
}

function languageExtension(language: string) {
  switch (language) {
    case "go":
      return go();
    case "python":
      return python();
    case "javascript":
      return javascript();
    case "typescript":
      return javascript({ typescript: true });
    case "java":
      return java();
    case "c":
    case "cpp":
    case "c++":
      return cpp();
    case "rust":
      return rust();
    default:
      return [];
  }
}

export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  { value, onChange, language, dark, readOnly = false, onRun, onSubmit },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>();
  const callbacks = useRef({ onChange, onRun, onSubmit });
  callbacks.current = { onChange, onRun, onSubmit };
  const compartments = useRef({
    language: new Compartment(),
    theme: new Compartment(),
    readOnly: new Compartment(),
  });

  useImperativeHandle(ref, () => ({
    jumpToLine(line: number) {
      const v = view.current;
      if (!v) return;
      const count = v.state.doc.lines;
      const target = v.state.doc.line(Math.min(Math.max(1, line), count));
      v.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
      v.focus();
    },
  }));

  useEffect(() => {
    if (!host.current) return;
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        compartments.current.language.of(languageExtension(language)),
        compartments.current.theme.of(dark ? oneDark : []),
        compartments.current.readOnly.of(EditorState.readOnly.of(readOnly)),
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              callbacks.current.onRun?.();
              return true;
            },
          },
          {
            key: "Mod-Shift-Enter",
            run: () => {
              callbacks.current.onSubmit?.();
              return true;
            },
          },
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
        }),
      ],
    });
    const editor = new EditorView({ state, parent: host.current });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = undefined;
    };
    // The editor is created once; later prop changes go through the compartments below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: compartments.current.language.reconfigure(languageExtension(language)) });
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: compartments.current.theme.reconfigure(dark ? oneDark : []) });
  }, [dark]);

  useEffect(() => {
    view.current?.dispatch({ effects: compartments.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  // Keep the document in sync when the value changes from outside (reset, restore draft).
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current !== value) {
      editor.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  return <div className="cm-host" ref={host} />;
});
