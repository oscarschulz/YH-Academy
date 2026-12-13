import { useCallback, useEffect, useRef, useState } from 'react'
import { adminFetchJson } from './adminApi'

const REFRESH_INTERVAL = 15000

export function useAdminPlazaListings(bootstrapListings, paused, refreshAdmin) {
  const [snapshot, setSnapshot] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const reload = useRef(null)
  const recheckRequested = useRef(false)
  const refreshListings = useCallback(() => { void reload.current?.() }, [])

  useEffect(() => {
    if (paused) {
      setRefreshing(false)
      return undefined
    }

    const controller = new AbortController()
    let request = null
    let denied = false

    const fetchListings = () => {
      if (request || denied || controller.signal.aborted || document.visibilityState === 'hidden') return request
      setRefreshing(true)

      request = adminFetchJson('/api/admin/plazas/listings', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal
      }).then(data => {
        if (controller.signal.aborted) return
        if (!Array.isArray(data.listings)) throw new Error('Invalid Plazas listings response.')
        recheckRequested.current = false
        setSnapshot({ source: bootstrapListings, listings: data.listings })
        setError('')
      }).catch(cause => {
        if (controller.signal.aborted) return
        if (cause.status === 401 || cause.status === 403) {
          denied = true
          setSnapshot({ source: bootstrapListings, listings: [] })
          setError('Admin access could not be verified.')
          if (cause.status === 401 && !recheckRequested.current) {
            recheckRequested.current = true
            refreshAdmin()
          }
          return
        }
        setError('Could not refresh listings. Showing the last loaded records.')
      }).finally(() => {
        request = null
        if (!controller.signal.aborted) setRefreshing(false)
      })
      return request
    }

    reload.current = fetchListings
    void fetchListings()
    const timer = window.setInterval(fetchListings, REFRESH_INTERVAL)
    document.addEventListener('visibilitychange', fetchListings)
    window.addEventListener('focus', fetchListings)

    return () => {
      reload.current = null
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', fetchListings)
      window.removeEventListener('focus', fetchListings)
    }
  }, [bootstrapListings, paused, refreshAdmin])

  return {
    listings: snapshot && snapshot.source === bootstrapListings
      ? snapshot.listings
      : Array.isArray(bootstrapListings) ? bootstrapListings : [],
    refreshing,
    error,
    refreshListings
  }
}
