import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { positionAcademyMessageActions } from '../academy/academyMessageActions.js'
import { useUiCopy, YHUText } from '../../app/YHUText.jsx'

const ACTION_LABELS = { edit: 'Edit', 'delete-for-me': 'Delete for Me', 'delete-for-everyone': 'Delete for Everyone' }

export default function UniversalMessageActions({ message, onAction }) {
  const copy = useUiCopy()
  const menuId = useId()
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const [placement, setPlacement] = useState(null)
  const dialogRef = useRef(null)
  const pendingRef = useRef(false)
  const liveRef = useRef(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [action, setAction] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialogActive = Boolean(action)

  useEffect(() => {
    liveRef.current = true
    return () => { liveRef.current = false }
  }, [])

  useLayoutEffect(() => {
    if (!menuOpen || !triggerRef.current || !menuRef.current) return
    setPlacement(positionAcademyMessageActions(triggerRef.current.getBoundingClientRect(),
      menuRef.current.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }))
    menuRef.current.querySelector('button')?.focus({ preventScroll: true })
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    function dismiss(event) {
      if (event.type === 'pointerdown' && !menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setMenuOpen(false)
      if (event.key === 'Escape') {
        setMenuOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
      }
    }
    function closeOnMove(event) { if (!menuRef.current?.contains(event.target)) setMenuOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', dismiss)
    window.addEventListener('resize', closeOnMove)
    window.addEventListener('scroll', closeOnMove, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', dismiss)
      window.removeEventListener('resize', closeOnMove)
      window.removeEventListener('scroll', closeOnMove, true)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!dialogActive) return
    const dialog = dialogRef.current
    dialog?.showModal()
    ;(dialog?.querySelector('textarea') || dialog?.querySelector('button[type=button]'))?.focus()
    return () => {
      if (dialog?.open) dialog.close()
      triggerRef.current?.focus({ preventScroll: true })
    }
  }, [dialogActive])

  function choose(option) {
    setMenuOpen(false)
    setDraft(message.text)
    setError('')
    setAction(option)
  }

  async function submit(event) {
    event.preventDefault()
    if (pendingRef.current) return
    const text = draft.trim()
    if (action === 'edit' && (!text || text === message.text.trim())) return
    pendingRef.current = true
    setBusy(true)
    setError('')
    try {
      await onAction(action, message, text)
      if (liveRef.current) setAction('')
    } catch (failure) {
      if (liveRef.current) setError(failure?.message || copy('Could not update the message.'))
    } finally {
      pendingRef.current = false
      if (liveRef.current) setBusy(false)
    }
  }

  return <>
    <button ref={triggerRef} type="button" className="yhu-universal-message-actions" aria-expanded={menuOpen}
      aria-controls={menuOpen ? menuId : undefined}
      aria-label={copy("Message actions")} title={copy("Message actions")} onClick={() => { setPlacement(null); setMenuOpen(open => !open) }}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        <circle cx="5" cy="12" r="1.85" />
        <circle cx="12" cy="12" r="1.85" />
        <circle cx="19" cy="12" r="1.85" />
      </svg>
    </button>
    {menuOpen && createPortal(
      <div ref={menuRef} id={menuId} className="yhu-universal-message-actions-list" role="group"
        aria-label={copy("Message actions")} style={placement || { visibility: "hidden" }}>
        {Object.entries(ACTION_LABELS).map(([option,label]) => (
          <button key={option} type="button" className={option === 'delete-for-everyone' ? 'is-danger' : undefined} onClick={() => choose(option)}><YHUText value={label} /></button>
        ))}
      </div>, document.body
    )}
    {action && <dialog ref={dialogRef} className="yhu-universal-action-dialog" aria-label={copy(ACTION_LABELS[action])}
      onCancel={event => { event.preventDefault(); if (!pendingRef.current) setAction('') }}>
      <form onSubmit={submit} aria-busy={busy}>
        <h3><YHUText value={ACTION_LABELS[action]} /></h3>
        {action === 'edit' ? <label>
          <YHUText value="Message" />
          <textarea value={draft} maxLength={1600} required rows={4} disabled={busy} onChange={event => setDraft(event.target.value)} />
        </label> : <p><YHUText value={action === 'delete-for-me'
          ? 'This message will be removed only from your view.'
          : 'This message will be removed for everyone in the conversation. This cannot be undone.'} /></p>}
        {error && <p className="yhu-universal-action-error" role="alert">{error}</p>}
        <footer>
          <button type='button' className='yhu-member-secondary' disabled={busy} onClick={() => setAction('')}><YHUText value='Cancel' /></button>
          <button type='submit' className='yhu-member-primary' disabled={busy || (action === 'edit' && (!draft.trim() || draft.trim() === message.text.trim()))}>
            <YHUText value={busy ? 'Saving…' : action === 'edit' ? 'Save Changes' : ACTION_LABELS[action]} />
          </button>
        </footer>
      </form>
    </dialog>}
  </>
}
