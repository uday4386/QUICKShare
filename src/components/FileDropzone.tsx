import { useCallback, useRef, useState } from 'react'
import clsx from 'clsx'
import { Upload } from 'lucide-react'
import { MAX_FILES, MAX_TOTAL_BYTES } from '../lib/constants'
import { formatBytes } from '../lib/format'

export function FileDropzone({
  currentCount,
  currentBytes,
  onAdd,
  disabled,
}: {
  currentCount: number
  currentBytes: number
  onAdd: (files: File[]) => void
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hint, setHint] = useState<string | null>(null)

  const ingest = useCallback(
    (list: FileList | File[]) => {
      const incoming = Array.from(list)
      if (incoming.length === 0) return

      let remainingSlots = Math.max(0, MAX_FILES - currentCount)
      let remainingBytes = Math.max(0, MAX_TOTAL_BYTES - currentBytes)
      const kept: File[] = []
      let tooLargeForShare = 0
      let tooManyFiles = 0

      for (const file of incoming) {
        if (remainingSlots <= 0) {
          tooManyFiles += 1
          continue
        }
        if (file.size > remainingBytes) {
          tooLargeForShare += 1
          continue
        }
        kept.push(file)
        remainingSlots -= 1
        remainingBytes -= file.size
      }

      const messages: string[] = []
      if (tooLargeForShare > 0) messages.push(`${tooLargeForShare} file(s) skipped: a share can contain up to 1 GB total.`)
      if (tooManyFiles > 0) messages.push(`${tooManyFiles} file(s) skipped: a share can contain up to 50 files.`)
      setHint(messages.length ? messages.join('. ') : null)
      if (kept.length) onAdd(kept)
    },
    [currentBytes, currentCount, onAdd],
  )

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
        }}
        onClick={() => !disabled && inputRef.current?.click()}
        onDragEnter={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          if (!disabled) ingest(e.dataTransfer.files)
        }}
        className={clsx(
          'flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed px-4 py-8 text-center',
          dragging
            ? 'border-blue-600 bg-blue-50'
            : 'border-gray-300 bg-gray-50 hover:border-blue-500 hover:bg-blue-50/40',
          disabled && 'pointer-events-none opacity-60',
        )}
      >
        <Upload className="mb-2 h-6 w-6 text-blue-700" />
        <p className="text-sm font-semibold text-gray-800">Drag & drop files here</p>
        <p className="mt-1 text-xs text-gray-500">
          or click to browse · up to {formatBytes(MAX_TOTAL_BYTES)} total
        </p>
        <p className="mt-1 text-xs text-gray-500">
          Files over 50 MB are split into parts and restored when downloaded.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          disabled={disabled}
          onChange={(e) => {
            if (e.target.files) ingest(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {hint ? <p className="mt-2 text-xs text-amber-700">{hint}</p> : null}
    </div>
  )
}
