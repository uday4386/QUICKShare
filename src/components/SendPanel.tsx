import { useMemo, useState } from 'react'
import { FileUp, Send, Trash2, Type } from 'lucide-react'
import {
  createShare,
  deleteShare,
  finalizeShare,
  uploadFileToSignedUrl,
} from '../lib/api'
import { MAX_TEXT_CHARS } from '../lib/constants'
import { formatBytes } from '../lib/format'
import { isConfigured } from '../lib/supabase'
import type { CreatedShareState, SelectedFile } from '../types'
import { Alert } from './Alert'
import { CodeDisplay } from './CodeDisplay'
import { FileDropzone } from './FileDropzone'
import { LocalFileList } from './FileList'

type ShareMode = 'text' | 'files'

export function SendPanel() {
  const [mode, setMode] = useState<ShareMode>('text')
  const [text, setText] = useState('')
  const [files, setFiles] = useState<SelectedFile[]>([])
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedShareState | null>(null)
  const [deleting, setDeleting] = useState(false)

  const totalBytes = useMemo(
    () => files.reduce((sum, item) => sum + item.file.size, 0),
    [files],
  )

  function addFiles(incoming: File[]) {
    setFiles((prev) => [
      ...prev,
      ...incoming.map((file) => ({
        id: crypto.randomUUID(),
        file,
      })),
    ])
  }

  function switchMode(next: ShareMode) {
    setMode(next)
    setError(null)
  }

  function resetComposer() {
    setText('')
    setFiles([])
    setCreated(null)
    setError(null)
    setProgress(null)
  }

  async function handleShare() {
    setError(null)

    if (!isConfigured) {
      setError('Add your Supabase URL and anon key to .env before sharing.')
      return
    }

    const shareText = mode === 'text' ? text : ''
    const shareFiles = mode === 'files' ? files : []

    if (mode === 'text' && !shareText.trim()) {
      setError('Please paste the text / SAP payload to share.')
      return
    }

    if (mode === 'files' && shareFiles.length === 0) {
      setError('Please select at least one file.')
      return
    }

    if (shareText.length > MAX_TEXT_CHARS) {
      setError('Text is too long for one share. Split the payload and try again.')
      return
    }

    setBusy(true)
    setProgress('Creating share…')

    try {
      const response = await createShare({
        textContent: shareText,
        files: shareFiles.map(({ file }) => ({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
        })),
      })

      const uploadedIds: string[] = []

      for (let i = 0; i < response.uploads.length; i++) {
        const target = response.uploads[i]
        const local = shareFiles[i]
        if (!local) {
          throw new Error(`Missing local file for upload target ${target.filename}`)
        }

        setProgress(`Uploading ${i + 1}/${response.uploads.length}: ${local.file.name}`)
        await uploadFileToSignedUrl(target, local.file, () => undefined)
        uploadedIds.push(target.fileId)
      }

      if (uploadedIds.length > 0) {
        setProgress('Finalizing…')
        await finalizeShare({
          shareId: response.shareId,
          deleteToken: response.deleteToken,
          uploadedFileIds: uploadedIds,
        })
      }

      setCreated({
        accessCode: response.accessCode,
        shareId: response.shareId,
        deleteToken: response.deleteToken,
        expiresAt: response.expiresAt,
      })
      setText('')
      setFiles([])
      setProgress(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Share failed')
      setProgress(null)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!created) return
    setDeleting(true)
    setError(null)
    try {
      await deleteShare({
        shareId: created.shareId,
        deleteToken: created.deleteToken,
      })
      resetComposer()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section className="flex h-full flex-col rounded border border-gray-300 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 border-b border-gray-200 pb-3">
        <h2 className="text-lg font-bold text-gray-900">Send</h2>
        <p className="text-sm text-gray-600">Choose Text or Files, then generate a code</p>
      </div>

      {error ? (
        <div className="mb-3">
          <Alert tone="error" message={error} onClose={() => setError(null)} />
        </div>
      ) : null}

      {created ? (
        <div className="space-y-3">
          <Alert
            tone="success"
            message="Share ready. Use this code on the other device."
          />
          <CodeDisplay code={created.accessCode} expiresAt={created.expiresAt} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetComposer}
              className="rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Share Again
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-2 rounded border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
            >
              {deleting ? <span className="spinner" /> : <Trash2 className="h-4 w-4" />}
              Delete Share
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => switchMode('text')}
              disabled={busy}
              className={
                mode === 'text'
                  ? 'inline-flex items-center justify-center gap-2 rounded border-2 border-blue-700 bg-blue-50 px-3 py-3 text-sm font-bold text-blue-800'
                  : 'inline-flex items-center justify-center gap-2 rounded border border-gray-300 bg-white px-3 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50'
              }
            >
              <Type className="h-4 w-4" />
              Text / Payload
            </button>
            <button
              type="button"
              onClick={() => switchMode('files')}
              disabled={busy}
              className={
                mode === 'files'
                  ? 'inline-flex items-center justify-center gap-2 rounded border-2 border-blue-700 bg-blue-50 px-3 py-3 text-sm font-bold text-blue-800'
                  : 'inline-flex items-center justify-center gap-2 rounded border border-gray-300 bg-white px-3 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50'
              }
            >
              <FileUp className="h-4 w-4" />
              Files
            </button>
          </div>

          {mode === 'text' ? (
            <label className="block flex-1">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-800">
                  Large text / SAP payload
                </span>
                <span className="text-xs text-gray-500">
                  Paste as-is (XML, IDoc, JSON, ABAP dump, etc.)
                </span>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={busy}
                spellCheck={false}
                placeholder={`Paste full payload here...\n\nExample:\n<?xml version="1.0"?>\n<IDOC>...</IDOC>`}
                className="payload-editor min-h-[420px] w-full resize-y rounded border border-gray-300 bg-gray-50 px-3 py-3 text-gray-900 outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100 sm:min-h-[520px]"
              />
              <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-gray-500">
                <span>Preserves spaces &amp; line breaks exactly</span>
                <span>
                  {text.length.toLocaleString()} / {MAX_TEXT_CHARS.toLocaleString()} chars
                </span>
              </div>
            </label>
          ) : (
            <div>
              <span className="mb-2 block text-sm font-semibold text-gray-800">
                Upload one or many files
              </span>
              <FileDropzone
                currentCount={files.length}
                currentBytes={totalBytes}
                onAdd={addFiles}
                disabled={busy}
              />
              <div className="mt-3">
                <LocalFileList
                  files={files}
                  onRemove={(id) => setFiles((prev) => prev.filter((f) => f.id !== id))}
                />
              </div>
              {files.length > 0 ? (
                <p className="mt-2 text-xs text-gray-600">
                  {files.length} file{files.length === 1 ? '' : 's'} selected ·{' '}
                  {formatBytes(totalBytes)}
                </p>
              ) : null}
            </div>
          )}

          {progress ? (
            <div className="flex items-center gap-2 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
              <span className="spinner" />
              <span>{progress}</span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleShare}
            disabled={busy}
            className="mt-auto inline-flex items-center justify-center gap-2 rounded bg-blue-700 px-5 py-3 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <span className="spinner border-white/30 border-t-white" /> : <Send className="h-4 w-4" />}
            Generate Share Code
          </button>
        </div>
      )}
    </section>
  )
}
