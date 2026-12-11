import { useLayoutEffect, useRef } from 'react'

export default function AcademyLoungeDialog({ labelledBy, describedBy, busy, onClose, variant, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])

  return (
    <dialog ref={ref} className={'academy-lounge-create-modal academy-lounge-create-modal--' + variant}
      aria-labelledby={labelledBy} aria-describedby={describedBy}
      onCancel={event => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onClick={event => {
        if (busy || event.target !== event.currentTarget) return
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }}>
      {children}
    </dialog>
  )
}
