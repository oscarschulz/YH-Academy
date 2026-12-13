import { useId, useRef } from 'react'
import { YHUText, useUiCopy } from '../../app/YHUText.jsx'
import './ProfilePhotoViewer.css'

export default function ProfilePhotoViewer({ src }) {
  const ui = useUiCopy()
  const titleId = useId()
  const trigger = useRef(null)
  const dialog = useRef(null)

  return <>
    <button ref={trigger} type="button" className="yhu-profile-photo-trigger"
      aria-label={ui('View profile picture')} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()} />
    <dialog ref={dialog} className="yhu-profile-photo-dialog" aria-labelledby={titleId}
      onClose={() => trigger.current?.focus()}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="yhu-profile-photo-panel">
        <header>
          <h2 id={titleId}><YHUText value="Profile picture" /></h2>
          <button autoFocus type="button" className="yhu-profile-button"
            onClick={() => dialog.current?.close()}><YHUText value="Close" /></button>
        </header>
        <img src={src} alt={ui('Profile picture')} decoding="async" />
      </div>
    </dialog>
  </>
}
