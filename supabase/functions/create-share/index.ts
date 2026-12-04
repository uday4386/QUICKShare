import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'
import {
  MAX_FILES,
  MAX_TEXT_CHARS,
  MAX_TOTAL_BYTES,
  SIGNED_UPLOAD_TTL,
  clientIp,
  enforceRateLimit,
  generateAccessCode,
  sanitizeFilename,
  validateFileMeta,
} from '../_shared/security.ts'

interface FileInput {
  filename: string
  mimeType: string
  size: number
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const supabase = adminClient()
    const ip = clientIp(req)
    const limited = await enforceRateLimit(supabase, 'create', ip, 20, 60)
    if (!limited.ok) {
      return jsonResponse(
        { error: 'Too many share requests. Please try again later.' },
        429,
      )
    }

    const body = await req.json()
    const textContent: string | null =
      typeof body.textContent === 'string' ? body.textContent : null
    const files: FileInput[] = Array.isArray(body.files) ? body.files : []

    if ((!textContent || !textContent.trim()) && files.length === 0) {
      return jsonResponse({ error: 'Add text or at least one file to share.' }, 400)
    }

    if (textContent && textContent.length > MAX_TEXT_CHARS) {
      return jsonResponse({ error: 'Text exceeds the maximum length.' }, 400)
    }

    if (files.length > MAX_FILES) {
      return jsonResponse({ error: `Maximum ${MAX_FILES} files per share.` }, 400)
    }

    let totalSize = 0
    for (const file of files) {
      const err = validateFileMeta(file.filename, file.mimeType, file.size)
      if (err) return jsonResponse({ error: err }, 400)
      totalSize += file.size
    }

    if (totalSize > MAX_TOTAL_BYTES) {
      return jsonResponse({ error: 'Total upload size exceeds 1 GB.' }, 400)
    }

    await supabase.rpc('expire_due_shares')

    let accessCode = ''
    let shareId = ''
    let deleteToken = ''
    let expiresAt = ''
    let created = false

    for (let attempt = 0; attempt < 12; attempt++) {
      accessCode = generateAccessCode()
      const { data, error } = await supabase
        .from('shares')
        .insert({
          access_code: accessCode,
          text_content: textContent?.trim() ? textContent : null,
          status: 'active',
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        })
        .select('id, delete_token, expires_at, access_code')
        .single()

      if (!error && data) {
        shareId = data.id
        deleteToken = data.delete_token
        expiresAt = data.expires_at
        accessCode = data.access_code
        created = true
        break
      }

      // Unique violation on active code — retry
      if (error?.code !== '23505') {
        console.error(error)
        return jsonResponse({ error: 'Could not create share.' }, 500)
      }
    }

    if (!created) {
      return jsonResponse({ error: 'Could not allocate a unique code. Try again.' }, 500)
    }

    const uploadTargets: Array<{
      fileId: string
      filename: string
      path: string
      token: string
      signedUrl: string
    }> = []

    for (const file of files) {
      const safeName = sanitizeFilename(file.filename)
      const fileId = crypto.randomUUID()
      const storagePath = `${shareId}/${fileId}/${safeName}`

      const { data: fileRow, error: fileError } = await supabase
        .from('shared_files')
        .insert({
          id: fileId,
          share_id: shareId,
          original_filename: safeName,
          storage_path: storagePath,
          file_size: file.size,
          mime_type: file.mimeType,
          uploaded: false,
        })
        .select('id')
        .single()

      if (fileError || !fileRow) {
        console.error(fileError)
        await supabase.from('shares').update({ status: 'deleted' }).eq('id', shareId)
        return jsonResponse({ error: 'Could not prepare file upload.' }, 500)
      }

      const { data: signed, error: signError } = await supabase.storage
        .from('shared-files')
        .createSignedUploadUrl(storagePath, { upsert: false })

      if (signError || !signed) {
        console.error(signError)
        await supabase.from('shares').update({ status: 'deleted' }).eq('id', shareId)
        return jsonResponse({ error: 'Could not create upload URL.' }, 500)
      }

      uploadTargets.push({
        fileId: fileRow.id,
        filename: safeName,
        path: storagePath,
        token: signed.token,
        signedUrl: signed.signedUrl,
      })
    }

    // Signed upload TTL note: Supabase uses short-lived tokens; createSignedUploadUrl
    // validity is controlled by the platform. We keep SIGNED_UPLOAD_TTL for docs/clients.
    void SIGNED_UPLOAD_TTL

    return jsonResponse({
      accessCode,
      shareId,
      deleteToken,
      expiresAt,
      uploads: uploadTargets,
    })
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
