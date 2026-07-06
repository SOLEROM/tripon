import { yaml } from '@codemirror/lang-yaml'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { useEffect, useRef } from 'react'

/** CodeMirror 6 YAML editor themed with the Voyage tokens. Uncontrolled
 *  after mount (`value` is the initial text) — remount with a new `key` to
 *  replace the content programmatically. */

const voyageChrome = EditorView.theme({
  '&': {
    backgroundColor: 'var(--bg-raised)',
    color: 'var(--text)',
    fontSize: '0.8rem',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-strong)',
    maxHeight: '58vh',
  },
  '&.cm-focused': { outline: 'none', borderColor: 'var(--accent-gold)' },
  '.cm-scroller': {
    fontFamily:
      "ui-monospace, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
    lineHeight: '1.55',
    overflow: 'auto',
    borderRadius: 'var(--radius-sm)',
  },
  '.cm-content': { padding: '0.6rem 0', caretColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-inset)',
    color: 'var(--text-faint)',
    border: 'none',
    borderRight: '1px solid var(--border)',
  },
  '.cm-activeLine': { backgroundColor: 'rgba(192, 90, 52, 0.06)' },
  '.cm-activeLineGutter': {
    backgroundColor: 'rgba(192, 90, 52, 0.1)',
    color: 'var(--text-muted)',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: 'rgba(181, 138, 60, 0.25)',
  },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
})

const voyageHighlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: tags.propertyName, color: 'var(--accent)' },
  { tag: tags.definition(tags.propertyName), color: 'var(--accent)' },
  { tag: tags.string, color: 'var(--good)' },
  { tag: tags.number, color: 'var(--accent-gold)' },
  { tag: tags.bool, color: 'var(--accent-gold)', fontWeight: '600' },
  { tag: tags.null, color: 'var(--text-muted)' },
  { tag: tags.keyword, color: 'var(--accent-gold)' },
  { tag: tags.meta, color: 'var(--text-muted)' },
])

interface YamlEditorProps {
  value: string
  onChange: (text: string) => void
}

export function YamlEditor({ value, onChange }: YamlEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const view = new EditorView({
      doc: value,
      parent: host,
      extensions: [
        basicSetup,
        yaml(),
        voyageChrome,
        syntaxHighlighting(voyageHighlight),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          autocapitalize: 'off',
          autocorrect: 'off',
          spellcheck: 'false',
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
      ],
    })
    return () => view.destroy()
    // uncontrolled after mount: `value` is intentionally only the initial doc
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div ref={hostRef} data-testid="yaml-editor" dir="ltr" />
}
