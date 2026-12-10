import { expect, test } from 'bun:test'
import { indexNote, listNotes } from './library-list'

const note = (path: string, markdown: string, modified = 1) =>
  indexNote({ path, markdown, modified, revision: 'r' })

test('全库搜索匹配属性标题和预览之外的正文，忽略大小写和标签分类', () => {
  const notes = [note('one.md', '---\ntitle: Astro 入门\nauthor: Someone\n---\n# 标题\n一\n二\n深处内容'),
    note('two.md', '# 无关 #work')]
  const filter = { kind: 'tag', path: 'work' } as const
  for (const query of [' astro ', '深处内容', '标题']) {
    expect(listNotes(notes, filter, query).map(n => n.path)).toEqual(['one.md'])
  }
  expect(listNotes(notes, filter, 'Someone')).toHaveLength(0)
  expect(listNotes(notes, filter, '')[0]?.path).toBe('two.md')
})

test('日记按文件日期倒序，排除普通笔记和无效日期', () => {
  const notes = [note('2024-02-29.md', '# 早', 10), note('2025-01-03.md', '# 晚'),
    note('2025-02-29.md', '# 无效'), note('普通.md', '# 其他')]
  expect(listNotes(notes, { kind: 'journal' }, '').map(n => n.path)).toEqual(['2025-01-03.md', '2024-02-29.md'])
})
