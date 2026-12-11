import { useState } from 'react'
import './DashboardProfileAvatar.css'
import { isReuploadedDashboardBrand } from './dashboardProfileAvatar.js'

function ProfilePhoto({ source, advance }) {
  const [loaded, setLoaded] = useState(false)
  return <img
    src={source}
    alt=""
    className={loaded ? 'is-loaded' : ''}
    onLoad={async (event) => {
      const image = event.currentTarget
      if (!image.naturalWidth || await isReuploadedDashboardBrand(image)) {
        if (image.isConnected) advance()
        return
      }
      if (image.isConnected) setLoaded(true)
    }}
    onError={advance}
  />
}

function ProfilePhotoCandidates({ sources }) {
  const [index, setIndex] = useState(0)
  const source = sources[index]
  return source ? <ProfilePhoto key={source} source={source} advance={() => {
    setIndex(current => current === index ? current + 1 : current)
  }} /> : null
}

export default function DashboardProfileAvatar({ sources = [] }) {
  return (
    <span className="yhu-dashboard-profile-avatar" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <circle cx="12" cy="8" r="3.25" />
        <path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1" />
      </svg>
      <ProfilePhotoCandidates key={JSON.stringify(sources)} sources={sources} />
    </span>
  )
}
