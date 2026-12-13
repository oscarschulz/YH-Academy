import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText } from "../../app/YHUText.jsx"
import { useEffect, useRef, useState } from 'react'
import MemberAvatar from '../../app/MemberAvatar.jsx'
import { getCurrentUserId, getMemberId, messagesOwner, searchMessageMember, searchMessageMembers } from './messagesUtils'
import './ConversationDialog.css'

function displayName(member) {
  return member.displayName || member.display_name || member.fullName || member.full_name || member.name || member.username || 'Universe member'
}

function RecipientDetails({ member }) {
  return <>
    <div className="yhu-conversation-recipient-avatar">
      <MemberAvatar src={member.avatar} sources={[
        member.avatarUrl, member.avatar_url, member.profilePhoto, member.profile_photo,
        member.photoURL, member.photo_url
      ]} />
    </div>
    <div className="yhu-conversation-recipient-name">
      <strong>{displayName(member)}</strong>
      {member.username && <span>@{String(member.username).replace(/^@/, '')}</span>}
    </div>
  </>
}

export default function ConversationDialog({ kind, onClose, onCreate, returnFocus, showRecipientAvatar = false, allowRecipientSelection = false }) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const isGroup = kind === 'group'
  const title = isGroup ? 'Create Group' : 'Start DM'
  const dialogRef = useRef(null)
  const firstField = useRef(null)
  const reviewHeading = useRef(null)
  const request = useRef(null)
  const reviewOwner = useRef(null)
  const [name, setName] = useState('')
  const [membersText, setMembersText] = useState('')
  const [review, setReview] = useState(null)
  const [choices, setChoices] = useState(null)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    firstField.current?.focus()
    return () => {
      request.current = null
      if (dialog.open) dialog.close()
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
    }
  }, [returnFocus])

  useEffect(() => {
    if (review || choices) reviewHeading.current?.focus()
  }, [review, choices])

  function dismiss() {
    if (request.current?.type !== 'create') onClose()
  }

  async function submit(event) {
    event.preventDefault()
    if (request.current || choices) return
    const groupName = name.trim()
    const queries = (isGroup ? membersText.split(/[,\n]/) : [membersText]).map(text => text.trim().replace(/^@/, '')).filter(Boolean)
    if ((isGroup && !groupName) || !queries.length) {
      setError(isGroup ? 'Enter a group name and at least one member.' : 'Enter a member name or username.')
      return
    }

    const owner = messagesOwner()
    const ticket = { type: review ? 'create' : 'search' }
    request.current = ticket
    setPending(ticket.type)
    setError('')
    try {
      if (review) {
        if (allowRecipientSelection && reviewOwner.current !== owner) throw new Error('Your session changed. Close this window and try again.')
        if (!await onCreate(kind, groupName, review, owner)) throw new Error('Your session changed. Close this window and try again.')
        if (request.current === ticket) onClose()
        return
      }

      const ownId = getCurrentUserId()
      if (allowRecipientSelection && !isGroup) {
        const members = await searchMessageMembers(queries[0])
        if (request.current !== ticket) return
        if (owner !== messagesOwner()) throw new Error('Your session changed. Close this window and try again.')
        const eligible = [...new Map(members
          .filter(member => member && getMemberId(member) && getMemberId(member) !== ownId)
          .map(member => [getMemberId(member), member])).values()]
        if (!eligible.length) setError('No matching member found for: ' + queries[0] + '. Try their exact username.')
        else if (eligible.length === 1) {
          reviewOwner.current = owner
          setReview(eligible)
        }
        else setChoices({ members: eligible, owner })
        return
      }
      const matches = await Promise.all(queries.map(query => searchMessageMember(query)))
      if (request.current !== ticket) return
      if (owner !== messagesOwner()) throw new Error('Your session changed. Close this window and try again.')

      const missing = queries.filter((_, index) => !getMemberId(matches[index]) || getMemberId(matches[index]) === ownId)
      if (missing.length) {
        setError('No matching member found for: ' + missing.join(', ') + '. Try their exact username.')
        return
      }
      setReview([...new Map(matches.map(member => [getMemberId(member), member])).values()])
    } catch (failure) {
      if (request.current === ticket) setError(failure?.message || 'Unable to continue. Please try again.')
    } finally {
      if (request.current === ticket) {
        request.current = null
        setPending('')
      }
    }
  }

  function selectMember(member) {
    const owner = choices?.owner
    if (!owner || owner !== messagesOwner()) {
      setChoices(null)
      setError('Your session changed. Close this window and try again.')
      return
    }
    reviewOwner.current = owner
    setChoices(null)
    setReview([member])
  }

  return (
    <dialog
      ref={dialogRef}
      className="yhu-conversation-dialog"
      aria-labelledby="yhu-conversation-title"
      aria-describedby="yhu-conversation-description"
      onCancel={event => { event.preventDefault(); dismiss() }}
    >
      <form className="yhu-conversation-form" onSubmit={submit}>
        <header>
          <p className="yhu-conversation-kicker"><YHUText value={"YH Universe Messages"} /></p>
          <h2 id="yhu-conversation-title">{title}</h2>
          <p id="yhu-conversation-description">{isGroup ? <YHUStaticCopy value={"Give your group a name and choose who to invite."} /> : <YHUStaticCopy value={"Find a Universe member and confirm who you want to message."} />}</p>
        </header>
        {choices ? (
          <section className="yhu-conversation-review" aria-labelledby="yhu-dm-matches-title">
            <h3 id="yhu-dm-matches-title" ref={reviewHeading} tabIndex={-1}><YHUText value="Select a member" /></h3>
            <ul className="yhu-conversation-matches">
              {choices.members.map(member => (
                <li key={getMemberId(member)} className="yhu-conversation-recipient yhu-conversation-match">
                  <RecipientDetails member={member} />
                  <button type="button" className="yhu-member-secondary yhu-conversation-select"
                    aria-label={'Select ' + displayName(member) + (member.username ? ' @' + String(member.username).replace(/^@/, '') : '')}
                    onClick={() => selectMember(member)}><YHUText value="Select" /></button>
                </li>
              ))}
            </ul>
          </section>
        ) : review ? (
          <section className="yhu-conversation-review">
            <h3 ref={reviewHeading} tabIndex={-1}>{isGroup ? <YHUStaticCopy value={"Review group members"} /> : <YHUStaticCopy value={"Confirm recipient"} />}</h3>
            {isGroup && <p><YHUText value={"Group name: "} /><strong>{name.trim()}</strong></p>}
            <ul>
              {review.map(member => (
                <li key={getMemberId(member)} className={showRecipientAvatar ? 'yhu-conversation-recipient' : undefined}>
                  {showRecipientAvatar ? <RecipientDetails member={member} /> : <>
                    <strong>{displayName(member)}</strong>
                    {member.username && <span>@{String(member.username).replace(/^@/, '')}</span>}
                  </>}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <div className="yhu-conversation-fields">
            {isGroup && (
              <label><YHUText value={"Group name"} /><input className="yhu-member-field" ref={firstField} autoComplete="off" required maxLength={120} value={name} onChange={event => setName(event.target.value)} />
              </label>
            )}
            <label>
              {isGroup ? yhuReviewedCopy("Members") : <YHUStaticCopy value={"Name or username"} />}
              {isGroup ? (
                <textarea className="yhu-member-field" required rows={3} maxLength={1200} value={membersText} onChange={event => setMembersText(event.target.value)} aria-describedby="yhu-group-member-help" />
              ) : (
                <input className="yhu-member-field" ref={firstField} type="search" required autoComplete="off" maxLength={120} value={membersText} onChange={event => setMembersText(event.target.value)} />
              )}
            </label>
            {isGroup && <small id="yhu-group-member-help"><YHUText value={"Separate names or usernames with commas or new lines."} /></small>}
          </div>
        )}
        {pending && <p className="yh-dashboard-dm-status" role="status"><YHUText value={pending === 'search' ? 'Finding members' : 'Opening conversation'} /></p>}
        {error && <p className="yhu-conversation-error" role="alert">{error}</p>}
        <footer className="yhu-conversation-actions">
          <button type="button" className="yhu-member-secondary" disabled={pending === 'create'} onClick={dismiss}><YHUText value={"Cancel"} /></button>
          {(review || choices) && <button type="button" className="yhu-member-secondary" disabled={Boolean(pending)} onClick={() => { setReview(null); setChoices(null); setError(''); requestAnimationFrame(() => firstField.current?.focus()) }}><YHUText value={"Edit"} /></button>}
          {!choices && <button type="submit" className="yhu-member-primary" disabled={Boolean(pending)}>{review ? (isGroup ? yhuReviewedCopy("Create Group") : <YHUStaticCopy value={"Open DM"} />) : (isGroup ? <YHUStaticCopy value={"Find Members"} /> : <YHUStaticCopy value={"Find Member"} />)}</button>}
        </footer>
      </form>
    </dialog>
  )
}
