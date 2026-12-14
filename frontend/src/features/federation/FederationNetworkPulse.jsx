import { Link } from 'react-router-dom'
import { YHUText } from '../../app/YHUText.jsx'
import { useWebLanguage } from '../../app/webLanguage'
import { FEDERATION_PULSE_CARDS, FEDERATION_PULSE_TAGS, federationPriorityRegions } from './federationNetworkPulseCopy.js'

export default function FederationNetworkPulse({ detailsRef, onToggle }) {
  const { code } = useWebLanguage()
  return (
    <details ref={detailsRef} onToggle={onToggle} className="yhu-fed-spa-signals">
      <summary><YHUText value="Network Pulse" /></summary>
      <div className="yhu-fed-spa-signals-panel">
        {FEDERATION_PULSE_CARDS.map(([label, heading, detail]) => (
          <section key={label}>
            <span><YHUText value={label} /></span>
            {heading && <strong><YHUText value={heading} /></strong>}
            <p><YHUText value={detail} /></p>
          </section>
        ))}
        <section>
          <span><YHUText value="Priority Regions" /></span>
          <ul>
            {federationPriorityRegions(code).map(([id, name]) => <li key={id}>{name}</li>)}
          </ul>
        </section>
        <section>
          <span><YHUText value="Member Tags" /></span>
          <div className="yhu-fed-spa-tags">
            {FEDERATION_PULSE_TAGS.map(tag => <span key={tag}><YHUText value={tag} /></span>)}
          </div>
        </section>
        <Link to="/dashboard" className="yhu-fed-spa-universe-link">
          <span aria-hidden="true">{'\u2190 '}</span><YHUText value="Go back to Universe" />
        </Link>
        <small><YHUText value="Return to the main Universe dashboard" /></small>
      </div>
    </details>
  )
}
