import { Crepe } from '@milkdown/crepe'
import { oneDark } from '@codemirror/theme-one-dark'
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { listenerConfigCtx } from '@milkdown/kit/plugin/listener'
import { uploadConfig } from '@milkdown/kit/plugin/upload'
import { createCodeBlockCommand, toggleEmphasisCommand, toggleStrongCommand, wrapInHeadingCommand } from '@milkdown/kit/preset/commonmark'
import { $prose } from '@milkdown/kit/utils'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { findRanges, outlineEntries } from './editor-tools'
import { imageURL, scanTags } from './markdown'
import { insertFormula, mathPlugins } from './math'
import { NotesService } from './mygo'

import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import 'katex/dist/katex.min.css'

interface EditorOptions {
  root: HTMLElement
  body: string
  id: string
  path: string
  change: () => void
  report: (message: string) => void
  dark: boolean
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error && 'message' in error && typeof error.message === 'string') return error.message
  return String(error)
}

function imageData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('无法读取图片'))
        return
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('无法读取图片'))
    reader.readAsDataURL(file)
  })
}

const accessibleEditor = $prose(() => new Plugin({
  props: { attributes: { 'aria-label': '笔记正文', 'aria-multiline': 'true', role: 'textbox' } },
}))

const tagDecoration = $prose(() => new Plugin({
  props: {
    decorations: state => {
      const decorations: Decoration[] = []
      state.doc.descendants((node, offset) => {
        if (node.type.spec.code) return false
        if (!node.text || node.marks.some(mark => mark.type.spec.code || mark.type.name === 'link')) return
        for (const tag of scanTags(node.text)) {
          decorations.push(Decoration.inline(offset + tag.from, offset + tag.to, { class: 'inline-tag' }))
        }
      })
      return DecorationSet.create(state.doc, decorations)
    },
  },
}))

export async function openEditor({ root, body, id, path, change, report, dark }: EditorOptions) {
  const pending = new Set<Promise<unknown>>()
  function track<Result>(work: Promise<Result>): Promise<Result> {
    pending.add(work)
    void work.then(() => pending.delete(work), () => pending.delete(work))
    return work
  }

  async function upload(file: File) {
    if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MB')
    return NotesService.upload(id, path, await imageData(file))
  }

  let findQuery = ''
  let activeMatch = -1
  const findDecoration = $prose(() => new Plugin({
    props: {
      decorations: state => DecorationSet.create(state.doc, findRanges(state.doc, findQuery).map(({ from, to }, index) =>
        Decoration.inline(from, to, { class: index === activeMatch ? 'find-match find-current' : 'find-match' }))),
    },
  }))

  const crepe = new Crepe({
    root,
    defaultValue: body,
    preserveSource: true,
    features: { [Crepe.Feature.Latex]: false, [Crepe.Feature.Toolbar]: false },
    featureConfigs: {
      [Crepe.Feature.Placeholder]: { text: '写点什么…', mode: 'doc' },
      [Crepe.Feature.CodeMirror]: { theme: dark ? oneDark : [], copyText: '复制', searchPlaceholder: '查找语言', noResultText: '无匹配语言' },
      [Crepe.Feature.ImageBlock]: {
        onUpload: file => track(upload(file).catch(error => {
          report(errorMessage(error))
          throw error
        })),
        proxyDomURL: url => imageURL(id, path, url),
      },
    },
  })
  crepe.editor
    .config(ctx => ctx.set(listenerConfigCtx, { debounce: 0 }))
    .config(ctx => ctx.update(uploadConfig.key, defaults => ({
      ...defaults,
      enableHtmlFileUploader: true,
      getInsertPos: (_event, context, position) => {
        const location = context.get(editorViewCtx).state.doc.resolve(position)
        return location.depth ? location.after(1) : position
      },
      uploader: (files, schema) => track(Promise.all(Array.from(files)
        .filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name))
        .map(async file => {
          try {
            return schema.nodes['image-block']?.createAndFill({ src: await upload(file), alt: file.name })
          } catch (error) {
            report(errorMessage(error))
            return null
          }
        })).then(nodes => nodes.filter(node => node != null))),
    })))
    .use(mathPlugins)
    .use(tagDecoration)
    .use(findDecoration)
    .use(accessibleEditor)
  crepe.on(listener => listener.markdownUpdated(change))
  await crepe.create()

  const view = () => crepe.editor.action(ctx => ctx.get(editorViewCtx))
  const commands = {
    heading: () => crepe.editor.action(ctx => ctx.get(commandsCtx).call(wrapInHeadingCommand.key, 2)),
    bold: () => crepe.editor.action(ctx => ctx.get(commandsCtx).call(toggleStrongCommand.key)),
    italic: () => crepe.editor.action(ctx => ctx.get(commandsCtx).call(toggleEmphasisCommand.key)),
    code: () => crepe.editor.action(ctx => ctx.get(commandsCtx).call(createCodeBlockCommand.key)),
    inline: () => insertFormula(view(), false),
    block: () => insertFormula(view(), true),
  }

  return {
    body: () => crepe.getMarkdown(),
    outline: () => outlineEntries(view().state.doc),
    jumpToHeading: (pos: number) => {
      const editor = view()
      editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)).scrollIntoView())
      editor.focus()
    },
    find: (query: string, index: number, reveal: boolean) => {
      const editor = view()
      findQuery = query
      const matches = findRanges(editor.state.doc, query)
      activeMatch = matches.length ? ((index % matches.length) + matches.length) % matches.length : -1
      editor.dispatch(editor.state.tr)
      const current = matches[activeMatch]
      if (reveal && current) {
        const marked = root.querySelector('.find-current')
        const target = editor.domAtPos(current.from)
        const fallback = target.node instanceof HTMLElement ? target.node : target.node.parentElement
        const element = marked ?? fallback
        element?.scrollIntoView({ block: 'nearest' })
      }
      return { count: matches.length, index: activeMatch }
    },
    destroy: () => crepe.destroy(),
    focus: () => view().focus(),
    theme: (darkMode: boolean) => crepe.editor.action(setCodeMirrorTheme(darkMode ? oneDark : [])),
    command: (name: keyof typeof commands) => {
      commands[name]()
      view().focus()
    },
    addImage: (file: File) => track((async () => {
      try {
        const src = await upload(file)
        const editor = view()
        const node = editor.state.schema.nodes['image-block']?.createAndFill({ src, alt: file.name })
        if (node) editor.dispatch(editor.state.tr.replaceSelectionWith(node))
        editor.focus()
      } catch (error) {
        report(errorMessage(error))
      }
    })()),
    finishUploads: async () => {
      while (pending.size) await Promise.allSettled(pending)
    },
  }
}

export type NoteEditor = Awaited<ReturnType<typeof openEditor>>
