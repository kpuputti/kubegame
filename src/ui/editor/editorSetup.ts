// CodeMirror 6 configuration for manifests: YAML mode, the kubegame dark
// theme, and lint diagnostics from the simulator's own validator.

import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { diagnoseManifest } from '../../sim/api/diagnostics';

const theme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'var(--bg-1)',
      color: 'var(--text)',
      fontSize: '13px',
      height: '100%',
    },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.55' },
    '.cm-content': { caretColor: 'var(--accent)' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgb(94 177 255 / 28%)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--bg-1)',
      color: 'var(--text-faint)',
      border: 'none',
      borderRight: '1px solid var(--border)',
    },
    '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 3%)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-dim)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-tooltip': {
      backgroundColor: 'var(--bg-3)',
      border: '1px solid var(--border-strong)',
      color: 'var(--text)',
    },
    '.cm-tooltip-lint': { fontFamily: 'var(--font-mono)', fontSize: '12px' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--err)' },
    '.cm-diagnostic-warning': { borderLeftColor: 'var(--warn)' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--err)',
      textUnderlineOffset: '3px',
    },
    '.cm-lintRange-warning': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--warn)',
      textUnderlineOffset: '3px',
    },
    '.cm-panels': { backgroundColor: 'var(--bg-2)', color: 'var(--text)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--bg-3)', border: 'none', color: 'var(--text-dim)' },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.definition(t.propertyName)], color: 'var(--accent-strong)' },
  { tag: [t.string, t.special(t.string)], color: '#c3e88d' },
  { tag: [t.number, t.bool, t.null], color: '#f78c6c' },
  { tag: [t.comment], color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [t.keyword, t.meta, t.typeName], color: 'var(--accent-2)' },
  { tag: [t.punctuation, t.separator], color: 'var(--text-faint)' },
]);

/** Convert the validator's 1-based line/column diagnostics into CodeMirror ranges. */
export function toCmDiagnostics(text: string, state: EditorState): CmDiagnostic[] {
  return diagnoseManifest(text).map((d) => {
    const lineNo = Math.min(Math.max(d.line, 1), state.doc.lines);
    const line = state.doc.line(lineNo);
    const from = d.col
      ? Math.min(line.from + d.col - 1, line.to)
      : line.from + (line.text.length - line.text.trimStart().length);
    return {
      from,
      to: Math.max(from + 1, line.to),
      severity: d.severity,
      message: d.message,
      source: 'kubegame',
    };
  });
}

const manifestLinter = linter((view) => toCmDiagnostics(view.state.doc.toString(), view.state), {
  delay: 300,
});

export function editorExtensions(onChange: (text: string) => void, extra: Extension[] = []): Extension[] {
  return [
    basicSetup,
    yaml(),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    theme,
    syntaxHighlighting(highlight),
    lintGutter(),
    manifestLinter,
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange(u.state.doc.toString());
    }),
    EditorView.contentAttributes.of({ 'aria-label': 'Manifest editor' }),
    ...extra,
  ];
}
