import {
  MAX_FILES,
  MAX_STORAGE_OBJECT_BYTES,
  MAX_TOTAL_BYTES,
  UPLOAD_PART_BYTES,
} from './constants'
import { getDownloadUrls } from './api'
import type { RetrievedShare, SharedFileInfo } from '../types'

const PART_PREFIX = '__piloshare_part_'
const MANIFEST_PREFIX = '__piloshare_manifest_'
const MANIFEST_FORMAT = 'piloshare-chunks-v1'

interface ChunkGroupManifest {
  groupId: string
  filename: string
  mimeType: string
  size: number
  parts: string[]
}

interface ChunkManifest {
  format: typeof MANIFEST_FORMAT
  files: ChunkGroupManifest[]
}

export interface PreparedUploadFile {
  file: File
  label: string
}

export function prepareUploadFiles(files: File[]): PreparedUploadFile[] {
  const prepared: PreparedUploadFile[] = []
  const groups: ChunkGroupManifest[] = []

  for (const file of files) {
    if (file.size <= MAX_TOTAL_BYTES && file.size <= MAX_STORAGE_OBJECT_BYTES) {
      prepared.push({ file, label: file.name })
      continue
    }

    if (file.size > MAX_TOTAL_BYTES) {
      throw new Error(`${file.name} exceeds the 1 GB per-share limit.`)
    }

    const groupId = crypto.randomUUID()
    const partCount = Math.ceil(file.size / UPLOAD_PART_BYTES)
    const partNames: string[] = []

    for (let partIndex = 0; partIndex < partCount; partIndex++) {
      const start = partIndex * UPLOAD_PART_BYTES
      const end = Math.min(start + UPLOAD_PART_BYTES, file.size)
      const partName = `${PART_PREFIX}${groupId}_${String(partIndex + 1).padStart(4, '0')}.bin`
      const part = new File(
        [file.slice(start, end)],
        partName,
        { type: 'application/octet-stream', lastModified: file.lastModified },
      )
      prepared.push({ file: part, label: `${file.name} (part ${partIndex + 1}/${partCount})` })
      partNames.push(partName)
    }

    groups.push({
      groupId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      parts: partNames,
    })
  }

  if (groups.length > 0) {
    const manifest: ChunkManifest = { format: MANIFEST_FORMAT, files: groups }
    const manifestName = `${MANIFEST_PREFIX}${crypto.randomUUID()}.json`
    const manifestFile = new File(
      [JSON.stringify(manifest)],
      manifestName,
      { type: 'application/json' },
    )
    prepared.push({ file: manifestFile, label: 'Large-file metadata' })
  }

  if (prepared.length > MAX_FILES) {
    throw new Error(
      `This upload needs ${prepared.length} storage items after splitting. A share can contain up to ${MAX_FILES}. Select fewer or smaller files.`,
    )
  }

  const preparedSize = prepared.reduce((sum, item) => sum + item.file.size, 0)
  if (preparedSize > MAX_TOTAL_BYTES) {
    throw new Error('The split files and metadata exceed the 1 GB per-share limit.')
  }

  return prepared
}

function isChunkManifest(value: unknown): value is ChunkManifest {
  if (!value || typeof value !== 'object') return false
  const manifest = value as Partial<ChunkManifest>
  return manifest.format === MANIFEST_FORMAT && Array.isArray(manifest.files)
}

export async function expandLargeFiles(share: RetrievedShare): Promise<RetrievedShare> {
  const manifestFile = share.files.find((file) => file.filename.startsWith(MANIFEST_PREFIX))
  if (!manifestFile) return share

  try {
    const [manifestDownload] = await getDownloadUrls({
      accessCode: share.accessCode,
      fileId: manifestFile.id,
    })
    if (!manifestDownload) return share

    const response = await fetch(manifestDownload.url)
    if (!response.ok) return share

    const parsed: unknown = JSON.parse(await response.text())
    if (!isChunkManifest(parsed)) return share

    const filesByName = new Map(share.files.map((file) => [file.filename, file]))
    const consumedNames = new Set<string>([manifestFile.filename])
    const expanded: SharedFileInfo[] = []

    for (const group of parsed.files) {
      if (
        !group || typeof group.groupId !== 'string' ||
        typeof group.filename !== 'string' || typeof group.mimeType !== 'string' ||
        !Number.isFinite(group.size) || group.size <= 0 ||
        !Array.isArray(group.parts) || group.parts.length === 0 ||
        group.parts.some((name) => typeof name !== 'string' || !name.startsWith(PART_PREFIX))
      ) {
        return share
      }

      const parts = group.parts.map((name) => filesByName.get(name))
      if (parts.some((part) => !part)) return share

      const verifiedParts = parts as SharedFileInfo[]
      if (verifiedParts.reduce((sum, part) => sum + part.size, 0) !== group.size) return share
      for (const name of group.parts) consumedNames.add(name)

      expanded.push({
        id: `chunked:${group.groupId}`,
        filename: group.filename,
        size: group.size,
        mimeType: group.mimeType,
        parts: verifiedParts,
      })
    }

    const regularFiles = share.files.filter((file) => !consumedNames.has(file.filename))
    return { ...share, files: [...regularFiles, ...expanded] }
  } catch {
    // Preserve visibility of the stored files if the manifest cannot be read.
    return share
  }
}
