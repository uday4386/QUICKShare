import { functionsBaseUrl, isConfigured, supabase } from './supabase'
import type {
  CreateShareResponse,
  DownloadItem,
  RetrievedShare,
  UploadTarget,
} from '../types'

async function invoke<T>(name: string, body: unknown): Promise<T> {
  if (!isConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Copy .env.example to .env and add your project keys.',
    )
  }

  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string
  const res = await fetch(`${functionsBaseUrl()}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${anonKey}`,
      apikey: anonKey,
    },
    body: JSON.stringify(body),
  })

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(
      typeof payload.error === 'string' ? payload.error : `Request failed (${res.status})`,
    )
  }
  return payload as T
}

export async function createShare(input: {
  textContent: string
  files: Array<{ filename: string; mimeType: string; size: number }>
}): Promise<CreateShareResponse> {
  return invoke<CreateShareResponse>('create-share', input)
}

export async function uploadFileToSignedUrl(
  target: UploadTarget,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured')

  // Prefer SDK signed upload (handles token correctly)
  const { error } = await supabase.storage
    .from('shared-files')
    .uploadToSignedUrl(target.path, target.token, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    })

  if (error) {
    // Fallback: PUT to signed URL for environments where SDK upload helper differs
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('PUT', target.signedUrl)
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100))
        }
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve()
        else reject(new Error(`Upload failed for ${file.name}`))
      }
      xhr.onerror = () => reject(new Error(`Upload failed for ${file.name}`))
      xhr.send(file)
    })
    return
  }

  onProgress?.(100)
}

export async function finalizeShare(input: {
  shareId: string
  deleteToken: string
  uploadedFileIds: string[]
}): Promise<void> {
  await invoke('finalize-share', input)
}

export async function getShare(accessCode: string): Promise<RetrievedShare> {
  return invoke<RetrievedShare>('get-share', { accessCode })
}

export async function getDownloadUrls(input: {
  accessCode: string
  fileId?: string
  all?: boolean
}): Promise<DownloadItem[]> {
  const result = await invoke<{ downloads: DownloadItem[] }>('get-download-url', input)
  return result.downloads
}

export async function deleteShare(input: {
  shareId: string
  deleteToken: string
}): Promise<void> {
  await invoke('delete-share', input)
}

export function triggerBrowserDownload(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
