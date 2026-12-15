import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './DashboardSettingsHub.css'
import './DashboardSettingsBright.css'

/* YHU_SETTINGS_UNIFIED_20261028 */

const GROUPS = [
  {
    title: 'Account',
    items: [
      ['settings', 'Account Settings', '⚙']
    ]
  },
  {
    title: 'Money & Activity',
    items: [
      ['wallet', 'Wallet', '◇'],
      ['referral', 'Referrals', '↗']
    ]
  },
  {
    title: 'Your Network',
    items: [
      ['my-contacts', 'My Contacts', '◉'],
      ['resources', 'Resources', '▤']
    ]
  }
]

const ACCOUNT_TABS = {
  settings: ['Settings', 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4'],
  wallet: ['Wallet', 'M4 7h16v11H4zM4 7l13-3 1 3m2 4h-5v4h5'],
  referral: ['Referrals', 'm15 7 2-2a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0m-5 4-2 2a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0m-2 5 6-6'],
  'my-contacts': ['Contacts', 'M7 6H3m4 6H3m4 6H3m10-11a3 3 0 1 0 6 0 3 3 0 0 0-6 0Zm-2 12v-2a5 5 0 0 1 10 0v2H11Z'],
  resources: ['Resources', 'M12 6c-3-3-8-3-10-2v14c3-1 7-1 10 2 3-3 7-3 10-2V4c-2-1-7-1-10 2Zm0 0v14'],
}

export default function DashboardSettingsHub({
  activeKey = 'settings',
  onNavigate,
  onLogout,
  children
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)

  const open = key => {
    if (key === 'settings') {
      navigate('/settings')
    } else {
      onNavigate?.(key)
    }
  }

  return (
    <section
      className={
        'yhu-settings-unified' +
        (expanded ? ' is-expanded' : '')
      }
      aria-label={memberUiCopy("Settings and tools")}
    >
      <aside
        className="yhu-settings-rail"
        aria-label={memberUiCopy("Settings sidebar")}
        onMouseEnter={() => {
          if (window.matchMedia('(hover: hover)').matches) {
            setExpanded(true)
          }
        }}
        onMouseLeave={() => setExpanded(false)}
        onFocusCapture={() => setExpanded(true)}
        onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setExpanded(false)
          }
        }}
      >
        <button
          type="button"
          className="yhu-settings-toggle"
          aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          <span aria-hidden="true">☰</span>
          <span className="yhu-settings-name"><YHUText value={"Settings & Tools"} /></span>
        </button>

        <nav className="yhu-settings-nav-groups" aria-label={memberUiCopy("Account sections")}>
          {GROUPS.map(group => (
            <div className="yhu-settings-group" key={group.title}>
              <div className="yhu-settings-section-name">
                {group.title}
              </div>

              {group.items.map(([key, label, glyph]) => (
                <button
                  type="button"
                  key={key}
                  title={label}
                  aria-label={label}
                  aria-current={activeKey === key ? 'page' : undefined}
                  className={
                    'yhu-settings-nav-item' +
                    (activeKey === key ? ' is-selected' : '')
                  }
                  onClick={() => open(key)}
                >
                  <span
                    className="yhu-settings-glyph"
                    aria-hidden="true"
                  >
                    {glyph}
                  </span>
                  <svg className="yhu-settings-mobile-icon" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={ACCOUNT_TABS[key][1]} />
                  </svg>
                  <span className="yhu-settings-name">{label}</span>
                  <span className="yhu-settings-mobile-label" aria-hidden="true"><YHUText value={ACCOUNT_TABS[key][0]} /></span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        {activeKey === 'settings' && (
          <button
            type="button"
            className="yhu-settings-nav-item yhu-settings-logout"
            title={yhuReviewedCopy("Log out")}
            aria-label={memberUiCopy("Log out")}
            onClick={() => onLogout?.()}
          >
            <span className="yhu-settings-glyph" aria-hidden="true">
              ↪
            </span>
            <span className="yhu-settings-name"><YHUText value={"Log out"} /></span>
          </button>
        )}
      </aside>

      <div
        className="yhu-settings-detail"
        data-yhu-settings-tool={activeKey}
        role="region"
        aria-label={memberUiCopy("Settings content")}
      >
        {children}
      </div>
    </section>
  )
}
