const BLOCKED_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'vbs', 'js', 'jar',
  'dll', 'sys', 'sh', 'bash', 'zsh', 'apk', 'ipa', 'deb', 'rpm',
])

const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt', 'ods', 'odp',
  'dat', 'idoc', 'sap',
  'zip', 'rar', '7z', 'tar', 'gz',
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'heic', 'tif', 'tiff',
  'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac',
  'mp4', 'webm', 'mov', 'avi', 'mkv',
  'msg', 'eml',
  'json', 'xml', 'md', 'log', 'html', 'htm',
])

export const MAX_TOTAL_BYTES = 1024 * 1024 * 1024 // 1 GB
export const MAX_FILES = 50
export const MAX_TEXT_CHARS = 2_000_000 // SAP payloads / large text dumps
export const SIGNED_UPLOAD_TTL = 60 * 30 // 30 minutes
export const SIGNED_DOWNLOAD_TTL = 60 * 5 // 5 minutes

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req.headers.get('cf-connecting-ip')
    ?? req.headers.get('x-real-ip')
    ?? 'unknown'
}

export async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function enforceRateLimit(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  action: string,
  ip: string,
  limit: number,
  windowMinutes: number,
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const ipHash = await hashIp(ip)
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()

  const { count, error } = await supabase
    .from('rate_limits')
    .select('*', { count: 'exact', head: true })
    .eq('action', action)
    .eq('ip_hash', ipHash)
    .gte('created_at', since)

  if (error) throw error

  if ((count ?? 0) >= limit) {
    return { ok: false, retryAfterSec: windowMinutes * 60 }
  }

  const { error: insertError } = await supabase.from('rate_limits').insert({
    action,
    ip_hash: ipHash,
  })
  if (insertError) throw insertError

  return { ok: true }
}

export function generateAccessCode(): string {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return String(buf[0] % 1_000_000).padStart(6, '0')
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/[/\\]/g, '_').replace(/\0/g, '').trim()
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 255)
  return cleaned || 'file'
}

export function fileExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.')
  if (parts.length < 2) return ''
  return parts.pop() ?? ''
}

export function validateFileMeta(
  filename: string,
  mimeType: string,
  size: number,
): string | null {
  if (!filename || filename.length > 255) return 'Invalid filename'
  if (!Number.isFinite(size) || size <= 0) return 'Invalid file size'
  if (size > MAX_TOTAL_BYTES) return 'File exceeds 1 GB limit'

  const ext = fileExtension(filename)
  if (!ext) return 'Files must have an extension'
  if (BLOCKED_EXTENSIONS.has(ext)) return `File type .${ext} is not allowed`
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `Unsupported file type .${ext}`
  }

  if (!mimeType || mimeType.length > 200) return 'Invalid MIME type'
  if (/[<>\r\n]/.test(mimeType)) return 'Invalid MIME type'

  return null
}

export function isValidAccessCode(code: unknown): code is string {
  return typeof code === 'string' && /^[0-9]{6}$/.test(code)
}
