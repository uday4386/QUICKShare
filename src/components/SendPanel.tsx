import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Clipboard, Copy, Download, FileUp, Send, Trash2, Type, X } from 'lucide-react'
import {
  createShare,
  deleteShare,
  finalizeShare,
  uploadFileToSignedUrl,
} from '../lib/api'
import {
  MAX_STORAGE_OBJECT_BYTES,
  MAX_TEXT_CHARS,
  UPLOAD_PART_BYTES,
} from '../lib/constants'
import { prepareUploadFiles } from '../lib/largeFiles'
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
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    function showRetrievedText(event: Event) {
      const retrievedText = (event as CustomEvent<string>).detail
      setMode('text')
      setText(retrievedText)
      setCreated(null)
      setError(null)
    }

    window.addEventListener('piloshare:text-retrieved', showRetrievedText)
    function showRetrievedFiles() {
      setMode('files')
      setCreated(null)
      setError(null)
    }

    window.addEventListener('piloshare:files-retrieved', showRetrievedFiles)
    return () => {
      window.removeEventListener('piloshare:text-retrieved', showRetrievedText)
      window.removeEventListener('piloshare:files-retrieved', showRetrievedFiles)
    }
  }, [])

  const totalBytes = useMemo(
    () => files.reduce((sum, item) => sum + item.file.size, 0),
    [files],
  )
  const largeFiles = useMemo(
    () => files.filter(({ file }) => file.size > MAX_STORAGE_OBJECT_BYTES),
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
      const uploadFiles = prepareUploadFiles(shareFiles.map(({ file }) => file))
      const response = await createShare({
        textContent: shareText,
        files: uploadFiles.map(({ file }) => ({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
        })),
      })

      if (response.uploads.length !== uploadFiles.length) {
        throw new Error('The server returned an incomplete set of upload links.')
      }

      const uploadedIds = new Array<string>(response.uploads.length)
      const uploadBytes = uploadFiles.reduce((sum, item) => sum + item.file.size, 0)
      let completedBytes = 0
      let nextUploadIndex = 0
      const activeProgress = new Map<number, number>()

      const uploadWorker = async () => {
        while (true) {
          const index = nextUploadIndex++
          if (index >= response.uploads.length) return

          const target = response.uploads[index]
          const local = uploadFiles[index]
          if (!target || !local) {
            throw new Error(`Missing local file for upload target ${target?.filename ?? index + 1}`)
          }

          setProgress(`Uploading ${index + 1}/${response.uploads.length}: ${local.label} · 0%`)
          await uploadFileToSignedUrl(target, local.file, (filePct) => {
            activeProgress.set(index, local.file.size * filePct / 100)
            const inFlightBytes = Array.from(activeProgress.values())
              .reduce((sum, bytes) => sum + bytes, 0)
            const totalPct = uploadBytes > 0
              ? Math.min(100, Math.floor(((completedBytes + inFlightBytes) / uploadBytes) * 100))
              : 100
            setProgress(`Uploading ${index + 1}/${response.uploads.length}: ${local.label} · ${totalPct}%`)
          })
          completedBytes += local.file.size
          activeProgress.delete(index)
          uploadedIds[index] = target.fileId
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(2, response.uploads.length) }, () => uploadWorker()),
      )

      if (uploadedIds.length > 0) {
        setProgress('Finalizing…')
        await finalizeShare({
          shareId: response.shareId,
          deleteToken: response.deleteToken,
          uploadedFileIds: uploadedIds,
        })
      }

      const historyName = shareFiles.length > 0
        ? `${shareFiles[0].file.name}${shareFiles.length > 1 ? ` + ${shareFiles.length - 1} more` : ''}`
        : (shareText.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Text share')
      window.dispatchEvent(new CustomEvent('piloshare:share-created', {
        detail: {
          code: response.accessCode,
          name: historyName,
          kind: shareFiles.length > 0 ? (shareText.trim() ? 'Text + files' : 'Files') : 'Text',
          action: 'Shared',
          usedAt: new Date().toISOString(),
        },
      }))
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

  async function pasteText() {
    try {
      setText(await navigator.clipboard.readText())
      setError(null)
    } catch {
      setError('Clipboard access is unavailable. Paste using Ctrl+V instead.')
    }
  }

  async function copyText() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('Could not copy text to the clipboard.')
    }
  }

  function downloadText() {
    if (!text) return
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'quick-share-text.txt'
    link.click()
    URL.revokeObjectURL(url)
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
    <section className="min-w-0">

      {error ? (
        <div className="mb-3">
          <Alert tone="error" message={error} onClose={() => setError(null)} />
        </div>
      ) : null}

      {mode === 'files' && largeFiles.length > 0 && !error ? (
        <div className="mb-3">
          <Alert
            tone="info"
            message={`${largeFiles.length} large file(s) will be split into ${largeFiles.reduce((sum, { file }) => sum + Math.ceil(file.size / UPLOAD_PART_BYTES), 0)} upload parts and restored as the original file after download. This may take a few minutes.`}
          />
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
        <div className="flex flex-col gap-4">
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
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-semibold text-gray-700">Your text</span>
                <span className="text-sm text-gray-600">
                  {text.length.toLocaleString()} / {MAX_TEXT_CHARS.toLocaleString()} characters
                </span>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={busy}
                spellCheck={false}
                placeholder="Type or paste the text you want on your other device"
                className="payload-editor text-input h-[55vh] min-h-[220px] max-h-[520px] w-full resize-y rounded-2xl border border-gray-200 bg-white px-5 py-5 text-gray-900 shadow-sm outline-none placeholder:font-sans placeholder:text-base placeholder:text-gray-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => void pasteText()} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Clipboard className="h-4 w-4" />Paste from clipboard</button>
                <button type="button" onClick={() => void copyText()} disabled={!text || busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">{copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Copied' : 'Copy text'}</button>
                <button type="button" onClick={downloadText} disabled={!text || busy} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Download className="h-4 w-4" />Download</button>
                <button type="button" onClick={() => setText('')} disabled={!text || busy} className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-3 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"><X className="h-4 w-4" />Clear</button>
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

          <div
            id="retrieved-files-slot"
            className={mode === 'files' ? 'space-y-3' : 'hidden'}
          />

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
            className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3.5 text-base font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <span className="spinner border-white/30 border-t-white" /> : <Send className="h-4 w-4" />}
            Save and get code
          </button>
        </div>
      )}
    </section>
  )
}
