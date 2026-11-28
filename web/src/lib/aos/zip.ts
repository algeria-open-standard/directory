// The ZIP container of an AOS file, read strictly, in the browser. It is the
// reader of the reference implementation (impl/js/src/zip.mjs of the standard)
// written for a page: the same refusals, in the same order. A file dropped on
// the page is read here and goes nowhere else.

export const LIMITS = { entries: 10_000, entrySize: 64 * 1024 * 1024, totalSize: 512 * 1024 * 1024 }

export class ContainerError extends Error {}

export function safePath(name: string): boolean {
  if (name.length === 0 || name.length > 512) return false
  if (name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false
  return name.split('/').every((s) => s !== '' && s !== '.' && s !== '..')
}

const TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Inflates a raw deflate stream, and stops as soon as it gives more than it said it would. */
async function inflate(body: Uint8Array, size: number): Promise<Uint8Array> {
  const stream = new Blob([body as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const out = new Uint8Array(size)
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > size) {
      await reader.cancel()
      throw new Error('longer than announced')
    }
    out.set(value, at)
    at += value.length
  }
  if (at !== size) throw new Error('shorter than announced')
  return out
}

const text = new TextDecoder('utf-8', { fatal: true })

/** Reads an archive into a Map of name → bytes, in the order of the archive, or throws a ContainerError. */
export async function readZip(bytes: Uint8Array, limits = LIMITS): Promise<Map<string, Uint8Array>> {
  const fail = (why: string): never => {
    throw new ContainerError(why)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)
  if (bytes.length < 22) fail('not a ZIP archive')
  const end = bytes.length - 22
  if (u32(end) !== 0x06054b50) fail('no end record at the end of the file')
  if (u16(end + 4) !== 0 || u16(end + 6) !== 0) fail('archives on several disks are not allowed')
  const count = u16(end + 10)
  const dirSize = u32(end + 12)
  const dirAt = u32(end + 16)
  if (count === 0xffff || dirAt === 0xffffffff) fail('ZIP64 is not allowed')
  if (count > limits.entries) fail(`too many entries (${count})`)
  if (dirAt + dirSize !== end) fail('the central directory does not end at the end record')

  const files = new Map<string, Uint8Array>()
  let at = dirAt
  let total = 0
  let expected = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50) fail('damaged central directory')
    const flags = u16(at + 8)
    const method = u16(at + 10)
    const crc = u32(at + 16)
    const packed = u32(at + 20)
    const size = u32(at + 24)
    const nameLen = u16(at + 28)
    const extraLen = u16(at + 30)
    const commentLen = u16(at + 32)
    const local = u32(at + 42)
    let name = ''
    try {
      name = text.decode(bytes.subarray(at + 46, at + 46 + nameLen))
    } catch {
      fail('an entry name is not UTF-8')
    }
    at += 46 + nameLen + extraLen + commentLen
    if (flags & 0x0001) fail(`${name}: encrypted entries are not allowed`)
    if (flags & 0x0008) fail(`${name}: entries with a data descriptor are not allowed`)
    if (method !== 0 && method !== 8) fail(`${name}: compression method ${method} is not allowed`)
    // the kind of file must be readable at a fixed place, without unpacking anything
    if (name === 'mimetype' && (method !== 0 || extraLen !== 0)) fail('mimetype must be stored uncompressed, without extra field')
    if (!safePath(name)) fail(`unsafe path: ${JSON.stringify(name)}`)
    if (files.has(name)) fail(`duplicate entry: ${name}`)
    if (size > limits.entrySize) fail(`${name}: larger than ${limits.entrySize} bytes`)
    total += size
    if (total > limits.totalSize) fail(`the archive inflates beyond ${limits.totalSize} bytes`)
    if (local !== expected) fail(`${name}: entries must follow each other without gap`)
    if (local + 30 > dirAt || u32(local) !== 0x04034b50) fail(`${name}: damaged entry`)
    const localNameLen = u16(local + 26)
    if (text.decode(bytes.subarray(local + 30, local + 30 + localNameLen)) !== name) fail(`${name}: named otherwise in its own header`)
    if (u16(local + 8) !== method || u32(local + 18) !== packed || u32(local + 22) !== size) fail(`${name}: its two headers disagree`)
    if (name === 'mimetype' && u16(local + 28) !== 0) fail('mimetype must be stored uncompressed, without extra field')
    const start = local + 30 + localNameLen + u16(local + 28)
    if (start + packed > dirAt) fail(`${name}: runs past the central directory`)
    expected = start + packed
    const body = bytes.subarray(start, start + packed)
    let data: Uint8Array
    try {
      data = method === 0 ? body.slice() : await inflate(body, size)
    } catch {
      return fail(`${name}: cannot be inflated`)
    }
    if (data.length !== size) fail(`${name}: is ${data.length} bytes, its header says ${size}`)
    if (crc32(data) !== crc) fail(`${name}: checksum mismatch`)
    files.set(name, data)
  }
  if (expected !== dirAt) fail('data between the last entry and the central directory')
  return files
}

/** Deflates bytes as a raw stream. */
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const utf8 = new TextEncoder()

/**
 * Writes an archive as the standard asks (AOS Core, 2): the entries in the
 * order given, "mimetype" first and stored, the others deflated, no extra
 * field, no data descriptor, names in UTF-8, a fixed date so that the same
 * content gives the same archive. It is the writer of the reference
 * implementation (writeZip of impl/js/src/zip.mjs), for a page: what it writes,
 * the strict reader above reads.
 */
export async function writeZip(entries: { name: string; data: Uint8Array }[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  const seen = new Set<string>()
  let offset = 0
  for (const { name, data } of entries) {
    if (!safePath(name)) throw new ContainerError(`unsafe path: ${name}`)
    if (seen.has(name)) throw new ContainerError(`duplicate entry: ${name}`)
    seen.add(name)
    const nameBytes = utf8.encode(name)
    const store = name === 'mimetype' || data.length === 0
    const body = store ? data : await deflate(data)
    const head = new Uint8Array(30)
    const h = new DataView(head.buffer)
    h.setUint32(0, 0x04034b50, true)
    h.setUint16(4, 20, true) // version needed
    h.setUint16(6, 0x0800, true) // names are UTF-8
    h.setUint16(8, store ? 0 : 8, true)
    h.setUint16(10, 0, true) // time
    h.setUint16(12, 0x0021, true) // date: 1980-01-01
    h.setUint32(14, crc32(data), true)
    h.setUint32(18, body.length, true)
    h.setUint32(22, data.length, true)
    h.setUint16(26, nameBytes.length, true)
    h.setUint16(28, 0, true)
    chunks.push(head, nameBytes, body)
    const dir = new Uint8Array(46)
    const d = new DataView(dir.buffer)
    d.setUint32(0, 0x02014b50, true)
    d.setUint16(4, 20, true)
    dir.set(head.subarray(4, 30), 6) // version needed … extra length
    d.setUint32(42, offset, true)
    central.push(dir, nameBytes)
    offset += 30 + nameBytes.length + body.length
  }
  const dirSize = central.reduce((n, b) => n + b.length, 0)
  const end = new Uint8Array(22)
  const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true)
  e.setUint16(8, entries.length, true)
  e.setUint16(10, entries.length, true)
  e.setUint32(12, dirSize, true)
  e.setUint32(16, offset, true)
  const out = new Uint8Array(offset + dirSize + 22)
  let at = 0
  for (const part of [...chunks, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
