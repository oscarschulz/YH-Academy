import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUiCopy } from '../../app/YHUText.jsx'
import './ContactDeleteDialog.css'

export default function ContactDeleteDialog({ contact, trigger, fallbackFocus, onDismiss, onConfirm }) {
  const ui = useUiCopy()
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const external = contact.contactType === 'external'
  const label = contact.fullName || contact.companyName

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    cancelRef.current?.focus()
    return () => {
      dialog.close()
      queueMicrotask(() => {
        if (!dialog.open) {
          (trigger?.isConnected ? trigger : fallbackFocus.current?.querySelector('[aria-selected="true"]'))
            ?.focus({ preventScroll: true })
        }
      })
    }
  }, [trigger, fallbackFocus])

  function cancel() {
    if (!inFlight.current) onDismiss()
  }

  async function confirm() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(contact)
      onDismiss()
    } catch (failure) {
      inFlight.current = false
      setBusy(false)
      setError(failure?.message || ui(external ? 'Failed to delete contact.' : 'Failed to delete lead.'))
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="yhu-contact-delete-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => {
        event.preventDefault()
        cancel()
      }}
    >
      <div className="yhu-contact-delete-copy">
        <span className="yhu-contact-delete-kicker">{ui('My Contacts')}</span>
        <h2 id={titleId}>{ui(external ? 'Delete contact?' : 'Delete lead?')}</h2>
        <div id={descriptionId}>
          {label && <p className="yhu-contact-delete-name">{label}</p>}
          <p>{ui(external
            ? 'This contact will be removed from My Contacts. This cannot be undone.'
            : 'This lead will be removed from Academy Missions and My Contacts.')}</p>
        </div>
        {error && <p className="yhu-contact-delete-error" role="alert">{error}</p>}
      </div>
      <div className="yhu-contact-delete-actions">
        <button ref={cancelRef} type="button" aria-disabled={busy} onClick={cancel}>{ui('Cancel')}</button>
        <button className="yhu-contact-delete-confirm" type="button" aria-disabled={busy} onClick={confirm}>
          {ui(busy ? 'Deleting…' : external ? 'Delete Contact' : 'Delete Lead')}
        </button>
      </div>
    </dialog>,
    document.body,
  )
}
