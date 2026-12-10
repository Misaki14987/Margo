import { Bold, CodeXml, createElement, FileText, FolderOpen, Hash, Heading2, ImagePlus, Italic, ListTodo, Moon, PanelLeftClose, PanelLeftOpen, Sigma, SlidersHorizontal, Sun, Tags, FilePlus2 } from 'lucide'
import { isMap, parseDocument } from 'yaml'
import { errorMessage, openEditor, type NoteEditor } from './editor'
import { joinNote, matchesTag, noteSummary, splitNote, tagTree, type NoteParts, type TagBranch } from './markdown'
import { NotesService, type Library, type Note } from './mygo'
import './style.css'

type Filter = { kind: 'all' | 'untagged' | 'todo' } | { kind: 'tag'; path: string }
type IndexedNote = Note & ReturnType<typeof noteSummary>
type Icon = Parameters<typeof createElement>[0]

interface Draft {
  original: NoteParts
  note: Note
  editor: NoteEditor
  yaml: string
}

function element<T extends HTMLElement>(id: string, type: abstract new (...args: never[]) => T): T {
  const target = document.getElementById(id)
  if (!(target instanceof type)) throw new Error(`Missing element: ${id}`)
  return target
}

const workspace = element('workspace', HTMLElement)
const sidebar = element('sidebar', HTMLElement)
const notesPane = element('notes-pane', HTMLElement)
const welcome = element('welcome', HTMLElement)
const welcomeError = element('welcome-error', HTMLElement)
const firstLibrary = element('first-library', HTMLButtonElement)
const chooseLibrary = element('choose-library', HTMLButtonElement)
const vaultName = element('vault-name', HTMLElement)
const categories = element('categories', HTMLElement)
const tags = element('tags', HTMLElement)
const noteList = element('note-list', HTMLElement)
const listHeading = element('list-heading', HTMLElement)
const newNote = element('new-note', HTMLButtonElement)
const panes = element('toggle-panes', HTMLButtonElement)
const theme = element('toggle-theme', HTMLButtonElement)
const metadataButton = element('toggle-metadata', HTMLButtonElement)
const formatting = element('formatting', HTMLElement)
const imageFile = element('image-file', HTMLInputElement)
const editorRoot = element('editor', HTMLElement)
const editorEmpty = element('editor-empty', HTMLElement)
const editorScroll = element('editor-scroll', HTMLElement)
const metadata = element('metadata', HTMLDetailsElement)
const yamlInput = element('yaml', HTMLTextAreaElement)
const metadataKeys = element('metadata-keys', HTMLElement)
const saveStatus = element('save-status', HTMLElement)
const feedback = element('feedback', HTMLElement)
const feedbackText = element('feedback-text', HTMLElement)
const retry = element('retry-save', HTMLButtonElement)
const discard = element('discard-draft', HTMLButtonElement)
const dismiss = element('dismiss-feedback', HTMLButtonElement)

let library: Library | null = null
let notes = new Map<string, IndexedNote>()
let filter: Filter = { kind: 'all' }
let draft: Draft | null = null
let busy = false
let editTimer: number | undefined
let saving: Promise<boolean> | undefined
let paneHidden = false
let themeMode = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

const categoryOptions = [
  { key: 'all', text: '全部笔记', icon: FileText },
  { key: 'untagged', text: '未加标签', icon: Tags },
  { key: 'todo', text: '待办', icon: ListTodo },
] as const

function icon(iconNode: Icon) {
  return createElement(iconNode, { 'aria-hidden': 'true', width: 16, height: 16 })
}

function buttonIcon(button: HTMLButtonElement, iconNode: Icon, label: string) {
  button.replaceChildren(icon(iconNode))
  button.title = label
  button.setAttribute('aria-label', label)
}

function setAppearance() {
  document.documentElement.dataset.theme = themeMode
  draft?.editor.theme(themeMode === 'dark')
  buttonIcon(theme, themeMode === 'dark' ? Sun : Moon, themeMode === 'dark' ? '切换浅色' : '切换深色')
  workspace.classList.toggle('panes-hidden', paneHidden)
  sidebar.inert = paneHidden
  notesPane.inert = paneHidden
  buttonIcon(panes, paneHidden ? PanelLeftOpen : PanelLeftClose, paneHidden ? '显示笔记栏' : '隐藏笔记栏')
  panes.setAttribute('aria-expanded', String(!paneHidden))
}

function report(message: string, saveError = false) {
  if (!library) {
    welcomeError.textContent = message
    return
  }
  feedback.hidden = !message
  feedbackText.textContent = message
  retry.hidden = !saveError
  discard.hidden = !saveError
  dismiss.hidden = saveError
}

function indexNote(note: Note): IndexedNote {
  return { ...note, ...noteSummary(splitNote(note.markdown).body) }
}

async function exclusive(action: () => Promise<void>) {
  if (busy) return
  busy = true
  try {
    await action()
  } catch (error) {
    report(errorMessage(error))
  } finally {
    busy = false
  }
}

function sortedNotes() {
  return [...notes.values()].sort((left, right) => right.modified - left.modified || left.path.localeCompare(right.path))
}

function visibleNotes() {
  return sortedNotes().filter(note => {
    switch (filter.kind) {
      case 'all': return true
      case 'untagged': return !note.tags.length
      case 'todo': return note.todo
      case 'tag': return matchesTag(note.tags, filter.path)
    }
  })
}

const relative = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })

function relativeDate(timestamp: number) {
  const minutes = Math.round((timestamp - Date.now()) / 60000)
  if (Math.abs(minutes) < 1) return '刚刚'
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return relative.format(Math.round(minutes / 60), 'hour')
  const days = minutes / 1440
  if (Math.abs(days) < 30) return relative.format(Math.round(days), 'day')
  if (Math.abs(days) < 365) return relative.format(Math.round(days / 30), 'month')
  return relative.format(Math.round(days / 365), 'year')
}

function chooseFilter(next: Filter) {
  void exclusive(async () => {
    if (!await flush()) return
    filter = next
    const visible = visibleNotes()
    if (!visible.some(note => note.path === draft?.note.path)) await showNote(visible[0])
    renderNavigation()
  })
}

function navButton(label: string, iconNode: Icon, selected: boolean, activate: () => void) {
  const button = document.createElement('button')
  button.className = 'nav-item'
  button.type = 'button'
  if (selected) button.setAttribute('aria-current', 'true')
  const text = document.createElement('span')
  text.textContent = label
  button.append(icon(iconNode), text)
  button.addEventListener('click', activate)
  return button
}

function tagButtons(branches: TagBranch[], depth = 0): HTMLButtonElement[] {
  return branches.flatMap(branch => {
    const button = navButton(branch.label, Hash, filter.kind === 'tag' && filter.path === branch.path,
      () => chooseFilter({ kind: 'tag', path: branch.path }))
    button.style.setProperty('--depth', String(depth))
    button.title = `#${branch.path}`
    return [button, ...tagButtons(branch.children, depth + 1)]
  })
}

function renderNavigation() {
  categories.replaceChildren(...categoryOptions.map(option =>
    navButton(option.text, option.icon, filter.kind === option.key, () => chooseFilter({ kind: option.key }))))
  const tree = tagTree([...notes.values()].flatMap(note => note.tags))
  tags.hidden = !tree.length
  const tagsTitle = document.createElement('h2')
  tagsTitle.textContent = '标签'
  tags.replaceChildren(tagsTitle, ...tagButtons(tree))
  listHeading.textContent = filter.kind === 'tag' ? `#${filter.path}` : categoryOptions.find(option => option.key === filter.kind)?.text ?? ''
  const visible = visibleNotes()
  const rows = visible.map(note => {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'note-row'
    row.title = note.path
    if (note.path === draft?.note.path) row.setAttribute('aria-current', 'true')
    const title = document.createElement('strong')
    title.textContent = note.title
    const preview = document.createElement('span')
    preview.className = 'note-preview'
    preview.textContent = note.preview.join('\n')
    const info = document.createElement('span')
    info.className = 'note-info'
    const time = document.createElement('time')
    time.dateTime = new Date(note.modified).toISOString()
    time.textContent = relativeDate(note.modified)
    info.append(time)
    if (note.tags[0]) {
      const tag = document.createElement('span')
      tag.className = 'tag-pill'
      tag.textContent = `#${note.tags[0]}`
      info.append(tag)
    }
    row.append(title, preview, info)
    row.addEventListener('click', () => void exclusive(async () => {
      if (draft?.note.path !== note.path && await flush()) {
        await showNote(note)
        renderNavigation()
        noteList.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true })
      }
    }))
    return row
  })
  if (!rows.length) {
    const empty = document.createElement('p')
    empty.className = 'list-empty'
    empty.textContent = '暂无笔记'
    noteList.replaceChildren(empty)
  } else {
    noteList.replaceChildren(...rows)
  }
}

function metadataDocument(yaml: string) {
  return parseDocument(yaml, { strict: true, uniqueKeys: true })
}

function updateMetadataKeys(yaml: string) {
  const content = metadataDocument(yaml).contents
  metadataKeys.textContent = isMap(content) ? content.items.slice(0, 4).map(item => String(item.key)).join(' · ') : ''
}

function scheduleSave() {
  window.clearTimeout(editTimer)
  saveStatus.textContent = '等待保存'
  editTimer = window.setTimeout(() => void flush(), 300)
}

async function saveActive(): Promise<boolean> {
  const current = draft
  const id = library?.id
  if (!current || !id) return true
  try {
    let changed = false
    for (;;) {
      await current.editor.finishUploads()
      const { original, yaml, note } = current
      const markdown = joinNote(original, current.editor.body(), yaml)
      if (markdown === note.markdown) break
      if (yaml !== original.yaml && (metadataDocument(yaml).errors.length || /^(?:---|\.\.\.)[ \t]*$/m.test(yaml))) {
        throw new Error('YAML 格式有误，请修正笔记属性后保存。')
      }
      saveStatus.textContent = '正在保存'
      current.note = await NotesService.save(id, note.path, note.revision, markdown)
      notes.set(note.path, indexNote(current.note))
      changed = true
    }
    saveStatus.textContent = ''
    if (!retry.hidden) report('')
    if (changed) renderNavigation()
    return true
  } catch (error) {
    saveStatus.textContent = '未保存'
    report(errorMessage(error), true)
    return false
  }
}

async function flush() {
  window.clearTimeout(editTimer)
  if (!saving) saving = saveActive().finally(() => { saving = undefined })
  return saving
}

Object.assign(globalThis, { flushNotes: flush })

async function showNote(note?: Note, focus = false) {
  if (draft) await draft.editor.destroy()
  draft = null
  editorRoot.replaceChildren()
  metadata.open = false
  metadata.hidden = true
  metadataButton.setAttribute('aria-expanded', 'false')
  metadataButton.disabled = true
  formatting.inert = true
  editorEmpty.hidden = Boolean(note)
  editorEmpty.textContent = '当前分类暂无笔记'
  editorScroll.scrollTop = 0
  const id = library?.id
  if (!note || !id) return
  const original = splitNote(note.markdown)
  const editor = await openEditor({ root: editorRoot, body: original.body, id, path: note.path, change: scheduleSave, report, dark: themeMode === 'dark' })
  draft = { original, note, yaml: original.yaml, editor }
  yamlInput.value = original.yaml
  updateMetadataKeys(original.yaml)
  metadata.hidden = !original.header
  metadataButton.disabled = false
  formatting.inert = false
  if (focus) editor.focus()
}

async function openLibrary(next: Library, selected?: string) {
  library = next
  notes = new Map(next.notes.map(note => [note.path, indexNote(note)]))
  filter = { kind: 'all' }
  vaultName.textContent = next.name
  vaultName.title = next.name
  welcome.hidden = true
  workspace.inert = false
  report('')
  await showNote((selected ? notes.get(selected) : undefined) ?? sortedNotes()[0])
  renderNavigation()
}

function selectLibrary() {
  void exclusive(async () => {
    if (!await flush()) return
    const picked = await NotesService.choose()
    if (picked) await openLibrary(picked)
  })
}

function createNote() {
  void exclusive(async () => {
    if (!library || !await flush()) return
    const note = await NotesService.create(library.id)
    notes.set(note.path, indexNote(note))
    filter = { kind: 'all' }
    await showNote(note, true)
    renderNavigation()
  })
}

const tools = [
  { icon: Heading2, label: '二级标题', run: () => draft?.editor.command('heading') },
  { icon: Bold, label: '粗体', run: () => draft?.editor.command('bold') },
  { icon: Italic, label: '斜体', run: () => draft?.editor.command('italic') },
  { icon: CodeXml, label: '代码块', run: () => draft?.editor.command('code') },
  { icon: ImagePlus, label: '插入图片', run: () => imageFile.click() },
  { icon: Sigma, label: '插入行内公式（按住 Shift 插入块级公式）', run: (event: MouseEvent) => draft?.editor.command(event.shiftKey ? 'block' : 'inline') },
]

for (const tool of tools) {
  const button = document.createElement('button')
  button.className = 'icon-button'
  button.type = 'button'
  buttonIcon(button, tool.icon, tool.label)
  button.addEventListener('mousedown', event => event.preventDefault())
  button.addEventListener('click', tool.run)
  formatting.append(button)
}

element('vault-icon', HTMLElement).append(icon(FolderOpen))
chooseLibrary.append(icon(FolderOpen), '打开笔记库…')
buttonIcon(newNote, FilePlus2, '新建笔记（⌘N）')
buttonIcon(metadataButton, SlidersHorizontal, '笔记属性')
setAppearance()
window.setInterval(() => {
  for (const time of noteList.querySelectorAll('time')) time.textContent = relativeDate(Date.parse(time.dateTime))
}, 60_000)
firstLibrary.addEventListener('click', selectLibrary)
chooseLibrary.addEventListener('click', selectLibrary)
newNote.addEventListener('click', createNote)
panes.addEventListener('click', () => { paneHidden = !paneHidden; setAppearance() })
theme.addEventListener('click', () => {
  themeMode = themeMode === 'dark' ? 'light' : 'dark'
  localStorage.setItem('theme', themeMode)
  setAppearance()
})
metadataButton.addEventListener('click', () => {
  metadata.hidden = false
  metadata.open = !metadata.open
})
metadata.addEventListener('toggle', () => metadataButton.setAttribute('aria-expanded', String(metadata.open)))
yamlInput.addEventListener('input', () => {
  if (!draft) return
  draft.yaml = yamlInput.value
  updateMetadataKeys(draft.yaml)
  scheduleSave()
})
imageFile.addEventListener('change', () => {
  const file = imageFile.files?.[0]
  if (file) void draft?.editor.addImage(file)
  imageFile.value = ''
})
retry.addEventListener('click', () => void flush())
dismiss.addEventListener('click', () => report(''))
discard.addEventListener('click', () => void exclusive(async () => {
  if (!draft || !confirm('放弃当前未保存的修改，并从磁盘重新读取笔记？')) return
  window.clearTimeout(editTimer)
  await saving
  const current = await NotesService.current()
  if (current) await openLibrary(current, draft.note.path)
}))

window.addEventListener('keydown', event => {
  if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || event.isComposing) return
  const key = event.key.toLowerCase()
  if (key === 'n' && library) {
    event.preventDefault()
    createNote()
  }
  if (key === 's') {
    event.preventDefault()
    void flush()
  }
})

firstLibrary.disabled = true
void exclusive(async () => {
  try {
    const saved = await NotesService.current()
    if (saved) await openLibrary(saved)
  } finally {
    firstLibrary.disabled = false
  }
})
