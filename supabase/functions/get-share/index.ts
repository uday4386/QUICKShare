import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'
import { clientIp, enforceRateLimit, isValidAccessCode } from '../_shared/security.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const supabase = adminClient()
    const ip = clientIp(req)
    const limited = await enforceRateLimit(supabase, 'retrieve', ip, 60, 60)
    if (!limited.ok) {
      return jsonResponse({ error: 'Too many retrieval attempts. Please try again later.' }, 429)
    }

    const body = await req.json()
    const accessCode = typeof body.accessCode === 'string' ? body.accessCode.trim() : ''

    if (!isValidAccessCode(accessCode)) {
      return jsonResponse({ error: 'Enter a valid 6-digit code.' }, 400)
    }

    await supabase.rpc('expire_due_shares')

    const { data: activeShare, error } = await supabase
      .from('shares')
      .select('id, access_code, text_content, created_at, expires_at, status')
      .eq('access_code', accessCode)
      .eq('status', 'active')
      .maybeSingle()

    if (error) throw error

    if (activeShare) {
      if (new Date(activeShare.expires_at).getTime() <= Date.now()) {
        await supabase.from('shares').update({ status: 'expired' }).eq('id', activeShare.id)
        return jsonResponse({ error: 'This share code has expired.', expired: true }, 410)
      }

      const { data: files, error: filesError } = await supabase
        .from('shared_files')
        .select('id, original_filename, file_size, mime_type, uploaded')
        .eq('share_id', activeShare.id)
        .eq('uploaded', true)
        .order('created_at', { ascending: true })

      if (filesError) throw filesError

      return jsonResponse({
        accessCode: activeShare.access_code,
        textContent: activeShare.text_content,
        createdAt: activeShare.created_at,
        expiresAt: activeShare.expires_at,
        files: (files ?? []).map((f) => ({
          id: f.id,
          filename: f.original_filename,
          size: f.file_size,
          mimeType: f.mime_type,
        })),
      })
    }

    const { data: inactive } = await supabase
      .from('shares')
      .select('status')
      .eq('access_code', accessCode)
      .in('status', ['expired', 'deleted'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (inactive?.status === 'expired') {
      return jsonResponse({ error: 'This share code has expired.', expired: true }, 410)
    }
    if (inactive?.status === 'deleted') {
      return jsonResponse({ error: 'This share was deleted.' }, 410)
    }

    return jsonResponse({ error: 'No share found for this code.' }, 404)
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
