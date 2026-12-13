import { Link, useLocation } from 'react-router-dom'
import { getCurrentUserId } from '../features/messages/messagesUtils.js'
import { useUiCopy } from './YHUText.jsx'
import { memberProfilePath } from './memberNavigation.js'
import './MemberProfileLink.css'

export default function MemberProfileLink({ memberId, name, className = '', returnTo, fallbackTag: Fallback = 'span', children }) {
  const location = useLocation()
  const ui = useUiCopy()
  const target = String(memberId || '').trim() !== getCurrentUserId() ? memberProfilePath(memberId) : ''
  if (!target) return className ? <Fallback className={className}>{children}</Fallback> : children
  return (
    <Link className={'yhu-member-profile-link ' + className} to={target}
      aria-label={name ? ui('Open profile') + ': ' + name : undefined}
      state={{ memberProfileFrom: returnTo || location.pathname + location.search + location.hash }}
      onClick={event => event.stopPropagation()}>
      {children}
    </Link>
  )
}
