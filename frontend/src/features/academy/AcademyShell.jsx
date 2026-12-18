import InlineEmphasis from '../../app/InlineEmphasis.jsx'
import MemberAvatar from '../../app/MemberAvatar.jsx'
import WebAppearanceToggle from '../../app/WebAppearanceToggle.jsx'
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { useWebLanguage } from "../../app/webLanguage"
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { useRouteScopedBoolean } from '../../hooks/useRouteScopedBoolean'
import { fetchAcademyAccess } from '../dashboard/dashboardAccess'
import './AcademyShell.css'
import UniverseLoading from '../../app/UniverseLoading'
import { ACADEMY_NAVIGATION } from './academyNavigation'
import { createPortal } from 'react-dom'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { readOwnProfile } from '../profile/profileApi.js'
import { selectProfileAvatar } from '../profile/profileAvatar.js'
import SettingsWorkspace from '../settings/SettingsWorkspace'


/* YHU_ACADEMY_UI_SHELL_PARITY_20261025 */
const ITEMS = ACADEMY_NAVIGATION


/* YHU_ACADEMY_A20_LIVE_PROGRESS_PARITY */
function readAcademyShellHome() {
  try {
    const value = JSON.parse(
      localStorage.getItem('yh_academy_home') || 'null'
    )
    return value && typeof value === 'object' &&
      !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function academyShellNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function academyShellPercent(value) {
  const number = academyShellNumber(value)
  return Math.max(0, Math.min(100,
    Math.round(number >= 0 && number <= 1
      ? number * 100 : number)))
}

function academyShellStats(home = {}) {
  const sources = [
    home?.missions,
    home?.roadmap?.missions,
    home?.roadmapMissions,
    home?.today?.missions,
    home?.todayProgress?.missions
  ]

  const missions =
    sources.find(Array.isArray)?.filter(Boolean) || []

  const done = mission => {
    const status = String(
      mission?.status ||
      mission?.missionStatus ||
      mission?.state ||
      'pending'
    ).toLowerCase()

    return ['completed', 'complete', 'done', 'cleared']
      .includes(status) ||
      mission?.completed === true ||
      mission?.isCompleted === true
  }

  const completedFromList = missions.filter(done).length

  const total = academyShellNumber(
    home?.today?.missionsTotal ??
    home?.todayProgress?.missionsTotal ??
    home?.missionsTotal ??
    home?.progress?.total ??
    missions.length
  )

  const completed = academyShellNumber(
    home?.today?.missionsCompleted ??
    home?.todayProgress?.missionsCompleted ??
    home?.missionsCompleted ??
    home?.progress?.completed ??
    completedFromList
  )

  const rawProgress =
    home?.today?.progress ??
    home?.today?.todayProgress ??
    home?.todayProgress?.progress

  let progress = total > 0
    ? academyShellPercent(completed / total)
    : 0

  if (rawProgress != null) {
    progress = academyShellPercent(rawProgress)
  } else if (home?.progress?.completionRate != null) {
    progress = Math.max(0, Math.min(100,
      Math.round(academyShellNumber(home.progress.completionRate))))
  } else if (typeof home?.progress === 'number' ||
    typeof home?.progress === 'string') {
    progress = academyShellPercent(home.progress)
  }

  /* YHU_ACADEMY_SHELL_ORIGINAL_PARITY_FINAL */
  const streak = academyShellNumber(
    home?.streakDays ??
    home?.transformationSystem?.currentStreak ??
    home?.today?.streakDays ??
    home?.today?.streak ??
    home?.streak ??
    home?.todayProgress?.streakDays ??
    home?.todayProgress?.streak
  )

  const readiness =
    home?.today?.readinessScore ??
    home?.readinessScore ??
    home?.plazaReadiness?.score ??
    home?.todayProgress?.readinessScore ??
    '--'

  const next = missions.find(mission => !done(mission)) ||
    missions[0] || null

  const nextSignal = String(
    next?.title ||
    next?.name ||
    next?.label ||
    home?.today?.nextMission ||
    home?.nextMission ||
    'Awaiting first mission'
  ).trim()

  return {
    progress,
    total,
    completed,
    streak,
    readiness: String(readiness),
    nextSignal,
    missions,
    done,
    hasMomentum: Boolean(
      total || completed || streak || missions.length
    )
  }
}

/* YHU_ACADEMY_A21_V2_ORIGINAL_NAV_PARITY */
const ORIGINAL_NAV_IDS = {
  'academy-roadmap': 'nav-missions',
  'academy-missions': 'nav-lead-missions',
  'academy-community': 'nav-chat',
  'academy-messages': 'nav-messages',
  'academy-voice': 'nav-voice',
}

/* YHU_ACADEMY_A25_ROADMAP_BADGE_PARITY */
function readAcademyRoadmapBadge() {
  let membership = {}
  let locked = false

  try {
    membership = JSON.parse(
      localStorage.getItem('yh_academy_membership_status_v1') || '{}'
    ) || {}

    locked =
      localStorage.getItem('yh_academy_roadmap_locked_v1') === 'true'
  } catch { /* Optional browser storage unavailable; continue without persistence. */ }

  const membershipStatus = String(
    membership.applicationStatus || ''
  ).trim().toLowerCase()

  const roadmapStatus = String(
    membership.roadmapApplicationStatus || ''
  ).trim().toLowerCase()

  if (membershipStatus !== 'approved') {
    return { label: 'Locked', state: '' }
  }

  if (membership.hasRoadmapAccess === true) {
    return { label: 'Unlocked', state: 'is-unlocked' }
  }

  if (
    roadmapStatus === 'under review' ||
    roadmapStatus === 'new' ||
    locked
  ) {
    return { label: 'Pending Review', state: 'is-pending' }
  }

  return { label: 'Apply for Access', state: '' }
}


/* YHU PHASE 3: Single React owner for the Academy rectangular AI Coach. */

const YH_COACH_LEARN_FROM = [
  ['', 'Learn from'],
  ['alex_hormozi', 'Alex Hormozi'],
  ['elon_musk', 'Elon Musk'],
  ['mark_zuckerberg', 'Mark Zuckerberg'],
  ['steve_jobs', 'Steve Jobs'],
  ['naval_ravikant', 'Naval Ravikant'],
  ['sam_altman', 'Sam Altman'],
  ['warren_buffett', 'Warren Buffett'],
  ['jeff_bezos', 'Jeff Bezos'],
  ['julius_caesar', 'Julius Caesar'],
  ['alexander_the_great', 'Alexander The Great'],
  ['marcus_aurelius', 'Marcus Aurelius'],
  ['seneca', 'Seneca'],
  ['epictetus', 'Epictetus'],
  ['socrates', 'Socrates'],
  ['plato', 'Plato'],
  ['aristotle', 'Aristotle'],
  ['confucius', 'Confucius'],
  ['sun_tzu', 'Sun Tzu'],
  ['niccolo_machiavelli', 'Niccolò Machiavelli']
]

const YH_COACH_STORAGE = 'yh_academy_ai_coach_learn_from_v1'

export function AcademyAiCoachRectModal({ open, onClose, onBadgeCheckout }) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const { code: replyLocale } = useWebLanguage()
  const coachUi = useUiCopy()
  const [history, setHistory] = useState([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [badgeActive, setBadgeActive] = useState(false)
  const [badgeChecking, setBadgeChecking] = useState(true)
  const [learnFrom, setLearnFrom] = useState('')
  const [badgeGate, setBadgeGate] = useState(false)
  const messageInput = useRef(null)
  const previousFocus = useRef(null)
  const busyRef = useRef(false)

  // Use the signed-in member’s own profile for user bubbles, never message metadata.
  const [coachPhoto, setCoachPhoto] = useState(null)
  const coachMemberPhoto = coachPhoto?.token === getStoredAuthToken() ? coachPhoto?.src : ''

  useEffect(() => {
    if (!open) return undefined
    let active = true
    let revision = 0
    let owner = ''

    async function syncPhoto(event) {
      const token = getStoredAuthToken()
      const request = ++revision
      if (token !== owner) {
        owner = token
        setCoachPhoto(null)
      }
      if (!token) return
      const stillCurrent = () => active && request === revision && token === getStoredAuthToken()
      const confirmed = event?.detail?.confirmedIdentity
      if (confirmed) {
        setCoachPhoto({ token, src: selectProfileAvatar(confirmed) })
        return
      }

      let academy
      try {
        academy = (await readOwnProfile('academy'))?.profile
      } catch { /* The Universe profile is still available for legacy or partial Academy accounts. */ }
      if (!stillCurrent()) return
      const avatar = selectProfileAvatar(academy)
      if (avatar || academy?.profile_avatar_removed === true || academy?.profileAvatarRemoved === true) {
        setCoachPhoto({ token, src: avatar })
        return
      }
      try {
        const universe = (await readOwnProfile('universe'))?.profile
        if (stillCurrent()) setCoachPhoto({ token, src: selectProfileAvatar(academy, universe) })
      } catch {
        if (stillCurrent()) setCoachPhoto(null)
      }
    }

    const onStorage = event => {
      if (event.key === null || ['yh_token', 'token', 'yh_user_avatar'].includes(event.key)) void syncPhoto()
    }
    void syncPhoto()
    window.addEventListener('yh:profile-updated', syncPhoto)
    window.addEventListener('storage', onStorage)
    return () => {
      active = false
      window.removeEventListener('yh:profile-updated', syncPhoto)
      window.removeEventListener('storage', onStorage)
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined

    previousFocus.current = document.activeElement
    document.body.classList.add('academy-ai-coach-rect-open')

    const escape = event => {
      if (event.key === 'Escape' && !busyRef.current) onClose()
    }

    document.addEventListener('keydown', escape)
    const focusId = window.setTimeout(() => messageInput.current?.focus(), 80)

    return () => {
      document.body.classList.remove('academy-ai-coach-rect-open')
      document.removeEventListener('keydown', escape)
      window.clearTimeout(focusId)
      previousFocus.current?.focus?.()
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open) return undefined
    let active = true

    startTransition(() => {
      setBadgeChecking(true)
      setBadgeGate(false)
    })

    apiFetch('/api/payments/academy/learn-from-access', { method: 'GET' })
      .then(result => {
        if (!active) return
        const allowed = result?.access?.active === true
        setBadgeActive(allowed)

        let stored = ''
        try {
          stored = localStorage.getItem(YH_COACH_STORAGE) || ''
        } catch { /* Optional browser storage unavailable; continue without persistence. */ }

        setLearnFrom(
          allowed && YH_COACH_LEARN_FROM.some(([key]) => key === stored)
            ? stored : ''
        )
      })
      .catch(() => {
        if (active) {
          setBadgeActive(false)
          setLearnFrom('')
        }
      })
      .finally(() => {
        if (active) setBadgeChecking(false)
      })

    startTransition(() => {
      setLoading(true)
      setError('')
    })

    apiFetch('/api/academy/assistant/messages?conversationId=coach_main', {
      method: 'GET',
      cache: 'no-store'
    })
      .then(result => {
        if (active) {
          setHistory(Array.isArray(result?.messages) ? result.messages : [])
        }
      })
      .catch(err => {
        if (active) setError(err?.message || 'Failed to load AI Coach.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [open])

  const chooseMentor = key => {
    if (!YH_COACH_LEARN_FROM.some(([value]) => value === key)) return

    if (key && !badgeActive) {
      setBadgeGate(true)
      return
    }

    setLearnFrom(key)
    setBadgeGate(false)

    try {
      if (key) localStorage.setItem(YH_COACH_STORAGE, key)
      else localStorage.removeItem(YH_COACH_STORAGE)
    } catch { /* Optional browser storage unavailable; continue without persistence. */ }
  }

  const send = async (value = draft) => {
    const message = String(value || '').trim()
    if (!message || loading || busyRef.current) return

    if (learnFrom && !badgeActive) {
      setBadgeGate(true)
      return
    }

    busyRef.current = true
    setSending(true)
    setError('')

    const outgoing = {
      role: 'user',
      text: message,
      createdAt: new Date().toISOString()
    }

    setHistory(current => [...current, outgoing])

    try {
      const result = await apiFetch('/api/academy/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: 'coach_main',
          replyLocale,
          message,
          contextHint: learnFrom
            ? 'academy_modal_learn_from_' + learnFrom
            : 'academy_modal',
          learnFrom
        })
      })

      const reply = typeof result?.reply === 'string' ? result.reply.trim() : ''
      if (!reply) throw new Error('AI Coach did not confirm a reply. Reopen the conversation before retrying.')

      // The POST returns the persisted reply. A second history read can be stale.
      setHistory(current => [...current, {
        role: 'assistant',
        text: reply,
        createdAt: new Date().toISOString()
      }])
      setDraft(current => current === value ? '' : current)
    } catch (err) {
      setHistory(current => current.filter(item => item !== outgoing))
      setError(err?.message || 'Failed to get AI Coach reply.')
    } finally {
      busyRef.current = false
      setSending(false)
    }
  }

  if (!open) return null

  return createPortal(
    <div
      id="academy-ai-coach-rect-modal"
      className="academy-ai-coach-rect-modal is-open"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !sending) onClose()
      }}
    >
      <section
        className="academy-ai-coach-rect-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="academy-ai-coach-rect-kicker"
      >
        <div className="academy-ai-coach-rect-head">
          <div className="academy-ai-coach-rect-identity">
            <div className="academy-ai-coach-rect-avatar has-ai-robot-image">
              <img
                className="academy-ai-coach-rect-avatar-img"
                src="/assets/yh-ai-robot-avatar.png"
                alt=""
              />
            </div>
            <div>
              <div
                id="academy-ai-coach-rect-kicker"
                className="academy-ai-coach-rect-kicker"
              >
                <YHUText value={"Academy Assistant"} />
              </div>
            </div>
          </div>

          <button
            type="button"
            className="academy-ai-coach-rect-close"
            aria-label={coachUi("Close AI Coach")}
            disabled={sending}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="academy-ai-coach-rect-prompts">
          <details className="academy-ai-coach-rect-quick-menu">
            <summary className="academy-ai-coach-rect-quick-trigger">
              <YHUText value={"AI Coach Actions"} /> <span>⌄</span>
            </summary>

            <div className="academy-ai-coach-rect-quick-panel">
              <div className="academy-ai-coach-rect-quick-section-label"><YHUText value={"Learn from"} /></div>

              <div className="academy-ai-coach-rect-learn-wrap">
                <details className="academy-ai-coach-learn-menu">
                  <summary
                    className="academy-ai-coach-learn-trigger"
                    aria-label="Choose Learn From mentor"
                  >
                    <span>{YH_COACH_LEARN_FROM.find(
                      ([key]) => key === learnFrom
                    )?.[1] || 'Learn from'}</span>
                    <svg className="academy-ai-coach-learn-trigger-arrow" aria-hidden="true"
                      width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>

                  <div className="academy-ai-coach-learn-options">
                    {YH_COACH_LEARN_FROM.map(([key, label]) => (
                      <button
                        key={key || 'default'}
                        type="button"
                        className={'academy-ai-coach-learn-option' + (key === learnFrom ? ' is-selected' : '')}
                        aria-pressed={key === learnFrom}
                        onClick={event => {
                          chooseMentor(key)
                          if (!key || badgeActive) {
                            const menu = event.currentTarget.closest('details')
                            menu.open = false
                            menu.querySelector('summary')?.focus()
                          }
                        }}
                      >
                        <span>{label}</span>
                        {key === learnFrom && <svg aria-hidden="true" width="12" height="12"
                          viewBox="0 0 16 16" fill="none">
                          <path d="m3.5 8 3 3 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>}
                      </button>
                    ))}
                  </div>
                </details>

                {badgeChecking && <small>Checking YHA access...</small>}
              </div>

              <div className="academy-ai-coach-rect-quick-divider" />
              <div className="academy-ai-coach-rect-quick-section-label">
                Quick prompts
              </div>

              {[
                'What should I focus on today?',
                'Simplify my next mission.',
                'Help me recover after missed tasks.'
              ].map((prompt, index) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading || sending}
                  onClick={() => void send(prompt)}
                >
                  {['Today’s focus', 'Simplify mission', 'Recover'][index]}
                  <span>›</span>
                </button>
              ))}
            </div>
          </details>
        </div>

        <div className="academy-ai-coach-rect-history hide-scrollbar" aria-live="polite">
          {loading && (
            <div className="academy-ai-coach-rect-loading">
              <YHUText value={"Loading AI Coach..."} />
            </div>
          )}

          {!loading && !history.length && !error && (
            <div className="academy-ai-coach-rect-empty">
              <strong><YHUText value={"Ask your AI Coach anything about execution."} /></strong>
              <span><YHUText value={"Your conversation will appear here."} /></span>
            </div>
          )}

          {history.map((item, index) => {
            const user = String(
              item.role || item.sender || ''
            ).toLowerCase() === 'user'

            const value = String(
              item.text || item.message || item.content || ''
            ).trim()

            if (!value) return null

            return (
              <div
                className={
                  'academy-ai-coach-rect-bubble ' +
                  (user ? 'is-user' : 'is-bot')
                }
                key={item.id || index}
              >
                <div className={`academy-ai-coach-rect-bubble-avatar${user ? ' academy-ai-coach-member-avatar' : ''}`}>
                  {user ? <MemberAvatar src={coachMemberPhoto} /> : (
                    <img src="/assets/yh-ai-robot-avatar.png" alt="" />
                  )}
                </div>

                <div className="academy-ai-coach-rect-bubble-main">
                  <div className="academy-ai-coach-rect-bubble-meta">
                    <strong>{coachUi(user ? 'You' : 'AI Coach')}</strong>
                  </div>
                  <div className="academy-ai-coach-rect-bubble-text" dir="auto">
                    {user ? value : <InlineEmphasis value={value} />}
                  </div>
                </div>
              </div>
            )
          })}

          {sending && (
            <div className="academy-ai-coach-rect-loading">
              <YHUText value={"AI Coach is thinking..."} />
            </div>
          )}

          {error && (
            <div className="academy-ai-coach-rect-error" role="alert">
              {coachUi(error)}
            </div>
          )}
        </div>

        <form
          className="academy-ai-coach-rect-form"
          onSubmit={event => {
            event.preventDefault()
            void send()
          }}
        >
          <textarea
            ref={messageInput}
            rows={1}
            value={draft}
            placeholder={coachUi("Message AI Coach...")} dir="auto"
            disabled={sending}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void send()
              }
            }}
          />
          <button
            type="submit"
            disabled={loading || sending || !draft.trim()}
            aria-label={coachUi("Send AI Coach message")}
          >
            ➤
          </button>
        </form>

        {badgeGate && (
          <div className="academy-ai-coach-learn-pay-modal" aria-hidden="false">
            <div className="academy-ai-coach-learn-pay-card">
              <button
                type="button"
                className="academy-ai-coach-learn-pay-close"
                aria-label={yhuReviewedCopy("Close payment modal")}
                onClick={() => setBadgeGate(false)}
              >
                ✕
              </button>
              <div className="academy-ai-coach-learn-pay-kicker">
                <YHUText value="Academy / YHA Benefit" />
              </div>
              <h3><YHUText value="Unlock with the YHA Badge" /></h3>
              <p>
                <YHUText value="Subscribe to the Academy Verification Badge to unlock mentor mode and access the full Learn From list inside the Academy AI Coach." />
              </p>
              <div className="academy-ai-coach-learn-pay-options">
                <button type="button" onClick={() => { setBadgeGate(false); onBadgeCheckout?.() }}>
                  <strong><YHUText value="Avail YHA Badge" /></strong>
                  <span><YHUText value="Open existing subscription and badge checkout." /></span>
                </button>
              </div>
              <div className="academy-ai-coach-learn-pay-status">
                <YHUText value="Active YHA Academy Verified Badge is required for Learn From mode." />
              </div>
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body
  )
}

export function AcademyLoadingScreen({ text } = {}) {
  return <UniverseLoading title="Loading Academy" description={text} variant="line" />
}

export default function AcademyShell({
  activeKey, onNavigate, onBack, onProfileOpen, onToast, children
}) {
  const memberUiCopy = useUiCopy()

  const [menuOpen, setMenuOpen] = useRouteScopedBoolean(activeKey)
  const [academyHome, setAcademyHome] =
    useState(readAcademyShellHome)
  const [roadmapBadge, setRoadmapBadge] =
    useState(readAcademyRoadmapBadge)
  const membershipLastCheckedAt = useRef(0)
  const [memberName, setMemberName] = useState('Hustler')
  const [memberAvatar, setMemberAvatar] = useState('')
  const normalizedKey = activeKey === 'academy'
    ? 'academy-roadmap' : activeKey

  /* YHU_ACADEMY_PROFILE_HEADER_SYNC */
  useEffect(() => {
    let active = true
    let requestVersion = 0
    let owner = getStoredAuthToken()
    const syncMemberName = event => {
      try {
        const name = localStorage.getItem('yh_user_name') ||
          sessionStorage.getItem('yh_user_name') ||
          localStorage.getItem('yh_user_username') ||
          'Hustler'

        setMemberName(String(name).trim() || 'Hustler')
      } catch { /* Optional browser storage unavailable; continue without persistence. */ }
      const token = getStoredAuthToken()
      if (token !== owner) { owner = token; setMemberAvatar('') }
      const version = ++requestVersion
      const confirmed = event?.detail?.confirmedIdentity
      if (confirmed) { setMemberAvatar(selectProfileAvatar(confirmed)); return }
      if (!token) return
      void readOwnProfile('academy').then(result => {
        if (active && version === requestVersion && token === getStoredAuthToken()) {
          setMemberAvatar(selectProfileAvatar(result?.profile))
        }
      }).catch(() => {})
    }

    const onStorage = event => {
      if (
        event.key === null ||
        event.key === 'yh_user_name' ||
        event.key === 'yh_user_username' ||
        event.key === 'yh_token' || event.key === 'token'
      ) {
        syncMemberName()
      }
    }

    syncMemberName()

    window.addEventListener('yh:profile-updated', syncMemberName)
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', syncMemberName)

    return () => {
      active = false
      window.removeEventListener('yh:profile-updated', syncMemberName)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', syncMemberName)
    }
  }, [])

  useEffect(() => {
    let mounted = true

    const sync = () => {
      setAcademyHome(readAcademyShellHome())
      setRoadmapBadge(readAcademyRoadmapBadge())
    }

    /* YHU_ACADEMY_SERVER_MEMBERSHIP_REFRESH_V1 */
    const refreshMembership = () => {
      const now = Date.now()

      if (now - membershipLastCheckedAt.current < 30000) return

      membershipLastCheckedAt.current = now

      void fetchAcademyAccess()
        .then(() => {
          if (mounted) sync()
        })
        .catch(() => {
          // Preserve current UI while existing API gates enforce access.
        })
    }

    const onFocus = () => {
      sync()
      refreshMembership()
    }

    const onStorage = event => {
      if (
        event.key === 'yh_academy_home' ||
        event.key === 'yh_academy_membership_status_v1' ||
        event.key === 'yh_academy_roadmap_locked_v1' ||
        event.key === null
      ) sync()
    }

    sync()
    refreshMembership()
    window.addEventListener('yh-academy-home-updated', sync)
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onFocus)

    return () => {
      mounted = false
      window.removeEventListener('yh-academy-home-updated', sync)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onFocus)
    }
  }, [activeKey])

  const itemButton = (item, mobile = false) => (
    <button
      key={item.key}
      type="button"
      className={mobile
        ? 'academy-mobile-nav-item' +
          (normalizedKey === item.key ? ' is-active' : '')
        : 'academy-react-channel-button'}
      aria-current={normalizedKey === item.key ? 'page' : undefined}
      onClick={() => onNavigate(item.key)}
    >
      <span className={mobile
        ? 'academy-mobile-nav-item-main' : 'sidebar-icon'}>
        <img
          src={item.icon}
          alt=""
          className={mobile
            ? 'academy-ui-icon academy-ui-icon-mobile'
            : 'academy-ui-icon academy-ui-icon-sidebar'}
        />
        {mobile && <span><YHUText value={item.label} /></span>}
      </span>

      {/* YHU_ACADEMY_FINAL_VISUAL_PARITY */}
      {mobile && item.key === 'academy-roadmap' && (
        <span
          id="roadmap-tab-state-badge-mobile"
          className={
            'academy-tab-state-badge academy-tab-state-badge-mobile ' +
            roadmapBadge.state
          }
        >
          <YHUText value={roadmapBadge.label} />
        </span>
      )}
      {!mobile && (
        <span className="sidebar-text-group">
          <span className="sidebar-text"><YHUText value={item.label} /></span>
          {item.key === 'academy-roadmap' && (
            <span
              id="roadmap-tab-state-badge"
              className={
                'academy-tab-state-badge ' +
                roadmapBadge.state
              }
            >
              <YHUText value={roadmapBadge.label} />
            </span>
          )}
        </span>
      )}
    </button>
  )

  const stats = academyShellStats(academyHome || {})
  const bottom = [ITEMS[0], ITEMS[1], ITEMS[2], ITEMS[3]]

  return (
    <>
      <nav className="yh-top-nav yhu-academy-native-header" aria-label={memberUiCopy("Academy header")}>
        <div className="nav-brand">
          <div className="academy-mobile-nav-drawer academy-mobile-nav-drawer-top" id="academy-mobile-nav-drawer">
            <button
              type="button"
              className="academy-mobile-nav-toggle"
              id="academy-mobile-nav-toggle"
              aria-expanded={menuOpen}
              aria-controls="academy-mobile-nav-menu"
              aria-label={memberUiCopy("Open Academy menu")}
              onClick={() => setMenuOpen(current => !current)}
            >☰</button>

            {menuOpen && (
              <div className="academy-mobile-nav-menu"
                id="academy-mobile-nav-menu">
                {ITEMS.map(item => itemButton(item, true))}
                <div className="academy-mobile-nav-divider"
                  aria-hidden="true" />
                <button
                  type="button"
                  className="academy-mobile-nav-item academy-mobile-nav-item-secondary"
                  onClick={onBack}
                ><span aria-hidden="true">{"\u2190 "}</span><YHUText value="Dashboard" /></button>
              </div>
            )}
          </div>

          <img src="/images/newlogojpg.jpg" alt="YH Logo" />
          <span>UNIVERSE</span>
        </div>

        <div className="nav-actions academy-universe-return-actions">
          <button
            type="button"
            className="btn-secondary academy-back-universe-btn academy-top-universe-btn"
            onClick={onBack}
          ><span aria-hidden="true">{"\u2190 "}</span><YHUText value="Dashboard" /></button>
        </div>
        <div className="academy-header-tools" aria-label={memberUiCopy("Academy navigation")}>
          <div className="channel-content hide-scrollbar">
            <div className="academy-sidebar-shell">
              <div className="academy-sidebar-intro">
                <div className="academy-sidebar-kicker"><YHUText value={"The Academy"} /></div>
                <h3 className="academy-sidebar-title"><YHUText value={"Execution Hub"} /></h3>
                <p className="academy-sidebar-copy"><YHUText value={"Switch between roadmap, community, messages, and live voice without leaving the Academy."} /></p>
              </div>

              <ul className="channel-list academy-channel-list">
                {ITEMS.map(item => (
                  <li
                    key={item.key}
                    id={ORIGINAL_NAV_IDS[item.key]}
                    className={'channel-link' +
                      (normalizedKey === item.key ? ' active' : '')}
                  >
                    {itemButton(item)}
                  </li>
                ))}
              </ul>

              <AcademyDailyProgress stats={stats} onToast={onToast}
                onMissionOpen={() => onNavigate('academy-roadmap')} />
            </div>
          </div>
        </div>
      </nav>

      <div className="dashboard-core" id="academy-wrapper">


        <nav className="academy-mobile-bottom-nav"
        id="academy-mobile-bottom-nav"
        aria-label={memberUiCopy("Academy mobile navigation")}>
        {bottom.map(item => (
          <button
            key={item.key}
            type="button"
            onClick={() => onNavigate(item.key)}
            aria-current={normalizedKey === item.key
              ? 'page' : undefined}
            className={'academy-mobile-bottom-nav-item academy-mobile-nav-item' +
              (normalizedKey === item.key ? ' is-active' : '')}
          >
            <span className="academy-mobile-bottom-nav-icon">
              <img
                src={item.icon}
                alt=""
                className="academy-ui-icon academy-ui-icon-bottom"
              />
            </span>
            <span className="academy-mobile-bottom-nav-label">
              <YHUText value={item.key === 'academy-community' ? 'Feed' : item.label} />
            </span>
          </button>
        ))}
      </nav>

        {children}

        <aside className="yh-right-sidebar hide-scrollbar"
          aria-label="Academy signals">
          <div className="channel-category category-mt fw-bold color-neon">
            ⚡ ACADEMY SIGNALS
          </div>
          <div className="channel-category category-mt">
            MOMENTUM BOARD
          </div>
          <ul
            className="member-list leaderboard-list academy-momentum-board-v96"
            id="leaderboard-list"
            data-yh-momentum-board="v96"
            aria-label="Momentum board"
          >
            <li className={
              'academy-momentum-card-v96 ' +
              (stats.hasMomentum ? 'has-momentum' : 'is-empty')
            }>
              <div className="academy-momentum-head-v96">
                <span className="academy-momentum-kicker-v96">
                  ROADMAP SYNC
                </span>
                <strong>{stats.progress}%</strong>
              </div>
              <div className="academy-momentum-track-v96"
                aria-hidden="true">
                <span style={{ width: `${stats.progress}%` }} />
              </div>
              <div className="academy-momentum-stat-grid-v96">
                <div className="academy-momentum-stat-v96">
                  <span><YHUText value={"MISSION"} /></span>
                  <strong>
                    {stats.total
                      ? `${stats.completed}/${stats.total}`
                      : stats.completed}
                  </strong>
                </div>
                <div className="academy-momentum-stat-v96">
                  <span><YHUText value={"STREAK"} /></span>
                  <strong>{stats.streak}D</strong>
                </div>
                <div className="academy-momentum-stat-v96">
                  <span><YHUText value={"RANK"} /></span>
                  <strong>{stats.readiness}</strong>
                </div>
              </div>
              <div className="academy-momentum-next-v96">
                <span>NEXT SIGNAL</span>
                <strong>{stats.nextSignal}</strong>
              </div>
            </li>
          </ul>

          <div className="channel-category category-mt">
            ACTIVE NOW
          </div>
          <ul className="member-list">
            <li className="interactive-avatar">
              <button
                type="button"
                className="academy-react-member-button"
                onClick={() => onProfileOpen()}
              >
                <span className="member-avatar">
                  <MemberAvatar src={memberAvatar} />
                </span>
                <span className="member-name">{memberName}</span>
              </button>
            </li>
          </ul>

        </aside>
      </div>


    </>
  )
}


/* YHU_REACT_ACADEMY_STANDALONE_SHELL_PARITY */

function AcademyCoachLauncher({ onToast, floating = false }) {
  const ui = useUiCopy()
  const [coachOpen, setCoachOpen] = useState(false)
  const [yhaCheckoutOpen, setYhaCheckoutOpen] = useState(false)
  const coachOpening = useRef(false)
  const closeCoach = useCallback(() => setCoachOpen(false), [])

  const openCoach = async () => {
    if (coachOpening.current) return
    coachOpening.current = true

    try {
      const [member, badge] = await Promise.allSettled([
        fetchAcademyAccess(),
        apiFetch('/api/payments/academy/learn-from-access', { method: 'GET' })
      ])

      const membership = member.status === 'fulfilled' ? member.value : null
      // Server membership state is the access authority.
      // A legacy flag or Roadmap status cannot grant membership.
      const isMember = membership?.canEnterAcademy === true

      const hasBadge =
        badge.status === 'fulfilled' &&
        badge.value?.access?.active === true

      if (!isMember && !hasBadge) {
        onToast?.(
          'Academy AI Coach is available to active Academy/YHA subscribers only.',
          'error'
        )
        return
      }

      setCoachOpen(true)
    } finally {
      coachOpening.current = false
    }
  }

  const launcher = (
    <button type="button"
      className={floating ? 'yhu-academy-assistant-launcher' : 'academy-react-progress-link'}
      aria-label={ui("Ask AI Coach")} aria-haspopup="dialog" aria-expanded={coachOpen}
      onClick={openCoach}
    >
      {floating && <img src="/assets/yh-ai-robot-avatar.png" alt="" />}
      <YHUText value={"Ask AI Coach"} />
    </button>
  )

  return (
    <>
      {floating ? createPortal(launcher, document.body) : launcher}
      <AcademyAiCoachRectModal
        open={coachOpen}
        onClose={closeCoach}
        onBadgeCheckout={() => {
          setYhaCheckoutOpen(true)
        }}
      />
      {yhaCheckoutOpen && (
        <SettingsWorkspace
          checkoutOnly
          onToast={onToast}
          onCheckoutClose={() => setYhaCheckoutOpen(false)}
        />
      )}
    </>
  )
}

function AcademyDailyProgress({ stats, onMissionOpen, onToast, loading = false, showCoach = true }) {
  return (
    <details className="academy-header-progress">
      <summary><YHUText value={"Daily Progress"} /></summary>
      <div className="academy-sidebar-progress">
        <div className="academy-sidebar-progress-head">
          <span><YHUText value={"Daily Progress"} /></span>
          <span id="progress-text">
            {loading ? 'Loading progress…' : `${stats.progress}% Daily Progress`}
          </span>
        </div>
        <div className="academy-daily-progress-meter" role="progressbar"
          aria-label="Daily Academy progress" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={loading ? undefined : stats.progress}>
          {!loading && <span style={{ width: stats.progress + '%' }} />}
        </div>
        {showCoach && <AcademyCoachLauncher onToast={onToast} />}
        <div className="action-steps-compact" id="blueprint-list">
          {stats.missions.slice(0, 3).map((mission, i) => (
            <button key={mission?.id || i} type="button"
              className="academy-react-progress-link"
              onClick={onMissionOpen}>
              <span>
                {stats.done(mission) ? '✓ ' : '○ '}
                {mission?.title || mission?.name || mission?.label || 'Mission'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </details>
  )
}

export function AcademyStandaloneShell({ sectionId, navigateTo, onToast, children }) {
  const memberUiCopy = useUiCopy()

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const mobileMenuRef = useRef(null)
  const mobileMenuButtonRef = useRef(null)
  const [lastSectionId, setLastSectionId] = useState(sectionId)

  if (lastSectionId !== sectionId) {
    setLastSectionId(sectionId)
    setMobileMenuOpen(false)
  }
  const [academyHome, setAcademyHome] = useState(readAcademyShellHome)
  const stats = academyShellStats(academyHome || {})

  useEffect(() => {
    const body = document.body
    const oldView = body.getAttribute('data-yh-view')
    const oldPage = body.getAttribute('data-yh-page')
    const hadReady = body.classList.contains('academy-shell-ready')
    body.setAttribute('data-yh-view', 'academy')
    body.setAttribute('data-yh-page', 'academy')
    body.classList.add('academy-shell-ready')
    return () => {
      if (oldView == null) body.removeAttribute('data-yh-view')
      else body.setAttribute('data-yh-view', oldView)
      if (oldPage == null) body.removeAttribute('data-yh-page')
      else body.setAttribute('data-yh-page', oldPage)
      if (!hadReady) body.classList.remove('academy-shell-ready')
    }
  }, [])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const sync = () => setAcademyHome(readAcademyShellHome())
    const onStorage = event => {
      if (event.key === 'yh_academy_home' || event.key === null) sync()
    }
    window.addEventListener('yh-academy-home-updated', sync)
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', sync)
    sync()

    if (sectionId !== 'roadmap') {
      void apiFetch('/api/academy/home', {
        method: 'GET',
        signal: controller.signal,
      }).then(result => {
        if (!active || !result || typeof result !== 'object' || Array.isArray(result)) return
        setAcademyHome(result)
        try {
          localStorage.setItem('yh_academy_home', JSON.stringify(result))
          window.dispatchEvent(new Event('yh-academy-home-updated'))
        } catch { /* Optional browser storage unavailable; continue without persistence. */ }
      }).catch(() => {
        if (active) sync()
      })
    }

    return () => {
      active = false
      controller.abort()
      window.removeEventListener('yh-academy-home-updated', sync)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', sync)
    }
  }, [sectionId])

  useEffect(() => {
    if (!mobileMenuOpen) return undefined
    const onEscape = event => {
      if (event.key !== 'Escape') return
      setMobileMenuOpen(false)
      mobileMenuButtonRef.current?.focus()
    }
    const onPointerDown = event => {
      if (!mobileMenuRef.current?.contains(event.target)) setMobileMenuOpen(false)
    }
    document.addEventListener('keydown', onEscape)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onEscape)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [mobileMenuOpen])

  const open = section => {
    setMobileMenuOpen(false)
    navigateTo(section === 'dashboard' ? '/dashboard' : `/academy/${section}`)
  }

  const liveSection = sectionId === 'voice' || sectionId === 'video'
  const standaloneNavigation = [...ACADEMY_NAVIGATION, {
    section: 'video', id: 'nav-video', label: 'Live Video',
    type: 'video-lobby', icon: '/assets/academy/icons/academy-icon-live-voice-lounge.png',
  }, {
    section: 'network', id: 'nav-network', label: 'My Network',
    type: 'my-network', icon: '/assets/academy/icons/academy-icon-community-feed-news.png',
  }]

  const navItem = (item, location) => {
    const isActive = sectionId === item.section
    const image = <img src={item.icon} alt="" className={`academy-ui-icon academy-ui-icon-${location}`} />

    if (location === 'sidebar') {
      return (
        <li key={item.id} id={item.id} title={item.type} data-type={item.type}
          className={`channel-link${isActive ? ' active' : ''}`}
          role="button" tabIndex={0} aria-current={isActive ? 'page' : undefined}
          onClick={() => open(item.section)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              open(item.section)
            }
          }}>
          <div className="sidebar-icon">{image}</div>
          <span className="sidebar-text-group"><span className="sidebar-text"><YHUText value={item.label} /></span></span>
        </li>
      )
    }

    return (
      <button key={item.id} type="button" onClick={() => open(item.section)}
        data-academy-target={item.id} aria-current={isActive ? 'page' : undefined}
        className={`academy-mobile-nav-item${isActive ? ' is-active' : ''}`}>
        <span className="academy-mobile-nav-item-main">{image}<span><YHUText value={item.label} /></span></span>
      </button>
    )
  }

  return (
    <div className="dashboard-layout fade-in yhu-academy-p1" data-yh-react-academy-shell="standalone" data-yhu-live-section={liveSection || undefined}>
      <nav className="yh-top-nav yhu-academy-native-header" aria-label={memberUiCopy("Academy header")}>
        <div className="nav-brand">
          <img src="/images/newlogojpg.jpg" alt="YH Logo" />
          <span>UNIVERSE</span>
          <WebAppearanceToggle inHeader />
        </div>
        <div className="nav-actions academy-universe-return-actions">
          <button type="button" className="btn-secondary academy-back-universe-btn academy-top-universe-btn"
            id="btn-academy-back-universe" onClick={() => open('dashboard')}><span aria-hidden="true">{"\u2190 "}</span><YHUText value="Dashboard" /></button>
        </div>
        <div className="academy-header-tools" aria-label={memberUiCopy("Academy navigation")}>
          <div className="channel-content hide-scrollbar">
            <div className="academy-sidebar-shell">
              <div className="academy-sidebar-intro">
                <div className="academy-sidebar-kicker"><YHUText value={"The Academy"} /></div>
                <h3 className="academy-sidebar-title"><YHUText value={"Execution Hub"} /></h3>
                <p className="academy-sidebar-copy"><YHUText value={"Switch between roadmap, community, messages, and live voice without leaving the Academy."} /></p>
              </div>
              <ul className="channel-list academy-channel-list">
                {standaloneNavigation.map(item => navItem(item, 'sidebar'))}
              </ul>
              <AcademyDailyProgress stats={stats} onToast={onToast} showCoach={false} loading={academyHome == null}
                onMissionOpen={() => open('roadmap')} />
            </div>
          </div>
        </div>
        <div ref={mobileMenuRef} className="academy-mobile-nav-drawer academy-mobile-nav-drawer-top" id="academy-mobile-nav-drawer">
          <button ref={mobileMenuButtonRef} type="button" id="academy-mobile-nav-toggle" className="academy-mobile-nav-toggle"
            aria-expanded={mobileMenuOpen} aria-controls="academy-mobile-nav-menu"
            aria-label={memberUiCopy("Open Academy menu")}
            onClick={event => {
              const progress = event.currentTarget.closest('nav')?.querySelector('details.academy-header-progress')
              if (progress) progress.open = false
              setMobileMenuOpen(value => !value)
            }}>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div id="academy-mobile-nav-menu" className={"academy-mobile-nav-menu" + (mobileMenuOpen ? "" : " hidden-step")} hidden={!mobileMenuOpen}>
            {standaloneNavigation.map(item => navItem(item, 'mobile'))}
            <div className="academy-mobile-nav-divider" aria-hidden="true" />
            <button type="button" className="academy-mobile-nav-item academy-mobile-nav-item-secondary"
              onClick={() => open("dashboard")}><span className="academy-mobile-nav-item-main"><span aria-hidden="true">{"\u2190"}</span><YHUText value="Dashboard" /></span></button>
          </div>
        </div>
      </nav>
      <div className="dashboard-core" id="academy-wrapper">

        <main
          className="yh-main-chat hide-scrollbar"
          id={sectionId === 'community' ? 'academy-feed-view' : undefined}
          aria-label="Academy content"
        >
          {children}
        </main>
      </div>
      <AcademyCoachLauncher onToast={onToast} floating />
    </div>
  )
}
/* END YHU_REACT_ACADEMY_STANDALONE_SHELL_PARITY */
