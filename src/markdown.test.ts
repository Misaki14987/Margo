import { expect, test } from 'bun:test'
import { imageURL, joinNote, matchesTag, noteSummary, splitNote, tagTree } from './markdown'

test('keeps original frontmatter bytes out of the body and through edits', () => {
  const input = '\uFEFF---\r\n# comment\r\nstatus: draft\r\n...\r\n\r\n# Heading\r\n'
  const note = splitNote(input)
  expect(note.body).toBe('\r\n# Heading\r\n')
  expect(note.yaml).toBe('# comment\r\nstatus: draft')
  expect(joinNote(note, 'Changed\n', note.yaml)).toBe(input.replace(note.body, 'Changed\n'))
  expect(splitNote('---\n\n# Heading').body).toBe('---\n\n# Heading')
})

test('indexes nested Unicode tags and incomplete tasks outside code and math', () => {
  const note = noteSummary('# 周末计划\n\n买咖啡 #生活/城市 #生活/咖啡\n- [ ] 带书\n\n`#inline` $x#math$\n\n```md\n#fenced\n```')
  expect(note.title).toBe('周末计划')
  expect(note.tags).toEqual(['生活/城市', '生活/咖啡'])
  expect(note.todo).toBe(true)
  expect(matchesTag(note.tags, '生活')).toBe(true)
  expect(matchesTag(note.tags, '生')).toBe(false)
  expect(tagTree(note.tags)[0]?.children).toHaveLength(2)
})

test('resolves relative raster paths without escaping the vault', () => {
  expect(imageURL('vault', '子目录/note.md', '../attachments/a%20b.png'))
    .toBe('note-image://localhost/vault/attachments/a%20b.png')
  for (const source of ['../../private.png', '%2e%2e/%2e%2e/private.png', 'folder/%2fprivate.png', '/secret.png', 'file:///tmp/a.png', 'https://example.com/a.png']) {
    expect(imageURL('vault', '子目录/note.md', source)).toBe('')
  }
})
