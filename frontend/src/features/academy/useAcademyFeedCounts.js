import { useEffect, useEffectEvent, useRef } from 'react'
import { io } from 'socket.io-client'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { mergeFeedCounts } from './academyFeedCounts.js'

export default function useAcademyFeedCounts(idsKey, busy, setPosts) {
  const refresh = useRef(null)
  const busyEpoch = useRef(0)
  const isBusy = useEffectEvent(() => busy)
  const apply = useEffectEvent(counts => {
    if (!busy) setPosts(current => mergeFeedCounts(current, counts))
  })

  useEffect(() => {
    busyEpoch.current += 1
    if (!busy) refresh.current?.()
  }, [busy])

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : []
    if (!ids.length) return undefined
    const watched = new Set(ids)
    const dirty = new Set()
    const owner = getStoredAuthToken()
    let batch = 0
    let disposed = false
    let scheduled = null
    let inFlight = null
    let pending = false
    const socket = io({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      auth: owner ? { token: owner } : {},
    })

    async function requestCounts() {
      if (disposed || document.hidden || isBusy() || owner !== getStoredAuthToken()) return
      if (inFlight) { pending = true; return }
      const controller = new AbortController()
      inFlight = controller
      const epoch = busyEpoch.current
      let selected = [...dirty].slice(0, 50)
      if (selected.length) selected.forEach(id => dirty.delete(id))
      else {
        selected = ids.slice(batch * 50, batch * 50 + 50)
        batch = (batch + 1) % Math.ceil(ids.length / 50)
      }
      try {
        const query = new URLSearchParams({ postIds: selected.join(',') })
        const result = await apiFetch('/api/academy/feed/counts?' + query.toString(), {
          method: 'GET', cache: 'no-store', signal: controller.signal,
        })
        if (!disposed && !controller.signal.aborted && owner === getStoredAuthToken() &&
            epoch === busyEpoch.current && !isBusy()) apply(result?.counts)
      } catch { /* Retain the last known counts until the next reconciliation. */ }
      finally {
        inFlight = null
        if (pending || dirty.size) { pending = false; schedule() }
      }
    }

    function schedule() {
      if (disposed || scheduled !== null || document.hidden) return
      scheduled = window.setTimeout(() => {
        scheduled = null
        void requestCounts()
      }, 150)
    }
    const onConnect = () => { socket.emit('academyFeed:watchCounts', ids.slice(0, 200)); schedule() }
    const onChange = id => { if (watched.has(id)) dirty.add(id); schedule() }
    refresh.current = schedule
    socket.on('connect', onConnect)
    socket.on('academyFeed:countsChanged', onChange)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    const fallback = window.setInterval(schedule, 4500)
    schedule()
    return () => {
      disposed = true
      refresh.current = null
      inFlight?.abort()
      if (scheduled !== null) window.clearTimeout(scheduled)
      window.clearInterval(fallback)
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
      socket.disconnect()
    }
  }, [idsKey])
}
