import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'
import { clientIp, enforceRateLimit } from '../_shared/security.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const supabase = adminClient()
    const ip = clientIp(req)
    const limited = await enforceRateLimit(supabase, 'delete', ip, 40, 60)
    if (!limited.ok) {
      return jsonResponse({ error: 'Too many requests. Please try again later.' }, 429)
    }

    const body = await req.json()
    const deleteToken = typeof body.deleteToken === 'string' ? body.deleteToken : ''
    const shareId = typeof body.shareId === 'string' ? body.shareId : ''

    if (!deleteToken || !shareId) {
      return jsonResponse({ error: 'Missing delete credentials.' }, 400)
    }

    const { data: share, error } = await supabase
      .from('shares')
      .select('id, status')
      .eq('id', shareId)
      .eq('delete_token', deleteToken)
      .maybeSingle()

    if (error) throw error
    if (!share) return jsonResponse({ error: 'Share not found.' }, 404)
    if (share.status === 'deleted') {
      return jsonResponse({ ok: true, alreadyDeleted: true })
    }

    const { data: files, error: filesError } = await supabase
      .from('shared_files')
      .select('storage_path')
      .eq('share_id', share.id)

    if (filesError) throw filesError

    const paths = (files ?? []).map((f) => f.storage_path)
    if (paths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from('shared-files')
        .remove(paths)
      if (storageError) console.error(storageError)
    }

    await supabase.from('shared_files').delete().eq('share_id', share.id)
    await supabase.from('shares').update({ status: 'deleted' }).eq('id', share.id)

    return jsonResponse({ ok: true })
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
