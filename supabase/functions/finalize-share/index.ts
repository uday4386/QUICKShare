import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'
import { clientIp, enforceRateLimit, isValidAccessCode } from '../_shared/security.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const supabase = adminClient()
    const ip = clientIp(req)
    const limited = await enforceRateLimit(supabase, 'finalize', ip, 40, 60)
    if (!limited.ok) {
      return jsonResponse({ error: 'Too many requests. Please try again later.' }, 429)
    }

    const body = await req.json()
    const shareId = typeof body.shareId === 'string' ? body.shareId : ''
    const deleteToken = typeof body.deleteToken === 'string' ? body.deleteToken : ''
    const uploadedFileIds: string[] = Array.isArray(body.uploadedFileIds)
      ? body.uploadedFileIds.filter((id: unknown) => typeof id === 'string')
      : []

    if (!shareId || !deleteToken) {
      return jsonResponse({ error: 'Missing share credentials.' }, 400)
    }

    const { data: share, error } = await supabase
      .from('shares')
      .select('id, access_code, status, expires_at, delete_token')
      .eq('id', shareId)
      .eq('delete_token', deleteToken)
      .maybeSingle()

    if (error) throw error
    if (!share) return jsonResponse({ error: 'Share not found.' }, 404)
    if (share.status !== 'active') {
      return jsonResponse({ error: 'Share is no longer active.' }, 410)
    }
    if (new Date(share.expires_at).getTime() <= Date.now()) {
      await supabase.from('shares').update({ status: 'expired' }).eq('id', share.id)
      return jsonResponse({ error: 'Share has expired.' }, 410)
    }
    if (!isValidAccessCode(share.access_code)) {
      return jsonResponse({ error: 'Invalid share state.' }, 500)
    }

    if (uploadedFileIds.length > 0) {
      const { data: files, error: filesError } = await supabase
        .from('shared_files')
        .select('id, storage_path')
        .eq('share_id', share.id)
        .in('id', uploadedFileIds)

      if (filesError) throw filesError

      const confirmedIds: string[] = []

      for (const file of files ?? []) {
        // Verify object exists via a short-lived signed URL
        const { data: signed, error: signError } = await supabase.storage
          .from('shared-files')
          .createSignedUrl(file.storage_path, 30)

        if (!signError && signed?.signedUrl) {
          confirmedIds.push(file.id)
        }
      }

      if (confirmedIds.length > 0) {
        await supabase
          .from('shared_files')
          .update({ uploaded: true })
          .eq('share_id', share.id)
          .in('id', confirmedIds)
      }
    }

    return jsonResponse({
      ok: true,
      accessCode: share.access_code,
      expiresAt: share.expires_at,
    })
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
