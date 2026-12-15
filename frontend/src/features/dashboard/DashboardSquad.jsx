import squadMissionRules from './squadMissionRules.json'
import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import MemberAvatar from '../../app/MemberAvatar.jsx'
import { useUiCopy as useYhuAccountLabels } from "../../app/YHUText.jsx"
import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiFetch } from '../../services/api/apiClient'

const TABS = [
  'overview',
  'missions',
  'rankings',
  'members',
  'activity',
]

const numeric = (value) =>
  Math.max(0, Number(value) || 0)

const clean = (value) =>
  String(value ?? '').trim()

const cleanCode = (value) =>
  clean(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10)

function formatSquadHistoryTime(value) {
  const date = new Date(String(value || ''))
  if (Number.isNaN(date.getTime())) return 'Time unavailable'
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

export default function DashboardSquad({
  access,
  squadPayload,
  overviewLoaded,
  onSquadChange,
}) {
  const yhuAccountUiCopy = useYhuAccountLabels()

  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const approved = access?.approved === true

  const joined =
    approved &&
    squadPayload?.joined === true &&
    Boolean(squadPayload?.squad)

  const squad = joined
    ? squadPayload.squad
    : {}

  const squadRole = clean(
    squadPayload?.membership?.role || squad.role
  ).toLowerCase()

  const isOwner = joined && squadRole === 'owner'

  // YHU_D07_SQUAD_PARITY_SINGLE_OWNER
  const weeklyPosition =
    squadPayload?.weeklyLeaderboard?.currentSquadPosition ||
    squad.weeklyPosition ||
    null

  const allTimePosition =
    squadPayload?.allTimeLeaderboard?.currentSquadPosition ||
    squad.allTimePosition ||
    null

  const squadLevel = Math.max(1, numeric(squad.level) || 1)
  const totalXp = numeric(squad.totalXp)
  const levelStartXp = (squadLevel - 1) * 500
  const nextLevelXp = Math.max(
    squadLevel * 500,
    numeric(squad.nextLevelXp) || squadLevel * 500
  )
  const levelRequired = Math.max(1, nextLevelXp - levelStartXp)
  const levelCurrent = Math.max(0, totalXp - levelStartXp)
  const levelPercent = Math.max(
    0,
    Math.min(100, Math.round(levelCurrent / levelRequired * 100))
  )

  const members = numeric(
    squad.memberCount ??
    (Array.isArray(squad.members)
      ? squad.members.length
      : 0),
  )

  const slots = numeric(squad.maxMembers) || 8

  const [view, setView] = useState('')
  const [tab, setTab] = useState('overview')
  const [tabMenuOpen, setTabMenuOpen] = useState(false)
  const tabMenuRef = useRef(null)
  const tabMenuToggleRef = useRef(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  // YHU_D06_SQUAD_MANAGEMENT_SINGLE_OWNER
  const [pendingAction, setPendingAction] = useState(null)
  const [missions, setMissions] = useState(null)
  const canUseMissionType = (type) => {
    const rule = squadMissionRules[type]
    return Boolean(rule && (!rule.division || missions?.approvedMissionDivisions?.includes(rule.division)))
  }
  const [rankings, setRankings] = useState(null)

  // YHU_D08_CONTRIBUTOR_PARITY_SINGLE_OWNER

  // YHU_D05_SQUAD_MISSIONS_SINGLE_OWNER
  const [missionFilter, setMissionFilter] = useState('all')
  const [missionEditor, setMissionEditor] = useState(null)
  const [missionHistory, setMissionHistory] = useState(null)
  const [missionWorking, setMissionWorking] = useState(false)

  const [form, setForm] = useState({
    name: '',
    emblem: '⚡',
    description: '',
    inviteCode: '',
  })

  const entryDialogRef = useRef(null)
  const isEntryDialog = view === 'create' || view === 'search'
  const ModalElement = isEntryDialog ? 'dialog' : 'div'

  useEffect(() => {
    const dialog = entryDialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [isEntryDialog])

  useEffect(() => {
    if (!view) return undefined

    document.body.classList.add(
      'yh-game-squad-modal-open',
    )

    const onKey = (event) => {
      if (event.key === 'Escape' && !working && !isEntryDialog) {
        if (pendingAction) setPendingAction(null)
        else if (tabMenuOpen) {
          setTabMenuOpen(false)
          tabMenuToggleRef.current?.focus()
        } else setView('')
      }
    }

    document.addEventListener('keydown', onKey)

    return () => {
      document.body.classList.remove(
        'yh-game-squad-modal-open',
      )
      document.removeEventListener('keydown', onKey)
    }
  }, [view, working, pendingAction, isEntryDialog, tabMenuOpen])

  useEffect(() => {
    if (view !== 'workspace') setTabMenuOpen(false)
  }, [view])

  useEffect(() => {
    if (!tabMenuOpen) return undefined
    const dismiss = event => {
      if (!tabMenuRef.current?.contains(event.target)) setTabMenuOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [tabMenuOpen])

  function open(nextView) {
    setError('')
    setView(nextView)
  }

  function setField(name, value) {
    setForm((current) => ({
      ...current,
      [name]: value,
    }))
  }

  async function refreshSquad(fallback) {
    try {
      const payload = await apiFetch(
        '/api/academy/squad',
        { cache: 'no-store' },
      )
      onSquadChange(payload)
    } catch {
      onSquadChange(fallback)
    }
  }

  async function createSquad(event) {
    event.preventDefault()
    if (working || !approved) return

    const payload = {
      name: clean(form.name),
      emblem: clean(form.emblem) || '⚡',
      description: clean(form.description),
    }

    if (payload.name.length < 3) {
      setError(
        'Squad name must contain at least 3 characters.',
      )
      return
    }

    setWorking(true)
    setError('')

    try {
      const result = await apiFetch(
        '/api/academy/squad',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      )

      await refreshSquad(result)
      setView('')
    } catch (cause) {
      setError(
        cause?.message || 'Failed to create squad.',
      )
    } finally {
      setWorking(false)
    }
  }

  async function searchSquad(event) {
    event.preventDefault()
    if (working || !approved) return

    const inviteCode = cleanCode(form.inviteCode)

    if (!inviteCode) {
      setError('Squad invitation code is required.')
      return
    }

    setWorking(true)
    setError('')

    try {
      const result = await apiFetch(
        '/api/academy/squad/search?inviteCode=' +
          encodeURIComponent(inviteCode),
        { cache: 'no-store' },
      )

      setPreview(result?.squad || {})
      setView('preview')
    } catch (cause) {
      setError(
        cause?.message || 'No squad was found.',
      )
    } finally {
      setWorking(false)
    }
  }

  async function joinSquad() {
    if (
      working ||
      !approved ||
      preview?.canJoin === false
    ) return

    setWorking(true)
    setError('')

    try {
      const result = await apiFetch(
        '/api/academy/squad/join',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            inviteCode: cleanCode(form.inviteCode),
          }),
        },
      )

      await refreshSquad(result)
      setView('')
    } catch (cause) {
      setError(
        cause?.message || 'Failed to join squad.',
      )
    } finally {
      setWorking(false)
    }
  }

  async function openWorkspace(nextTab = 'overview') {
    if (!approved || !joined) return

    setTab(nextTab)
    setError('')
    setView('workspace')

    if (nextTab === 'missions') {
      try {
        const result = await apiFetch(
          '/api/academy/squad/missions?limit=100',
          { cache: 'no-store' },
        )
        setMissions(result)
      } catch (cause) {
        setError(
          cause?.message ||
            'Squad missions could not be loaded.',
        )
      }
    }

    if (nextTab === 'rankings') {
      try {
        const [weekly, allTime] = await Promise.all([
          apiFetch(
            '/api/academy/squad/leaderboard?period=weekly&limit=10',
            { cache: 'no-store' },
          ),
          apiFetch(
            '/api/academy/squad/leaderboard?period=all_time&limit=10',
            { cache: 'no-store' },
          ),
        ])

        const [weeklyContributors, allTimeContributors] =
          await Promise.all([
            apiFetch(
              '/api/academy/squad/contributors?period=weekly&limit=10',
              { cache: 'no-store' },
            ).catch(() => ({ contributors: [] })),
            apiFetch(
              '/api/academy/squad/contributors?period=all_time&limit=10',
              { cache: 'no-store' },
            ).catch(() => ({ contributors: [] })),
          ])

        setRankings({
          weekly,
          allTime,
          weeklyContributors,
          allTimeContributors,
        })
      } catch (cause) {
        setError(
          cause?.message ||
            'Squad rankings could not be loaded.',
        )
      }
    }
  }

  async function reloadSquadMissions() {
    try {
      const payload = await apiFetch(
        '/api/academy/squad/missions?limit=100',
        { cache: 'no-store' },
      )
      setMissions(payload)
      setError('')
      return true
    } catch (cause) {
      setError(
        cause?.message ||
        'Squad missions could not be loaded.',
      )
      return false
    }
  }

  async function saveSquadMission(event) {
    event.preventDefault()

    if (
      missionWorking ||
      missions?.canManage !== true ||
      !missionEditor
    ) return

    const data = new FormData(event.currentTarget)
    const title = clean(data.get('title'))

    if (title.length < 3) {
      setError('Mission title must contain at least 3 characters.')
      return
    }

    const rawDeadline = clean(data.get('deadline'))

    const payload = {
      title,
      description: clean(data.get('description')),
      missionType: missionEditor.missionType,
      target: Number(data.get('target')),
      deadline: rawDeadline
        ? new Date(rawDeadline).toISOString()
        : '',
    }

    setMissionWorking(true)
    setError('')

    try {
      const id = clean(missionEditor.id)

      await apiFetch(
        id
          ? '/api/academy/squad/missions/' + encodeURIComponent(id)
          : '/api/academy/squad/missions',
        {
          method: id ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      )

      setMissionEditor(null)
      if (!id) setMissionFilter('active')
      await reloadSquadMissions()
    } catch (cause) {
      setError(
        cause?.message || 'Squad mission could not be saved.',
      )
    } finally {
      setMissionWorking(false)
    }
  }

  async function cancelSquadMission(mission) {
    if (
      missionWorking ||
      missions?.canManage !== true ||
      !mission?.id
    ) return

    const confirmed = window.confirm(
      'Cancel Squad mission?\\n' +
      '“' + (mission.title || 'This mission') +
      '” will move to the cancelled history.',
    )

    if (!confirmed) return

    setMissionWorking(true)
    setError('')

    try {
      await apiFetch(
        '/api/academy/squad/missions/' +
          encodeURIComponent(mission.id),
        { method: 'DELETE' },
      )

      await reloadSquadMissions()
    } catch (cause) {
      setError(
        cause?.message ||
        'Squad mission could not be cancelled.',
      )
    } finally {
      setMissionWorking(false)
    }
  }

  async function openSquadMissionHistory(mission) {
    if (!mission?.id) return

    setMissionHistory({
      loading: true,
      mission,
      data: null,
    })
    setError('')

    try {
      const payload = await apiFetch(
        '/api/academy/squad/missions/' +
          encodeURIComponent(mission.id) +
          '/contributions?limit=100',
        { cache: 'no-store' },
      )

      setMissionHistory({
        loading: false,
        mission,
        data: payload,
      })
    } catch (cause) {
      setMissionHistory(null)
      setError(
        cause?.message ||
        'Contribution history could not be loaded.',
      )
    }
  }

  function openMissionEditor(mission = {}) {
    const missionType = mission.missionType || 'academy_missions'
    const rule = squadMissionRules[missionType]
    if (missions?.canManage !== true || !canUseMissionType(missionType)) return

    setError('')
    setMissionHistory(null)
    setMissionEditor({
      id: mission.id || '',
      title: mission.title || '',
      missionType,
      target: Math.max(rule.minimumTarget, mission.target || 0),
      hasProgress: Number(mission.progress) > 0,
      deadline: mission.deadline
        ? String(mission.deadline).slice(0, 16)
        : '',
      description: mission.description || '',
    })
  }

  function askManagementAction(action) {
    if (!joined || working) return
    if (action.ownerOnly && !isOwner) return
    setError('')
    setPendingAction(action)
  }

  async function executeManagementAction() {
    const action = pendingAction
    if (!action || working || !joined) return
    if (action.ownerOnly && !isOwner) return

    setWorking(true)
    setError('')

    try {
      const options = {
        method: action.method,
      }

      if (action.body) {
        options.headers = {
          'Content-Type': 'application/json'
        }
        options.body = JSON.stringify(action.body)
      }

      const result = await apiFetch(action.url, options)

      if (action.clearSquad) {
        onSquadChange?.({
          joined: false,
          squad: null,
          membership: null
        })
        setView('')
      } else {
        await refreshSquad(result)
      }

      setPendingAction(null)
    } catch (cause) {
      setPendingAction(null)
      setError(cause?.message || 'Squad action failed.')
    } finally {
      setWorking(false)
    }
  }

  const modal = view
    ? createPortal(
        <ModalElement
          ref={isEntryDialog ? entryDialogRef : undefined}
          onCancel={isEntryDialog ? event => {
            event.preventDefault()
            if (!working) setView('')
          } : undefined}
          id="yh-game-squad-modal"
          className="yh-game-squad-modal"
          data-squad-dialog={view}
          role="dialog"
          aria-modal="true"
          aria-label={memberUiCopy("Squad System")}
        >
          <div
            className={
              'yh-game-squad-modal-card' +
              (view === 'workspace'
                ? ' is-workspace'
                : '')
            }
          >
            <button
              type="button"
              className="yh-game-squad-modal-close"
              aria-label={memberUiCopy("Close")}
              disabled={working}
              onClick={() => setView('')}
            >
              ×
            </button>

            <div
              id="yh-game-squad-modal-content"
              className="yh-game-squad-modal-content"
            >
              {view === 'create' && (
                <>
                  <div className="yh-game-squad-modal-kicker">
                    <YHUStaticCopy value={"Squad Foundation"} />
                  </div>
                  <h2><YHUText value={"Create Your Squad"} /></h2>
                  <p className="yh-game-squad-modal-copy">
                    <YHUStaticCopy value={"Build a small Academy team for future\n                    shared missions, operations, and squad\n                    rankings."} />
                  </p>

                  <form onSubmit={createSquad}>
                    <label>
                      <span><YHUText value={"Squad Name"} /></span>
                      <input
                        name="name"
                        minLength={3}
                        maxLength={60}
                        required
                        placeholder={yhuAccountUiCopy("Example: Orbit Builders")}
                        value={form.name}
                        onChange={(e) =>
                          setField('name', e.target.value)
                        }
                      />
                    </label>

                    <label>
                      <span><YHUStaticCopy value={"Emblem"} /></span>
                      <select
                        name="emblem"
                        value={form.emblem}
                        onChange={(e) =>
                          setField('emblem', e.target.value)
                        }
                      >
                        {[
                          ['⚡', 'Lightning'],
                          ['🚀', 'Rocket'],
                          ['🛡️', 'Shield'],
                          ['🔥', 'Flame'],
                          ['🌐', 'Network'],
                          ['⭐', 'Star'],
                        ].map(([value, label]) => (
                          <option key={value} value={value}>
                            {value} {label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      <span><YHUText value={"Description"} /></span>
                      <textarea
                        name="description"
                        maxLength={240}
                        rows={4}
                        placeholder="What is your squad building together?"
                        value={form.description}
                        onChange={(e) =>
                          setField(
                            'description',
                            e.target.value,
                          )
                        }
                      />
                    </label>

                    {error && (
                      <div
                        className="yh-game-squad-form-error"
                        role="alert"
                      >
                        {error}
                      </div>
                    )}

                    <div className="yh-game-squad-form-actions">
                      <button
                        type="button"
                        className="yh-game-squad-secondary"
                        onClick={() => open('')}
                      ><YHUText value={"Cancel"} /></button>
                      <button
                        type="submit"
                        className="yh-game-squad-primary"
                        disabled={working}
                        aria-busy={working}
                      >
                        {working ? <YHUStaticCopy value={"Creating..."} /> : yhuReviewedCopy("Create Squad")}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {view === 'search' && (
                <>
                  <div className="yh-game-squad-modal-kicker"><YHUText value={"Squad Discovery"} /></div>
                  <h2><YHUText value={"Search for Squad"} /></h2>
                  <p className="yh-game-squad-modal-copy">
                    <YHUStaticCopy value={"Enter the invitation code shared by the\n                    squad owner. You will see the squad\n                    details before joining."} />
                  </p>

                  <form onSubmit={searchSquad}>
                    <label>
                      <span><YHUStaticCopy value={"Squad Invitation Code"} /></span>
                      <input
                        name="inviteCode"
                        maxLength={10}
                        required
                        autoComplete="off"
                        placeholder={yhuAccountUiCopy("Example: A1B2C3D4")}
                        value={form.inviteCode}
                        onChange={(e) =>
                          setField(
                            'inviteCode',
                            e.target.value,
                          )
                        }
                      />
                    </label>

                    {error && (
                      <div
                        className="yh-game-squad-form-error"
                        role="alert"
                      >
                        {error}
                      </div>
                    )}

                    <div className="yh-game-squad-form-actions">
                      <button
                        type="button"
                        className="yh-game-squad-secondary"
                        onClick={() => open('')}
                      ><YHUText value={"Cancel"} /></button>
                      <button
                        type="submit"
                        className="yh-game-squad-primary"
                        disabled={working}
                        aria-busy={working}
                      >
                        {working ? <YHUStaticCopy value={"Searching..."} /> : <YHUStaticCopy value={"Search Squad"} />}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {view === 'preview' && (
                <>
                  <div className="yh-game-squad-search-preview">
                    <div className="yh-game-squad-detail-emblem">
                      {preview?.emblem || '⚡'}
                    </div>
                    <div>
                      <div className="yh-game-squad-modal-kicker">
                        <YHUStaticCopy value={"Squad Found"} />
                      </div>
                      <h2>{preview?.name || <YHUStaticCopy value={"Academy Squad"} />}</h2>
                      <p>
                        {preview?.description || <YHUStaticCopy value={"Academy squad."} />}
                      </p>
                    </div>
                  </div>

                  <div className="yh-game-squad-detail-stats">
                    <div>
                      <small><YHUText value={"Members"} /></small>
                      <strong>
                        {numeric(preview?.memberCount)}/
                        {numeric(preview?.maxMembers) || 8}
                      </strong>
                    </div>
                    <div>
                      <small><YHUStaticCopy value={"Available Slots"} /></small>
                      <strong>
                        {numeric(preview?.availableSlots)}
                      </strong>
                    </div>
                    <div>
                      <small><YHUText value={"Rank"} /></small>
                      <strong>
                        {preview?.rank || <YHUStaticCopy value={"Unranked"} />}
                      </strong>
                    </div>
                  </div>

                  {error && (
                    <div
                      className="yh-game-squad-form-error"
                      role="alert"
                    >
                      {error}
                    </div>
                  )}

                  <div className="yh-game-squad-form-actions">
                    <button
                      type="button"
                      className="yh-game-squad-secondary"
                      onClick={() => open('search')}
                    >
                      <YHUStaticCopy value={"Search Again"} />
                    </button>
                    <button
                      type="button"
                      className="yh-game-squad-primary"
                      disabled={
                        working ||
                        preview?.canJoin === false
                      }
                      aria-busy={working}
                      onClick={joinSquad}
                    >
                      {working ? <YHUStaticCopy value={"Joining..."} /> : yhuReviewedCopy("Join This Squad")}
                    </button>
                  </div>
                </>
              )}

              {view === 'workspace' && (
                <>
                  <div className="yh-game-squad-detail-head">
                    <div className="yh-game-squad-detail-emblem">
                      {squad.emblem || '⚡'}
                    </div>
                    <div>
                      <div className="yh-game-squad-modal-kicker">
                        <YHUStaticCopy value={"Your Squad"} />
                      </div>
                      <h2>{squad.name || <YHUStaticCopy value={"Academy Squad"} />}</h2>
                      <p>
                        {squad.description ||
                          <YHUStaticCopy value={"Squad foundation active."} />}
                      </p>
                    </div>
                  </div>

                  <div className="yh-game-squad-workspace-nav" ref={tabMenuRef}>
                    <button
                      ref={tabMenuToggleRef}
                      type="button"
                      className="yh-game-squad-tabs-toggle"
                      aria-label={yhuAccountUiCopy("Squad workspace menu")}
                      aria-expanded={tabMenuOpen}
                      aria-controls="yh-game-squad-workspace-tabs"
                      onClick={() => setTabMenuOpen(open => !open)}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M4 6h16M4 12h16M4 18h16" />
                      </svg>
                      <span><YHUText value={tab[0].toUpperCase() + tab.slice(1)} /></span>
                    </button>
                    <nav
                      id="yh-game-squad-workspace-tabs"
                      className="yh-game-squad-workspace-tabs"
                      aria-label={yhuAccountUiCopy("Squad workspace")}
                      data-expanded={tabMenuOpen}
                    >
                      {TABS.map((name) => (
                        <button
                          key={name}
                          type="button"
                          aria-current={tab === name ? "page" : undefined}
                          onClick={() => {
                            if (tabMenuOpen) tabMenuToggleRef.current?.focus()
                            setTabMenuOpen(false)
                            void openWorkspace(name)
                          }}
                        >
                          <YHUText value={name[0].toUpperCase() + name.slice(1)} />
                        </button>
                      ))}
                    </nav>
                  </div>

                  {error && (
                    <p
                      className="yh-game-squad-form-error"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}

                  {tab === 'overview' && (
                    <>
                      <div className="yh-game-squad-detail-stats">
                        <div>
                          <small><YHUStaticCopy value={"Your Role"} /></small>
                          <strong>
                            {squadPayload?.membership?.role ||
                              squad.role ||
                              <YHUStaticCopy value={"member"} />}
                          </strong>
                        </div>
                        <div>
                          <small><YHUText value={"Members"} /></small>
                          <strong>
                            {members}/{slots}
                          </strong>
                        </div>
                        <div>
                          <small><YHUStaticCopy value={"Squad Level"} /></small>
                          <strong>
                            {numeric(squad.level) || 1}
                          </strong>
                        </div>
                      </div>

                      <div className="yh-game-squad-xp-panel">
                        <div className="yh-game-squad-xp-panel-head">
                          <span><YHUStaticCopy value={"Total Squad XP"} /></span>
                          <strong>{totalXp.toLocaleString()}</strong>
                        </div>
                        <div className="yh-game-squad-xp-track">
                          <span style={{ width: levelPercent + '%' }} />
                        </div>
                        <div className="yh-game-squad-xp-panel-foot">
                          <span>
                            {levelCurrent.toLocaleString()}
                            {' / '}
                            {levelRequired.toLocaleString()}
                            {<YHUStaticCopy value={" toward Level "} />}
                            {squadLevel + 1}
                          </span>
                          <strong>
                            {numeric(squad.weeklyXp).toLocaleString()}
                            {yhuReviewedCopy(" weekly XP")}
                          </strong>
                        </div>
                      </div>

                      <div className="yh-game-squad-ranking-summary">
                        <div>
                          <small><YHUStaticCopy value={"Weekly Rank"} /></small>
                          <strong>
                            {weeklyPosition?.position
                              ? '#' +
                                weeklyPosition.position
                              : <YHUStaticCopy value={"Unranked"} />}
                          </strong>
                        </div>
                        <div>
                          <small><YHUStaticCopy value={"All-Time Rank"} /></small>
                          <strong>
                            {allTimePosition?.position
                              ? '#' +
                                allTimePosition.position
                              : <YHUStaticCopy value={"Unranked"} />}
                          </strong>
                        </div>
                      </div>

                      <div className="yh-game-squad-invite-panel">
                        <small><YHUText value={"Invitation Code"} /></small>
                        <strong>
                          {squad.inviteCode || <YHUStaticCopy value={"Unavailable"} />}
                        </strong>
                        <button
                          type="button"
                          disabled={!squad.inviteCode}
                          onClick={() =>
                            navigator.clipboard?.writeText(
                              squad.inviteCode,
                            )
                          }
                        ><YHUText value={"Copy Code"} /></button>
                        {isOwner && (
                          <button type="button" disabled={working}
                            onClick={() => askManagementAction({
                              title: 'Regenerate invitation code?',
                              message: 'The old code will stop working.',
                              okText: 'Regenerate',
                              method: 'POST',
                              url: '/api/academy/squad/invite/regenerate',
                              ownerOnly: true
                            })}><YHUText value={"Regenerate"} /></button>
                        )}
                      </div>
                    </>
                  )}

                  {tab === 'missions' && (
                    <>
                      {missionEditor ? (
                        <>
                          <div className="yh-game-squad-modal-kicker"><YHUText value={"Shared Squad Mission"} /></div>
                          <h2>
                            {missionEditor.id
                              ? <YHUStaticCopy value={"Edit Squad Mission"} />
                              : <YHUStaticCopy value={"Create Squad Mission"} />}
                          </h2>
                          <p className="yh-game-squad-modal-copy">
                            <YHUStaticCopy value={"Set a shared target for verified activity. Plazas and Federation missions are optional and award Squad XP only."} />
                          </p>
                          <form onSubmit={saveSquadMission}>
                            <label>
                              <span><YHUText value={"Mission Title"} /></span>
                              <input name="title" required minLength={3}
                                maxLength={100}
                                defaultValue={missionEditor.title}
                                placeholder={yhuAccountUiCopy("Complete 5 Academy Missions")} />
                            </label>
                            <label>
                              <span><YHUStaticCopy value={"Mission Type"} /></span>
                              <select name="missionType"
                                value={missionEditor.missionType}
                                disabled={missionEditor.hasProgress}
                                onChange={(event) => {
                                  const missionType = event.currentTarget.value
                                  setMissionEditor(previous => ({
                                    ...previous, missionType,
                                    target: squadMissionRules[missionType].minimumTarget,
                                  }))
                                }}>
                                {Object.entries(squadMissionRules).filter(([value]) => canUseMissionType(value)).map(([value, { label }]) => (
                                  <option key={value} value={value}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="yh-game-squad-mission-form-grid">
                              <label>
                                <span><YHUText value={"Target"} /></span>
                                <input key={missionEditor.missionType} name="target" type="number"
                                  min={squadMissionRules[missionEditor.missionType].minimumTarget} max="10000" required
                                  defaultValue={missionEditor.target} />
                              </label>
                              <label>
                                <span><YHUText value={"Fixed Reward XP"} /></span>
                                <input type="text" readOnly
                                  value={squadMissionRules[missionEditor.missionType].rewardXp + ' XP'} />
                              </label>
                            </div>
                            <label>
                              <span><YHUStaticCopy value={"Deadline"} /></span>
                              <input name="deadline" type="datetime-local"
                                defaultValue={missionEditor.deadline} />
                            </label>
                            <label>
                              <span><YHUText value={"Description"} /></span>
                              <textarea name="description" maxLength={500}
                                rows={4}
                                defaultValue={missionEditor.description}
                                placeholder="Describe what the Squad needs to complete." />
                            </label>
                            <div className="yh-game-squad-form-actions">
                              <button type="button"
                                className="yh-game-squad-secondary"
                                onClick={() => {
                                  setMissionEditor(null)
                                  setError('')
                                }}><YHUText value={"Back"} /></button>
                              <button type="submit"
                                className="yh-game-squad-primary"
                                disabled={missionWorking}>
                                {missionWorking ? yhuReviewedCopy("Saving...")
                                  : missionEditor.id
                                    ? yhuReviewedCopy("Save Changes") : yhuReviewedCopy("Create Mission")}
                              </button>
                            </div>
                          </form>
                        </>
                      ) : missionHistory ? (
                        <>
                          <div className="yh-game-squad-modal-kicker"><YHUText value={"Mission Contribution History"} /></div>
                          <h2>{missionHistory.mission.title}</h2>
                          <button type="button"
                            className="yh-game-squad-secondary"
                            onClick={() => setMissionHistory(null)}><YHUText value={"← Back to Missions"} /></button>
                          {missionHistory.loading ? (
                            <p><YHUText value={"Loading contribution history..."} /></p>
                          ) : (
                            <>
                              <p>
                                {Array.isArray(
                                  missionHistory.data?.contributions
                                )
                                  ? missionHistory.data.contributions.length
                                  : 0} <YHUStaticCopy value={"verified contributions"} />
                              </p>
                              <div className="yh-game-squad-history-summary">
                                <div>
                                  <small><YHUStaticCopy value={"Mission Progress"} /></small>
                                  <strong>
                                    {numeric(
                                      missionHistory.data?.mission?.progress
                                    )}
                                    {' / '}
                                    {Math.max(1, numeric(
                                      missionHistory.data?.mission?.target
                                    ))}
                                  </strong>
                                </div>
                                <div>
                                  <small><YHUStaticCopy value={"Contributors"} /></small>
                                  <strong>
                                    {numeric(
                                      missionHistory.data?.contributorCount ??
                                      missionHistory.data?.contributors?.length
                                    )}
                                  </strong>
                                  <span><YHUStaticCopy value={"Verified members"} /></span>
                                </div>
                                <div>
                                  <small><YHUStaticCopy value={"Contribution Events"} /></small>
                                  <strong>
                                    {numeric(
                                      missionHistory.data?.contributionCount ??
                                      missionHistory.data?.contributions?.length
                                    )}
                                  </strong>
                                  <span><YHUStaticCopy value={"Duplicate-safe actions"} /></span>
                                </div>
                              </div>

                              <section className="yh-game-squad-history-section">
                                <div className="yh-game-squad-history-section-head">
                                  <div>
                                    <small><YHUText value={"Top Contributors"} /></small>
                                    <h3><YHUText value={"Member Breakdown"} /></h3>
                                  </div>
                                </div>
                                <div className="yh-game-squad-history-contributors">
                                  {(Array.isArray(missionHistory.data?.contributors)
                                    ? missionHistory.data.contributors
                                    : []).map((contributor, index) => (
                                    <div key={contributor.userId || index}
                                      className="yh-game-squad-history-contributor">
                                      <span className="yh-game-squad-history-rank">
                                        {index + 1}
                                      </span>
                                      <div>
                                        <strong>
                                          <MemberProfileLink memberId={contributor.userId} name={contributor.displayName}>
                                            {contributor.displayName || <YHUStaticCopy value={"YH Member"} />}
                                          </MemberProfileLink>
                                        </strong>
                                        <small>
                                          {contributor.role || <YHUStaticCopy value={"member"} />}
                                          {' • '}
                                          {numeric(contributor.events)}
                                          {' '}<YHUStaticCopy value={"events"} />
                                        </small>
                                      </div>
                                      <b>
                                        +{numeric(contributor.amount)
                                          .toLocaleString()}
                                      </b>
                                    </div>
                                  ))}
                                  {!missionHistory.data?.contributors?.length && (
                                    <div className="yh-game-squad-history-empty">
                                      <YHUText value={"No member contributions yet."} />
                                    </div>
                                  )}
                                </div>
                              </section>

                              <div className="yh-game-squad-history-section-head">
                                <div>
                                  <small><YHUText value={"Verified Activity"} /></small>
                                  <h3><YHUStaticCopy value={"Contribution Timeline"} /></h3>
                                </div>
                              </div>
                              {(missionHistory.data?.contributions || [])
                                .map((entry, index) => (
                                  <article key={entry.id || index}
                                    className="yh-game-squad-history-event">
                                    <span className="yh-game-squad-history-event-mark">
                                      +{numeric(entry.amount).toLocaleString()}
                                    </span>
                                    <div>
                                      <strong>
                                        {entry.contributorName || <YHUStaticCopy value={"YH Member"} />}
                                      </strong>
                                      <p>
                                        {entry.label ||
                                          <YHUStaticCopy value={"Squad mission contribution"} />}
                                      </p>
                                      <small>
                                        {formatSquadHistoryTime(
                                          entry.eventAt || entry.createdAt
                                        )}
                                      </small>
                                    </div>
                                  </article>
                                ))}
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="yh-game-squad-modal-kicker">
                            <YHUStaticCopy value={"Shared Operations"} />
                          </div>
                          <h2><YHUText value={"Missions"} /></h2>
                          <div className="yh-game-squad-missions-toolbar">
                            <div className="yh-game-squad-mission-filters">
                              {['all', 'active', 'completed', 'cancelled']
                                .map((status) => (
                                  <button key={status} type="button"
                                    className={
                                      missionFilter === status
                                        ? 'is-active' : ''
                                    }
                                    onClick={() =>
                                      setMissionFilter(status)
                                    }>
                                    {status[0].toUpperCase() +
                                      status.slice(1)}
                                    {' '}
                                    <span>
                                      {(missions?.missions || [])
                                        .filter((m) =>
                                          status === 'all' ||
                                          (m.status || 'active') === status
                                        ).length}
                                    </span>
                                  </button>
                                ))}
                            </div>
                            {missions?.canManage === true && (
                              <button type="button"
                                className="yh-game-squad-primary"
                                onClick={() => openMissionEditor()}>
                                <YHUStaticCopy value={"+ Create Mission"} />
                              </button>
                            )}
                          </div>
                          <div className="yh-game-squad-missions-list">
                            {(missions?.missions || [])
                              .filter((m) =>
                                missionFilter === 'all' ||
                                (m.status || 'active') === missionFilter
                              ).map((mission) => (
                                <article key={mission.id}
                                  className={
                                    'yh-game-squad-mission-card is-' +
                                    (mission.status || 'active')
                                  }>
                                  <div className="yh-game-squad-mission-head">
                                    <div>
                                      <small>
                                        {String(mission.missionType || 'custom')
                                          .replaceAll('_', ' ')}
                                      </small>
                                      <h3>
                                        {mission.title || <YHUStaticCopy value={"Squad Mission"} />}
                                      </h3>
                                    </div>
                                    <span>{mission.status || <YHUStaticCopy value={"active"} />}</span>
                                  </div>
                                  {mission.description && (
                                    <p>{mission.description}</p>
                                  )}
                                  <div className="yh-game-squad-mission-progress-head">
                                    <strong>
                                      {numeric(mission.progress)}
                                      {' / '}
                                      {numeric(mission.target) || 1}
                                    </strong>
                                  </div>
                                  <div className="yh-game-squad-mission-actions">
                                    <button type="button"
                                      className="is-history"
                                      onClick={() =>
                                        void openSquadMissionHistory(mission)
                                      }><YHUText value={"View History"} /></button>
                                    {missions?.canManage === true &&
                                      (mission.status || 'active') ===
                                        'active' && (
                                        <>
                                          {canUseMissionType(mission.missionType) && (
                                            <button type="button"
                                              onClick={() =>
                                                openMissionEditor(mission)
                                              }><YHUText value={"Edit"} /></button>
                                          )}
                                          <button type="button"
                                            className="is-danger"
                                            disabled={missionWorking}
                                            onClick={() =>
                                              void cancelSquadMission(mission)
                                            }><YHUText value={"Cancel Mission"} /></button>
                                        </>
                                      )}
                                  </div>
                                </article>
                              ))}
                          </div>
                          {missions === null && (
                            <p><YHUText value={"Loading Squad missions..."} /></p>
                          )}
                          {missions?.missions?.length === 0 && (
                            <p><YHUStaticCopy value={"No Squad missions yet."} /></p>
                          )}
                        </>
                      )}
                    </>
                  )}

                  {tab === 'rankings' && (
                    <>
                      <div className="yh-game-squad-modal-kicker">
                        <YHUStaticCopy value={"Rankings"} />
                      </div>
                      <div className="yh-game-squad-ranking-grid">
                        <section>
                          <div className="yh-game-squad-member-list-head">
                            <YHUStaticCopy value={"Weekly Top Contributors"} />
                          </div>
                          <div className="yh-game-squad-ranking-list">
                            {(Array.isArray(rankings?.weeklyContributors?.contributors)
                              ? rankings.weeklyContributors.contributors
                              : []).slice(0, 5).map((entry, index) => (
                              <div key={entry.userId || index}
                                className="yh-game-squad-ranking-row">
                                <span>{numeric(entry.position)}</span>
                                <div>
                                  <strong>
                                    <MemberProfileLink memberId={entry.userId} name={entry.displayName || entry.username}>
                                      {entry.displayName || entry.username || <YHUStaticCopy value={"YH Member"} />}
                                    </MemberProfileLink>
                                  </strong>
                                  <small>
                                    {numeric(entry.contributionCount)}
                                    {<YHUStaticCopy value={" contributions"} />}
                                  </small>
                                </div>
                                <b>{numeric(entry.xp).toLocaleString()} XP</b>
                              </div>
                            ))}
                            {rankings && !rankings.weeklyContributors
                              ?.contributors?.length && (
                              <div className="yh-game-squad-empty-members">
                                <YHUStaticCopy value={"No weekly contributors yet."} />
                              </div>
                            )}
                          </div>
                        </section>
                      </div>
                      {[
                        ['Weekly', rankings?.weekly],
                        ['All-Time', rankings?.allTime],
                      ].map(([label, result]) => (
                        <div key={label}>
                          <h3 className="yh-game-squad-section-heading">{label}<YHUText value={" Rank"} /></h3>
                          {Array.isArray(result?.leaderboard)
                            ? result.leaderboard.map(
                                (entry, index) => (
                                  <p key={entry.id || index}>
                                    #{entry.position || index + 1}
                                    {' '}
                                    {entry.name ||
                                      entry.squadName ||
                                      <YHUStaticCopy value={"Squad"} />}
                                    {' · '}
                                    {numeric(entry.xp)} XP
                                  </p>
                                ),
                              )
                            : <p><YHUText value={"Loading Squad rankings..."} /></p>}
                        </div>
                      ))}
                    </>
                  )}

                  {tab === 'members' && (
                    <div className="yh-game-squad-member-list">
                      <div className="yh-game-squad-member-list-head"><YHUText value={"Members"} /></div>
                      {Array.isArray(squad.members) &&
                       squad.members.length ? (
                        squad.members.map((member, index) => {
                          const name = clean(
                            member.displayName || member.username
                          ) || 'YH Member'
                          const owner = member.role === 'owner'
                          const captain = member.role === 'captain'
                          return (
                            <div className="yh-game-squad-member-row"
                              key={member.userId || index}>
                              <MemberProfileLink memberId={member.userId} name={name}
                                className="yh-game-squad-member-photo">
                                <MemberAvatar sources={[member.avatar, member.avatarUrl, member.avatar_url, member.photoURL]} />
                              </MemberProfileLink>
                              <div>
                                <strong><MemberProfileLink memberId={member.userId} name={name}>{name}</MemberProfileLink></strong>
                                <small>{member.role || <YHUStaticCopy value={"member"} />}</small>
                              </div>
                              {isOwner && !owner && member.userId && (
                                <div className="yh-game-squad-member-actions">
                                  <button type="button" disabled={working}
                                    onClick={() => askManagementAction({
                                      title: captain
                                        ? 'Demote squad captain?'
                                        : 'Make squad captain?',
                                      message: 'Member role will be updated.',
                                      okText: captain ? 'Demote' : 'Make Captain',
                                      method: 'PATCH',
                                      url: '/api/academy/squad/members/' +
                                        encodeURIComponent(member.userId),
                                      body: {
                                        action: captain ? 'demote' : 'promote'
                                      },
                                      ownerOnly: true
                                    })}>
                                    {captain ? <YHUStaticCopy value={"Demote"} /> : <YHUStaticCopy value={"Make Captain"} />}
                                  </button>
                                  <button type="button" className="is-danger"
                                    disabled={working}
                                    onClick={() => askManagementAction({
                                      title: 'Remove squad member?',
                                      message:
                                        'This member will lose access to the squad.',
                                      okText: 'Remove Member',
                                      method: 'PATCH',
                                      url: '/api/academy/squad/members/' +
                                        encodeURIComponent(member.userId),
                                      body: { action: 'remove' },
                                      ownerOnly: true,
                                      tone: 'danger'
                                    })}><YHUText value={"Remove"} /></button>
                                </div>
                              )}
                            </div>
                          )
                        })
                      ) : (
                        <div className="yh-game-squad-empty-members"><YHUText value={"Member roster will appear here."} /></div>
                      )}
                    </div>
                  )}

                  {tab === 'activity' && (
                    <div className="yh-game-squad-contributions">
                      <h3 className="yh-game-squad-section-heading"><YHUText value={"Activity"} /></h3>
                      {Array.isArray(squad.recentContributions) && squad.recentContributions.length
                        ? squad.recentContributions.map(
                            (item, index) => (
                              <p key={item.id || index}>
                                {item.contributorName || <YHUStaticCopy value={"YH Member"} />}
                                {' · '}
                                {item.label ||
                                  item.description ||
                                  <YHUStaticCopy value={"Squad contribution"} />}
                                {' · '}
                                {numeric(item.xp)} XP
                              </p>
                            ),
                          )
                        : (
                          <p>
                            <YHUStaticCopy value={"Complete Academy missions and\n                            check-ins to start building Squad XP."} />
                          </p>
                        )}
                    </div>
                  )}
                </>
              )}
              {view === 'workspace' && joined && (
                <div className="yh-game-squad-management-actions">
                  {isOwner ? (
                    <button type="button"
                      className="yh-game-squad-danger"
                      disabled={working}
                      onClick={() => askManagementAction({
                        title: 'Disband this squad?',
                        message:
                          'All members will be removed. This action cannot be reversed.',
                        okText: 'Disband Squad',
                        method: 'DELETE',
                        url: '/api/academy/squad',
                        clearSquad: true,
                        ownerOnly: true,
                        tone: 'danger'
                      })}>
                      <YHUStaticCopy value={"Disband Squad"} />
                    </button>
                  ) : (
                    <button type="button"
                      className="yh-game-squad-danger"
                      disabled={working}
                      onClick={() => askManagementAction({
                        title: 'Leave this squad?',
                        message:
                          'You will need a new invitation code to join again.',
                        okText: 'Leave Squad',
                        method: 'POST',
                        url: '/api/academy/squad/leave',
                        clearSquad: true,
                        tone: 'danger'
                      })}><YHUText value={"Leave Squad"} /></button>
                  )}
                </div>
              )}
            </div>
          </div>
        </ModalElement>,
        document.body,
      )
    : null

  const confirmation = pendingAction
    ? createPortal(
        <div className="yh-confirm-overlay" role="dialog"
          aria-modal="true" aria-labelledby="yh-confirm-title">
          <div className="yh-confirm-card">
            <div className="yh-confirm-header">
              <div id="yh-confirm-title" className="yh-confirm-title">
                {pendingAction.title}
              </div>
              <button type="button" className="yh-confirm-x"
                aria-label={memberUiCopy("Close")} disabled={working}
                onClick={() => setPendingAction(null)}>✕</button>
            </div>
            <div className="yh-confirm-message">
              {pendingAction.message}
            </div>
            <div className="yh-confirm-actions">
              <button type="button"
                className="btn-secondary yh-confirm-cancel"
                disabled={working}
                onClick={() => setPendingAction(null)}><YHUText value={"Cancel"} /></button>
              <button type="button"
                className={'btn-primary yh-confirm-ok' +
                  (pendingAction.tone === 'danger' ? ' is-danger' : '')}
                disabled={working}
                onClick={() => void executeManagementAction()}>
                {working ? <YHUStaticCopy value={"Working..."} /> : pendingAction.okText}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null

  return (
    <>
      <article className="yh-game-side-card yh-game-squad-card">
        <div className="yh-game-side-card-head">
          <div>
            <small><YHUText value={"Squad System"} /></small>
            <h3>
              {joined
                ? squad.name
                : !approved
                  ? <YHUStaticCopy value={"Squad Locked"} />
                  : squadPayload == null
                    ? overviewLoaded ? <YHUStaticCopy value={"Squad unavailable"} /> : <YHUStaticCopy value={"Checking Squad…"} />
                    : <YHUStaticCopy value={"No Squad Yet"} />}
            </h3>
          </div>
          <span className="yh-game-preview-badge">
            {joined
              ? (squadPayload?.membership?.role ||
                  squad.role ||
                  <YHUStaticCopy value={"member"} />)
              : !approved ? yhuReviewedCopy("Locked") : squadPayload ? yhuReviewedCopy("Live") : overviewLoaded ? yhuReviewedCopy("Unavailable") : <YHUStaticCopy value={"Checking"} />}
          </span>
        </div>

        <p>
          {joined
            ? `${members} of ${slots} members • ` +
              `${numeric(squad.totalXp).toLocaleString()} XP`
            : <YHUStaticCopy value={"Create or join a small Academy team for shared missions, verified contributions, and squad rankings."} />}
        </p>

        <div
          className="yh-game-squad-slots"
          aria-label={
            `${members} of ${slots} squad positions filled`
          }
        >
          {Array.from(
            { length: Math.min(slots, 30) },
            (_, index) => (
              <span
                key={index}
                className={
                  joined && index < members
                    ? 'is-filled'
                    : ''
                }
              >
                {joined && index < members ? '●' : '+'}
              </span>
            ),
          )}
        </div>

        {joined && (
          <div className="yh-game-squad-live-meta">
            <div>
              <small><YHUText value={"Level "} />{numeric(squad.level) || 1}
              </small>
              <strong>
                {numeric(squad.weeklyXp).toLocaleString()}
                {' '}<YHUText value={"weekly XP"} /></strong>
            </div>
            <div>
              <small><YHUStaticCopy value={"Invite Code"} /></small>
              <strong>
                {squad.inviteCode || <YHUStaticCopy value={"Unavailable"} />}
              </strong>
            </div>
          </div>
        )}

        {joined ? (
          <button
            type="button"
            className={
              'yh-game-squad-primary ' +
              'yh-game-squad-card-main-action'
            }
            onClick={() => void openWorkspace()}
          >
            <YHUStaticCopy value={"Open Squad"} />
          </button>
        ) : (
          <div className="yh-game-squad-card-actions">
            <button
              type="button"
              className="yh-game-squad-primary"
              disabled={!approved}
              onClick={() => open('create')}
            >
              <YHUText value={"Create Squad"} />
            </button>
            <button
              type="button"
              className="yh-game-squad-secondary"
              disabled={!approved}
              onClick={() => open('search')}
            ><YHUText value={"Search for Squad"} /></button>
          </div>
        )}
      </article>
      {modal}
      {confirmation}
    </>
  )
}
