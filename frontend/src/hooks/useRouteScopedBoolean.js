import { useCallback, useState } from 'react'

export function useRouteScopedBoolean(scopeKey) {
  const [state, setState] = useState(() => ({
    key: scopeKey,
    open: false,
  }))

  if (state.key !== scopeKey) {
    setState({ key: scopeKey, open: false })
  }

  const isOpen = state.key === scopeKey && state.open

  const setOpen = useCallback(next => {
    setState(previous => {
      const wasOpen = previous.key === scopeKey && previous.open

      return {
        key: scopeKey,
        open: typeof next === 'function'
          ? Boolean(next(wasOpen))
          : Boolean(next),
      }
    })
  }, [scopeKey])

  return [isOpen, setOpen]
}
