import { parseDocument } from 'yaml'
import { matchesTag, noteSummary, splitNote } from './markdown'
import type { Note } from './mygo'

export type Filter = { kind: 'all' | 'untagged' | 'todo' | 'journal' } | { kind: 'tag'; path: string }

function fold(text: string) {
  return text.normalize('NFC').toLowerCase()
}

export function indexNote(note: Note) {
  const { body, yaml } = splitNote(note.markdown)
  const summary = noteSummary(body)
  const title = yaml ? parseDocument(yaml).get('title') : undefined
  return {
    ...note, ...summary,
    title: typeof title === 'string' && title.trim() ? title : summary.title,
    searchText: fold([title, summary.title, body].filter(value => typeof value === 'string').join('\n')),
  }
}

export type IndexedNote = ReturnType<typeof indexNote>

function journalPath(path: string) {
  if (!/^\d{4}-\d{2}-\d{2}\.md$/.test(path)) return false
  const day = path.slice(0, 10)
  const date = new Date(day)
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(day)
}

export function listNotes(notes: Iterable<IndexedNote>, filter: Filter, search: string) {
  const query = fold(search.trim())
  return [...notes].filter(note => {
    if (query) return note.searchText.includes(query)
    switch (filter.kind) {
      case 'all': return true
      case 'untagged': return !note.tags.length
      case 'todo': return note.todo
      case 'tag': return matchesTag(note.tags, filter.path)
      case 'journal': return journalPath(note.path)
    }
  }).sort((a, b) => !query && filter.kind === 'journal' ? b.path.localeCompare(a.path)
    : b.modified - a.modified || a.path.localeCompare(b.path))
}
