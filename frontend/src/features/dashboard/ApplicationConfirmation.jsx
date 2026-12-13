import { useLayoutEffect, useRef } from 'react'
import { YHUText } from '../../app/YHUText.jsx'
import { normalizeAccessStatus } from './dashboardAccess.js'
import './ApplicationConfirmation.css'

const copy = {
  Academy: {
    kicker: 'Academy Application',
    approvedTitle: 'Academy Access Approved',
    received: 'Your Academy membership application is now pending manual admin review.',
    instructions: 'Check your email for updates. Once approved, you will be able to enter the Academy community. Roadmap access remains separate.',
  },
  Plazas: {
    kicker: 'Plazas Application',
    approvedTitle: 'Plazas Access Approved',
    received: 'Your Plazas application has been received successfully and is now pending admin review.',
    instructions: 'Your Plazas access will remain locked until an admin reviews and approves your application. You will receive an update once the review is complete.',
  },
  Federation: {
    kicker: 'Federation Application',
    approvedTitle: 'Federation Access Approved',
    received: 'Your Federation application has been received successfully and is now pending admin review.',
    instructions: 'Your Federation access will remain locked until an admin reviews and approves your application. You will receive an update once the review is complete.',
  },
}

export default function ApplicationConfirmation({ division, status, approved, onClose, closeOnBackdrop }) {
  const content = copy[division]
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  const normalized = approved ? 'approved' : normalizeAccessStatus(status) || 'under review'
  const statusLabel = normalized === 'pending' ? 'under review' : normalized
  const label = statusLabel.replace(/\b\w/g, (initial) => initial.toUpperCase())
  const declined = ['rejected', 'denied', 'declined', 'not approved', 'withdrawn', 'cancelled', 'canceled'].includes(normalized)
  const title = approved ? content.approvedTitle : declined ? 'Application Status' : 'Application Submitted for Review'
  const lead = approved ? 'Your application has been approved.' : declined ? 'Your application status has been updated.' : content.received
  const details = approved ? 'You can close this confirmation and return to your Dashboard.' : declined ? 'Check your Dashboard or email for updates.' : content.instructions

  return (
    <dialog
      ref={dialog}
      className="yh-application-confirmation"
      aria-modal="true"
      aria-labelledby="yh-application-confirmation-title"
      aria-describedby="yh-application-confirmation-lead"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
      onMouseDown={closeOnBackdrop ? (event) => {
        if (event.target === event.currentTarget) onClose()
      } : undefined}
    >
      <section className="yh-application-confirmation-card">
        <button
          type="button"
          className="yh-application-confirmation-x"
          aria-label="Close application confirmation"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
        <p className="yh-application-confirmation-kicker"><YHUText value={content.kicker} /></p>
        <div className="yh-application-confirmation-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {declined ? <path d="M12 7v6m0 4h.01" /> : <path d="m5 12 4 4L19 6" />}
          </svg>
        </div>
        <h2 id="yh-application-confirmation-title"><YHUText value={title} /></h2>
        <p id="yh-application-confirmation-lead"><YHUText value={lead} /></p>
        <div className="yh-application-confirmation-status">
          <span><YHUText value="Application Status" /></span>
          <strong><YHUText value={label} /></strong>
        </div>
        <p><YHUText value={details} /></p>
        <button type="button" className="yh-application-confirmation-close" onClick={onClose} autoFocus>
          <YHUText value="Close" />
        </button>
      </section>
    </dialog>
  )
}
