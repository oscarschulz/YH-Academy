import { useId } from 'react'
import AcademyLoungeDialog from './AcademyLoungeDialog.jsx'
import { YHUText } from '../../app/YHUText.jsx'

export default function AcademyEndLiveDialog({ kind, busy, onCancel, onConfirm }) {
  const heading = useId()
  const description = useId()
  return (
    <AcademyLoungeDialog variant="voice" busy={busy} labelledBy={heading}
      describedBy={description} onClose={onCancel}>
      <form className="academy-voice-create-dialog academy-end-live-dialog" onSubmit={event => {
        event.preventDefault()
        if (!busy) void onConfirm()
      }}>
        <header className="academy-voice-create-header">
          <h2 id={heading}><YHUText value="End Live?" /></h2>
          <p id={description}><YHUText value={kind === 'video'
            ? 'End this video room for everyone?'
            : 'End this voice room for everyone?'} /></p>
        </header>
        <footer className="academy-voice-create-actions">
          <button type="button" className="academy-ui-button academy-ui-button--secondary"
            disabled={busy} onClick={onCancel}><YHUText value="Cancel" /></button>
          <button type="submit" className="academy-ui-button academy-ui-button--primary"
            disabled={busy}><YHUText value={busy ? 'Ending...' : 'End Live'} /></button>
        </footer>
      </form>
    </AcademyLoungeDialog>
  )
}
