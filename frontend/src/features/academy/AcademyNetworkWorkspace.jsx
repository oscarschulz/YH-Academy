import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { YHUText } from '../../app/YHUText.jsx'
import UniverseLoading from '../../app/UniverseLoading.jsx'
import { apiFetch } from '../../services/api/apiClient'
import { CONTACTS_ENDPOINT } from '../contacts/contactsUtils.js'
import { createNetworkProgress } from '../contacts/networkProgress.js'
import '../contacts/ContactNetwork.css'

const contactPath = '/dashboard?workspace=my-contacts'

export default function AcademyNetworkWorkspace() {
  const [result, setResult] = useState(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    apiFetch(CONTACTS_ENDPOINT, { signal: controller.signal, cache: "no-store" })
      .then(payload => { if (active) setResult(createNetworkProgress(payload)) })
      .catch(() => { if (active) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false; controller.abort() }
  }, [retry])

  return <section className="yhu-network-workspace" aria-labelledby="yhu-network-heading">
    <header className="yhu-network-panel yhu-network-hero">
      <div>
        <p className="yhu-network-kicker"><YHUText value="Academy / Network progression" /></p>
        <h1 id="yhu-network-heading"><YHUText value="My Network" /></h1>
        <p><YHUText value="See where you already know someone and who you could meet next. Save the contact with an industry to fill a spot on your map." /></p>
      </div>
      <Link className="yhu-network-link" to={contactPath}><YHUText value="Open My Contacts" /></Link>
    </header>
    {loading && <UniverseLoading title="Loading your network" variant="panel" />}
    {failed && <div className="yhu-network-panel" role="alert">
      <p><YHUText value="Could not load saved contacts. Your progress has not been reset." /></p>
      <button className="yhu-network-link" type="button" onClick={() => { setFailed(false); setLoading(true); setRetry(n => n + 1) }}><YHUText value="Try again" /></button>
    </div>}
    {!loading && !failed && result && <>
      <section className="yhu-network-panel yhu-network-score" aria-labelledby="yhu-network-progress">
        <div className="yhu-network-score-row">
          <h2 id="yhu-network-progress"><YHUText value="Industries covered" /></h2>
          <strong>{result.covered} / {result.industries.length}</strong>
        </div>
        <progress aria-labelledby="yhu-network-progress" value={result.covered} max={result.industries.length} />
        <p><YHUText value="Only your own saved contacts with an industry count here." /></p>
        {result.uncategorized > 0 && <p>{result.uncategorized} <YHUText value="saved contact(s) without an industry" /></p>}
      </section>
      <div className="yhu-network-grid">
        {result.industries.map((industry, index) => <article className="yhu-network-panel yhu-network-card" key={industry.id}>
          <div className="yhu-network-score-row"><span className="yhu-network-index">{String(index + 1).padStart(2, "0")}</span>
            <span className="yhu-network-status" data-covered={industry.contacts > 0}><YHUText value={industry.contacts ? "Covered" : "To explore"} /></span>
          </div>
          <h2><YHUText value={industry.label} /></h2>
          <p><YHUText value="People to meet" />: <YHUText value={industry.roles} /></p>
          <div className="yhu-network-card-footer">
            <span>{industry.contacts} <YHUText value={industry.contacts === 1 ? "saved contact" : "saved contacts"} /></span>
            <Link className="yhu-network-link" to={contactPath + "&industry=" + industry.id + (industry.contacts ? "" : "&add=1")}><YHUText value={industry.contacts ? "View contacts" : "Add a contact"} /></Link>
          </div>
        </article>)}
      </div>
    </>}
  </section>
}
