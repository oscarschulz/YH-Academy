import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { YHUText, useUiCopy } from '../../app/YHUText.jsx'
import { academyMessageActions, positionAcademyMessageActions } from './academyMessageActions.js'

export default function AcademyMessageActions({ messageId, busy, onAction }) {
  const ui = useUiCopy()
  const id = useId()
  const trigger = useRef(null)
  const panel = useRef(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState(null)
  const busyForMessage = academyMessageActions.some(({ busyPrefix }) => busy === busyPrefix + ':' + messageId)

  function dismiss(restoreFocus = false) {
    setOpen(false)
    setPosition(null)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (!open) return
    const button = trigger.current
    const menu = panel.current
    const next = positionAcademyMessageActions(button.getBoundingClientRect(), menu.getBoundingClientRect(),
      { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight })
    setPosition(next)
    menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })

    const outside = event => {
      if (!button.contains(event.target) && !menu.contains(event.target)) dismiss()
    }
    const escaped = event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      dismiss(true)
    }
    const moved = event => {
      if (!menu.contains(event.target)) dismiss(menu.contains(document.activeElement))
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escaped, true)
    document.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escaped, true)
      document.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [open])

  return <>
    <button ref={trigger} type="button" className="academy-message-action-trigger"
      aria-label={ui('Message actions')} aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={busyForMessage} onClick={() => open ? dismiss() : setOpen(true)}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        <circle cx="5" cy="12" r="1.85" /><circle cx="12" cy="12" r="1.85" /><circle cx="19" cy="12" r="1.85" />
      </svg>
    </button>
    {open && createPortal(
      <div ref={panel} id={id} className="academy-message-action-menu" role="group"
        aria-label={ui('Message actions')} style={{ ...position, opacity: position ? 1 : 0 }}>
        {academyMessageActions.map(({ action, label, danger }) => (
          <button key={action} type="button" className={danger ? 'is-danger' : undefined}
            disabled={busyForMessage} onClick={() => { dismiss(true); onAction(action) }}>
            <YHUText value={label} />
          </button>
        ))}
      </div>, document.body)}
  </>
}
