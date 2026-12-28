import {
  useCallback,
  useEffect,
  useState,
} from 'react'
import { applyConfirmedApplicationReview } from './adminApplicationQueue.mjs'

import {
  getAdminBootstrap,
} from './adminApi'

export function useAdminBootstrap() {
  const [version, setVersion] = useState(0)

  const [result, setResult] = useState({
    status: 'loading',
    state: null,
    user: null,
    error: '',
    refreshing: false,
    refreshError: '',
  })

  const refresh = useCallback(() => {
    setVersion(value => value + 1)
  }, [])

  const applyApplicationReview = useCallback(reviewed => {
    setResult(previous => previous.status === 'ready' && previous.state
      ? {
          ...previous,
          state: {
            ...previous.state,
            applications: applyConfirmedApplicationReview(previous.state.applications, reviewed),
          },
        }
      : previous)
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    let active = true

    async function load() {
      setResult(previous => {
        const hasSnapshot = previous.status === 'ready' && previous.state !== null
        return {
          ...previous,
          status: hasSnapshot ? 'ready' : 'loading',
          error: '',
          refreshing: hasSnapshot,
          refreshError: '',
        }
      })

      try {
        const data = await getAdminBootstrap(
          controller.signal
        )

        if (!active) return

        setResult({
          status: 'ready',
          state: data.state,
          user: data.user,
          error: '',
          refreshing: false,
          refreshError: '',
        })
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }

        const unauthorized = error.status === 401
        const accessDenied = unauthorized || error.status === 403
        const message = error.message || 'Failed to load live admin data.'

        setResult(previous => {
          // Keep the section and its UI state mounted on ordinary refresh
          // failures, but clear private records if access was revoked.
          if (!accessDenied && previous.status === 'ready' && previous.state) {
            return { ...previous, refreshing: false, refreshError: message }
          }

          return {
            status: unauthorized ? 'unauthorized' : 'error',
            state: null,
            user: null,
            error: unauthorized ? 'Admin session expired. Please sign in again.' : message,
            refreshing: false,
            refreshError: '',
          }
        })
      }
    }

    load()

    return () => {
      active = false
      controller.abort()
    }
  }, [version])

  return {
    ...result,
    refresh,
    applyApplicationReview,
  }
}
