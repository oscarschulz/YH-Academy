import { useEffect, useRef, useState } from 'react'
import './BadgeUnsubscribeDialog.css'

export default function BadgeUnsubscribeDialog({ code, activeUntil, trigger, onDismiss, onConfirm }) {
  const dialogRef = useRef(null)
  const keepRef = useRef(null)
  const requestInFlight = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog.open) dialog.showModal()
    keepRef.current?.focus()
    return () => {
      if (dialog.open) dialog.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  function dismiss() {
    if (!requestInFlight.current) onDismiss()
  }

  async function submit(event) {
    event.preventDefault()
    if (requestInFlight.current) return
    requestInFlight.current = true
    setSubmitting(true)
    setError('')
    try {
      await onConfirm()
      onDismiss()
    } catch (failure) {
      requestInFlight.current = false
      setSubmitting(false)
      setError(failure?.message || 'Could not turn off renewal. Please try again.')
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="yh-dashboard-profile-modal-card yh-badge-unsubscribe-dialog"
      aria-labelledby="yh-badge-unsubscribe-title"
      aria-describedby="yh-badge-unsubscribe-description"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
    >
      <form onSubmit={submit}>
        <header className="yh-dashboard-profile-modal-head">
          <div>
            <div className="yh-dashboard-profile-modal-kicker">Subscription</div>
            <h3 id="yh-badge-unsubscribe-title">Turn off {code} renewal?</h3>
            <p id="yh-badge-unsubscribe-description">
              Your subscription won’t renew. Your badge and included access will stay active until{' '}
              {activeUntil ? <strong>{activeUntil}</strong> : 'the end of your paid period'}.
            </p>
          </div>
        </header>
        {error && <p className="yh-badge-unsubscribe-error" role="alert">{error}</p>}
        <footer className="yh-badge-unsubscribe-actions">
          <button ref={keepRef} type="button" className="btn-secondary" disabled={submitting} onClick={dismiss}>
            Keep renewal
          </button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Turning off renewal…' : 'Turn off renewal'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
