import { useState } from 'react'
import { academyInboxAvatarInitials } from './academyInboxAvatar.js'

function AvatarImage({ source, onError }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      src={source}
      alt=""
      decoding="async"
      className={loaded ? 'is-loaded' : ''}
      onLoad={(event) => {
        if (event.currentTarget.naturalWidth > 0) setLoaded(true)
        else onError()
      }}
      onError={onError}
    />
  )
}

function AvatarCandidates({ sources = [] }) {
  const [index, setIndex] = useState(0)
  const source = sources[index]
  if (!source) return null
  return <AvatarImage key={source} source={source} onError={() => setIndex((current) => current === index ? current + 1 : current)} />
}

export default function AcademyInboxAvatar({ sources = [], name }) {
  const initials = academyInboxAvatarInitials(name)
  return (
    <span className="academy-messages-inbox-avatar" aria-hidden="true">
      {initials ? <span>{initials}</span> : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <circle cx="12" cy="8" r="3.25" />
          <path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1" />
        </svg>
      )}
      <AvatarCandidates key={JSON.stringify(sources)} sources={sources} />
    </span>
  )
}
