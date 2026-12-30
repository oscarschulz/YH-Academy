import { createPortal } from 'react-dom'
import './YhuToast.css'

const marks = { success: '✓', error: '!', warning: '!', info: 'i' }

export default function YhuToast({ toast, children, autoDismiss = false }) {
  const type = Object.hasOwn(marks, toast?.type) ? toast.type : 'info'
  const message = toast?.message ? (children ?? toast.message) : null

  return createPortal(
    <div className="yhu-toast-layer">
      <div className="yhu-toast-announcer" role="status" aria-atomic="true">
        {type !== 'error' ? message : null}
      </div>
      <div className="yhu-toast-announcer" role="alert" aria-atomic="true">
        {type === 'error' ? message : null}
      </div>
      {message && (
        <div className="yhu-toast-card" data-auto-dismiss={autoDismiss ? "true" : undefined} data-tone={type} data-yh-toast aria-hidden="true">
          <span className="yhu-toast-mark">{marks[type]}</span>
          <span className="yhu-toast-copy">{message}</span>
        </div>
      )}
    </div>,
    document.body,
  )
}
