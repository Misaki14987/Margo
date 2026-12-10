import { ChevronDown, ChevronUp, ListTree, X, CalendarDays, Ellipsis, Bold, CodeXml, createElement, FileText, FolderOpen, Hash, Heading2, ImagePlus, Italic, ListTodo, Moon, PanelLeftClose, PanelLeftOpen, Sigma, Sun, Tags, FilePlus2 } from 'lucide'
import { errorMessage, openEditor, type NoteEditor } from './editor'
import { joinNote, splitNote, tagTree, type NoteParts, type TagBranch } from './markdown'
import { NotesService, type Library, type Note } from './mygo'
import { indexNote, listNotes, type Filter, type IndexedNote } from './library-list'
import { enablePaneResizing } from './pane-layout'
import { metadataDocument, propertyRows, replaceProperty } from './properties'
import './style.css'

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
const search = element('library-search', HTMLInputElement)
const createMenu = element('create-menu', HTMLElement)
const fileMenu = element('file-menu', HTMLElement)
const fileButton = element('note-actions-button', HTMLButtonElement)
const fileDialog = element('file-dialog', HTMLDialogElement)
const filename = element('filename', HTMLInputElement)
const fileConfirm = element('confirm-file', HTMLButtonElement)
const panes = element('toggle-panes', HTMLButtonElement)
const theme = element('toggle-theme', HTMLButtonElement)
const outlineButton = element('toggle-outline', HTMLButtonElement)
const outline = element('outline', HTMLElement)
const findBar = element('note-find', HTMLElement)
const findInput = element('note-find-input', HTMLInputElement)
const findCount = element('note-find-count', HTMLOutputElement)
const findPrevious = element('find-previous', HTMLButtonElement)
const findNext = element('find-next', HTMLButtonElement)
const findClose = element('close-find', HTMLButtonElement)
const formatButton = element('toggle-format', HTMLButtonElement)
const formatting = element('formatting', HTMLElement)
const imageFile = element('image-file', HTMLInputElement)
const editorRoot = element('editor', HTMLElement)
const editorEmpty = element('editor-empty', HTMLElement)
const editorScroll = element('editor-scroll', HTMLElement)
const metadata = element('metadata', HTMLElement)
const propertyList = element('property-rows', HTMLElement)
const yamlSource = element('yaml-source', HTMLDetailsElement)
const yamlInput = element('yaml', HTMLTextAreaElement)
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
let findIndex = 0
let busy = false
let editTimer: number | undefined
let saving: Promise<boolean> | undefined
let paneHidden = false
let themeMode = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

const categoryOptions = [
  { key: 'all', text: '全部笔记', icon: FileText },
  { key: 'journal', text: '今日日记', icon: CalendarDays },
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

function visibleNotes() {
  return listNotes(notes.values(), filter, search.value)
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
    if (next.kind === 'journal' && library) {
      const today = await NotesService.today(library.id)
      notes.set(today.path, indexNote(today))
      await showNote(today)
    }
    search.value = ''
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
    const button = navButton(branch.label, Hash, !search.value.trim() && filter.kind === 'tag' && filter.path === branch.path,
      () => chooseFilter({ kind: 'tag', path: branch.path }))
    button.style.setProperty('--depth', String(depth))
    button.title = `#${branch.path}`
    return [button, ...tagButtons(branch.children, depth + 1)]
  })
}

function renderNavigation() {
  categories.replaceChildren(...categoryOptions.map(option =>
    navButton(option.text, option.icon, !search.value.trim() && filter.kind === option.key, () => chooseFilter({ kind: option.key }))))
  const tree = tagTree([...notes.values()].flatMap(note => note.tags))
  tags.hidden = !tree.length
  const tagsTitle = document.createElement('h2')
  tagsTitle.textContent = '标签'
  tags.replaceChildren(tagsTitle, ...tagButtons(tree))
  listHeading.textContent = search.value.trim() ? '搜索结果' : filter.kind === 'tag' ? `#${filter.path}` : categoryOptions.find(option => option.key === filter.kind)?.text ?? ''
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
    empty.textContent = search.value.trim() ? '没有匹配的笔记' : '暂无笔记'
    noteList.replaceChildren(empty)
  } else {
    noteList.replaceChildren(...rows)
  }
}

function renderProperties() {
  const rows = propertyRows(draft?.yaml ?? '')
  propertyList.replaceChildren(...rows.map(({ name, source }, index) => {
    const row = document.createElement('label')
    row.className = 'property-row'
    const key = document.createElement('span')
    key.textContent = name
    const value = document.createElement('input')
    value.value = source
    value.spellcheck = false
    value.addEventListener('keydown', event => {
      if (event.isComposing) return
      if (event.key === 'Enter') value.blur()
    })
    value.addEventListener('change', () => {
      if (!draft) return
      const next = replaceProperty(draft.yaml, index, value.value)
      if (next === null) {
        value.value = propertyRows(draft.yaml)[index]?.source ?? ''
        report('属性值无效。多行值可在原始 YAML 中修改。')
        return
      }
      draft.yaml = next
      value.value = value.value.trim()
      yamlInput.value = next
      scheduleSave()
    })
    row.append(key, value)
    return row
  }))
}

function renderOutline() {
  const headings = draft?.editor.outline() ?? []
  if (!headings.length) {
    const empty = document.createElement('p')
    empty.textContent = '暂无标题'
    outline.replaceChildren(empty)
    return
  }
  const topLevel = Math.min(...headings.map(heading => heading.level))
  outline.replaceChildren(...headings.map(({ label, level, pos }) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.setProperty('--heading-indent', `${(level - topLevel) * 12}px`)
    button.addEventListener('click', () => {
      outline.hidePopover()
      draft?.editor.jumpToHeading(pos)
    })
    return button
  }))
}

function updateFind(reveal: boolean) {
  if (findBar.hidden || !draft) return
  const { count, index } = draft.editor.find(findInput.value, findIndex, reveal)
  findIndex = Math.max(index, 0)
  findCount.value = findInput.value ? `${index + 1} / ${count}` : ''
  findPrevious.disabled = findNext.disabled = count < 2
}

function openFind() {
  if (!draft) return
  fileMenu.hidePopover()
  outline.hidePopover()
  findBar.hidden = false
  updateFind(true)
  findInput.focus()
  findInput.select()
}

function closeFind() {
  findBar.hidden = true
  draft?.editor.find('', 0, false)
  draft?.editor.focus()
}

function editorChanged() {
  scheduleSave()
  if (outline.matches(':popover-open')) renderOutline()
  updateFind(false)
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
  formatting.hidePopover()
  metadata.hidden = true
  yamlSource.open = false
  outline.hidePopover()
  findBar.hidden = true
  findInput.value = ''
  findIndex = 0
  fileButton.disabled = true
  outlineButton.disabled = true
  formatButton.disabled = true
  editorEmpty.hidden = Boolean(note)
  editorEmpty.textContent = '当前分类暂无笔记'
  editorScroll.scrollTop = 0
  const id = library?.id
  if (!note || !id) return
  const original = splitNote(note.markdown)
  const editor = await openEditor({ root: editorRoot, body: original.body, id, path: note.path, change: editorChanged, report, dark: themeMode === 'dark' })
  draft = { original, note, yaml: original.yaml, editor }
  yamlInput.value = original.yaml
  renderProperties()
  metadata.hidden = false
  fileButton.disabled = false
  outlineButton.disabled = false
  formatButton.disabled = false
  if (focus) editor.focus()
}

async function openLibrary(next: Library, selected?: string) {
  search.value = ''
  library = next
  notes = new Map(next.notes.map(note => [note.path, indexNote(note)]))
  filter = { kind: 'all' }
  vaultName.textContent = next.name
  vaultName.title = next.name
  welcome.hidden = true
  workspace.inert = false
  report('')
  await showNote((selected ? notes.get(selected) : undefined) ?? visibleNotes()[0])
  renderNavigation()
}

function selectLibrary() {
  void exclusive(async () => {
    if (!await flush()) return
    const picked = await NotesService.choose()
    if (picked) await openLibrary(picked)
  })
}

function createNote(template: 'blank' | 'blog') {
  createMenu.hidePopover()
  void exclusive(async () => {
    if (!library || !await flush()) return
    const note = template === 'blog' ? await NotesService.blogDraft(library.id) : await NotesService.create(library.id)
    search.value = ''
    notes.set(note.path, indexNote(note))
    filter = { kind: 'all' }
    await showNote(note, true)
    renderNavigation()
  })
}

function openFileDialog(action: 'rename' | 'trash') {
  if (!draft || busy) return
  fileMenu.hidePopover()
  const name = draft.note.path.split('/').pop() ?? draft.note.path
  const rename = action === 'rename'
  element('file-title', HTMLElement).textContent = rename ? '重命名文件' : '移到废纸篓？'
  element('file-label', HTMLElement).textContent = rename ? '文件名' : draft.note.path
  filename.disabled = !rename
  filename.hidden = !rename
  filename.value = name
  fileConfirm.textContent = rename ? '重命名' : '移到废纸篓'
  fileDialog.showModal()
  if (rename) filename.setSelectionRange(0, name.replace(/\.md$/i, '').length)
}

element('file-form', HTMLFormElement).addEventListener('submit', event => {
  event.preventDefault()
  const rename = !filename.disabled
  const newName = filename.value
  fileDialog.close()
  void exclusive(async () => {
    if (!draft || !library || !await flush()) return
    const { path, revision } = draft.note
    editorRoot.inert = true
    metadata.inert = true
    try {
      if (rename) {
        const renamed = await NotesService.rename(library.id, path, revision, newName)
        notes.delete(path)
        notes.set(renamed.path, indexNote(renamed))
        await showNote(renamed)
      } else {
        await NotesService.trash(library.id, path, revision)
        notes.delete(path)
        await showNote(visibleNotes()[0])
      }
      report('')
      renderNavigation()
    } finally {
      editorRoot.inert = false
      metadata.inert = false
    }
  })
})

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
  button.addEventListener('click', event => {
    formatting.hidePopover()
    tool.run(event)
  })
  formatting.append(button)
}

element('vault-icon', HTMLElement).append(icon(FolderOpen))
chooseLibrary.append(icon(FolderOpen), '打开笔记库…')
buttonIcon(newNote, FilePlus2, '新建笔记（⌘N）')
buttonIcon(fileButton, Ellipsis, '笔记文件操作')
buttonIcon(outlineButton, ListTree, '笔记大纲')
buttonIcon(findPrevious, ChevronUp, '上一个匹配')
buttonIcon(findNext, ChevronDown, '下一个匹配')
buttonIcon(findClose, X, '关闭查找')
enablePaneResizing(workspace, {
  sidebar: element('sidebar-resizer', HTMLElement),
  list: element('list-resizer', HTMLElement),
})
setAppearance()
window.setInterval(() => {
  for (const time of noteList.querySelectorAll('time')) time.textContent = relativeDate(Date.parse(time.dateTime))
}, 60_000)
firstLibrary.addEventListener('click', selectLibrary)
chooseLibrary.addEventListener('click', selectLibrary)
search.addEventListener('input', renderNavigation)
element('create-blank', HTMLButtonElement).addEventListener('click', () => createNote('blank'))
element('create-blog', HTMLButtonElement).addEventListener('click', () => createNote('blog'))
element('rename-note', HTMLButtonElement).addEventListener('click', () => openFileDialog('rename'))
element('trash-note', HTMLButtonElement).addEventListener('click', () => openFileDialog('trash'))
element('cancel-file', HTMLButtonElement).addEventListener('click', () => fileDialog.close())
panes.addEventListener('click', () => { paneHidden = !paneHidden; setAppearance() })
theme.addEventListener('click', () => {
  themeMode = themeMode === 'dark' ? 'light' : 'dark'
  localStorage.setItem('theme', themeMode)
  setAppearance()
})
outline.addEventListener('beforetoggle', event => {
  if (event.newState === 'open') renderOutline()
})
element('open-find', HTMLButtonElement).addEventListener('click', openFind)
findClose.addEventListener('click', closeFind)
findPrevious.addEventListener('click', () => { findIndex--; updateFind(true) })
findNext.addEventListener('click', () => { findIndex++; updateFind(true) })
findInput.addEventListener('input', () => { findIndex = 0; updateFind(true) })
findBar.addEventListener('keydown', event => {
  if (event.isComposing) return
  if (event.key === 'Enter' && event.target === findInput) {
    event.preventDefault()
    findIndex += event.shiftKey ? -1 : 1
    updateFind(true)
  }
})
yamlInput.addEventListener('input', () => {
  if (!draft) return
  draft.yaml = yamlInput.value.replace(/\n/g, draft.original.newline)
  renderProperties()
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
  if (event.isComposing || fileDialog.open) return
  if (event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'f' && draft) {
    event.preventDefault()
    event.stopPropagation()
    openFind()
  } else if (event.key === 'Escape' && !findBar.hidden && !document.querySelector(':popover-open')) {
    event.preventDefault()
    event.stopPropagation()
    closeFind()
  }
}, { capture: true })

window.addEventListener('keydown', event => {
  if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || event.isComposing) return
  const key = event.key.toLowerCase()
  if (key === 'n' && library) {
    event.preventDefault()
    if (!fileDialog.open) createMenu.showPopover()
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
