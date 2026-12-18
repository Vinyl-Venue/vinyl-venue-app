// Deletes the signed-in user's account: checks nothing is in progress, erases their data (SQL function),
// removes their uploaded files, then deletes the sign-in itself. verify_jwt must stay ON.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const BUCKETS = ['album-covers', 'avatars', 'crate-scans', 'listening-space-photos', 'listing-photos']

// deno-lint-ignore no-explicit-any
async function removeFolder(admin: any, bucket: string, prefix: string) {
  const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
  const files: string[] = []
  for (const entry of data || []) {
    const path = `${prefix}/${entry.name}`
    if (entry.id === null) await removeFolder(admin, bucket, path) // a sub-folder
    else files.push(path)
  }
  if (files.length) await admin.storage.from(bucket).remove(files)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json(401, { error: 'Please sign in again.' })

    const body = await req.json().catch(() => ({}))
    if (String(body.confirmEmail || '').trim().toLowerCase() !== (user.email || '').toLowerCase()) {
      return json(400, { error: 'Type your account email exactly to confirm.' })
    }

    const admin = createClient(url, service)

    const { data: reasons, error: blockErr } = await admin.rpc('account_blockers', { p_uid: user.id })
    if (blockErr) throw blockErr
    if (reasons && reasons.length) return json(409, { error: 'blocked', reasons })

    const { error: eraseErr } = await admin.rpc('erase_user_data', { p_uid: user.id })
    if (eraseErr) throw eraseErr

    for (const bucket of BUCKETS) {
      await removeFolder(admin, bucket, user.id)
      // avatars may be stored as <id>.<ext> at the top level
      const { data: top } = await admin.storage.from(bucket).list('', { limit: 100, search: user.id })
      const loose = (top || []).filter((o: { id: string | null; name: string }) => o.id !== null && o.name.startsWith(user.id)).map((o: { name: string }) => o.name)
      if (loose.length) await admin.storage.from(bucket).remove(loose)
    }

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id)
    if (delErr) throw delErr

    return json(200, { ok: true })
  } catch (e) {
    return json(500, { error: (e as Error).message || String(e) })
  }
})
