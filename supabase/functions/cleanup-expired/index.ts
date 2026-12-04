import { jsonResponse, optionsResponse } from '../_shared/cors.ts'
import { adminClient } from '../_shared/supclient.ts'

/**
 * Scheduled cleanup job.
 * Protect with CRON_SECRET header: Authorization: Bearer <CRON_SECRET>
 * Schedule hourly via Supabase cron / external scheduler.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    const cronSecret = Deno.env.get('CRON_SECRET')
    const auth = req.headers.get('authorization') ?? ''
    if (!cronSecret || auth !== `Bearer ${cronSecret}`) {
      return jsonResponse({ error: 'Unauthorized' }, 401)
    }

    const supabase = adminClient()
    await supabase.rpc('expire_due_shares')

    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

    const { data: staleShares, error } = await supabase
      .from('shares')
      .select('id')
      .in('status', ['expired', 'deleted'])
      .lt('expires_at', cutoff)
      .limit(200)

    if (error) throw error

    let removedFiles = 0
    let removedShares = 0

    for (const share of staleShares ?? []) {
      const { data: files } = await supabase
        .from('shared_files')
        .select('storage_path')
        .eq('share_id', share.id)

      const paths = (files ?? []).map((f) => f.storage_path)
      if (paths.length > 0) {
        const { error: storageError } = await supabase.storage
          .from('shared-files')
          .remove(paths)
        if (!storageError) removedFiles += paths.length
      }

      await supabase.from('shared_files').delete().eq('share_id', share.id)
      await supabase.from('shares').delete().eq('id', share.id)
      removedShares += 1
    }

    // Prune old rate limit rows
    const rateCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await supabase.from('rate_limits').delete().lt('created_at', rateCutoff)

    return jsonResponse({
      ok: true,
      removedShares,
      removedFiles,
    })
  } catch (err) {
    console.error(err)
    return jsonResponse({ error: 'Unexpected server error.' }, 500)
  }
})
