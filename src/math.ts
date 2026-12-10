import { nodeRule } from '@milkdown/kit/prose'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { NodeSelection } from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { EditorView, NodeView } from '@milkdown/kit/prose/view'
import { $inputRule, $nodeSchema, $remark, $view } from '@milkdown/kit/utils'
import katex from 'katex'
import remarkMath from 'remark-math'

function sourceOf(node: ProseNode): string {
  return String(node.attrs.source ?? '')
}

function mathSchema(name: string, inline: boolean) {
  const type = inline ? 'inlineMath' : 'math'
  const element = inline ? 'span' : 'div'
  return $nodeSchema(name, () => ({
    group: inline ? 'inline' : 'block', inline, atom: true, selectable: true,
    attrs: { source: { default: '' } },
    parseDOM: [{
      tag: `${element}[data-note-math]`,
      getAttrs: dom => dom instanceof HTMLElement ? { source: dom.dataset.noteMath ?? '' } : false,
    }],
    toDOM: node => [element, { 'data-note-math': sourceOf(node) }, sourceOf(node)],
    parseMarkdown: {
      match: node => node.type === type,
      runner: (state, node, schema) => state.addNode(schema, { source: typeof node.value === 'string' ? node.value : '' }),
    },
    toMarkdown: {
      match: node => node.type.name === name,
      runner: (state, node) => {
        const source = sourceOf(node)
        if (source || !inline) state.addNode(type, undefined, source)
      },
    },
  }))
}

function formulaView(node: ProseNode, view: EditorView, position: () => number | undefined, inline: boolean): NodeView {
  const dom = document.createElement(inline ? 'span' : 'div')
  dom.className = inline ? 'formula formula-inline' : 'formula formula-block'
  dom.contentEditable = 'false'
  const result = document.createElement('button')
  result.type = 'button'
  result.title = '编辑公式'
  result.setAttribute('aria-label', '编辑公式')
  const input = inline ? document.createElement('input') : document.createElement('textarea')
  input.className = 'formula-source'
  input.setAttribute('aria-label', 'LaTeX 源码')
  input.spellcheck = false
  input.hidden = true
  dom.append(input, result)

  function render(source: string) {
    dom.dataset.noteMath = source
    if (!source) {
      result.textContent = '输入公式'
      return
    }
    katex.render(source, result, { displayMode: !inline, throwOnError: false, trust: false })
  }

  input.value = sourceOf(node)
  render(input.value)
  result.addEventListener('click', () => {
    input.hidden = false
    input.focus()
  })
  result.addEventListener('mousedown', event => event.preventDefault())
  input.addEventListener('blur', () => { input.hidden = true })
  input.addEventListener('keydown', event => {
    if (!(event instanceof KeyboardEvent)) return
    if (event.key === 'Escape' || (inline && event.key === 'Enter')) {
      event.preventDefault()
      view.focus()
    }
  })
  input.addEventListener('input', () => {
    const offset = position()
    if (offset !== undefined) view.dispatch(view.state.tr.setNodeAttribute(offset, 'source', input.value))
  })

  return {
    dom,
    stopEvent: event => event.target instanceof Node && dom.contains(event.target),
    ignoreMutation: () => true,
    update: next => {
      if (next.type !== node.type) return false
      const source = sourceOf(next)
      if (input.value !== source) input.value = source
      render(source)
      return true
    },
  }
}

const inlineMath = mathSchema('note_inline_math', true)
const blockMath = mathSchema('note_block_math', false)

export function insertFormula(view: EditorView, display: boolean) {
  const { from, to } = view.state.selection
  const type = view.state.schema.nodes[display ? 'note_block_math' : 'note_inline_math']
  if (!type) return
  view.dispatch(view.state.tr.replaceSelectionWith(type.create({ source: view.state.doc.textBetween(from, to) })))
  view.focus()
}

export const mathPlugins = [
  $remark('noteMath', () => remarkMath), inlineMath, blockMath,
  $view(inlineMath.node, () => (node, view, position) => formulaView(node, view, position, true)),
  $view(blockMath.node, () => (node, view, position) => formulaView(node, view, position, false)),
  $inputRule(ctx => nodeRule(/(^|[^\\$])\$([^\s$\uFFFC](?:[^$\uFFFC]*?[^\s$\uFFFC])?)\$$/, inlineMath.type(ctx), {
    getAttr: match => ({ source: match[2] }),
    updateCaptured: ({ start, fullMatch }) => {
      const prefix = /^[^$]/.test(fullMatch ?? '') ? 1 : 0
      return { start: start + prefix, group: fullMatch?.slice(prefix + 1, -1) }
    },
  })),
  $inputRule(ctx => new InputRule(/^\$\$ $/, (state, _match, start) => {
    const location = state.doc.resolve(start)
    if (!location.depth) return null
    const before = location.before()
    const transaction = state.tr.replaceWith(before, location.after(), blockMath.type(ctx).create())
    return transaction.setSelection(NodeSelection.create(transaction.doc, before))
  })),
].flat()
