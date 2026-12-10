import { isMap, isScalar, isSeq, parseDocument } from 'yaml'

export function metadataDocument(yaml: string) {
  return parseDocument(yaml, { strict: true, uniqueKeys: true })
}

export function propertyRows(yaml: string) {
  const doc = metadataDocument(yaml)
  if (doc.errors.length || !isMap(doc.contents)) return []
  return doc.contents.items.flatMap(({ key, value }) => {
    if (!isScalar(key) || typeof key.value !== 'string' || !key.value) return []
    const inline = isScalar(value) || ((isMap(value) || isSeq(value)) && value.flow)
    if (!inline || value.tag || value.anchor || !value.range) return []
    const [from, to] = value.range
    const source = yaml.slice(from, to)
    if (!source || /[\r\n]/.test(source)) return []
    return [{ name: key.value, source, from, to }]
  })
}

export function replaceProperty(yaml: string, index: number, input: string) {
  const row = propertyRows(yaml)[index]
  const source = input.trim()
  if (!row || !source || /[\r\n]/.test(source)) return null
  const next = yaml.slice(0, row.from) + source + yaml.slice(row.to)
  const edited = propertyRows(next)[index]
  return edited?.name === row.name && edited.from === row.from && edited.source === source ? next : null
}
