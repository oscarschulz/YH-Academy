import { useId, useLayoutEffect, useRef } from 'react'
import './AcademyMissionDialog.css'

export default function AcademyMissionDialog({ title, kicker, onCancel, onSubmit, busy, children, actions,
  announcement, focusCancel = false, ...attributes }) {
  const ref = useRef(null)
  const heading = useRef(null)
  const titleId = useId()
  const Panel = onSubmit ? 'form' : 'div'

  useLayoutEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    if (!dialog.open) dialog.showModal()
    const initial = focusCancel ? dialog.querySelector('[data-dialog-cancel]') : heading.current
    initial?.focus({ preventScroll: true })
    return () => {
      if (dialog.open) dialog.close()
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [focusCancel])

  const cancel = () => { if (!busy) onCancel() }

  return (
    <dialog
      {...attributes}
      ref={ref}
      className="yhu-mission-dialog"
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); cancel() }}
      onClick={event => { if (event.target === event.currentTarget) cancel() }}
    >
      <Panel className="yhu-mission-dialog__panel" onSubmit={onSubmit} aria-busy={Boolean(busy)}>
        <header className="yhu-mission-dialog__header">
          <span>{kicker}</span>
          <h2 ref={heading} id={titleId} tabIndex={-1}>{title}</h2>
        </header>
        <div className="yhu-mission-dialog__body">{children}</div>
        <footer className="yhu-mission-dialog__footer">
          {announcement?.text && <p className="yhu-mission-dialog__notice" data-tone={announcement.tone}
            role={announcement.tone === 'error' ? 'alert' : 'status'}>{announcement.text}</p>}
          <div className="yhu-mission-dialog__actions">{actions}</div>
        </footer>
      </Panel>
    </dialog>
  )
}

