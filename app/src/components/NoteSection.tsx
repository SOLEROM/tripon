import { useState } from 'react'
import { formatEpoch } from '../lib/format'
import type { NoteTarget } from '../logic/notes'
import { sameTarget } from '../logic/notes'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Notes attached to a day or itinerary item (stage 4). Content renders with
 *  dir="auto" so Hebrew notes display correctly (decision #7). */
export function NoteSection({ target }: { target: NoteTarget }) {
  const { notes, addNote, editNote, deleteNote } = useAppState()
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')

  const relevant = notes.filter((n) => sameTarget(n.target, target))

  return (
    <section className="section-gap" data-testid="notes-section">
      <h2>{S.notesTitle}</h2>
      {relevant.length === 0 && <p className="muted">{S.notesEmpty}</p>}
      {relevant.map((note) => (
        <div className="note-bubble" key={note.id} data-testid="note">
          {editingId === note.id ? (
            <div className="note-editor">
              <textarea
                value={editDraft}
                dir="auto"
                onChange={(e) => setEditDraft(e.target.value)}
              />
              <button
                className="btn"
                onClick={() => {
                  editNote(note.id, editDraft)
                  setEditingId(null)
                }}
              >
                {S.notesSave}
              </button>
              <button className="btn secondary" onClick={() => setEditingId(null)}>
                {S.notesCancel}
              </button>
            </div>
          ) : (
            <>
              <div className="note-text" dir="auto">
                {note.text}
              </div>
              <div className="note-meta">
                <span dir="auto">{note.author}</span>
                <span>{formatEpoch(note.updatedAt)}</span>
                <button
                  onClick={() => {
                    setEditingId(note.id)
                    setEditDraft(note.text)
                  }}
                >
                  {S.notesEdit}
                </button>
                <button onClick={() => deleteNote(note.id)}>
                  {S.notesDelete}
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      <div className="note-editor">
        <textarea
          placeholder={S.notesPlaceholder}
          value={draft}
          dir="auto"
          data-testid="note-input"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          className="btn"
          data-testid="note-add"
          disabled={!draft.trim()}
          onClick={() => {
            addNote(target, draft)
            setDraft('')
          }}
        >
          {S.notesAdd}
        </button>
      </div>
    </section>
  )
}
