import { YHUText as YHUStaticCopy } from '../../app/YHUText.jsx'
import { useUiCopy } from "../../app/YHUText.jsx"
import { useState } from 'react'
import '../../app/MemberWorkspaces.css'
import { RESOURCES } from './resourcesData.js'
function ResourceCard({
  resource,
}) {
  const [logoFailed, setLogoFailed] = useState(false)
  const content = (
    <div className="yh-resource-mini-top">
      {logoFailed || !resource.logo ? (
        <span className="yh-resource-mini-logo yh-resource-mini-logo-fallback" aria-hidden="true">
          {resource.name.match(/^(?:The )?([A-Za-z0-9])/i)?.[1]?.toUpperCase() || '↗'}
        </span>
      ) : (
        <img
          src={resource.logo}
          alt=""
          width="28"
          height="28"
          className="yh-resource-mini-logo"
          loading="lazy"
          decoding="async"
          onError={() => setLogoFailed(true)}
        />
      )}

      <div className="yh-resource-mini-copy-wrap">
        <div className="yh-resource-mini-name-row">
          <div className="yh-resource-mini-name">
            {resource.name}
            {!resource.disabled && (
              <span
                aria-hidden="true"
                className="yh-resource-mini-external"
              >
                ↗
              </span>
            )}
          </div>

          {resource.status && (
            <span className="yh-resource-mini-status">
              {resource.status}
            </span>
          )}
        </div>
      </div>
    </div>
  )

  if (resource.disabled) {
    return (
      <div
        className="yh-resource-mini-card yh-resource-mini-card-disabled"
        aria-disabled="true"
      >
        {content}
      </div>
    )
  }

  return (
    <a
      href={resource.href}
      target="_blank"
      rel="noopener noreferrer"
      className="yh-resource-mini-card"
    >
      {content}
    </a>
  )
}

export default function ResourcesWorkspace() {
  const memberUiCopy = useUiCopy()

  return (
    <section
      id="yh-resources-inline-view"
      className="yh-resources-inline-view"
      aria-label={memberUiCopy("Resources")}
      data-yh-dashboard-react-surface="resources"
    >
      <div className="yh-resources-menu-panel-head">
        <div className="yh-resources-menu-kicker"><YHUStaticCopy value={"Quick Access"} /></div>

        <h4 className="yh-resources-menu-title"><YHUStaticCopy value={"Partnerships and Resources"} /></h4>
      </div>

      <div className="yh-resources-menu-list">
        {RESOURCES.map(
          (resource) => (
            <ResourceCard
              key={resource.key}
              resource={resource}
            />
          ),
        )}
      </div>
    </section>
  )
}
