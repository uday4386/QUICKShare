import { Download, FileIcon, Trash2 } from 'lucide-react'
import { extensionLabel, formatBytes } from '../lib/format'
import type { SharedFileInfo } from '../types'

export function LocalFileList({
  files,
  onRemove,
}: {
  files: Array<{ id: string; file: File }>
  onRemove: (id: string) => void
}) {
  if (files.length === 0) return null

  return (
    <ul className="space-y-2">
      {files.map(({ id, file }) => (
        <li
          key={id}
          className="flex items-center gap-3 rounded border border-gray-300 bg-white px-3 py-2"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-blue-100 text-[10px] font-bold text-blue-800">
            {extensionLabel(file.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-gray-900">{file.name}</p>
            <p className="text-xs text-gray-500">
              {formatBytes(file.size)} · {file.type || 'unknown type'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRemove(id)}
            className="rounded border border-gray-300 p-1.5 text-gray-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
            aria-label={`Remove ${file.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function RemoteFileList({
  files,
  downloadingId,
  onDownload,
}: {
  files: SharedFileInfo[]
  downloadingId: string | null
  onDownload: (fileId: string) => void
}) {
  if (files.length === 0) {
    return (
      <p className="rounded border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
        No files in this share.
      </p>
    )
  }

  return (
    <ul className="space-y-2">
      {files.map((file, index) => (
        <li
          key={file.id}
          className="flex flex-col gap-2 rounded border border-gray-300 bg-white px-3 py-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-gray-100 text-gray-700">
              <FileIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-900">
                {index + 1}. {file.filename}
              </p>
              <p className="text-xs text-gray-500">
                {formatBytes(file.size)} · {extensionLabel(file.filename)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDownload(file.id)}
            disabled={downloadingId === file.id}
            className="inline-flex items-center justify-center gap-1.5 rounded border border-blue-700 bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {downloadingId === file.id ? (
              <span className="spinner border-white/30 border-t-white" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Download This File
          </button>
        </li>
      ))}
    </ul>
  )
}
