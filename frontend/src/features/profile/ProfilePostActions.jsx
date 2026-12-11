import { useEffect, useId, useRef, useState } from 'react'
import { YHUText, useUiCopy } from '../../app/YHUText.jsx'
import { apiFetch } from '../../services/api/apiClient'
import { getProfilePostActions, mutateProfilePost } from './profilePostActions.mjs'

export default function ProfilePostActions({ post, profileId, onSaved, onToast }) {
  const [action, setAction] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const details = useRef(null)
  const trigger = useRef(null)
  const dialog = useRef(null)
  const titleId = useId()
  const bodyId = useId()
  const ui = useUiCopy()
  const actions = getProfilePostActions(post, profileId)

  useEffect(() => {
    if (!action) return
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [action])

  useEffect(() => {
    const dismiss = event => {
      const element = details.current
      if (element?.open && !element.contains(event.target)) element.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])

  const begin = next => {
    details.current.open = false
    if (next === 'edit') setDraft(post.body || post.text || '')
    setError('')
    setAction(next)
  }

  const close = () => {
    dialog.current?.close()
    setAction('')
    trigger.current?.focus()
  }

  const submit = async event => {
    event.preventDefault()
    if (inFlight.current || !action) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const updated = await mutateProfilePost(apiFetch, action, post, profileId, draft)
      close()
      onSaved?.(updated)
      onToast?.(ui(action === 'delete' ? 'Post deleted.' : 'Post updated.'), 'success')
    } catch (problem) {
      setError(problem?.message || ui('Could not update post.'))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  if (!actions.length) return null
  return (
    <>
    <details ref={details} className="yhu-profile-post-actions"
      onKeyDown={event => {
        if (event.key === 'Escape' && details.current?.open) {
          details.current.open = false
          trigger.current?.focus()
        }
      }}>
      <summary ref={trigger} className="yhu-profile-button yhu-profile-post-action-button" aria-label={ui('Post actions')}>
        <span aria-hidden="true">•••</span>
      </summary>
      <div className="yhu-profile-post-action-menu">
        {actions.includes('edit') && <button type="button" className="yhu-profile-button"
          onClick={() => begin('edit')}><YHUText value="Edit post" /></button>}
        {actions.includes('delete') && <button type="button" className="yhu-profile-button yhu-profile-post-danger"
          onClick={() => begin('delete')}><YHUText value="Delete post" /></button>}
      </div>
    </details>
      {action && (
        <dialog ref={dialog} className="yhu-profile-post-dialog" aria-labelledby={titleId}
          onCancel={event => { event.preventDefault(); if (!busy) close() }}>
          <form onSubmit={submit}>
            <h2 id={titleId}><YHUText value={action === 'edit' ? 'Edit post' : 'Delete post?'} /></h2>
            {action === 'edit' ? <>
              <label htmlFor={bodyId}><YHUText value="Post text" /></label>
              <textarea id={bodyId} rows={4} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy} />
            </> : <p><YHUText value="This will remove your post from your profile and the Academy feed." /></p>}
            {error && <p role="alert" className="yhu-profile-post-danger">{error}</p>}
            <div className="yhu-profile-post-dialog-actions">
              <button type="button" className="yhu-profile-button" onClick={close} disabled={busy}><YHUText value="Cancel" /></button>
              <button type="submit" className={'yhu-profile-button ' + (action === 'delete' ? 'yhu-profile-post-danger' : 'is-primary')}
                disabled={busy || (action === 'edit' && !draft.trim())}>
                <YHUText value={action === 'edit' ? 'Save changes' : 'Delete post'} />
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}
