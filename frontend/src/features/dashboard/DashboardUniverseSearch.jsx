import MemberAvatar from '../../app/MemberAvatar.jsx'
import { useUiCopy as useYhuAccountLabels } from "../../app/YHUText.jsx"
import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { useUiCopy } from "../../app/YHUText.jsx"
import {
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { verifyDivisionAccess } from './dashboardAccess'

const MIN_SEARCH_HINT = 'Type at least 2 characters to search YH members.'

function clean(value = '') {
  return String(value || '').trim()
}

function normalizeText(value = '') {
  return clean(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function getMemberId(member = {}) {
  return clean(
    member.userId ||
      member.firebaseUid ||
      member.uid ||
      member.id ||
      '',
  )
}

function normalizeMember(
  member = {},
  academyMeta = {},
) {
  const id =
    getMemberId(member) ||
    getMemberId(academyMeta)

  const division =
    clean(
      member.division ||
        academyMeta.division ||
        'academy',
    ).toLowerCase()

  const displayName =
    clean(
      member.name ||
        member.display_name ||
        member.displayName ||
        member.fullName ||
        member.full_name ||
        academyMeta.display_name ||
        academyMeta.displayName ||
        academyMeta.fullName ||
        academyMeta.full_name ||
        member.username ||
        academyMeta.username ||
        'YH Member',
    ) || 'YH Member'

  const username =
    clean(
      member.username ||
        academyMeta.username ||
        '',
    ).replace(/^@+/, '')

  const avatar =
    clean(
      member.avatar ||
        member.avatar_url ||
        member.avatarUrl ||
        member.photo_url ||
        member.photoURL ||
        member.profile_photo ||
        member.profilePhoto ||
        academyMeta.avatar ||
        academyMeta.avatar_url ||
        academyMeta.avatarUrl ||
        academyMeta.photo_url ||
        academyMeta.photoURL ||
        academyMeta.profile_photo ||
        academyMeta.profilePhoto ||
        '',
    )

  const roleLabel =
    clean(
      member.role ||
        member.role_label ||
        member.roleLabel ||
        academyMeta.role_label ||
        academyMeta.roleLabel ||
        academyMeta.role ||
        'YH Universe Member',
    ) || 'YH Universe Member'

  const divisionLabel =
    clean(
      member.divisionLabel ||
        member.division_label ||
        academyMeta.divisionLabel ||
        academyMeta.division_label ||
        division ||
        'YH Universe',
    )

  const tags =
    Array.isArray(
      member.search_tags,
    )
      ? member.search_tags
      : Array.isArray(
            member.searchTags,
          )
        ? member.searchTags
        : Array.isArray(
              academyMeta.search_tags,
            )
          ? academyMeta.search_tags
          : Array.isArray(
                academyMeta.searchTags,
              )
            ? academyMeta.searchTags
            : []

  return {
    ...academyMeta,
    ...member,

    id,
    userId: id,
    firebaseUid: id,

    displayName,
    username,
    avatar,
    division,
    divisionLabel,
    roleLabel,

    followersCount:
      Number(
        academyMeta.followers_count ??
          academyMeta.followersCount ??
          member.followers_count ??
          member.followersCount ??
          0,
      ) || 0,

    followedByMe:
      academyMeta.followed_by_me ===
        true ||
      academyMeta.followedByMe ===
        true ||
      member.followed_by_me ===
        true ||
      member.followedByMe ===
        true,

    tags: tags
      .map((tag) =>
        clean(tag).replace(
          /^#/,
          '',
        ),
      )
      .filter(Boolean)
      .slice(0, 3),
  }
}

function matchesIdentity(
  member,
  query,
) {
  const needle =
    normalizeText(query)

  if (!needle) return true

  return [
    member.displayName,
    member.username,
  ]
    .map(normalizeText)
    .filter(Boolean)
    .some((value) =>
      value.includes(needle),
    )
}

function rankMember(
  member,
  query,
) {
  const needle =
    normalizeText(query)

  const name =
    normalizeText(
      member.displayName,
    )

  const username =
    normalizeText(
      member.username,
    )

  if (
    name === needle ||
    username === needle
  ) {
    return 0
  }

  if (
    name.startsWith(needle) ||
    username.startsWith(
      needle,
    )
  ) {
    return 1
  }

  return 2
}

const SEARCH_UNAVAILABLE = 'Member search is temporarily unavailable. Please try again.'
const SEARCH_PARTIAL = 'Some member results may be missing. Please try again.'
const PLAZA_ACCESS_TTL = 15_000

async function requestSearch(query, checkPlazaAccess, clearPlazaAccess, signal) {
  const cleanQuery =
    clean(query)

  if (
    cleanQuery.length < 2
  ) {
    return { members: [], partial: false }
  }

  const params =
    new URLSearchParams({
      q: cleanQuery,
      division: 'all',
      limit: '24',
    })

  const isEmail =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      cleanQuery,
    )

  const [
    universeResult,
    academyResult,
  ] =
    await Promise.allSettled([
      (async () => {
        if (!await checkPlazaAccess()) return null
        signal.throwIfAborted()
        try {
          return await apiFetch('/api/plaza/business-members?' + params, { method: 'GET', signal })
        } catch (error) {
          if (error?.status === 403 && error.data?.plazaAccessRequired === true) {
            clearPlazaAccess()
            return null
          }
          throw error
        }
      })(),

      isEmail
        ? Promise.resolve(null)
        : apiFetch(
            '/api/academy/community/members?limit=24&query=' +
              encodeURIComponent(
                cleanQuery,
              ),
            {
              method: 'GET', signal,
            },
          ),
    ])

  const universeMembers =
    universeResult.status ===
      'fulfilled' &&
    Array.isArray(
      universeResult.value
        ?.members,
    )
      ? universeResult.value
          .members
      : []

  const academyMembers =
    academyResult.status ===
      'fulfilled' &&
    Array.isArray(
      academyResult.value
        ?.members,
    )
      ? academyResult.value
          .members
      : []

  const sources = [universeResult, academyResult]
  const failed = sources.some(result => result.status === 'rejected')
  const succeeded = sources.some(result => result.status === 'fulfilled' && Array.isArray(result.value?.members))
  if (!succeeded && failed) throw new Error(SEARCH_UNAVAILABLE)

  const academyById =
    new Map()

  academyMembers.forEach(
    (member) => {
      const id =
        getMemberId(member)

      if (id) {
        academyById.set(
          id,
          member,
        )
      }
    },
  )

  const seen =
    new Set()

  const merged = []

  universeMembers.forEach(
    (member) => {
      const id =
        getMemberId(member)

      if (
        !id ||
        seen.has(id)
      ) {
        return
      }

      const normalized =
        normalizeMember(
          member,
          academyById.get(
            id,
          ) || {},
        )

      if (
        !matchesIdentity(
          normalized,
          cleanQuery,
        )
      ) {
        return
      }

      seen.add(id)
      merged.push(
        normalized,
      )
    },
  )

  academyMembers.forEach(
    (member) => {
      const id =
        getMemberId(member)

      if (
        !id ||
        seen.has(id)
      ) {
        return
      }

      const normalized =
        normalizeMember(
          {},
          member,
        )

      if (
        !matchesIdentity(
          normalized,
          cleanQuery,
        )
      ) {
        return
      }

      seen.add(id)
      merged.push(
        normalized,
      )
    },
  )

  const members = merged
    .sort((a, b) => {
      const rankDiff =
        rankMember(
          a,
          cleanQuery,
        ) -
        rankMember(
          b,
          cleanQuery,
        )

      if (rankDiff) {
        return rankDiff
      }

      return a.displayName.localeCompare(
        b.displayName,
      )
    })
    .slice(0, 24)
  return { members, partial: failed }
}

function getCurrentUserId() {
  const keys = [
    'yh_user_id',
    'yh_user_uid',
    'userId',
  ]

  for (const key of keys) {
    try {
      const value =
        clean(
          sessionStorage.getItem(
            key,
          ),
        )

      if (value) {
        return value
      }
    } catch { /* Noncritical browser storage or optional operation. */ }

    try {
      const value =
        clean(
          localStorage.getItem(
            key,
          ),
        )

      if (value) {
        return value
      }
    } catch { /* Noncritical browser storage or optional operation. */ }
  }

  return ''
}

export default function DashboardUniverseSearch({
  onProfileOpen,
  mobile = false,
}) {
  const yhuAccountUiCopy = useYhuAccountLabels()

  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const [query, setQuery] =
    useState('')

  const [results, setResults] =
    useState([])

  const [loading, setLoading] =
    useState(false)

  const [message, setMessage] =
    useState('')

  const [open, setOpen] =
    useState(false)

  const [activeMemberId, setActiveMemberId] = useState('')
  const resultsId = useId()
  const activeIndex = results.findIndex(member => member.id === activeMemberId)
  const hasOpenResults = open && results.length > 0
  const activeCellId = hasOpenResults && activeIndex >= 0 ? resultsId + '-' + activeIndex : undefined

  const hostRef =
    useRef(null)

  const inputRef =
    useRef(null)

  const debounceRef =
    useRef(null)

  const requestRef =
    useRef(0)

  const searchAbortRef = useRef(null)
  const plazaAccessRef = useRef(null)

  const checkPlazaAccess = async () => {
    const token = getStoredAuthToken()
    const cached = plazaAccessRef.current
    if (cached?.token === token && cached.expires > Date.now()) return cached.allowed
    const state = await verifyDivisionAccess('plazas')
    if (getStoredAuthToken() !== token) throw new Error(SEARCH_UNAVAILABLE)
    const allowed = state?.snapshot?.canEnterPlaza === true
    plazaAccessRef.current = { token, allowed, expires: Date.now() + PLAZA_ACCESS_TTL }
    return allowed
  }

  const currentUserId =
    getCurrentUserId()

  useEffect(() => {
    const handleOutside = (
      event,
    ) => {
      if (
        hostRef.current &&
        !hostRef.current.contains(
          event.target,
        )
      ) {
        setOpen(false)
        setActiveMemberId('')
      }
    }

    document.addEventListener(
      'pointerdown',
      handleOutside,
    )

    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutside,
      )

      window.clearTimeout(
        debounceRef.current,
      )
      searchAbortRef.current?.abort()
      ++requestRef.current
    }
  }, [])

  useEffect(() => {
    if (activeCellId) {
      document.getElementById(activeCellId)?.closest('[role="row"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [activeCellId])

  const runSearch = async (
    value,
    immediate = false,
  ) => {
    const cleanQuery =
      clean(value)

    setActiveMemberId('')
    window.clearTimeout(
      debounceRef.current,
    )

    searchAbortRef.current?.abort()
    const requestToken =
      ++requestRef.current

    if (!cleanQuery) {
      setResults([])
      setMessage('')
      setLoading(false)
      setOpen(false)
      return
    }

    setOpen(true)

    if (
      cleanQuery.length < 2
    ) {
      setResults([])
      setMessage(
        MIN_SEARCH_HINT,
      )
      setLoading(false)
      return
    }

    setResults([])
    setMessage(
      'Searching members...',
    )
    setLoading(true)

    debounceRef.current =
      window.setTimeout(
        async () => {
          const controller = new AbortController()
          searchAbortRef.current = controller
          try {
            const { members, partial } = await requestSearch(
              cleanQuery, checkPlazaAccess, () => { plazaAccessRef.current = null },
              controller.signal,
            )

            if (
              requestToken !==
              requestRef.current
            ) {
              return
            }

            if (
              clean(
                inputRef.current
                  ?.value,
              ) !== cleanQuery
            ) {
              return
            }

            setResults(
              members,
            )

            setMessage(
              partial ? (members.length ? SEARCH_PARTIAL : SEARCH_UNAVAILABLE) : members.length
                ? ''
                : `No YH members found for "${cleanQuery}".`,
            )
          } catch (
            error
          ) {
            if (
              requestToken !==
              requestRef.current
            ) {
              return
            }

            setResults([])

            setMessage(
              error?.message || SEARCH_UNAVAILABLE,
            )
          } finally {
            if (
              requestToken ===
              requestRef.current
            ) {
              setLoading(
                false,
              )
            }
          }
        },
        immediate ? 0 : 120,
      )
  }

  const updateFollow =
    async (member) => {
      if (
        !member?.id ||
        member.id ===
          currentUserId
      ) {
        return
      }

      const previous =
        member.followedByMe ===
        true

      setResults(
        (current) =>
          current.map(
            (item) =>
              item.id ===
              member.id
                ? {
                    ...item,
                    followBusy:
                      true,
                  }
                : item,
          ),
      )

      try {
        const result =
          await apiFetch(
            `/api/academy/community/members/${encodeURIComponent(
              member.id,
            )}/follow`,
            {
              method: 'POST',

              body:
                JSON.stringify({
                  following:
                    !previous,
                }),
            },
          )

        const following =
          typeof result
            ?.following ===
          'boolean'
            ? result.following
            : !previous

        setResults(
          (current) =>
            current.map(
              (item) =>
                item.id ===
                member.id
                  ? {
                      ...item,

                      followBusy:
                        false,

                      followedByMe:
                        following,

                      followersCount:
                        Number(
                          result
                            ?.followersCount ??
                            result
                              ?.followers_count ??
                            item.followersCount,
                        ) || 0,
                    }
                  : item,
            ),
        )
      } catch {
        setResults(
          (current) =>
            current.map(
              (item) =>
                item.id ===
                member.id
                  ? {
                      ...item,
                      followBusy:
                        false,
                    }
                  : item,
            ),
        )
      }
    }

  const openProfile = (
    member,
  ) => {
    if (!member?.id) {
      return
    }

    setOpen(false)
    setActiveMemberId('')

    onProfileOpen?.(
      member.id,
    )
  }

  function onSearchKeyDown(event) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return

    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setActiveMemberId('')
      return
    }

    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return

    if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setOpen(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = activeIndex < 0
        ? (step === 1 ? 0 : results.length - 1)
        : (activeIndex + step + results.length) % results.length
      setActiveMemberId(results[next].id)
    } else if (event.key === 'Enter' && hasOpenResults && activeIndex >= 0) {
      event.preventDefault()
      openProfile(results[activeIndex])
    }
  }

  return (
    <form
      ref={hostRef}
      className={mobile
        ? 'yh-dashboard-profile-search yh-mobile-dashboard-search-form'
        : 'yh-dashboard-profile-search yh-dashboard-top-search'}
      id={mobile ? 'yh-dashboard-mobile-search-form' : 'yh-dashboard-top-search-form'}
      autoComplete="off"
      role="search"
      onSubmit={(
        event,
      ) => {
        event.preventDefault()

        void runSearch(
          query,
          true,
        )
      }}
    >
      <input
        type="search"
        ref={inputRef}
        enterKeyHint="search"
        id={mobile ? 'yh-dashboard-mobile-search-input' : 'yh-dashboard-top-search-input'}
        className={mobile
          ? 'yh-mobile-dashboard-search-input'
          : 'input-field yh-dashboard-profile-search-input yh-dashboard-top-search-input yh-dashboard-top-search-textarea'}
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="grid"
        aria-expanded={hasOpenResults}
        aria-controls={hasOpenResults ? resultsId : undefined}
        aria-activedescendant={activeCellId}
        onKeyDown={onSearchKeyDown}
        placeholder={memberUiCopy("Search across YH Universe...")}
        aria-label={memberUiCopy("Search YH Universe members")}
        value={query}
        onFocus={() => {
          if (clean(query).length >= 2) {
            setOpen(true)
            if (!mobile && !results.length && !loading) void runSearch(query, true)
          }
        }}
        onChange={event => {
          setQuery(event.target.value)
          void runSearch(event.target.value)
        }}
      />

      <button
        type="submit"
        className={mobile
          ? 'yh-mobile-dashboard-search-btn'
          : 'btn-secondary yh-dashboard-profile-search-btn yh-dashboard-top-search-btn'}
        id={mobile ? 'yh-dashboard-mobile-search-btn' : 'yh-dashboard-top-search-btn'}
        disabled={loading}
        aria-busy={loading}
      >
        {yhuReviewedCopy("Search")}
      </button>

      {open && (
        <div
          className="yh-dashboard-search-dropdown is-open"
          data-yhu-member-search-loading={loading || undefined}
          data-yhu-member-search-hint={message === MIN_SEARCH_HINT || undefined}
          data-yh-search-input-id={mobile ? 'yh-dashboard-mobile-search-input' : 'yh-dashboard-top-search-input'}
          aria-hidden="false"
        >
          {message && (
            <div className="yh-dashboard-search-dropdown-state" role={loading || message === MIN_SEARCH_HINT ? "status" : undefined}>
              {message === SEARCH_UNAVAILABLE || message === SEARCH_PARTIAL ? memberUiCopy(message) : message}
            </div>
          )}

          {results.length >
            0 && (
            <div className="yh-dashboard-search-results-list" id={resultsId}
              role="grid" aria-label={yhuAccountUiCopy("YH member search results")}>
              {results.map(
                (member, index) => {
                  const isActive = index === activeIndex
                  const isSelf =
                    member.id ===
                    currentUserId

                  return (
                    <article
                      key={
                        member.id
                      }
                      className="yh-dashboard-search-result-card"
                      role="row"
                      aria-selected={isActive}
                      data-yh-search-profile-id={
                        member.id
                      }
                    >
                      <div role="gridcell" id={resultsId + '-' + index} className="yh-dashboard-search-result-primary-cell">
                      <button
                        type="button"
                        className="yh-dashboard-search-result-main"
                        onClick={() =>
                          openProfile(
                            member,
                          )
                        }
                      >
                        <span className="yh-dashboard-search-result-avatar">
                          <MemberAvatar src={member.avatar} />
                        </span>

                        <span className="yh-dashboard-search-result-copy">
                          <strong>
                            {
                              member.displayName
                            }
                          </strong>

                          <span>
                            {member.username
                              ? `@${member.username} • `
                              : ''}

                            {
                              member.divisionLabel
                            }

                            {member.roleLabel
                              ? ` • ${member.roleLabel}`
                              : ''}

                            {member.followersCount
                              ? ` • ${member.followersCount} followers`
                              : ''}
                          </span>

                          {member.tags.length >
                            0 && (
                            <small>
                              {member.tags
                                .map(
                                  (
                                    tag,
                                  ) =>
                                    `#${tag}`,
                                )
                                .join(
                                  ' • ',
                                )}
                            </small>
                          )}
                        </span>
                      </button>
                      </div>

                      <div className="yh-dashboard-search-result-actions" role="gridcell">
                        <button
                          type="button"
                          className="yh-dashboard-search-small-btn"
                          onClick={() =>
                            openProfile(
                              member,
                            )
                          }
                        >
                         <YHUStaticCopy value={"View"} />
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            className={`yh-dashboard-search-small-btn ${
                              member.followedByMe
                                ? 'is-following'
                                : ''
                            }`}
                            disabled={
                              member.followBusy
                            }
                            onClick={() =>
                              updateFollow(
                                member,
                              )
                            }
                          >
                            {member.followBusy
                              ? '...'
                              : member.followedByMe
                                ? yhuReviewedCopy("Following")
                                : <YHUStaticCopy value={"Follow"} />}
                          </button>
                        )}
                      </div>
                    </article>
                  )
                },
              )}
            </div>
          )}
        </div>
      )}
    </form>
  )
}
