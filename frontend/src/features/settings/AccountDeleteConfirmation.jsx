import { useLayoutEffect, useRef, useState } from 'react'
import './BadgeUnsubscribeDialog.css'
import './AccountDeleteConfirmation.css'

export default function AccountDeleteConfirmation({ returnFocusTo, onCancel, onConfirm }) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog.open) dialog.showModal()
    cancelRef.current?.focus({ preventScroll: true })
    return () => {
      if (dialog.open) dialog.close()
      if (returnFocusTo?.isConnected) returnFocusTo.focus({ preventScroll: true })
    }
  }, [returnFocusTo])

  const cancel = () => { if (!pending.current) onCancel() }

  async function submit(event) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (failure) {
      setError(failure?.message || 'Could not delete your account. Please try again.')
      pending.current = false
      setBusy(false)
    }
  }

  return <dialog className="yh-dashboard-profile-modal-card yh-badge-unsubscribe-dialog yh-account-delete-final"
    ref={dialogRef} aria-labelledby="yh-account-delete-final-title" aria-describedby="yh-account-delete-final-copy"
    onCancel={event => { event.preventDefault(); cancel() }}>
    <form onSubmit={submit} aria-busy={busy}>
      <header className="yh-dashboard-profile-modal-head">
        <div>
          <div className="yh-dashboard-profile-modal-kicker is-danger">Final confirmation</div>
          <h3 id="yh-account-delete-final-title">Permanently delete your account?</h3>
          <p id="yh-account-delete-final-copy">Your YH Universe account will be permanently deleted and you will be signed out. This cannot be undone. Stripe renewals stop during deletion. If you subscribed through an app store, cancel in that store to stop future charges.</p>
        </div>
      </header>
      {error && <p className="yh-account-delete-final-error" role="alert">{error}</p>}
      <footer className="yh-badge-unsubscribe-actions">
        <button type="button" ref={cancelRef} disabled={busy} onClick={cancel}>Cancel</button>
        <button type="submit" className="yh-account-delete-final-confirm" disabled={busy}>
          {busy ? 'Deleting account…' : 'Permanently Delete Account'}
        </button>
      </footer>
    </form>
  </dialog>
}
