import { useNavigate } from 'react-router-dom'
import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import { memberProfilePath } from '../../app/memberNavigation.js'
import { getCurrentUserId } from '../messages/messagesUtils.js'
import MemberAvatar from '../../app/MemberAvatar.jsx'
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText } from "../../app/YHUText.jsx"
import UniverseLoading from '../../app/UniverseLoading'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
} from 'react'
import { apiFetch } from '../../services/api/apiClient'
import { readPlazaListing, invalidatePlazaListing } from './plazaListingReads.js'
import {
  readPlazaUiState,
  updatePlazaUiState,
} from './plazaUiState'
import './PlazaDirectoryWorkspace.css'

const INITIAL_FORM = {
  division: 'academy',
  trust: 'verified',
  region: '',
  availability: '',
  workMode: '',
  marketplaceMode: 'no',
  role: '',
  tags: '',
  lookingFor: '',
  canOffer: '',
  focus: '',
}

function clean(value = '') {
  return String(value ?? '').trim()
}

function safeArray(value) {
  if (Array.isArray(value)) {
    return value
  }

  if (!clean(value)) {
    return []
  }

  return clean(value)
    .split(',')
    .map((entry) =>
      clean(entry),
    )
    .filter(Boolean)
}

function titleCase(value = '') {
  return clean(value)
    .replace(/[-_]+/g, ' ')
    .replace(
      /\b\w/g,
      (char) =>
        char.toUpperCase(),
    )
}

function stored(key = '') {
  try {
    return (
      sessionStorage.getItem(
        key,
      ) ||
      localStorage.getItem(
        key,
      ) ||
      ''
    )
  } catch {
    return ''
  }
}

function currentUserId() {
  return clean(
    stored('yh_user_id') ||
      stored('yh_uid') ||
      stored('user_id') ||
      stored('uid'),
  )
}

function createClientRequestId() {
  if (
    typeof crypto !==
      'undefined' &&
    typeof crypto.randomUUID ===
      'function'
  ) {
    return crypto.randomUUID()
  }

  return `plaza-request-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 12)}`
}

function normalizeDirectoryItem(
  item = {},
  index = 0,
) {
  const userId =
    clean(
      item.userId ||
        item.authorId ||
        item.id,
    )

  return {
    ...item,

    id:
      clean(item.id) ||
      userId ||
      `plaza-member-${index}`,

    userId,

    authorId:
      clean(
        item.authorId ||
          userId,
      ),

    avatar:
      clean(
        item.avatar ||
          item.profilePhoto ||
          item.photoURL ||
          item.authorAvatar,
      ),

    name:
      clean(
        item.name ||
          item.authorName ||
          item.displayName ||
          item.fullName,
      ) ||
      'Plaza Member',

    region:
      clean(item.region) ||
      'Global',

    division:
      clean(item.division) ||
      'academy',

    source:
      clean(
        item.source ||
          item.division,
      ) ||
      'academy',

    trust:
      clean(item.trust) ||
      'verified',

    role:
      clean(item.role) ||
      'Member',

    focus:
      clean(item.focus),

    tags:
      safeArray(
        item.tags,
      ),

    lookingFor:
      safeArray(
        item.lookingFor ||
          item.looking_for,
      ),

    canOffer:
      safeArray(
        item.canOffer ||
          item.can_offer,
      ),

    availability:
      clean(item.availability),

    workMode:
      clean(
        item.workMode ||
          item.work_mode,
      ),

    marketplaceMode:
      clean(
        item.marketplaceMode ||
          item.marketplace_mode,
      ) ||
      'no',

    status:
      clean(item.status) ||
      'active',

    reviewStatus:
      clean(
        item.reviewStatus ||
          item.status,
      ) ||
      'active',

    createdAt:
      clean(item.createdAt),

    updatedAt:
      clean(
        item.updatedAt ||
          item.createdAt,
      ),
  }
}

function directoryActionLabel(
  item = {},
) {
  if (
    item.division ===
    'federation'
  ) {
    return 'Request Screened Intro'
  }

  if (
    item.division ===
    'both'
  ) {
    return 'Open Bridge Request'
  }

  return 'Request Connection'
}

export function PlazaDirectoryRequestDialog({ member, message, busy, onChange, onClose, onSubmit }) {
  const dialogRef = useRef(null)
  const requestField = useRef(null)
  const yhuReviewedCopy = useYhuReviewedCopy()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const opener = document.activeElement
    dialog.showModal()
    requestField.current?.focus({ preventScroll: true })
    return () => {
      if (dialog.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog ref={dialogRef} className="yh-plaza-directory-request-dialog"
      aria-labelledby="yh-plaza-request-title" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <form className="yh-plaza-directory-request-modal" onSubmit={onSubmit} aria-busy={busy}>
        <header className="yh-plaza-directory-request-header">
          <span className="yh-plaza-react-kicker"><YHUText value="Plaza Request" /></span>
          <h2 id="yh-plaza-request-title">{directoryActionLabel(member)}</h2>
        </header>
        <div className="yh-plaza-directory-request-summary">
          <small><YHUText value="Target" /></small>
          <strong>{member.name}</strong>
          <span>{[member.role, member.region].filter(Boolean).join(' · ')}</span>
        </div>
        <label>
          <span><YHUText value="Request" /></span>
          <textarea ref={requestField} className="yh-plaza-directory-request-field" required maxLength={1800}
            rows={5} value={message} onChange={event => onChange(event.target.value)} />
        </label>
        <footer className="yh-plaza-directory-request-actions">
          <button type="button" className="yh-plaza-directory-request-button" disabled={busy} onClick={onClose}>
            <YHUText value="Cancel" />
          </button>
          <button type="submit" className="yh-plaza-directory-request-button yh-plaza-directory-request-submit" disabled={busy}>
            {busy ? yhuReviewedCopy('Submitting...') : directoryActionLabel(member)}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export default function PlazaDirectoryWorkspace({
  onToast,
}) {
  const navigate = useNavigate()
  const messagePending = useRef(false)
  const requestPending = useRef(false)
  const yhuReviewedCopy = useYhuReviewedCopy()

  const requestIdRef =
    useRef('')

  const [
    items,
    setItems,
  ] = useState([])

  const [
    loading,
    setLoading,
  ] = useState(true)

  const [
    refreshing,
    setRefreshing,
  ] = useState(false)

  const [
    saving,
    setSaving,
  ] = useState(false)

  const [
    loadingMore,
    setLoadingMore,
  ] = useState(false)

  const [
    nextCursor,
    setNextCursor,
  ] = useState('')

  const [
    hasMore,
    setHasMore,
  ] = useState(false)

  const [
    error,
    setError,
  ] = useState('')

  const [
    form,
    setForm,
  ] = useState(
    INITIAL_FORM,
  )

  const [
    regionFilter,
    setRegionFilter,
  ] = useState(
    () =>
      clean(
        readPlazaUiState()
          .directoryRegion,
      ) || 'all',
  )

  const [
    divisionFilter,
    setDivisionFilter,
  ] = useState(
    () =>
      clean(
        readPlazaUiState()
          .directoryDivision,
      ) || 'all',
  )

  const [
    trustFilter,
    setTrustFilter,
  ] = useState(
    () =>
      clean(
        readPlazaUiState()
          .directoryTrust,
      ) || 'all',
  )

  const [
    messageBusy,
    setMessageBusy,
  ] = useState('')

  const [
    requestMember,
    setRequestMember,
  ] = useState(null)

  const [requestMessage, setRequestMessage] = useState('')

  const [
    requestBusy,
    setRequestBusy,
  ] = useState(false)

  const loadDirectory =
    useCallback(
      async ({
        refresh = false,
        append = false,
        cursor = '',
      } = {}) => {
        if (append) {
          setLoadingMore(
            true,
          )
        } else if (refresh) {
          setRefreshing(
            true,
          )
        } else {
          setLoading(true)
        }

        if (!append) {
          setError('')
        }

        try {
          const params =
            new URLSearchParams({
              limit: '80',
            })

          if (clean(cursor)) {
            params.set(
              'cursor',
              clean(cursor),
            )
          }

          const result =
            await readPlazaListing(
              `/api/plaza/directory?${params.toString()}`,
              { fresh: refresh || append },
            )

          const incoming =
            safeArray(
              result?.directory,
            ).map(
              normalizeDirectoryItem,
            )

          setItems(
            (current) => {
              if (!append) {
                return incoming
              }

              const map =
                new Map()

              ;[
                ...current,
                ...incoming,
              ].forEach(
                (item) => {
                  map.set(
                    item.id,
                    item,
                  )
                },
              )

              return Array.from(
                map.values(),
              )
            },
          )

          const cursorValue =
            clean(
              result?.nextCursor ||
                result?.next_cursor,
            )

          setNextCursor(
            cursorValue,
          )

          setHasMore(
            Boolean(
              cursorValue,
            ) &&
              result?.hasMore !==
                false,
          )

          const me =
            currentUserId()

          if (me) {
            const mine =
              incoming.find(
                (item) =>
                  [
                    item.id,
                    item.userId,
                    item.authorId,
                  ].some(
                    (value) =>
                      clean(
                        value,
                      ) === me,
                  ),
              )

            if (
              mine &&
              !append
            ) {
              setForm({
                division:
                  mine.division ||
                  'academy',

                trust:
                  mine.trust ||
                  'verified',

                region:
                  mine.region ===
                  'Global'
                    ? ''
                    : mine.region,

                availability:
                  mine.availability ||
                  '',

                workMode:
                  mine.workMode ||
                  '',

                marketplaceMode:
                  mine.marketplaceMode ||
                  'no',

                role:
                  mine.role ===
                  'Member'
                    ? ''
                    : mine.role,

                tags:
                  mine.tags.join(
                    ', ',
                  ),

                lookingFor:
                  mine.lookingFor.join(
                    ', ',
                  ),

                canOffer:
                  mine.canOffer.join(
                    ', ',
                  ),

                focus:
                  mine.focus ||
                  '',
              })
            }
          }
        } catch (
          loadError
        ) {
          const message =
            loadError?.message ||
            'Could not load Plaza directory. Please refresh.'

          setError(message)

          onToast?.(
            message,
            'error',
          )
        } finally {
          setLoading(false)
          setRefreshing(false)
          setLoadingMore(false)
        }
      },
      [onToast],
    )

  useEffect(() => {
    startTransition(() => { void loadDirectory() })
  }, [loadDirectory])

  const regions =
    useMemo(
      () =>
        Array.from(
          new Set(
            items
              .map(
                (item) =>
                  clean(
                    item.region,
                  ),
              )
              .filter(Boolean),
          ),
        ).sort(),
      [items],
    )

  const visibleItems =
    useMemo(
      () =>
        items.filter(
          (item) => {
            const regionMatch =
              regionFilter ===
                'all' ||
              item.region ===
                regionFilter

            const divisionMatch =
              divisionFilter ===
                'all' ||
              item.division ===
                divisionFilter

            const trustMatch =
              trustFilter ===
                'all' ||
              item.trust ===
                trustFilter

            return (
              regionMatch &&
              divisionMatch &&
              trustMatch
            )
          },
        ),
      [
        items,
        regionFilter,
        divisionFilter,
        trustFilter,
      ],
    )

  const updateForm =
    (
      field,
      value,
    ) => {
      setForm(
        (current) => ({
          ...current,
          [field]: value,
        }),
      )
    }

  const saveProfile =
    async (event) => {
      event.preventDefault()

      if (saving) return

      const payload = {
        division:
          clean(
            form.division,
          ) ||
          'academy',

        trust:
          clean(
            form.trust,
          ) ||
          'verified',

        region:
          clean(
            form.region,
          ) ||
          'Global',

        availability:
          clean(
            form.availability,
          ),

        workMode:
          clean(
            form.workMode,
          ),

        marketplaceMode:
          clean(
            form.marketplaceMode,
          ) ||
          'no',

        role:
          clean(
            form.role,
          ),

        tags:
          clean(
            form.tags,
          ),

        lookingFor:
          clean(
            form.lookingFor,
          ),

        canOffer:
          clean(
            form.canOffer,
          ),

        focus:
          clean(
            form.focus,
          ),
      }

      if (!payload.role) {
        onToast?.(
          'Add your directory role first.',
          'error',
        )
        return
      }

      if (!payload.focus) {
        onToast?.(
          'Add your directory focus first.',
          'error',
        )
        return
      }

      const me =
        currentUserId()

      const currentProfile =
        items.find(
          (item) =>
            [
              item.id,
              item.userId,
              item.authorId,
            ].some(
              (value) =>
                clean(value) ===
                me,
            ),
        ) || null

      setSaving(true)

      try {
        const result =
          await apiFetch(
            '/api/plaza/directory/profile',
            {
              method:
                'POST',

              body:
                JSON.stringify({
                  ...payload,

                  expectedUpdatedAt:
                    currentProfile
                      ?.updatedAt ||
                    '',
                }),
            },
          )

        const saved =
          result?.profile
            ? normalizeDirectoryItem(
                result.profile,
              )
            : null

        if (!saved) {
          throw new Error(
            'Directory profile response was incomplete.',
          )
        }

        invalidatePlazaListing('directory')
        setItems(
          (current) => [
            saved,
            ...current.filter(
              (item) =>
                item.id !==
                saved.id,
            ),
          ],
        )

        onToast?.(
          'Directory profile saved.',
          'success',
        )
      } catch (
        saveError
      ) {
        onToast?.(
          saveError?.message ||
            'Could not save directory profile.',
          'error',
        )
      } finally {
        setSaving(false)
      }
    }

  const messageMember = async (item) => {
    if (messagePending.current) return
    messagePending.current = true
    setMessageBusy(item.id)
    try {
      const result = await apiFetch(`/api/plaza/directory/${encodeURIComponent(item.id)}/conversation`, {
        method: 'POST',
        body: '{}',
      })
      const conversationId = clean(result?.conversation?.id)
      if (result?.success !== true || !conversationId || result.conversation.conversationType !== 'directory_dm') {
        throw new Error('Plaza did not confirm the selected conversation.')
      }
      navigate('/plaza/conversations?conversationId=' + encodeURIComponent(conversationId))
    } catch (error) {
      onToast?.(error?.message || 'Could not open Plaza message.', 'error')
    } finally {
      messagePending.current = false
      setMessageBusy('')
    }
  }

  const openRequest = (item) => {
    requestIdRef.current = createClientRequestId()
    setRequestMember(item)
    setRequestMessage('')
  }

  const submitRequest = async (event) => {
    event.preventDefault()
    if (!requestMember || requestPending.current) return
    const message = clean(requestMessage)
    if (!message) {
      onToast?.('Add a request message first.', 'error')
      return
    }

    requestPending.current = true
    setRequestBusy(true)
    try {
      const result = await apiFetch(`/api/plaza/directory/${encodeURIComponent(requestMember.id)}/request`, {
        method: 'POST',
        body: JSON.stringify({ message, clientRequestId: requestIdRef.current }),
      })
      const requestId = clean(result?.request?.id)
      if (result?.success !== true || !requestId || clean(result.request.targetId) !== requestMember.id) {
        throw new Error('Plaza did not confirm this request. You can retry without sending it twice.')
      }
      requestIdRef.current = ''
      setRequestMember(null)
      onToast?.('Plaza request submitted.', 'success')
      navigate('/plaza/requests?requestId=' + encodeURIComponent(requestId))
    } catch (error) {
      onToast?.(error?.message || 'Could not submit Plaza request.', 'error')
    } finally {
      requestPending.current = false
      setRequestBusy(false)
    }
  }

  const viewerMemberId = getCurrentUserId() || currentUserId()

  return (
    <section
      className="yh-dashboard-react-workspace yh-plaza-directory-react-workspace"
      data-yh-dashboard-react-surface="plazas-directory"
    >
      <div className="yh-plaza-directory-react-scroll">
        <div className="yh-plaza-directory-react-shell">
          <header className="yh-plaza-react-hero">
            <div>
              <span className="yh-plaza-react-kicker">
                Plazas / Directory
              </span>

              <h1><YHUText value={"Plaza Directory"} /></h1>

              <p>
                Find trusted
                builders,
                operators,
                connectors and
                cross-division
                members.
              </p>
            </div>

            <button
              type="button"
              className="yh-plaza-button--secondary"
              disabled={
                refreshing
              }
              onClick={() =>
                void loadDirectory({
                  refresh:
                    true,
                })
              }
            >
              {refreshing
                ? yhuReviewedCopy("Refreshing...")
                : yhuReviewedCopy("Refresh")}
            </button>
          </header>

          <form
            className="yh-plaza-directory-composer"
            onSubmit={
              saveProfile
            }
          >
            <div className="yh-plaza-directory-form-grid">
              <label>
                <span><YHUText value={"Division"} /></span>

                <select
                  className="yh-plaza-field-control"
                  value={
                    form.division
                  }
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'division',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="academy">
                    Academy
                  </option>

                  <option value="plaza">
                    Plaza
                  </option>

                  <option value="federation">
                    Federation
                  </option>

                  <option value="both">
                    Cross-Division
                  </option>
                </select>
              </label>

              <label>
                <span>
                  Trust Layer
                </span>

                <select
                  className="yh-plaza-field-control"
                  value={
                    form.trust
                  }
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'trust',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="verified">
                    Verified
                  </option>

                  <option value="connector">
                    Trusted Connector
                  </option>

                  <option value="leader">
                    Local Leader
                  </option>
                </select>
              </label>

              <label>
                <span><YHUText value={"Region"} /></span>

                <input
                  className="yh-plaza-field-control"
                  value={
                    form.region
                  }
                  placeholder="Global, Lagos, London, Dubai..."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'region',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label>
                <span><YHUText value={"Availability"} /></span>

                <select
                  className="yh-plaza-field-control"
                  value={
                    form.availability
                  }
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'availability',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="">
                    Select
                  </option>

                  <option value="open-now">
                    Open now
                  </option>

                  <option value="part-time">
                    Part-time
                  </option>

                  <option value="full-time">
                    Full-time
                  </option>

                  <option value="selective">
                    Selective
                  </option>
                </select>
              </label>

              <label>
                <span>
                  Work Mode
                </span>

                <select
                  className="yh-plaza-field-control"
                  value={
                    form.workMode
                  }
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'workMode',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="">
                    Select
                  </option>

                  <option value="remote">
                    Remote
                  </option>

                  <option value="local">
                    Local
                  </option>

                  <option value="hybrid">
                    Hybrid
                  </option>

                  <option value="global">
                    Global
                  </option>
                </select>
              </label>

              <label>
                <span><YHUText value={"Marketplace Mode"} /></span>

                <select
                  className="yh-plaza-field-control"
                  value={
                    form.marketplaceMode
                  }
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'marketplaceMode',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="no">
                    No
                  </option>

                  <option value="yes">
                    Yes
                  </option>
                </select>
              </label>

              <label className="is-wide">
                <span><YHUText value={"Role"} /></span>

                <input
                  className="yh-plaza-field-control"
                  required
                  maxLength={120}
                  value={
                    form.role
                  }
                  placeholder="Builder, operator, designer, connector..."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'role',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span>
                  Tags
                </span>

                <input
                  className="yh-plaza-field-control"
                  maxLength={180}
                  value={
                    form.tags
                  }
                  placeholder="Sales, AI, Design, Legal, Fitness..."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'tags',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span><YHUText value={"Looking For"} /></span>

                <input
                  className="yh-plaza-field-control"
                  maxLength={240}
                  value={
                    form.lookingFor
                  }
                  placeholder="Clients, job, investor, partner..."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'lookingFor',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span><YHUText value={"Can Offer"} /></span>

                <input
                  className="yh-plaza-field-control"
                  maxLength={240}
                  value={
                    form.canOffer
                  }
                  placeholder="Design, AI automation, outreach..."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'canOffer',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span><YHUText value={"Focus"} /></span>

                <textarea
                  className="yh-plaza-field-control"
                  required
                  rows="4"
                  maxLength={500}
                  value={
                    form.focus
                  }
                  placeholder="Explain what you do, what you are building, or what people can connect with you for."
                  onChange={(
                    event,
                  ) =>
                    updateForm(
                      'focus',
                      event.target
                        .value,
                    )
                  }
                />
              </label>
            </div>

            <div className="yh-plaza-directory-form-actions">
              <small>
                Federation-linked
                people remain
                screened inside
                Plaza.
              </small>

              <button
                type="submit"
                className="yh-plaza-button--primary"
                disabled={
                  saving
                }
              >
                {saving
                  ? yhuReviewedCopy("Saving...")
                  : 'Save Directory Profile'}
              </button>
            </div>
          </form>

          <div className="yh-plaza-directory-filters">
            <label>
              <span><YHUText value={"Region"} /></span>

              <select
                className="yh-plaza-field-control"
                value={
                  regionFilter
                }
                onChange={(
                  event,
                ) => {
                  const value =
                    event.target
                      .value

                  setRegionFilter(
                    value,
                  )

                  updatePlazaUiState({
                    directoryRegion:
                      value,
                  })
                }}
              >
                <option value="all">
                  All Regions
                </option>

                {regions.map(
                  (region) => (
                    <option
                      key={
                        region
                      }
                      value={
                        region
                      }
                    >
                      {region}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label>
              <span><YHUText value={"Division"} /></span>

              <select
                className="yh-plaza-field-control"
                value={
                  divisionFilter
                }
                onChange={(
                  event,
                ) => {
                  const value =
                    event.target
                      .value

                  setDivisionFilter(
                    value,
                  )

                  updatePlazaUiState({
                    directoryDivision:
                      value,
                  })
                }}
              >
                <option value="all">
                  All Divisions
                </option>

                <option value="academy">
                  Academy
                </option>

                <option value="plaza">
                  Plaza
                </option>

                <option value="federation">
                  Federation
                </option>

                <option value="both">
                  Cross-Division
                </option>
              </select>
            </label>

            <label>
              <span>
                Trust
              </span>

              <select
                className="yh-plaza-field-control"
                value={
                  trustFilter
                }
                onChange={(
                  event,
                ) => {
                  const value =
                    event.target
                      .value

                  setTrustFilter(
                    value,
                  )

                  updatePlazaUiState({
                    directoryTrust:
                      value,
                  })
                }}
              >
                <option value="all">
                  All Trust Layers
                </option>

                <option value="verified">
                  Verified
                </option>

                <option value="connector">
                  Trusted Connector
                </option>

                <option value="leader">
                  Local Leader
                </option>
              </select>
            </label>
          </div>

          {loading && (
            <UniverseLoading title="Loading Plaza Directory…" variant="panel" />
          )}

          {error &&
            !loading && (
              <div className="yh-plaza-react-state is-error">
                {error}
              </div>
            )}

          {!loading &&
            !error &&
            !visibleItems.length && (
              <div className="yh-plaza-react-state">
                No Plaza directory
                members match these
                filters.
              </div>
            )}

          <div className="yh-plaza-directory-grid-react">
            {visibleItems.map(
              (item) => {
                const memberId = clean(item.profileMemberId)
                const canVisit = memberId !== viewerMemberId && Boolean(memberProfilePath(memberId))
                return (
                <article
                  className="yh-plaza-directory-card-react"
                  key={
                    item.id
                  }
                >
                  <div className="yh-plaza-directory-card-head-react">
                    <div>
                      <span>
                        {titleCase(
                          item.division,
                        )}
                      </span>

                      <span>
                        {titleCase(
                          item.trust,
                        )}
                      </span>
                    </div>
                  </div>

                  <MemberProfileLink memberId={canVisit ? memberId : ''} name={item.name} fallbackTag="div" className="yh-plaza-directory-member-head">
                    <div className="yh-plaza-feed-react-avatar">
                      <MemberAvatar src={item.avatar} />
                    </div>

                    <div>
                      <strong>
                        {
                          item.name
                        }
                      </strong>

                      <span>
                        {
                          item.role
                        }{' '}
                        •{' '}
                        {
                          item.region
                        }
                      </span>
                    </div>
                  </MemberProfileLink>

                  <p>
                    {item.focus ||
                      <YHUText value={"No directory focus added yet."} />}
                  </p>

                  {(item.availability ||
                    item.workMode ||
                    item.marketplaceMode ===
                      'yes') && (
                    <div className="yh-plaza-directory-chips">
                      {item.availability && (
                        <span>
                          {titleCase(
                            item.availability,
                          )}
                        </span>
                      )}

                      {item.workMode && (
                        <span>
                          {titleCase(
                            item.workMode,
                          )}
                        </span>
                      )}

                      {item.marketplaceMode ===
                        'yes' && (
                        <span><YHUText value={"Marketplace"} /></span>
                      )}
                    </div>
                  )}

                  {item.tags.length >
                    0 && (
                    <div className="yh-plaza-directory-tags">
                      {item.tags.map(
                        (tag) => (
                          <span
                            key={
                              tag
                            }
                          >
                            {tag}
                          </span>
                        ),
                      )}
                    </div>
                  )}

                  {item.lookingFor
                    .length >
                    0 && (
                    <div className="yh-plaza-directory-signal">
                      <small><YHUText value={"Looking For"} /></small>

                      <div>
                        {item.lookingFor.map(
                          (
                            entry,
                          ) => (
                            <span
                              key={
                                entry
                              }
                            >
                              {
                                entry
                              }
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  {item.canOffer
                    .length >
                    0 && (
                    <div className="yh-plaza-directory-signal">
                      <small><YHUText value={"Can Offer"} /></small>

                      <div>
                        {item.canOffer.map(
                          (
                            entry,
                          ) => (
                            <span
                              key={
                                entry
                              }
                            >
                              {
                                entry
                              }
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  <div className="yh-plaza-directory-actions">
                    {canVisit ? (
                      <MemberProfileLink memberId={memberId} className="yh-plaza-button--secondary">
                        <YHUText value="View Profile" />
                      </MemberProfileLink>
                    ) : (
                      <button type="button" className="yh-plaza-button--secondary" disabled>
                        <YHUText value="View Profile" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="yh-plaza-button--secondary"
                      disabled={!canVisit || ['federation', 'both'].includes(item.division) || Boolean(messageBusy)}
                      onClick={() =>
                        void messageMember(
                          item,
                        )
                      }
                    >
                      {messageBusy ===
                      item.id
                        ? 'Opening...'
                        : 'Message in Plaza'}
                    </button>

                    <button
                      type="button"
                      className="yh-plaza-button--primary"
                      disabled={!canVisit}
                      onClick={() =>
                        openRequest(
                          item,
                        )
                      }
                    >
                      {directoryActionLabel(
                        item,
                      )}
                    </button>
                  </div>
                </article>
                )
              },
            )}
          </div>

          {hasMore &&
            nextCursor && (
              <div className="yh-plaza-feed-react-load-more">
                <button
                  type="button"
                  className="yh-plaza-button--secondary"
                  disabled={
                    loadingMore
                  }
                  onClick={() =>
                    void loadDirectory({
                      append:
                        true,

                      cursor:
                        nextCursor,
                    })
                  }
                >
                  {loadingMore
                    ? yhuReviewedCopy("Loading...")
                    : 'Load More'}
                </button>
              </div>
            )}
        </div>
      </div>

      {requestMember && (
        <PlazaDirectoryRequestDialog member={requestMember} message={requestMessage} busy={requestBusy}
          onChange={setRequestMessage} onSubmit={submitRequest} onClose={() => {
            setRequestMember(null)
            requestIdRef.current = ''
          }} />
      )}
    </section>
  )
}
