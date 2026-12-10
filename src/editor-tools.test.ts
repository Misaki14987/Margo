import { expect, test } from 'bun:test'
import { Schema } from '@milkdown/kit/prose/model'
import { findRanges, outlineEntries } from './editor-tools'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*', attrs: { level: {} } },
    code: { group: 'block', content: 'text*', code: true },
    image: { group: 'inline', inline: true },
    text: { group: 'inline' },
  },
  marks: { strong: {} },
})
const heading = (level: number, text: string) => schema.node('heading', { level }, schema.text(text))

test('outline keeps duplicate headings at their own positions and excludes code', () => {
  const doc = schema.node('doc', null, [
    heading(1, '旅行'), schema.node('code', null, schema.text('# 假标题')), heading(3, '旅行'),
  ])
  expect(outlineEntries(doc)).toEqual([
    { label: '旅行', level: 1, pos: 1 },
    { label: '旅行', level: 3, pos: 12 },
  ])
})

test('find returns editor ranges across emphasis but never across images or paragraphs', () => {
  const para = schema.node('paragraph', null, [
    schema.text('a'), schema.text('B', [schema.mark('strong')]), schema.text('a'),
    schema.node('image'), schema.text('ba'),
  ])
  const doc = schema.node('doc', null, [para, schema.node('paragraph', null, schema.text('b.ab'))])
  expect(findRanges(doc, 'AB')).toEqual([{ from: 1, to: 3 }, { from: 11, to: 13 }])
  expect(findRanges(doc, '.')).toEqual([{ from: 10, to: 11 }])
  expect(findRanges(doc, '')).toEqual([])
})
