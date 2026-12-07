import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, Files, History, Inbox, X } from 'lucide-react'
import {
  getDownloadUrls,
  getShare,
  triggerBrowserDownload,
} from '../lib/api'
import { expandLargeFiles } from '../lib/largeFiles'
import { isConfigured } from '../lib/supabase'
import type { RetrievedShare } from '../types'
import { Alert } from './Alert'
import { ExpiryBadge } from './ExpiryBadge'
import { RemoteFileList } from './FileList'
import { createZip } from '../lib/zip'

type DownloadChoice = 'ask' | 'single' | 'bulk'

interface HistoryEntry {
  code: string
  name: string
  kind: string
  action: 'Shared' | 'Retrieved'
  usedAt: string
}

function loadHistory(): HistoryEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem('piloshare-history') ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is HistoryEntry =>
      item && typeof item.code === 'string' && typeof item.name === 'string' &&
      typeof item.kind === 'string' && typeof item.usedAt === 'string',
    ).slice(0, 5)
  } catch {
    return []
  }
}

export function ReceivePanel() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [downloadingAll, setDownloadingAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [share, setShare] = useState<RetrievedShare | null>(null)
  const [downloadChoice, setDownloadChoice] = useState<DownloadChoice>('ask')
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory)
  const [historyOpen, setHistoryOpen] = useState(false)

  const recordHistory = useCallback((entry: HistoryEntry) => {
    setHistory((previous) => {
      const next = [entry, ...previous.filter((item) => item.code !== entry.code)].slice(0, 5)
      try {
        localStorage.setItem('piloshare-history', JSON.stringify(next))
      } catch {
        // Keep the current session history available if browser storage is unavailable.
      }
      return next
    })
  }, [])

  useEffect(() => {
    function clearRetrievedShare(event: Event) {
      setCode('')
      setShare(null)
      setError(null)
      setDownloadChoice('ask')
      const detail = (event as CustomEvent<HistoryEntry>).detail
      if (detail?.code && detail.name && detail.kind) recordHistory(detail)
    }

    window.addEventListener('piloshare:share-created', clearRetrievedShare)
    return () => window.removeEventListener('piloshare:share-created', clearRetrievedShare)
  }, [recordHistory])

  function onCodeChange(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setCode(digits)
  }

  async function handleRetrieve() {
    setError(null)
    setShare(null)
    setDownloadChoice('ask')

    if (!isConfigured) {
      setError('Add your Supabase URL and anon key to .env before retrieving.')
      return
    }

    if (code.length !== 6) {
      setError('Enter the full 6-digit code.')
      return
    }

    setBusy(true)
    try {
      const result = await expandLargeFiles(await getShare(code))
      setShare(result)
      const historyName = result.files.length > 0
        ? `${result.files[0].filename}${result.files.length > 1 ? ` + ${result.files.length - 1} more` : ''}`
        : (result.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Text share')
      recordHistory({
        code: result.accessCode,
        name: historyName,
        kind: result.files.length > 0
          ? (result.textContent?.trim() ? 'Text + files' : 'Files')
          : 'Text',
        action: 'Retrieved',
        usedAt: new Date().toISOString(),
      })
      if (result.textContent !== null) {
        window.dispatchEvent(
          new CustomEvent('piloshare:text-retrieved', { detail: result.textContent }),
        )
      }
      if (result.files.length > 0) {
        window.dispatchEvent(new Event('piloshare:files-retrieved'))
      }
      if (result.files.length <= 1) {
        setDownloadChoice('single')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retrieve share')
    } finally {
      setBusy(false)
    }
  }

  async function downloadOne(fileId: string) {
    if (!share) return
    setDownloadingId(fileId)
    setError(null)
    try {
      const file = share.files.find((candidate) => candidate.id === fileId)
      if (!file) throw new Error('File is no longer available in this share.')

      if (file.parts?.length) {
        const downloads = await getDownloadUrls({
          accessCode: share.accessCode,
          all: true,
        })
        const downloadsById = new Map(downloads.map((item) => [item.fileId, item]))
        const chunks: Blob[] = []
        for (const part of file.parts) {
          const item = downloadsById.get(part.id)
          if (!item) throw new Error(`Download link unavailable for ${part.filename}`)
          const response = await fetch(item.url)
          if (!response.ok) throw new Error(`Could not download ${part.filename}`)
          chunks.push(await response.blob())
        }
        const blobUrl = URL.createObjectURL(new Blob(chunks, { type: file.mimeType }))
        triggerBrowserDownload(blobUrl, file.filename)
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
        return
      }

      const downloads = await getDownloadUrls({
        accessCode: share.accessCode,
        fileId,
      })
      const item = downloads[0]
      if (!item) throw new Error('Download link unavailable')
      triggerBrowserDownload(item.url, item.filename)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed')
    } finally {
      setDownloadingId(null)
    }
  }

  async function downloadAll() {
    if (!share || share.files.length === 0) return
    setDownloadingAll(true)
    setError(null)
    try {
      const downloads = await getDownloadUrls({
        accessCode: share.accessCode,
        all: true,
      })
      const downloadsById = new Map(downloads.map((item) => [item.fileId, item]))
      const zipEntries: Array<{ filename: string; data: Blob }> = []
      const usedNames = new Set<string>()

      for (const file of share.files) {
        let data: Blob
        if (file.parts?.length) {
          const chunks: Blob[] = []
          for (const part of file.parts) {
            const item = downloadsById.get(part.id)
            if (!item) throw new Error(`Download link unavailable for ${part.filename}`)
            const response = await fetch(item.url)
            if (!response.ok) throw new Error(`Could not download ${part.filename}`)
            chunks.push(await response.blob())
          }
          data = new Blob(chunks, { type: file.mimeType })
        } else {
          const item = downloadsById.get(file.id)
          if (!item) throw new Error(`Download link unavailable for ${file.filename}`)
          const response = await fetch(item.url)
          if (!response.ok) throw new Error(`Could not download ${file.filename}`)
          data = await response.blob()
        }

        let filename = file.filename
        let index = 2
        while (usedNames.has(filename.toLocaleLowerCase())) {
          const dot = file.filename.lastIndexOf('.')
          const stem = dot > 0 ? file.filename.slice(0, dot) : file.filename
          const extension = dot > 0 ? file.filename.slice(dot) : ''
          filename = `${stem} (${index++})${extension}`
        }
        usedNames.add(filename.toLocaleLowerCase())
        zipEntries.push({ filename, data })
      }
      const archive = await createZip(zipEntries)
      const archiveUrl = URL.createObjectURL(archive)
      triggerBrowserDownload(archiveUrl, `PiloShare-${share.accessCode}.zip`)
      window.setTimeout(() => URL.revokeObjectURL(archiveUrl), 60_000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk download failed')
    } finally {
      setDownloadingAll(false)
    }
  }

  const hasFiles = Boolean(share && share.files.length > 0)
  const multiFiles = Boolean(share && share.files.length > 1)
  const filesSlot = typeof document !== 'undefined'
    ? document.getElementById('retrieved-files-slot')
    : null

  return (
    <section className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.06)] sm:p-6">
      <div className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-gray-950">Retrieve</h2>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <History className="h-4 w-4" /> History
          </button>
        </div>
        <p className="mt-2 text-base text-gray-600">Enter the code from the other device.</p>
      </div>

      {historyOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistoryOpen(false)
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="history-title"
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h3 id="history-title" className="text-lg font-bold text-gray-950">Recent history</h3>
                <p className="mt-1 text-sm text-gray-500">Your last five shares and retrieved codes on this device.</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {history.length > 0 ? (
              <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
                {history.map((entry) => (
                  <li key={`${entry.code}-${entry.usedAt}`} className="rounded-xl border border-gray-200 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-gray-900">{entry.name}</p>
                        <p className="mt-1 text-sm text-gray-600">{entry.kind} · {entry.action}</p>
                      </div>
                      <span className="rounded-md bg-blue-50 px-2.5 py-1 font-mono text-base font-bold tracking-wider text-blue-800">
                        {entry.code}
                      </span>
                    </div>
                    <time className="mt-2 block text-xs text-gray-500" dateTime={entry.usedAt}>
                      {new Date(entry.usedAt).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center text-sm text-gray-500">
                No share history yet. Shared or retrieved codes will appear here.
              </p>
            )}
          </section>
        </div>
      ) : null}

      {error ? (
        <div className="mb-3">
          <Alert tone="error" message={error} onClose={() => setError(null)} />
        </div>
      ) : null}

      <div className="mb-4">
        <div className="flex flex-col gap-3">
          <input
            id="access-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6-digit code"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRetrieve()
            }}
            disabled={busy}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-center text-2xl font-bold tracking-[0.2em] text-gray-700 outline-none placeholder:text-lg placeholder:tracking-[0.12em] placeholder:text-gray-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          <button
            type="button"
            onClick={handleRetrieve}
            disabled={busy}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3.5 text-base font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
          >
            {busy ? <span className="spinner border-white/30 border-t-white" /> : null}
            Retrieve
          </button>
        </div>
      </div>

      {share ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2">
            <p className="text-sm text-gray-700">
              Code:{' '}
              <span className="font-bold tracking-widest text-gray-900">{share.accessCode}</span>
            </p>
            <ExpiryBadge expiresAt={share.expiresAt} />
          </div>

          {hasFiles ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-gray-900">
                  Shared files ({share.files.length})
                </h3>
              </div>

              {multiFiles && downloadChoice === 'ask' ? (
                <div className="rounded border border-amber-300 bg-amber-50 p-4">
                  <p className="mb-3 text-sm font-semibold text-amber-950">
                    This share has {share.files.length} files. How do you want to download?
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setDownloadChoice('single')}
                      className="inline-flex items-center justify-center gap-2 rounded border border-blue-700 bg-white px-3 py-3 text-sm font-bold text-blue-800 hover:bg-blue-50"
                    >
                      <Download className="h-4 w-4" />
                      Single File Download
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDownloadChoice('bulk')
                        void downloadAll()
                      }}
                      disabled={downloadingAll}
                      className="inline-flex items-center justify-center gap-2 rounded bg-blue-700 px-3 py-3 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                    >
                      {downloadingAll ? (
                        <span className="spinner border-white/30 border-t-white" />
                      ) : (
                        <Files className="h-4 w-4" />
                      )}
                      Bulk Download ZIP
                    </button>
                  </div>
                </div>
              ) : null}

              {(downloadChoice === 'single' || (!multiFiles && hasFiles)) && (
                <div className="space-y-2">
                  {multiFiles ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-gray-600">
                        Click <strong>Download This File</strong> for any one file.
                      </p>
                      <button
                        type="button"
                        onClick={() => setDownloadChoice('ask')}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Change download option
                      </button>
                    </div>
                  ) : null}
                  {!filesSlot ? (
                    <RemoteFileList
                      files={share.files}
                      downloadingId={downloadingId}
                      onDownload={downloadOne}
                    />
                  ) : null}
                </div>
              )}

              {filesSlot ? createPortal(
                <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
                  <h3 className="text-sm font-bold text-gray-900">Retrieved files</h3>
                  <RemoteFileList
                    files={share.files}
                    downloadingId={downloadingId}
                    onDownload={downloadOne}
                  />
                </div>,
                filesSlot,
              ) : null}

              {downloadChoice === 'bulk' && multiFiles ? (
                <div className="space-y-3 rounded border border-gray-300 bg-gray-50 p-3">
                  <p className="text-sm text-gray-700">
                    {downloadingAll
                      ? 'Downloading files and preparing a ZIP archive…'
                      : `ZIP archive prepared for ${share.files.length} files.`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void downloadAll()}
                      disabled={downloadingAll}
                      className="inline-flex items-center gap-2 rounded bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                    >
                      {downloadingAll ? (
                        <span className="spinner border-white/30 border-t-white" />
                      ) : (
                        <Files className="h-3.5 w-3.5" />
                      )}
                      Download ZIP Again
                    </button>
                    <button
                      type="button"
                      onClick={() => setDownloadChoice('single')}
                      className="rounded border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-100"
                    >
                      Switch to Single File
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {!share.textContent?.trim() && !hasFiles ? (
            <p className="rounded border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              This share has no text or uploaded files.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-auto rounded border border-dashed border-gray-300 bg-gray-50 px-4 py-10 text-center">
          <Inbox className="mx-auto mb-3 h-8 w-8 text-gray-400" />
          <p className="text-sm text-gray-500">
            After retrieve, text/payload and files will show here.
          </p>
        </div>
      )}
    </section>
  )
}
