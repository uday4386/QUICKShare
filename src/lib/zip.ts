export interface ZipEntry {
  filename: string
  data: Blob
}

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let value = n
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  crcTable[n] = value >>> 0
}

async function crc32(blob: Blob): Promise<number> {
  let crc = 0xffffffff
  const reader = blob.stream().getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      for (const byte of value) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
    }
  } finally {
    reader.releaseLock()
  }
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear())
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
  }
}

function localHeader(name: Uint8Array, size: number, crc: number, date: number, time: number) {
  const bytes = new Uint8Array(30 + name.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 0x0800, true)
  view.setUint16(8, 0, true)
  view.setUint16(10, time, true)
  view.setUint16(12, date, true)
  view.setUint32(14, crc, true)
  view.setUint32(18, size, true)
  view.setUint32(22, size, true)
  view.setUint16(26, name.length, true)
  bytes.set(name, 30)
  return bytes
}

function centralHeader(
  name: Uint8Array,
  size: number,
  crc: number,
  date: number,
  time: number,
  offset: number,
) {
  const bytes = new Uint8Array(46 + name.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x02014b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 20, true)
  view.setUint16(8, 0x0800, true)
  view.setUint16(10, 0, true)
  view.setUint16(12, time, true)
  view.setUint16(14, date, true)
  view.setUint32(16, crc, true)
  view.setUint32(20, size, true)
  view.setUint32(24, size, true)
  view.setUint16(28, name.length, true)
  view.setUint32(42, offset, true)
  bytes.set(name, 46)
  return bytes
}

export async function createZip(entries: ZipEntry[]): Promise<Blob> {
  if (entries.length > 0xffff) throw new Error('Too many files for a ZIP archive.')

  const encoder = new TextEncoder()
  const localParts: BlobPart[] = []
  const centralParts: Uint8Array[] = []
  let localOffset = 0

  for (const entry of entries) {
    if (entry.data.size > 0xffffffff) throw new Error(`${entry.filename} is too large for a ZIP archive.`)
    const name = encoder.encode(entry.filename)
    if (name.length > 0xffff) throw new Error('A filename is too long for a ZIP archive.')
    const checksum = await crc32(entry.data)
    const stamp = dosDateTime(new Date())
    const header = localHeader(name, entry.data.size, checksum, stamp.date, stamp.time)
    localParts.push(header.buffer as ArrayBuffer, entry.data)
    centralParts.push(centralHeader(name, entry.data.size, checksum, stamp.date, stamp.time, localOffset))
    localOffset += header.length + entry.data.size
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, entries.length, true)
  endView.setUint16(10, entries.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, localOffset, true)

  const centralBuffers = centralParts.map((part) => part.buffer as ArrayBuffer)
  return new Blob([...localParts, ...centralBuffers, end.buffer as ArrayBuffer], {
    type: 'application/zip',
  })
}
