import { useLocation, useNavigate } from 'react-router-dom'
import MemberAvatar from '../../app/MemberAvatar.jsx'
import { getCurrentUserId } from '../messages/messagesUtils.js'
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
import { io } from 'socket.io-client'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import './plazaNotifications'
import './PlazaConversationsWorkspace.css'

const LOCAL_CONVERSATIONS_KEY =
  'yhPlazaConversationsCleanV1'

const SEEN_KEY =
  'yhPlazaConversationSeenAtV1'

const SEEN_BOOTSTRAPPED_KEY =
  'yhPlazaConversationSeenBootstrappedV1'

function clean(value = '') {
  return String(value ?? '').trim()
}

function safeArray(value) {
  return Array.isArray(value)
    ? value
    : []
}

const storedToken = getStoredAuthToken

function queueRole(
  value = '',
) {
  const raw =
    clean(value).toLowerCase()

  if (
    raw === 'project-owner' ||
    raw === 'project owner'
  ) {
    return 'project-owner'
  }

  if (
    raw === 'project-manager' ||
    raw === 'project manager'
  ) {
    return 'project-manager'
  }

  if (raw === 'hr') {
    return 'hr'
  }

  if (
    raw === 'plaza-ops' ||
    raw === 'plaza ops'
  ) {
    return 'plaza-ops'
  }

  if (
    raw === 'system-admin' ||
    raw === 'system admin' ||
    raw === 'yh system admin'
  ) {
    return 'system-admin'
  }

  return 'personal'
}

function queueLabel(
  value = '',
) {
  const role =
    queueRole(value)

  if (
    role ===
    'project-owner'
  ) {
    return 'Project Owner'
  }

  if (
    role ===
    'project-manager'
  ) {
    return 'Project Manager'
  }

  if (role === 'hr') {
    return 'HR'
  }

  if (
    role === 'plaza-ops'
  ) {
    return 'Plaza Ops'
  }

  if (
    role ===
    'system-admin'
  ) {
    return 'YH System Admin'
  }

  return 'Personal'
}

function normalizeMessage(
  item = {},
  index = 0,
) {
  return {
    ...item,

    id:
      clean(item.id) ||
      `message-${index + 1}`,

    sender:
      (clean(item.type) === 'system' ? 'System' :
        clean(item.authorName || item.senderName || item.sender) || 'YH Member'),

    type:
      clean(item.type) ||
      'message',

    text:
      clean(item.text),

    createdAt:
      clean(item.createdAt) ||
      new Date().toISOString(),
  }
}

function normalizeConversation(
  item = {},
  index = 0,
) {
  return {
    ...item,

    id:
      clean(item.id) ||
      `conversation-${index + 1}`,

    title:
      clean(item.title) ||
      'Plaza conversation',

    queueRole:
      queueRole(
        item.queueRole,
      ),

    linkedRequestId:
      clean(
        item.linkedRequestId,
      ),

    linkedInboxId:
      clean(
        item.linkedInboxId,
      ),

    targetLabel:
      clean(item.targetLabel) ||
      'Plaza',

    contextTitle:
      clean(
        item.contextTitle,
      ),

    contextRoute:
      clean(
        item.contextRoute,
      ) ||
      'Plaza conversation',

    scope:
      clean(item.scope),

    sourceDivision:
      clean(
        item.sourceDivision,
      ),

    targetDivision:
      clean(
        item.targetDivision,
      ),

    businessPurpose:
      clean(
        item.businessPurpose,
      ),

    moderation:
      item.moderation &&
      typeof item.moderation ===
        'object'
        ? item.moderation
        : {},

    blockedBy:
      item.blockedBy &&
      typeof item.blockedBy ===
        'object'
        ? item.blockedBy
        : {},

    participants:
      safeArray(
        item.participants,
      ).map(String),

    status:
      clean(item.status) ||
      'active',

    messages:
      safeArray(
        item.messages,
      ).map(
        normalizeMessage,
      ),

    createdAt:
      clean(item.createdAt) ||
      new Date().toISOString(),

    updatedAt:
      clean(
        item.updatedAt ||
          item.createdAt,
      ) ||
      new Date().toISOString(),
  }
}

function readLocalConversations() {
  try {
    const parsed =
      JSON.parse(
        localStorage.getItem(
          LOCAL_CONVERSATIONS_KEY,
        ) ||
          '[]',
      )

    return safeArray(
      parsed,
    ).map(
      normalizeConversation,
    )
  } catch {
    return []
  }
}

function readSeenMap() {
  try {
    const value =
      JSON.parse(
        localStorage.getItem(
          SEEN_KEY,
        ) ||
          '{}',
      )

    return value &&
      typeof value ===
        'object' &&
      !Array.isArray(value)
      ? value
      : {}
  } catch {
    return {}
  }
}

function writeSeenMap(map) {
  try {
    localStorage.setItem(
      SEEN_KEY,
      JSON.stringify(map),
    )
  } catch { /* Preserve existing non-throwing fallback behavior. */ }
}

function bootstrapSeenBaseline(
  conversations = [],
) {
  try {
    if (
      localStorage.getItem(
        SEEN_BOOTSTRAPPED_KEY,
      ) === '1'
    ) {
      return
    }

    if (
      !conversations.length
    ) {
      return
    }

    const seen =
      readSeenMap()

    const now =
      new Date()
        .toISOString()

    conversations.forEach(
      (conversation) => {
        const id =
          clean(
            conversation?.id,
          )

        if (!id) {
          return
        }

        seen[id] =
          now
      },
    )

    writeSeenMap(
      seen,
    )

    localStorage.setItem(
      SEEN_BOOTSTRAPPED_KEY,
      '1',
    )
  } catch { /* Preserve existing non-throwing fallback behavior. */ }
}

function latestTimestamp(
  conversation,
) {
  const messages =
    safeArray(
      conversation.messages,
    )

  const last =
    messages[
      messages.length - 1
    ]

  return (
    clean(
      last?.createdAt,
    ) ||
    clean(
      conversation.updatedAt,
    ) ||
    clean(
      conversation.createdAt,
    )
  )
}

function timestamp(
  value = '',
) {
  const result =
    new Date(value).getTime()

  return Number.isFinite(
    result,
  )
    ? result
    : 0
}

function isUnread(
  conversation,
) {
  if (conversation.conversationType === 'directory_dm' && !conversation.messages.length) return false
  const seen =
    readSeenMap()
  return (
    timestamp(
      latestTimestamp(
        conversation,
      ),
    ) >
    timestamp(
      seen[
        conversation.id
      ] ||
        '',
    )
  )
}

function markSeen(
  conversation,
) {
  const seen =
    readSeenMap()

  seen[
    conversation.id
  ] =
    latestTimestamp(
      conversation,
    ) ||
    new Date().toISOString()

  writeSeenMap(seen)
}

function formatDate(
  value = '',
) {
  const date =
    new Date(value)

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return value
  }

  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: 'medium',
      timeStyle: 'short',
    },
  ).format(date)
}

function isLocked(
  conversation = {},
) {
  const status =
    clean(
      conversation.status,
    ).toLowerCase()

  const moderation =
    conversation.moderation ||
    {}

  const blockedBy =
    conversation.blockedBy ||
    {}

  return (
    [
      'closed',
      'archived',
      'blocked',
    ].includes(status) ||
    moderation.closed ===
      true ||
    moderation.blocked ===
      true ||
    Object.values(
      blockedBy,
    ).some(Boolean)
  )
}

function mergeConversations(
  server,
  local,
) {
  const map =
    new Map()

  ;[
    ...local,
    ...server,
  ].forEach(
    (conversation) => {
      const normalized =
        normalizeConversation(
          conversation,
        )

      map.set(
        normalized.id,
        normalized,
      )
    },
  )

  return Array.from(
    map.values(),
  ).sort(
    (a, b) =>
      timestamp(
        latestTimestamp(b),
      ) -
      timestamp(
        latestTimestamp(a),
      ),
  )
}

export default function PlazaConversationsWorkspace({
  onToast,
  onWorkspaceOpen,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()
  const location = useLocation()
  const navigate = useNavigate()
  const requestedId = clean(new URLSearchParams(location.search).get('conversationId'))
  const [serverViewerId, setServerViewerId] = useState('')
  const viewerId = serverViewerId || getCurrentUserId()
  const peerDetails = conversation => {
    const requesterId = clean(conversation.requesterId || conversation.authorId)
    const targetId = clean(conversation.targetUserId || conversation.businessMemberId)
    const participantIds = [...new Set([...safeArray(conversation.participantIds), ...conversation.participants]
      .map(clean).filter(Boolean))]
    const peerId = viewerId && conversation.conversationType === 'directory_dm'
      ? (viewerId === requesterId ? targetId : viewerId === targetId ? requesterId : '')
      : (participantIds.length === 2 && participantIds.includes(viewerId)
        ? participantIds.find(id => id !== viewerId) : '')
    const peerMessage = peerId && [...conversation.messages].reverse().find(message =>
      message.type !== 'system' && clean(message.authorId || message.senderId) === peerId)
    const storedName = peerId && (peerId === requesterId ? conversation.authorName
      : peerId === targetId ? conversation.directoryPeerName : '')
    return {
      name: clean(storedName || peerMessage?.sender) || conversation.title,
      avatar: clean(peerMessage?.authorAvatar || peerMessage?.senderAvatar || peerMessage?.avatar),
      id: peerId || '',
    }
  }
  const isOwnMessage = message => message.type !== 'system' &&
    (message.sender === 'You' || Boolean(viewerId && viewerId === clean(message.authorId || message.senderId)))

  const socketRef =
    useRef(null)

  const [
    serverConversations,
    setServerConversations,
  ] = useState([])

  /* YHU_PLAZA_SOCKET_STABLE_LIFECYCLE */
  const serverConversationsRef = useRef(serverConversations)

  useEffect(() => {
    serverConversationsRef.current = serverConversations
  }, [serverConversations])

  const [localConversations] = useState(() =>
    readLocalConversations(),
  )

  const [
    activeId,
    setActiveId,
  ] = useState(() => {
    if (requestedId) return requestedId
    try {
      const id = clean(
        sessionStorage.getItem(
          'yh_plaza_open_conversation_id'
        )
      )

      sessionStorage.removeItem(
        'yh_plaza_open_conversation_id'
      )

      return id
    } catch {
      /* Optional session storage unavailable. */
    }

    return ''
  })

  useEffect(() => {
    if (requestedId) setActiveId(requestedId)
  }, [requestedId, location.key])

  const [
    loading,
    setLoading,
  ] = useState(true)

  const [
    refreshing,
    setRefreshing,
  ] = useState(false)

  const [drafts, setDrafts] = useState(() => new Map())
  const reply = drafts.get(activeId) || ''
  const writeDraft = (id, value) => setDrafts(previous => {
    const next = new Map(previous)
    if (value) next.set(id, value)
    else next.delete(id)
    return next
  })
  const [listQuery, setListQuery] = useState('')
  const [actionsOpen, setActionsOpen] = useState(false)
  const threadRef = useRef(null)
  const actionRef = useRef(null)
  const actionButtonRef = useRef(null)
  const backButtonRef = useRef(null)
  const searchRef = useRef(null)
  const lastListButton = useRef(null)
  const keepLatest = useRef(true)
  const lastThreadId = useRef('')

  useEffect(() => {
    if (!actionsOpen) return undefined
    const dismiss = event => {
      if (!actionRef.current?.contains(event.target)) setActionsOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [actionsOpen])

  const [
    sending,
    setSending,
  ] = useState(false)

  const [
    safetyBusy,
    setSafetyBusy,
  ] = useState('')

  const [
    reportOpen,
    setReportOpen,
  ] = useState(false)

  const [
    reportForm,
    setReportForm,
  ] = useState({
    reason: '',
    details: '',
  })

  const conversations =
    useMemo(
      () =>
        mergeConversations(
          serverConversations,
          localConversations,
        ),
      [
        serverConversations,
        localConversations,
      ],
    )

  useEffect(() => {
    bootstrapSeenBaseline(
      conversations,
    )
  }, [conversations])

  const activeConversation =
    useMemo(
      () =>
        conversations.find(
          (item) =>
            item.id ===
            activeId,
        ) ||
        null,
      [
        conversations,
        activeId,
      ],
    )

  const upsertServer =
    useCallback(
      (
        conversation,
      ) => {
        if (!conversation) {
          return
        }

        const normalized =
          normalizeConversation(
            conversation,
          )

        setServerConversations(
          (current) => [
            normalized,
            ...current.filter(
              (item) =>
                item.id !==
                normalized.id,
            ),
          ],
        )
      },
      [],
    )

  const joinConversation =
    useCallback(
      (
        conversationId,
      ) => {
        const socket =
          socketRef.current

        const id =
          clean(
            conversationId,
          )

        if (
          !socket ||
          !id
        ) {
          return
        }

        socket.emit(
          'joinBusinessChat',
          {
            conversationId:
              id,
          },
          (
            response = {},
          ) => {
            if (
              response?.success &&
              response
                ?.conversation
            ) {
              upsertServer(
                response.conversation,
              )
            }
          },
        )
      },
      [upsertServer],
    )

  const loadConversations =
    useCallback(
      async (
        refresh = false,
      ) => {
        if (refresh) {
          setRefreshing(
            true,
          )
        } else {
          setLoading(true)
        }

        try {
          const result =
            await apiFetch(
              '/api/plaza/messages?limit=160' + (requestedId ? '&conversationId=' + encodeURIComponent(requestedId) : ''),
              {
                method:
                  'GET',
                cache:
                  'no-store',
              },
            )

          setServerViewerId(clean(result?.viewerId))
          const normalized =
            safeArray(
              result?.conversations,
            ).map(
              normalizeConversation,
            )

          setServerConversations(
            normalized,
          )

          normalized.forEach(
            (conversation) =>
              joinConversation(
                conversation.id,
              ),
          )
        } catch (
          error
        ) {
          onToast?.(
            error?.message ||
              'Could not load Plazas messages. Please refresh.',
            'error',
          )
        } finally {
          setLoading(false)
          setRefreshing(false)
        }
      },
      [
        joinConversation,
        onToast,
        requestedId,
      ],
    )

  useEffect(() => {
    const token =
      storedToken()

    const socket =
      io({
        withCredentials:
          true,

        transports: [
          'websocket',
          'polling',
        ],

        auth: token
          ? {
              token,
            }
          : {},
      })

    socketRef.current =
      socket

    socket.on(
      'connect',
      () => {
        serverConversationsRef.current.forEach(
          (
            conversation,
          ) =>
            joinConversation(
              conversation.id,
            ),
        )
      },
    )

    socket.on(
      'businessChatSnapshot',
      (
        payload = {},
      ) => {
        if (
          payload.conversation
        ) {
          upsertServer(
            payload.conversation,
          )
        }
      },
    )

    socket.on(
      'businessChatUpdated',
      (
        payload = {},
      ) => {
        if (
          payload.conversation
        ) {
          upsertServer(
            payload.conversation,
          )
        }
      },
    )

    socket.on(
      'businessChatError',
      (
        payload = {},
      ) => {
        if (
          payload?.message
        ) {
          onToast?.(
            payload.message,
            'error',
          )
        }
      },
    )

    return () => {
      socket.off(
        'connect',
      )

      socket.off(
        'businessChatSnapshot',
      )

      socket.off(
        'businessChatUpdated',
      )

      socket.off(
        'businessChatError',
      )

      socket.disconnect()

      socketRef.current =
        null
    }
  }, [
    joinConversation,
    onToast,
    upsertServer,
  ])

  useEffect(() => {
    startTransition(() => { void loadConversations() })
  }, [loadConversations])


  // Keep read receipts current when a conversation receives new messages.
  useEffect(() => {
    if (activeConversation) {
      markSeen(activeConversation)
    }
  }, [activeConversation])

  // Rejoin only if the selected conversation ID changes, not on each snapshot.
  const activeConversationId = activeConversation?.id || ''
  useEffect(() => {
    if (activeConversationId) {
      joinConversation(activeConversationId)
    }
  }, [activeConversationId, joinConversation])

  const unreadCount =
    conversations.filter(
      isUnread,
    ).length

  const currentPeer = activeConversation ? peerDetails(activeConversation) : null
  const searchTerm = listQuery.trim().toLocaleLowerCase()
  const listedConversations = conversations.map(conversation => ({
    conversation, peer: peerDetails(conversation), last: conversation.messages.at(-1),
  })).filter(({ conversation, peer, last }) => !searchTerm || [
    peer.name, conversation.title, conversation.contextTitle, last?.text || conversation.preview,
  ].some(value => clean(value).toLocaleLowerCase().includes(searchTerm)))

  useEffect(() => {
    const thread = threadRef.current
    if (!thread || !activeConversationId) return
    const switched = lastThreadId.current !== activeConversationId
    if (switched || keepLatest.current) thread.scrollTop = thread.scrollHeight
    if (switched) keepLatest.current = true
    lastThreadId.current = activeConversationId
  }, [activeConversationId, activeConversation?.messages])

  const openConversation = (conversation, event) => {
    lastListButton.current = event.currentTarget
    setActiveId(conversation.id)
    setActionsOpen(false)
    markSeen(conversation)
    requestAnimationFrame(() => {
      if (backButtonRef.current?.getClientRects().length) backButtonRef.current.focus()
    })
  }

  const backToConversations = () => {
    setActiveId('')
    setActionsOpen(false)
    if (requestedId) {
      const params = new URLSearchParams(location.search)
      params.delete('conversationId')
      navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true })
    }
    requestAnimationFrame(() => {
      if (lastListButton.current?.isConnected) lastListButton.current.focus()
      else searchRef.current?.focus()
    })
  }

  /* YHU_PLAZA_PHASE2_SERVER_CONFIRMED_REPLIES */
  const sendReply = async (event) => {
    event.preventDefault()

    const conversation = activeConversation
    const text = clean(reply)

    if (!conversation || !text || sending) return

    if (isLocked(conversation)) {
      onToast?.('Conversation is closed or blocked.', 'error')
      return
    }

    const serverRecord = serverConversations.some(
      item => item.id === conversation.id
    )

    if (!serverRecord) {
      onToast?.(
        'This conversation is browser-only. No reply was sent. Open a server-backed Plaza conversation.',
        'error'
      )
      return
    }

    setSending(true)

    try {
      const result = await apiFetch(
        '/api/plaza/messages/' +
          encodeURIComponent(conversation.id) +
          '/replies',
        {
          method: 'POST',
          body: JSON.stringify({ text })
        }
      )

      if (
        !result?.conversation?.id ||
        String(result.conversation.id) !== String(conversation.id)
      ) {
        throw Error('Backend did not confirm the saved reply.')
      }

      upsertServer(result.conversation)
      writeDraft(conversation.id, '')
      onToast?.('Plaza reply saved to the server.', 'success')
    } catch (error) {
      onToast?.(
        error?.message || 'Could not save Plaza reply.',
        'error'
      )
    } finally {
      setSending(false)
    }
  }

  const runSafetyAction =
    async (
      action,
      payload = {},
    ) => {
      const conversation =
        activeConversation

      if (
        !conversation ||
        safetyBusy
      ) {
        return
      }

      if (!serverConversations.some(
        item => item.id === conversation.id
      )) {
        onToast?.(
          'Browser-only conversation: no server report, block, or closure was submitted.',
          'error'
        )
        return
      }

      setSafetyBusy(
        action,
      )

      try {
        const body = {
          ...payload,
        }

        if (
          action ===
            'close' &&
          !body.note
        ) {
          body.note =
            'Closed from Plaza conversation screen.'
        }

        if (
          action ===
          'block'
        ) {
          body.note =
            body.note ||
            'Blocked from Plaza conversation screen.'

          body.scope =
            body.scope ||
            'user'
        }

        const result =
          await apiFetch(
            `/api/plaza/messages/${encodeURIComponent(
              conversation.id,
            )}/${action}`,
            {
              method:
                'POST',

              body:
                JSON.stringify(
                  body,
                ),
            },
          )

        if (
          result?.conversation
        ) {
          upsertServer(
            result.conversation,
          )
        }

        if (
          action ===
          'report'
        ) {
          setReportOpen(
            false,
          )

          setReportForm({
            reason: '',
            details: '',
          })

          onToast?.(
            'Business chat reported for admin review.',
            'success',
          )
        }

        if (
          action ===
          'close'
        ) {
          onToast?.(
            'Business chat closed.',
            'success',
          )
        }

        if (
          action ===
          'block'
        ) {
          onToast?.(
            'Member blocked across future Business Chats.',
            'success',
          )
        }
      } catch (
        error
      ) {
        onToast?.(
          error?.message ||
            `Could not ${action} this Plaza conversation.`,
          'error',
        )
      } finally {
        setSafetyBusy('')
      }
    }

  return (
    <section
      className="yh-dashboard-react-workspace yh-plaza-conversations-react-workspace"
      data-yh-dashboard-react-surface="plazas-conversations"
    >
      <div className="yh-plaza-conversations-shell" data-thread-open={Boolean(activeConversation)}>
        <aside className="yh-plaza-conversation-list-pane">
          <header>
            <div>
              <span className="yh-plaza-react-kicker"><YHUText value={"Plazas"} /></span>

              <h1><YHUText value={"Conversations"} /></h1>
            </div>

            <div className="yh-plaza-conversation-header-actions">
              <button
                type="button"
                className="yh-plaza-button--primary"
                onClick={() =>
                  onWorkspaceOpen?.(
                    'business-chats',
                  )
                }
              ><YHUText value={"Open Business Bridge"} /></button>

              <button
                type="button"
                className="yh-plaza-button--secondary"
                disabled={
                  refreshing
                }
                onClick={() =>
                  void loadConversations(
                    true,
                  )
                }
              >
                {refreshing
                  ? '...'
                  : yhuReviewedCopy("Refresh")}
              </button>
            </div>
          </header>

          <div className="yh-plaza-inbox-filter">
            <input ref={searchRef} type="search" value={listQuery}
              className="yh-plaza-field-control"
              aria-label={yhuReviewedCopy("Search conversations")}
              placeholder={yhuReviewedCopy("Search conversations...")}
              onChange={event => setListQuery(event.target.value)} />
            <div className="yh-plaza-conversation-summary" aria-live="polite">
              <span>{listedConversations.length} <YHUText value={listedConversations.length === 1 ? "conversation" : "conversations"} /></span>
              {unreadCount > 0 && <strong>{unreadCount} <YHUText value="unread" /></strong>}
            </div>
          </div>

          {loading && !conversations.length && <UniverseLoading title="Loading Conversations." variant="panel" />}

          {!loading && !listedConversations.length && (
            <div className="yh-plaza-react-state">
              <YHUText value={searchTerm ? "No matching conversations." : "No conversation is open yet."} />
            </div>
          )}

          <div className="yh-plaza-conversation-list">
            {listedConversations.map(({ conversation, peer, last }) => {
              const unread = isUnread(conversation) && activeId !== conversation.id
              const selected = activeId === conversation.id
              return (
                <button type="button" key={conversation.id}
                  className={"yh-plaza-conversation-list-card" + (selected ? " is-active" : "") + (unread ? " is-unread" : "")}
                  aria-current={selected ? "true" : undefined}
                  onClick={event => openConversation(conversation, event)}>
                  <span className="yh-plaza-inbox-avatar"><MemberAvatar src={peer.avatar} /></span>
                  <span className="yh-plaza-inbox-item-copy">
                    <strong>{peer.name}</strong>
                    <span>{last?.text || conversation.preview || conversation.subject || conversation.targetLabel}</span>
                  </span>
                  {unread && <b><YHUText value="New" /></b>}
                </button>
              )
            })}
          </div>
        </aside>

        <div className="yh-plaza-conversation-thread-pane" role="region" aria-label={yhuReviewedCopy("Plaza conversation")}>
          {!activeConversation ? (
            <div className="yh-plaza-conversation-empty">
              <span className="yh-plaza-react-kicker"><YHUText value={"Plaza Messaging"} /></span>

              <h2><YHUText value={"Choose a conversation"} /></h2>

              <p><YHUText value={"Open a thread to view its routing context and reply."} /></p>
            </div>
          ) : (
            <>
              <header className="yh-plaza-conversation-thread-head">
                <button type="button" ref={backButtonRef} className="yh-plaza-inbox-icon yh-plaza-inbox-back"
                  aria-label={yhuReviewedCopy("Back to conversations")} onClick={backToConversations}>
                  <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="m12 5-7 7 7 7M5 12h14" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <div className="yh-plaza-inbox-thread-identity">
                  <span className="yh-plaza-inbox-avatar"><MemberAvatar src={currentPeer.avatar} /></span>
                  <div>
                    <h2><MemberProfileLink memberId={currentPeer.id} name={currentPeer.name}>{currentPeer.name}</MemberProfileLink></h2>
                    <p>{queueLabel(activeConversation.queueRole)} · {activeConversation.targetLabel}</p>
                  </div>
                </div>

                <div className="yh-plaza-conversation-safety" ref={actionRef}
                  onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setActionsOpen(false) }}
                  onKeyDown={event => { if (event.key === "Escape" && actionsOpen) {
                    event.stopPropagation(); setActionsOpen(false); actionButtonRef.current?.focus()
                  } }}>
                  <button type="button" ref={actionButtonRef} className="yh-plaza-inbox-icon"
                    aria-label={yhuReviewedCopy("Conversation actions")} aria-expanded={actionsOpen}
                    aria-controls="yh-plaza-conversation-actions" onClick={() => setActionsOpen(open => !open)}>
                    <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="1.65" /><circle cx="12" cy="12" r="1.65" /><circle cx="19" cy="12" r="1.65" />
                    </svg>
                  </button>
                  {actionsOpen && <div id="yh-plaza-conversation-actions" className="yh-plaza-inbox-actions">
                    <button type="button" disabled={Boolean(safetyBusy)} onClick={() => { setActionsOpen(false); setReportOpen(true) }}>
                      <YHUText value="Report" />
                    </button>
                    <button type="button" disabled={Boolean(safetyBusy) || isLocked(activeConversation)} onClick={() => {
                      setActionsOpen(false); actionButtonRef.current?.focus(); void runSafetyAction("close")
                    }}><YHUText value="Close" /></button>
                    <button type="button" disabled={Boolean(safetyBusy) || isLocked(activeConversation)} onClick={() => {
                      setActionsOpen(false); actionButtonRef.current?.focus(); void runSafetyAction("block")
                    }}><YHUText value="Block" /></button>
                  </div>}
                </div>
              </header>

              <div className="yh-plaza-conversation-thread" ref={threadRef}
                onScroll={event => { const node = event.currentTarget; keepLatest.current = node.scrollHeight - node.clientHeight - node.scrollTop < 72 }}>
                {activeConversation.messages.length ? (
                  activeConversation.messages.map(
                    (
                      message,
                    ) => (
                      <article
                        key={
                          message.id
                        }
                        className={[
                          'yh-plaza-conversation-bubble-react',
                          message.type ===
                          'system'
                            ? 'is-system'
                            : '',
                          isOwnMessage(message)
                            ? 'is-self'
                            : '',
                        ]
                          .filter(
                            Boolean,
                          )
                          .join(
                            ' ',
                          )}
                      >
                        <strong>
                          {
                            <MemberProfileLink memberId={message.type === 'system' || isOwnMessage(message) ? '' : message.authorId || message.senderId} name={message.sender}>{isOwnMessage(message) ? 'You' : message.sender}</MemberProfileLink>
                          }
                        </strong>

                        <p>
                          {
                            message.text
                          }
                        </p>

                        <span>
                          {formatDate(
                            message.createdAt,
                          )}
                        </span>
                      </article>
                    ),
                  )
                ) : (
                  <div className="yh-plaza-react-state">
                    No message
                    exists in this
                    conversation
                    yet.
                  </div>
                )}
              </div>

              <form
                className="yh-plaza-conversation-reply-form"
                onSubmit={
                  sendReply
                }
              >
                <textarea
                  className="yh-plaza-field-control"
                  required
                  rows="1"
                  aria-label={yhuReviewedCopy("Write a message")}
                  disabled={
                    isLocked(activeConversation) ||
                    sending ||
                    !serverConversations.some(
                      item => item.id === activeConversation.id
                    )
                  }
                  value={
                    reply
                  }
                  placeholder={
                    isLocked(
                      activeConversation,
                    )
                      ? 'This Plaza conversation is closed or blocked.'
                      : yhuReviewedCopy("Write a message...")
                  }
                  onChange={(
                    event,
                  ) =>
                    writeDraft(activeConversation.id, event.target.value)
                  }
                />

                <button
                  type="submit"
                  className="yh-plaza-button--primary"
                  disabled={
                    sending || !reply.trim() ||
                    isLocked(activeConversation) ||
                    !serverConversations.some(
                      item => item.id === activeConversation.id
                    )
                  }
                >
                  {sending
                    ? yhuReviewedCopy("Sending...")
                    : yhuReviewedCopy("Send")}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {reportOpen &&
        activeConversation && (
          <div
            className="modal-overlay"
            role="dialog"
            aria-modal="true"
          >
            <form
              className="modal-content yh-plaza-conversation-report-modal"
              onSubmit={(
                event,
              ) => {
                event.preventDefault()

                if (
                  !clean(
                    reportForm.reason,
                  )
                ) {
                  onToast?.(
                    'Select a report reason.',
                    'error',
                  )

                  return
                }

                void runSafetyAction(
                  'report',
                  reportForm,
                )
              }}
            >
              <span className="yh-plaza-react-kicker">
                Conversation Safety
              </span>

              <h2>
                Report Business Chat
              </h2>

              <label>
                <span><YHUText value={"Reason"} /></span>

                <select
                  className="yh-plaza-field-control"
                  required
                  value={
                    reportForm.reason
                  }
                  onChange={(
                    event,
                  ) =>
                    setReportForm(
                      (
                        current,
                      ) => ({
                        ...current,
                        reason:
                          event
                            .target
                            .value,
                      }),
                    )
                  }
                >
                  <option value="">
                    Select a reason
                  </option>

                  <option value="Spam or unwanted promotion">
                    Spam or unwanted promotion
                  </option>

                  <option value="Abuse or harassment">
                    Abuse or harassment
                  </option>

                  <option value="Unsafe or inappropriate request">
                    Unsafe or inappropriate request
                  </option>

                  <option value="Fraud, scam, or misleading activity">
                    Fraud, scam, or misleading activity
                  </option>

                  <option value="Other policy or safety concern">
                    Other policy or safety concern
                  </option>
                </select>
              </label>

              <label>
                <span>
                  Optional details
                </span>

                <textarea
                  className="yh-plaza-field-control"
                  rows="4"
                  value={
                    reportForm.details
                  }
                  onChange={(
                    event,
                  ) =>
                    setReportForm(
                      (
                        current,
                      ) => ({
                        ...current,
                        details:
                          event
                            .target
                            .value,
                      }),
                    )
                  }
                />
              </label>

              <div className="roadmap-mission-actions">
                <button
                  type="button"
                  className="yh-plaza-button--secondary"
                  disabled={
                    safetyBusy ===
                    'report'
                  }
                  onClick={() =>
                    setReportOpen(
                      false,
                    )
                  }
                ><YHUText value={"Cancel"} /></button>

                <button
                  type="submit"
                  className="yh-plaza-button--primary"
                  disabled={
                    safetyBusy ===
                    'report'
                  }
                >
                  {safetyBusy ===
                  'report'
                    ? 'Reporting...'
                    : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        )}
    </section>
  )
}
