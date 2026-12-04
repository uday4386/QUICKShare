import { useState } from 'react'
import { Check, Copy, Download, Files, Inbox } from 'lucide-react'
import {
  getDownloadUrls,
  getShare,
  triggerBrowserDownload,
} from '../lib/api'
import { isConfigured } from '../lib/supabase'
import type { RetrievedShare } from '../types'
import { Alert } from './Alert'
import { ExpiryBadge } from './ExpiryBadge'
import { RemoteFileList } from './FileList'

type DownloadChoice = 'ask' | 'single' | 'bulk'

export function ReceivePanel() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [downloadingAll, setDownloadingAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [share, setShare] = useState<RetrievedShare | null>(null)
  const [copied, setCopied] = useState(false)
  const [downloadChoice, setDownloadChoice] = useState<DownloadChoice>('ask')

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
      const result = await getShare(code)
      setShare(result)
      if (result.files.length <= 1) {
        setDownloadChoice('single')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retrieve share')
    } finally {
      setBusy(false)
    }
  }

  async function copyText() {
    if (!share?.textContent) return
    await navigator.clipboard.writeText(share.textContent)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  async function downloadOne(fileId: string) {
    if (!share) return
    setDownloadingId(fileId)
    setError(null)
    try {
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
      for (const item of downloads) {
        triggerBrowserDownload(item.url, item.filename)
        await new Promise((r) => setTimeout(r, 250))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk download failed')
    } finally {
      setDownloadingAll(false)
    }
  }

  const hasText = Boolean(share?.textContent?.trim())
  const hasFiles = Boolean(share && share.files.length > 0)
  const multiFiles = Boolean(share && share.files.length > 1)

  return (
    <section className="flex h-full flex-col rounded border border-gray-300 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 border-b border-gray-200 pb-3">
        <h2 className="text-lg font-bold text-gray-900">Receive</h2>
        <p className="text-sm text-gray-600">Enter code to open shared text or files</p>
      </div>

      {error ? (
        <div className="mb-3">
          <Alert tone="error" message={error} onClose={() => setError(null)} />
        </div>
      ) : null}

      <div className="mb-4">
        <label className="mb-1.5 block text-sm font-semibold text-gray-800" htmlFor="access-code">
          Access code
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="access-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRetrieve()
            }}
            disabled={busy}
            className="w-full rounded border border-gray-300 bg-white px-3 py-2.5 text-center text-2xl font-bold tracking-[0.35em] text-gray-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 sm:text-left"
          />
          <button
            type="button"
            onClick={handleRetrieve}
            disabled={busy}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60"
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

          {hasText ? (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-gray-900">Shared text / payload</h3>
                <button
                  type="button"
                  onClick={copyText}
                  className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-green-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Full Text'}
                </button>
              </div>
              <pre className="payload-editor max-h-[420px] min-h-[220px] overflow-auto rounded border border-gray-300 bg-gray-50 px-3 py-3 text-gray-900">
                {share.textContent}
              </pre>
            </div>
          ) : null}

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
                      Bulk Download All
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
                  <RemoteFileList
                    files={share.files}
                    downloadingId={downloadingId}
                    onDownload={downloadOne}
                  />
                </div>
              )}

              {downloadChoice === 'bulk' && multiFiles ? (
                <div className="space-y-3 rounded border border-gray-300 bg-gray-50 p-3">
                  <p className="text-sm text-gray-700">
                    {downloadingAll
                      ? 'Downloading all files… allow multiple downloads in the browser if asked.'
                      : `Bulk download started for ${share.files.length} files.`}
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
                      Download All Again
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

          {!hasText && !hasFiles ? (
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
