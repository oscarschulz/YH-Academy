import MemberProfileLink from '../../app/MemberProfileLink.jsx'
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
import { readFederationDealRooms } from './federationWorkspaceReads.js'
import './FederationDealRoomsWorkspace.css'

const SERVER_COMMISSION_RATE = 20

const EMPTY_FORM = {
  roomType: 'partnership',
  currency: 'USD',
  expectedValueAmount: '',
  title: '',
  description: '',
  partnerNeed: '',
  academyMissionNeed: '',
}

function clean(value = '') {
  return String(value ?? '').trim()
}

function safeArray(value) {
  return Array.isArray(value)
    ? value
    : []
}

function roomTypeLabel(value = '') {
  const labels = {
    partnership: 'Partnership',
    collaboration: 'Collaboration',
    joint_venture: 'Joint Venture',
    operator_hiring: 'Operator Hiring',
    investment: 'Investment',
    service_deal: 'Service Deal',
  }

  return (
    labels[
      clean(value).toLowerCase()
    ] ||
    'Partnership'
  )
}

function statusLabel(value = '') {
  const labels = {
    pending_admin_review:
      'Pending Admin Review',

    approved:
      'Approved',

    in_discussion:
      'In Discussion',

    commission_due:
      'Commission Due',

    commission_paid:
      'Commission Paid',

    closed:
      'Closed',

    rejected:
      'Rejected',
  }

  return (
    labels[
      clean(value).toLowerCase()
    ] ||
    'Pending Admin Review'
  )
}

function formatMoney(
  amount = 0,
  currency = 'USD',
) {
  const numeric =
    Number(amount || 0)

  const code =
    clean(currency)
      .toUpperCase() ||
    'USD'

  if (
    !Number.isFinite(numeric) ||
    numeric <= 0
  ) {
    return '—'
  }

  try {
    return new Intl.NumberFormat(
      undefined,
      {
        style: 'currency',
        currency: code,
        maximumFractionDigits: 0,
      },
    ).format(numeric)
  } catch {
    return `${code} ${numeric.toLocaleString()}`
  }
}

function formatDate(value = '') {
  const date =
    new Date(value)

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return clean(value) ||
      'Pending'
  }

  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: 'medium',
      timeStyle: 'short',
    },
  ).format(date)
}

function normalizeRoom(
  raw = {},
  index = 0,
) {
  return {
    ...raw,

    id:
      clean(raw.id) ||
      `deal-room-${index + 1}`,

    title:
      clean(raw.title) ||
      'Federation Deal Room',

    roomType:
      clean(
        raw.roomType ||
          raw.type,
      ) ||
      'partnership',

    description:
      clean(
        raw.description ||
          raw.text,
      ),

    partnerNeed:
      clean(
        raw.partnerNeed,
      ),

    expectedValueAmount:
      Number(
        raw.expectedValueAmount ||
          0,
      ),

    currency:
      clean(raw.currency)
        .toUpperCase() ||
      'USD',

    platformCommissionRate:
      Number(
        raw.platformCommissionRate ||
          SERVER_COMMISSION_RATE,
      ),

    platformCommissionAmount:
      Number(
        raw.platformCommissionAmount ||
          0,
      ),

    adminStatus:
      clean(
        raw.adminStatus,
      ) ||
      'pending_admin_review',

    dealStatus:
      clean(
        raw.dealStatus,
      ) ||
      'proposed',

    commissionStatus:
      clean(
        raw.commissionStatus,
      ) ||
      'pending',

    creatorName:
      clean(
        raw.creatorName,
      ) ||
      'Federation Member',

    academyMissionNeed:
      clean(
        raw.academyMissionNeed,
      ),

    linkedPlazaOpportunityId:
      clean(
        raw.linkedPlazaOpportunityId,
      ),

    adminNotes:
      clean(
        raw.adminNotes,
      ),

    createdAt:
      clean(
        raw.createdAt,
      ),

    updatedAt:
      clean(
        raw.updatedAt ||
          raw.createdAt,
      ),
  }
}

export default function FederationDealRoomsWorkspace({
  refreshVersion = 0,
  onDataChanged,
  onToast,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const [
    rooms,
    setRooms,
  ] = useState([])

  const [
    approved,
    setApproved,
  ] = useState(false)

  const [
    loading,
    setLoading,
  ] = useState(true)

  const [
    refreshing,
    setRefreshing,
  ] = useState(false)

  const [
    submitting,
    setSubmitting,
  ] = useState(false)

  const [
    error,
    setError,
  ] = useState('')

  const [
    form,
    setForm,
  ] = useState(
    EMPTY_FORM,
  )

  const [partial, setPartial] = useState(false)
  const activeRead = useRef(null)

  const loadRooms = useCallback(async (refresh = false) => {
    activeRead.current?.abort()
    const controller = new AbortController()
    activeRead.current = controller
    const isCurrent = () => activeRead.current === controller && !controller.signal.aborted

    setRefreshing(refresh)
    setLoading(wasLoading => !refresh || wasLoading)
    setError('')

    try {
      const result = await readFederationDealRooms(apiFetch, { signal: controller.signal })
      if (!isCurrent()) return
      setApproved(result.approved)
      setRooms(result.rooms.map(normalizeRoom))
      setPartial(result.partial)
    } catch (loadError) {
      if (!isCurrent()) return
      setApproved(false)
      setRooms([])
      setPartial(false)
      setError(loadError?.name === 'TimeoutError'
        ? 'Deal Rooms took too long to load. Please retry.'
        : (loadError?.message || 'Could not load Federation Deal Rooms.'))
    } finally {
      if (isCurrent()) {
        activeRead.current = null
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    startTransition(() => { void loadRooms(refreshVersion > 0) })
    return () => {
      activeRead.current?.abort()
      activeRead.current = null
    }
  }, [loadRooms, refreshVersion])

  const pendingCount =
    useMemo(
      () =>
        rooms.filter(
          (room) =>
            clean(
              room.adminStatus,
            ).toLowerCase() ===
            'pending_admin_review',
        ).length,
      [rooms],
    )

  const totalExpectedValue =
    useMemo(
      () =>
        rooms.reduce(
          (
            total,
            room,
          ) =>
            total +
            Number(
              room.expectedValueAmount ||
                0,
            ),
          0,
        ),
      [rooms],
    )

  const expectedCommission =
    useMemo(() => {
      const amount =
        Math.max(
          0,
          Number(
            form.expectedValueAmount ||
              0,
          ),
        )

      return Math.round(
        (amount *
          SERVER_COMMISSION_RATE) /
          100,
      )
    }, [
      form.expectedValueAmount,
    ])

  const updateField =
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

  const submitRoom =
    async (event) => {
      event.preventDefault()

      if (submitting) {
        return
      }

      const payload = {
        roomType:
          clean(
            form.roomType,
          ) ||
          'partnership',

        currency:
          clean(
            form.currency,
          )
            .toUpperCase()
            .slice(0, 8) ||
          'USD',

        expectedValueAmount:
          Math.max(
            0,
            Number(
              form.expectedValueAmount ||
                0,
            ),
          ),

        title:
          clean(
            form.title,
          ).slice(
            0,
            140,
          ),

        description:
          clean(
            form.description,
          ).slice(
            0,
            1600,
          ),

        partnerNeed:
          clean(
            form.partnerNeed,
          ).slice(
            0,
            900,
          ),

        academyMissionNeed:
          clean(
            form.academyMissionNeed,
          ).slice(
            0,
            900,
          ),
      }

      if (!payload.title) {
        onToast?.(
          'Deal room title is required.',
          'error',
        )

        return
      }

      if (
        !payload.description
      ) {
        onToast?.(
          'Deal room description is required.',
          'error',
        )

        return
      }

      setSubmitting(true)

      try {
        const result =
          await apiFetch(
            '/api/federation/deal-rooms',
            {
              method:
                'POST',

              body:
                JSON.stringify(
                  payload,
                ),
            },
          )

        const room =
          result?.room
            ? normalizeRoom(
                result.room,
              )
            : null

        if (!room) {
          throw new Error(
            'Federation Deal Room response was incomplete.',
          )
        }

        setRooms(
          (current) => [
            room,

            ...current.filter(
              (item) =>
                item.id !==
                room.id,
            ),
          ],
        )

        onDataChanged?.()
        setForm(
          EMPTY_FORM,
        )

        onToast?.(
          'Deal Room submitted. Admin can now review and supervise it.',
          'success',
        )
      } catch (
        submitError
      ) {
        onToast?.(
          submitError?.message ||
            'Failed to submit Deal Room.',
          'error',
        )
      } finally {
        setSubmitting(false)
      }
    }

  if (loading) {
    return (
      <section className="yh-dashboard-react-workspace yh-federation-deal-rooms-react-workspace yhu-fed-workspace-loading">
        <UniverseLoading title="Loading Federation Deal Rooms..." variant="stage" />
      </section>
    )
  }

  if (error && !approved) {
    return (
      <section className="yh-dashboard-react-workspace yh-federation-deal-rooms-react-workspace">
        <div className="yh-federation-deal-state is-error" role="alert">
          <h1><YHUText value={"Federation Deal Rooms unavailable"} /></h1>
          <p>{error}</p>
          <button type="button" className="yh-fed-action yh-fed-action-secondary" onClick={() => void loadRooms()}>
            <YHUText value={"Retry"} />
          </button>
        </div>
      </section>
    )
  }

  if (!approved) {
    return (
      <section className="yh-dashboard-react-workspace yh-federation-deal-rooms-react-workspace">
        <div className="yh-federation-deal-state">
          <span className="yh-federation-deal-kicker">
            Federation Deal Rooms
          </span>

          <h1><YHUText value={"Federation approval required"} /></h1>

          <p>
            Deal Rooms unlock
            after Federation
            access is approved.
          </p>
        </div>
      </section>
    )
  }

  return (
    <section
      className="yh-dashboard-react-workspace yh-federation-deal-rooms-react-workspace"
      data-yh-dashboard-react-surface="federation-deal-rooms"
    >
      <div className="yh-federation-deal-scroll">
        <div className="yh-federation-deal-shell">
          <header className="yh-federation-deal-hero">
            <div>
              <span className="yh-federation-deal-kicker">
                Federation /
                Deal Rooms
              </span>

              <h1>
                Admin-Supervised
                Deal Rooms
              </h1>

              <p>
                Structured
                business rooms
                for partnerships,
                collaborations,
                operator hiring,
                investments, and
                service deals
                inside the
                Federation
                network.
              </p>

              <div className="yh-federation-deal-pills">
                <span><YHUText value={"Partnerships"} /></span>

                <span>
                  Collabs
                </span>

                <span><YHUText value={"Operator Hiring"} /></span>

                <span>
                  Commission Tracked
                </span>
              </div>
            </div>

            <button
              type="button"
              className="yh-fed-action yh-fed-action-secondary"
              disabled={
                refreshing
              }
              onClick={() =>
                void loadRooms(
                  true,
                )
              }
            >
              {refreshing
                ? yhuReviewedCopy("Refreshing...")
                : yhuReviewedCopy("Refresh")}
            </button>
          </header>

          {partial && (
            <div className="yh-federation-deal-state is-error" role="status">
              <YHUText value={"Some Deal Rooms could not be loaded. This list may be incomplete."} />
              {' '}
              <button type="button" className="yh-fed-action yh-fed-action-secondary" disabled={refreshing} onClick={() => void loadRooms(true)}>
                <YHUText value={"Retry"} />
              </button>
            </div>
          )}

          <section className="yh-federation-deal-summary">
            <article>
              <small>
                Your Deal Rooms
              </small>

              <strong>
                {
                  partial ? '—' : rooms.length
                }
              </strong>
            </article>

            <article>
              <small>
                Admin Review
              </small>

              <strong>
                {
                  partial ? '—' : pendingCount
                }
              </strong>
            </article>

            <article>
              <small><YHUText value={"Expected Value"} /></small>

              <strong>
                {partial ? '—' : totalExpectedValue
                  ? totalExpectedValue.toLocaleString()
                  : '0'}
              </strong>
            </article>

            <article>
              <small>
                Platform Rate
              </small>

              <strong>
                20%
              </strong>
            </article>
          </section>

          <form
            className="yh-federation-deal-form"
            onSubmit={
              submitRoom
            }
          >
            <div className="yh-federation-deal-form-head">
              <div>
                <span className="yh-federation-deal-kicker">
                  <YHUText value={"Open a Deal Room"} />
                </span>

                <h2>
                  Submit a
                  supervised
                  business route
                </h2>

                <p>
                  Admin reviews the
                  room and tracks
                  participants,
                  expected value,
                  commission, and
                  next actions.
                </p>
              </div>
            </div>

            <div className="yh-federation-deal-form-grid">
              <label>
                <span>
                  Room Type
                </span>

                <select
                  className="yh-fed-field"
                  value={
                    form.roomType
                  }
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'roomType',
                      event.target
                        .value,
                    )
                  }
                >
                  <option value="partnership">
                    Partnership
                  </option>

                  <option value="collaboration">
                    Collaboration
                  </option>

                  <option value="joint_venture">
                    Joint Venture
                  </option>

                  <option value="operator_hiring">
                    Operator Hiring
                  </option>

                  <option value="investment">
                    Investment
                    Discussion
                  </option>

                  <option value="service_deal">
                    Service Deal
                  </option>
                </select>
              </label>

              <label>
                <span><YHUText value={"Currency"} /></span>

                <input
                  className="yh-fed-field"
                  maxLength={8}
                  value={
                    form.currency
                  }
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'currency',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label>
                <span>
                  Expected Deal
                  Value
                </span>

                <input
                  className="yh-fed-field"
                  type="number"
                  min="0"
                  step="1"
                  value={
                    form.expectedValueAmount
                  }
                  placeholder="0"
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'expectedValueAmount',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label>
                <span><YHUText value={"Platform Commission"} /></span>

                <input
                  className="yh-fed-field"
                  value="20% — server controlled"
                  readOnly
                />
              </label>

              <label className="is-wide">
                <span>
                  Deal Room Title
                </span>

                <input
                  className="yh-fed-field"
                  required
                  maxLength={140}
                  value={
                    form.title
                  }
                  placeholder="Dubai real estate partner needed"
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'title',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span>
                  Deal Description
                </span>

                <textarea
                  className="yh-fed-field"
                  required
                  rows="4"
                  maxLength={1600}
                  value={
                    form.description
                  }
                  placeholder="Explain the business opportunity, people involved, and what admin should know."
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'description',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span>
                  What kind of
                  partner or
                  collaborator do
                  you need?
                </span>

                <textarea
                  className="yh-fed-field"
                  rows="3"
                  maxLength={900}
                  value={
                    form.partnerNeed
                  }
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'partnerNeed',
                      event.target
                        .value,
                    )
                  }
                />
              </label>

              <label className="is-wide">
                <span>
                  Can Academy
                  operators help
                  with this?
                </span>

                <textarea
                  className="yh-fed-field"
                  rows="3"
                  maxLength={900}
                  value={
                    form.academyMissionNeed
                  }
                  placeholder="Research, lead sourcing, outreach list, contact discovery, due diligence..."
                  onChange={(
                    event,
                  ) =>
                    updateField(
                      'academyMissionNeed',
                      event.target
                        .value,
                    )
                  }
                />
              </label>
            </div>

            <div className="yh-federation-deal-preview">
              <div>
                <small><YHUText value={"Expected Value"} /></small>

                <strong>
                  {formatMoney(
                    form.expectedValueAmount,
                    form.currency,
                  )}
                </strong>
              </div>

              <div>
                <small>
                  Server Commission
                </small>

                <strong>
                  {formatMoney(
                    expectedCommission,
                    form.currency,
                  )}
                </strong>
              </div>
            </div>

            <div className="yh-federation-deal-form-actions">
              <small>
                The 20% platform
                commission is
                calculated and
                enforced by the
                backend. The client
                cannot change it.
              </small>

              <button
                type="submit"
                className="yh-fed-action yh-fed-action-primary"
                disabled={
                  submitting
                }
              >
                {submitting
                  ? yhuReviewedCopy("Submitting...")
                  : 'Open Deal Room'}
              </button>
            </div>
          </form>

          {error && (
            <div className="yh-federation-deal-state is-error">
              {error}
            </div>
          )}

          {!error && !partial &&
            !rooms.length && (
              <div className="yh-federation-deal-state">
                <strong>
                  <YHUText value={"No Federation Deal Rooms yet."} />
                </strong>

                <span>
                  Submit a
                  partnership,
                  collaboration,
                  hiring,
                  investment, or
                  service deal
                  above.
                </span>
              </div>
            )}

          <div className="yh-federation-deal-list">
            {rooms.map(
              (room) => (
                <article
                  className="yh-federation-deal-card"
                  key={
                    room.id
                  }
                >
                  <div className="yh-federation-deal-card-head">
                    <div>
                      <span className="yh-federation-deal-kicker">
                        {roomTypeLabel(
                          room.roomType,
                        )}
                      </span>

                      <h3>
                        {
                          room.title
                        }
                      </h3>
                      {room.creatorName && room.creatorUid && (
                        <small><YHUText value={"Hosted by"} />{' '}
                          <MemberProfileLink memberId={room.creatorUid} name={room.creatorName}>{room.creatorName}</MemberProfileLink>
                        </small>
                      )}
                    </div>

                    <b>
                      {statusLabel(
                        room.adminStatus,
                      )}
                    </b>
                  </div>

                  <p>
                    {room.description ||
                      'No deal room description stored.'}
                  </p>

                  <div className="yh-federation-deal-metrics">
                    <div>
                      <strong>
                        {formatMoney(
                          room.expectedValueAmount,
                          room.currency,
                        )}
                      </strong>

                      <small><YHUText value={"Expected value"} /></small>
                    </div>

                    <div>
                      <strong>
                        {room.platformCommissionRate ||
                          SERVER_COMMISSION_RATE}
                        %
                      </strong>

                      <small><YHUText value={"Platform commission"} /></small>
                    </div>

                    <div>
                      <strong>
                        {formatMoney(
                          room.platformCommissionAmount,
                          room.currency,
                        )}
                      </strong>

                      <small>
                        Commission
                        estimate
                      </small>
                    </div>

                    <div>
                      <strong>
                        {formatDate(
                          room.createdAt,
                        )}
                      </strong>

                      <small><YHUText value={"Submitted"} /></small>
                    </div>
                  </div>

                  {room.partnerNeed && (
                    <div className="yh-federation-deal-note">
                      <strong>
                        Partner need
                      </strong>

                      <span>
                        {
                          room.partnerNeed
                        }
                      </span>
                    </div>
                  )}

                  {room.academyMissionNeed && (
                    <div className="yh-federation-deal-note">
                      <strong>
                        Academy support
                      </strong>

                      <span>
                        {
                          room.academyMissionNeed
                        }
                      </span>
                    </div>
                  )}

                  {room.adminNotes && (
                    <div className="yh-federation-deal-note is-admin">
                      <strong>
                        Admin notes
                      </strong>

                      <span>
                        {
                          room.adminNotes
                        }
                      </span>
                    </div>
                  )}

                  <div className="yh-federation-deal-status-row">
                    <span>
                      Deal:{' '}
                      {room.dealStatus}
                    </span>

                    <span>
                      Commission:{' '}
                      {room.commissionStatus}
                    </span>

                    <span>
                      Creator:{' '}
                      {room.creatorName}
                    </span>
                  </div>
                </article>
              ),
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
