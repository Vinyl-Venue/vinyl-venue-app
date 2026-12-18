import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabaseClient'

// Everyone this person should not see: people they blocked and people who blocked them.
// Neither side sees the other's listings, messages or profile.
export async function fetchHiddenIds() {
  const { data, error } = await supabase.rpc('hidden_user_ids')
  if (error) return new Set()
  return new Set((data || []).map((r) => (typeof r === 'string' ? r : Object.values(r)[0])))
}

// The people the signed-in user has blocked (so they can undo it) plus the combined hidden set.
export function useBlocks() {
  const [mine, setMine] = useState([])
  const [hidden, setHidden] = useState(new Set())
  const [loaded, setLoaded] = useState(false)

  const refresh = useCallback(async () => {
    const [{ data: rows }, hiddenIds] = await Promise.all([
      supabase.from('blocks').select('blocked_id, created_at').order('created_at', { ascending: false }),
      fetchHiddenIds()
    ])
    setMine(rows || [])
    setHidden(hiddenIds)
    setLoaded(true)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  async function block(id) {
    const { error } = await supabase.rpc('block_user', { p_id: id })
    if (!error) await refresh()
    return error
  }

  async function unblock(id) {
    const { error } = await supabase.from('blocks').delete().eq('blocked_id', id)
    if (!error) await refresh()
    return error
  }

  return { mine, hidden, loaded, block, unblock, refresh }
}
