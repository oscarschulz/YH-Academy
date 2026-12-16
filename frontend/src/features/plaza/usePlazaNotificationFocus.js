import { useCallback } from 'react'
import { useLocation } from 'react-router-dom'

export function usePlazaNotificationFocus(param) {
  const { search, key } = useLocation()
  const id = new URLSearchParams(search).get(param) || ''
  const ref = useCallback(node => {
    if (!node || !id) return
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'nearest' })
  }, [id, key])
  return { id, ref }
}
