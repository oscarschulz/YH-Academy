import { useState } from 'react'
import { normalizeAcademyInboxAvatar } from '../features/academy/academyInboxAvatar.js'
import './MemberAvatar.css'

function Photo({ src, next, loading }) {
  const [ready, setReady] = useState(false)
  return <img src={src} alt="" decoding="async" loading={loading}
    className={ready ? 'yhu-member-photo-image is-ready' : 'yhu-member-photo-image'}
    onLoad={({ currentTarget }) => currentTarget.naturalWidth > 0 ? setReady(true) : next()}
    onError={next} />
}

function Candidates({ sources, loading }) {
  const [index, setIndex] = useState(0)
  const src = sources[index]
  return src ? <Photo key={src} src={src} loading={loading} next={() => setIndex(current => current === index ? index + 1 : current)} /> : null
}

export default function MemberAvatar({ src, sources = [], loading }) {
  const urls = [...new Set([src, ...sources].map(normalizeAcademyInboxAvatar).filter(Boolean))]
  return <span className="yhu-member-photo" aria-hidden="true">
    <Candidates key={JSON.stringify(urls)} sources={urls} loading={loading} />
    <svg className="yhu-member-photo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1" />
    </svg>
  </span>
}
