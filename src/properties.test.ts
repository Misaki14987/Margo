import { expect, test } from 'bun:test'
import { joinNote, splitNote } from './markdown'
import { propertyRows, replaceProperty } from './properties'

test('editing a property preserves every other frontmatter byte', () => {
  const source = '\uFEFF--- \r\n# note\nstatus: "draft"  # keep\r\ntags: [one, two]\nnested:\n  name: value\nextra: |\r\n  multi-line\n... \r\n# Title\n'
  const note = splitNote(source)
  expect(propertyRows(note.yaml).map(row => row.name)).toEqual(['status', 'tags'])
  const yaml = replaceProperty(note.yaml, 0, '"ready"')
  expect(yaml).not.toBeNull()
  expect(joinNote(note, note.body, yaml ?? note.yaml)).toBe(source.replace('"draft"', '"ready"'))
})

test('a property edit cannot insert YAML syntax outside its value', () => {
  const source = 'status: draft # keep\nother: [one, two]'
  for (const value of ['draft # injected', 'draft\nnew: value', '[unclosed', '']) {
    expect(replaceProperty(source, 0, value)).toBeNull()
  }
  expect(replaceProperty(source, 1, '[three]')).toBe('status: draft # keep\nother: [three]')
  expect(propertyRows('status: [unclosed')).toEqual([])
})
