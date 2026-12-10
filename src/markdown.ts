import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-math'

export interface NoteParts {
  header: string
  yaml: string
  body: string
  newline: string
}

export function splitNote(markdown: string): NoteParts {
  const newline = markdown.match(/\r?\n/)?.[0] ?? '\n'
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(markdown)
  const rest = opening ? markdown.slice(opening[0].length) : ''
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(rest)
  if (!opening || !closing) return { header: '', yaml: '', body: markdown, newline }
  const end = opening[0].length + closing.index + closing[0].length
  return {
    header: markdown.slice(0, end),
    yaml: rest.slice(0, closing.index).replace(/\r?\n$/, ''),
    body: markdown.slice(end),
    newline,
  }
}

export function joinNote(parts: NoteParts, body: string, yaml: string): string {
  if (yaml === parts.yaml) {
    const divider = parts.header && body && !parts.header.endsWith('\n') ? parts.newline : ''
    return parts.header + divider + body
  }
  if (!parts.header) return `---${parts.newline}${yaml}${parts.newline}---${parts.newline}${body}`
  const start = parts.header.indexOf('\n') + 1
  const suffix = parts.header.slice(start + parts.yaml.length)
  const separator = yaml && !/^[\r\n]/.test(suffix) ? parts.newline : ''
  const divider = body && !suffix.endsWith('\n') ? parts.newline : ''
  return parts.header.slice(0, start) + yaml + separator + suffix + divider + body
}

interface MarkdownNode {
  type: string
  value?: string
  checked?: boolean | null
  children?: readonly MarkdownNode[]
}

export function scanTags(text: string) {
  return Array.from(text.matchAll(/(^|[^\p{L}\p{N}_/#])#([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/gu), match => ({
    name: match[2].normalize('NFC'),
    from: match.index + match[1].length,
    to: match.index + match[0].length,
  }))
}

function plainLine(line: string): string {
  return line.replace(/^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*{1,3}|_{1,3}|`+)(\S.*?\S|\S)\1/g, '$2')
    .trim()
}

export function noteSummary(body: string) {
  const lines = body.split(/\r?\n/).map(plainLine).filter(Boolean)
  const tags = new Set<string>()
  let todo = false
  const visit = (node: MarkdownNode) => {
    if (node.type === 'listItem' && node.checked === false) todo = true
    if (node.type === 'text' && node.value) {
      for (const tag of scanTags(node.value)) tags.add(tag.name)
    }
    node.children?.forEach(visit)
  }
  visit(fromMarkdown(body, { extensions: [gfm(), math()], mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()] }))
  return { title: lines[0] ?? '无标题', preview: lines.slice(1, 3), tags: [...tags], todo }
}

export function matchesTag(tags: readonly string[], filter: string): boolean {
  return tags.some(tag => tag === filter || tag.startsWith(filter + '/'))
}

export interface TagBranch {
  label: string
  path: string
  children: TagBranch[]
}

export function tagTree(tags: Iterable<string>): TagBranch[] {
  const tree: TagBranch[] = []
  for (const tag of new Set(tags)) {
    let siblings = tree
    let path = ''
    for (const label of tag.split('/')) {
      path = path ? `${path}/${label}` : label
      let branch = siblings.find(item => item.label === label)
      if (!branch) {
        branch = { label, path, children: [] }
        siblings.push(branch)
      }
      siblings = branch.children
    }
  }
  const sort = (branches: TagBranch[]) => {
    branches.sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'))
    for (const branch of branches) sort(branch.children)
  }
  sort(tree)
  return tree
}

export function imageURL(id: string, notePath: string, source: string): string {
  if (!source || /^(?:\/|[a-z][\w+.-]*:)/i.test(source)) return ''
  const path = notePath.split('/').slice(0, -1)
  for (const part of source.split('/')) {
    let segment: string
    try {
      segment = decodeURIComponent(part)
    } catch {
      return ''
    }
    if (/[\/\\\0]/.test(segment)) return ''
    if (segment === '..') {
      if (!path.length) return ''
      path.pop()
    } else if (segment && segment !== '.') {
      path.push(segment)
    }
  }
  return path.length ? `note-image://localhost/${encodeURIComponent(id)}/${path.map(encodeURIComponent).join('/')}` : ''
}
