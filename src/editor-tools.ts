import type { Node } from '@milkdown/kit/prose/model'

interface Heading { label: string; level: number; pos: number }
interface Match { from: number; to: number }

export function outlineEntries(doc: Node): Heading[] {
  const entries: Heading[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      entries.push({ label: node.textContent.trim() || '无标题', level: node.attrs.level, pos: pos + 1 })
    }
    return !node.isTextblock
  })
  return entries
}

export function findRanges(doc: Node, query: string): Match[] {
  if (!query) return []
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(escaped, 'giu')
  const ranges: Match[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    let run = ''
    let start = 0
    function collect() {
      for (const match of run.matchAll(pattern)) {
        const from = pos + 1 + start + match.index
        ranges.push({ from, to: from + match[0].length })
      }
      run = ''
    }
    node.forEach((child, offset) => {
      if (!child.isText) { collect(); return }
      if (!run) start = offset
      run += child.text
    })
    collect()
    return false
  })
  return ranges
}
