import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'
import {
  SIGNED_DOWNLOAD_TTL,
  clientIp,
  enforceRateLimit,
  isValidAccessCode,
} from '../_shared/security.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const supabase = adminClient()
    const ip = clientIp(req)
    const limited = await enforceRateLimit(supabase, 'download', ip, 120, 60)
    if (!limited.ok) {
      return jsonResponse({ error: 'Too many download requests. Please try again later.' }, 429)
    }

    const body = await req.json()
    const accessCode = typeof body.accessCode === 'string' ? body.accessCode.trim() : ''
    const fileId = typeof body.fileId === 'string' ? body.fileId : ''
    const all = body.all === true

    if (!isValidAccessCode(accessCode)) {
      return jsonResponse({ error: 'Enter a valid 6-digit code.' }, 400)
    }

    if (!all && !fileId) {
      return jsonResponse({ error: 'Missing file id.' }, 400)
    }

    await supabase.rpc('expire_due_shares')

    const { data: share, error } = await supabase
      .from('shares')
      .select('id, status, expires_at')
      .eq('access_code', accessCode)
      .eq('status', 'active')
      .maybeSingle()

    if (error) throw error
    if (!share) return jsonResponse({ error: 'Share not found or inactive.' }, 404)

    if (new Date(share.expires_at).getTime() <= Date.now()) {
      await supabase.from('shares').update({ status: 'expired' }).eq('id', share.id)
      return jsonResponse({ error: 'This share code has expired.', expired: true }, 410)
    }

    let query = supabase
      .from('shared_files')
      .select('id, original_filename, storage_path, mime_type')
      .eq('share_id', share.id)
      .eq('uploaded', true)

    if (!all) query = query.eq('id', fileId)

    const { data: files, error: filesError } = await query
    if (filesError) throw filesError
    if (!files || files.length === 0) {
      return jsonResponse({ error: 'File not found.' }, 404)
    }

    const downloads = []
    for (const file of files) {
      const { data: signed, error: signError } = await supabase.storage
        .from('shared-files')
        .createSignedUrl(file.storage_path, SIGNED_DOWNLOAD_TTL, {
          download: file.original_filename,
        })

      if (signError || !signed?.signedUrl) {
        console.error(signError)
        return jsonResponse({ error: 'Could not create download link.' }, 500)
      }

      downloads.push({
        fileId: file.id,
        filename: file.original_filename,
        mimeType: file.mime_type,
        url: signed.signedUrl,
        expiresIn: SIGNED_DOWNLOAD_TTL,
      })
    }

    return jsonResponse({ downloads })
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
