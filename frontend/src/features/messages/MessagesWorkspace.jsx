import MemberAvatar from '../../app/MemberAvatar.jsx'
import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import { universalInboxPath } from '../../app/memberNavigation.js'
import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import ConversationDialog from './ConversationDialog'
import UniversalMessageActions from './UniversalMessageActions.jsx'
import { applyUniversalMessageMutation, storeUniversalMessageMutation, universalMessageEvents } from './universalMessageMutation.js'
import '../../app/MemberWorkspaces.css'
import './MessageBubbleLayout.css'
import './UniversalInboxAcademyStyle.css'
import UniversalInboxHeading from './UniversalInboxHeading.jsx'
import { conversationHistoryState } from './conversationHistoryState.js'
import { getStoredAuthToken, getCurrentUserId, normalizeId, getMemberId, normalizeRoom, normalizeMessage, formatMessageTime, isRoomBlocked, isRoomRestricted, useMessagesInbox, getMessagesInbox, updateMessagesInbox, loadMessagesInbox, rememberMessageProfile, hydrateMessageProfile, mergeMessageHistory, messageTimeIso, messagesOwner, verifyUniversalMessaging } from './messagesUtils.js'
import { startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { io } from 'socket.io-client'
import { useNavigate } from 'react-router-dom'
import { apiFetch } from '../../services/api/apiClient'

export default function MessagesWorkspace({
  onToast,
  onProfileOpen,
  initialRoomId = '',
  variant = 'messages',
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const navigate = useNavigate()
  const universal = variant === 'universal'
  const [dialogKind, setDialogKind] = useState('')
  const dialogOpener = useRef(null)
  const inboxMenuRef = useRef(null)
  const inboxSearchRef = useRef(null)
  const [inboxMenuOpen, setInboxMenuOpen] = useState(false)
  const [inboxSearchOpen, setInboxSearchOpen] = useState(false)
  useEffect(() => {
    if (!inboxMenuOpen) return undefined
    const dismiss = event => {
      if (event.key === 'Escape') {
        inboxMenuRef.current?.querySelector('button')?.focus()
        setInboxMenuOpen(false)
      } else if (event.type === 'pointerdown' && !inboxMenuRef.current?.contains(event.target)) {
        setInboxMenuOpen(false)
      }
    }
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      document.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [inboxMenuOpen])
  useEffect(() => {
    if (inboxSearchOpen) inboxSearchRef.current?.focus()
  }, [inboxSearchOpen])
  function showConversationDialog(kind, event) {
    dialogOpener.current = event.currentTarget
    setDialogKind(kind)
  }
  const rooms = useMessagesInbox()
  const setRooms = updateMessagesInbox

  const [
    activeRoomId,
    setActiveRoomId,
  ] = useState('')

  const [
    messagesByRoom,
    setMessagesByRoom,
  ] = useState({})

  const [
    roomFilter,
    setRoomFilter,
  ] = useState('dm')

  const [
    searchQuery,
    setSearchQuery,
  ] = useState('')

  const [
    loadingRooms,
    setLoadingRooms,
  ] = useState(false)

  const [
    loadingThread,
    setLoadingThread,
  ] = useState(false)

  const [
    sendPending,
    setSendPending,
  ] = useState(false)

  const [composer, setComposer] =
    useState('')

  const [
    actionsOpen,
    setActionsOpen,
  ] = useState(false)

  const socketRef = useRef(null)
  const composerRef = useRef(null)
  const actionsRef = useRef(null)
  const actionBusyRef = useRef(false)
  const [actionPending, setActionPending] = useState('')
  const [historyErrorByRoom, setHistoryErrorByRoom] = useState({})
  const [historyViewer, setHistoryViewer] = useState(null)
  const localViewerId = getCurrentUserId()
  const currentViewerId = historyViewer?.owner === messagesOwner() ? historyViewer.id : localViewerId
  const roomLoadRef = useRef(0)
  const historyLoadsRef = useRef(new Map())
  const arrivalsRef = useRef(new Map())
  const messageMutationsRef = useRef({ owner: null, rooms: new Map() })
  const getMessageMutations = useCallback(() => {
    const owner = messagesOwner()
    if (messageMutationsRef.current.owner !== owner) messageMutationsRef.current = { owner, rooms: new Map() }
    return messageMutationsRef.current.rooms
  }, [])
  const messageSequenceRef = useRef(0)
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    const pendingHistoryLoads = historyLoadsRef.current
    return () => {
      mountedRef.current = false
      roomLoadRef.current += 1
      pendingHistoryLoads.clear()
    }
  }, [])

  useEffect(() => {
    if (!actionsOpen) return undefined
    const dismiss = event => {
      if (event.key === 'Escape' ||
          (event.type === 'pointerdown' && !actionsRef.current?.contains(event.target))) {
        setActionsOpen(false)
      }
    }
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      document.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [actionsOpen])

  const closeThread = () => {
    activeRoomIdRef.current = ''
    setActiveRoomId('')
    setLoadingThread(false)
    setActionsOpen(false)
    if (initialRoomId) navigate(universal ? universalInboxPath() : '/messages', { replace: true })
  }

  const changeRoomFilter = filter => {
    closeThread()
    setRoomFilter(filter)
  }


  /* YHU_PROFILE_DM_ROOM_HANDOFF_PARITY */
  const initialRoomHandledRef = useRef('')

  const activeRoomIdRef =
    useRef('')

  const updateActiveRoomId = useCallback(id => {
    activeRoomIdRef.current = id
    setActiveRoomId(id)
  }, [])

  const messageListRef =
    useRef(null)



  const activeRoom =
    useMemo(
      () =>
        rooms.find(
          (room) =>
            room.id ===
            activeRoomId,
        ) || null,
      [rooms, activeRoomId],
    )

  const mobileDmThreadOpen = Boolean(activeRoom)

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 768px)')

    const sync = () => {
      if (mobile.matches && mobileDmThreadOpen) {
        document.body.setAttribute('data-yh-dashboard-dm-thread-open', 'true')
      } else {
        document.body.removeAttribute('data-yh-dashboard-dm-thread-open')
      }
    }

    sync()
    mobile.addEventListener('change', sync)

    return () => {
      mobile.removeEventListener('change', sync)
      document.body.removeAttribute('data-yh-dashboard-dm-thread-open')
    }
  }, [mobileDmThreadOpen])

  const activeMessages =
    activeRoomId
      ? messagesByRoom[
          activeRoomId
        ] || []
      : []

  const historyError = historyErrorByRoom[activeRoomId] || false
  const historyState = conversationHistoryState(activeMessages.length, loadingThread, historyError)

  const unreadTotal =
    useMemo(
      () =>
        rooms.reduce(
          (sum, room) =>
            sum +
            Math.max(
              0,
              Number(
                room.unreadCount ||
                  0,
              ),
            ),
          0,
        ),
      [rooms],
    )

  const filteredRooms =
    useMemo(() => {
      const query =
        searchQuery
          .trim()
          .toLowerCase()

      return rooms.filter(
        (room) => {
          if (
            room.roomType !==
            roomFilter
          ) {
            return false
          }

          if (!query) {
            return true
          }

          return [
            room.name,
            room.username,
            room.lastMessage,
          ]
            .map((value) =>
              String(
                value || '',
              ).toLowerCase(),
            )
            .some((value) =>
              value.includes(
                query,
              ),
            )
        },
      )
    }, [
      rooms,
      roomFilter,
      searchQuery,
    ])

  const loadRooms =
    useCallback(async (force = false) => {
    const version = ++roomLoadRef.current
    if (mountedRef.current) setLoadingRooms(true)
    try {
      return await loadMessagesInbox({ force: force === true })
    } catch (error) {
      if (mountedRef.current && version === roomLoadRef.current) {
        onToast?.(error?.message || 'Failed to load conversations.', 'error')
      }
      return getMessagesInbox()
    } finally {
      if (mountedRef.current && version === roomLoadRef.current) setLoadingRooms(false)
    }
  }, [onToast])

  const markRead =
    useCallback(
      async (roomId) => {
        if (!roomId) return
        const owner = messagesOwner()

        const acknowledged = await apiFetch(
          `/api/realtime/rooms/${encodeURIComponent(
            roomId,
          )}/read`,
          {
            method: 'POST',
            body: JSON.stringify(
              {},
            ),
          },
        ).then(
          (result) => result?.success !== false,
          () => false,
        )

        /* YHU_MESSAGES_READ_ACK_PATCH10 */

        if (!acknowledged || !mountedRef.current || owner !== messagesOwner()) return


        setRooms(
          (current) =>
            current.map(
              (room) =>
                room.id ===
                roomId
                  ? {
                      ...room,
                      unreadCount: 0, unread_count: 0,
                    }
                  : room,
            ),
        )
        void loadMessagesInbox({ force: true }).catch(() => {})
      },
      [setRooms],
    )

  const loadHistory =
    useCallback(async roomId => {
    if (!roomId || historyLoadsRef.current.has(roomId)) return
    const owner = messagesOwner()
    const ticket = {}
    historyLoadsRef.current.set(roomId, ticket)
    setHistoryErrorByRoom(current => {
      if (!current[roomId]) return current
      const next = { ...current }
      delete next[roomId]
      return next
    })
    const startedAt = messageSequenceRef.current
    if (activeRoomIdRef.current === roomId) setLoadingThread(true)
    try {
      const result = await apiFetch(
        '/api/realtime/rooms/' + encodeURIComponent(roomId) + '/messages?limit=100&scope=universal',
        { method: 'GET', cache: 'no-store' }
      )
      if (!Array.isArray(result?.messages)) throw new Error('Message history response was incomplete.')
      if (!mountedRef.current || historyLoadsRef.current.get(roomId) !== ticket || owner !== messagesOwner()) return
      if (normalizeId(result.viewerId)) setHistoryViewer({ id: normalizeId(result.viewerId), owner })
      const messages = result.messages.map(normalizeMessage)
      setMessagesByRoom(current => ({
        ...current,
        [roomId]: mergeMessageHistory(messages, current[roomId] || [], arrivalsRef.current.get(roomId), startedAt)
          .map(message => applyUniversalMessageMutation(message, getMessageMutations().get(roomId)?.get(message.id)))
          .filter(Boolean),
      }))
    } catch (error) {
      if (mountedRef.current && historyLoadsRef.current.get(roomId) === ticket) {
        setHistoryErrorByRoom(current => ({ ...current, [roomId]: true }))
        if (activeRoomIdRef.current === roomId) {
          onToast?.(error?.message || 'Failed to load messages.', 'error')
        }
      }
    } finally {
      if (historyLoadsRef.current.get(roomId) === ticket) {
        historyLoadsRef.current.delete(roomId)
        if (mountedRef.current && activeRoomIdRef.current === roomId) setLoadingThread(false)
      }
    }
  }, [onToast, getMessageMutations])

  const mergeMessage =
    useCallback(
      (message) => {
        const raw = normalizeMessage(message)
        const normalized = applyUniversalMessageMutation(raw, getMessageMutations().get(raw.roomId)?.get(raw.id))

        if (
          !normalized?.roomId
        ) {
          return
        }

        const arrivals = arrivalsRef.current.get(normalized.roomId) || new Map()
        arrivals.set(normalized.id || normalized, ++messageSequenceRef.current)
        arrivalsRef.current.set(normalized.roomId, arrivals)

        setMessagesByRoom(
          (current) => {
            const previous =
              current[
                normalized
                  .roomId
              ] || []

            const exists =
              normalized.id &&
              previous.some(
                (entry) =>
                  entry.id ===
                  normalized.id,
              )

            const next =
              exists
                ? previous.map(
                    (entry) =>
                      entry.id ===
                      normalized.id
                        ? normalized
                        : entry,
                  )
                : [
                    ...previous,
                    normalized,
                  ]

            next.sort(
              (a, b) =>
                (Date.parse(
                  a.time || '',
                ) || 0) -
                (Date.parse(
                  b.time || '',
                ) || 0),
            )

            return {
              ...current,
              [normalized.roomId]:
                next,
            }
          },
        )
      },
      [getMessageMutations],
    )

  const applyMessageAction = useCallback((type, payload = {}) => {
    if (!universal) return
    const roomId = normalizeId(payload.roomId)
    const id = normalizeId(payload.id)
    if (!id || !roomId || (activeRoomIdRef.current !== roomId && !getMessagesInbox().some(room => room.id === roomId))) return
    const mutations = getMessageMutations().get(roomId) || new Map()
    if (!storeUniversalMessageMutation(mutations, payload, type)) return
    getMessageMutations().set(roomId, mutations)
    const mutation = mutations.get(id)
    setMessagesByRoom(current => ({
      ...current,
      [roomId]: (current[roomId] || []).map(message => message.id === id ? applyUniversalMessageMutation(message, mutation) : message).filter(Boolean),
    }))
    void loadRooms(true)
  }, [universal, loadRooms, getMessageMutations])

  const submitMessageAction = useCallback((action, message, text) => {
    const socket = socketRef.current
    const event = universalMessageEvents[action]
    const owner = messagesOwner()
    if (!universal || !socket?.connected || !event || activeRoomIdRef.current !== message.roomId) {
      return Promise.reject(new Error('Conversation unavailable. Reconnect and try again.'))
    }
    return new Promise((resolve, reject) => {
      const payload = action === 'edit' ? { id: message.id, text } : { id: message.id }
      socket.timeout(10000).emit(event, payload, (error, result) => {
        if (error || result?.success !== true) {
          reject(new Error(result?.message || 'Could not confirm this change. Refresh the conversation before trying again.'))
          return
        }
        if (mountedRef.current && owner === messagesOwner()) applyMessageAction(action, result)
        resolve()
      })
    })
  }, [universal, applyMessageAction])

  const selectRoom =
    useCallback(async roomId => {
    const cleanId = normalizeId(roomId)
    const room = getMessagesInbox().find(item => item.id === cleanId)
    if (!room || room.room_scope !== 'universal') return
    updateActiveRoomId(cleanId)
    setActionsOpen(false)
    if (room) setRoomFilter(room.roomType)
    socketRef.current?.emit('joinRoom', { roomId: cleanId, includeHistory: false })
    await Promise.all([
      loadHistory(cleanId),
      markRead(cleanId),
      hydrateMessageProfile(cleanId).catch(() => null),
    ])
    if (mountedRef.current && activeRoomIdRef.current === cleanId) {
      requestAnimationFrame(() => {
        if (activeRoomIdRef.current === cleanId) composerRef.current?.focus()
      })
    }
  }, [loadHistory, markRead, updateActiveRoomId])

  useEffect(() => {
    const token =
      getStoredAuthToken()

    const socket = io({
      withCredentials: true,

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

    const handleConnect =
      () => {
        if (activeRoomIdRef.current) {
          socket.emit('joinRoom', {
            roomId: activeRoomIdRef.current,
            includeHistory: false,
          })
        }
        if (activeRoomIdRef.current) {
          void loadHistory(activeRoomIdRef.current)
          void markRead(activeRoomIdRef.current)
        }
        void loadRooms(true)
      }

    const handleMessage =
      (message = {}) => {
        if (message.room_scope !== 'universal') return
        const normalized =
          normalizeMessage(
            message,
          )

        if (
          !normalized.roomId
        ) {
          return
        }

        if (
          normalized.roomId ===
          activeRoomIdRef.current
        ) {
          mergeMessage(
            normalized,
          )

          void markRead(
            normalized.roomId,
          )
        }

        void loadRooms(true)
      }

    socket.on(
      'connect',
      handleConnect,
    )

    socket.on(
      'receiveMessage',
      handleMessage,
    )

    const socketOwner = messagesOwner()
    const forSocketOwner = action => payload => {
      if (socketOwner === messagesOwner()) applyMessageAction(action, payload)
    }
    const handleEdited = forSocketOwner('edit')
    const handleDeleted = forSocketOwner('delete-for-everyone')
    const handleHidden = forSocketOwner('delete-for-me')
    socket.on('messageEdited', handleEdited)
    socket.on('messageDeleted', handleDeleted)
    socket.on('messageHiddenForMe', handleHidden)

    void loadRooms(true)

    return () => {
      socket.off('messageEdited', handleEdited)
      socket.off('messageDeleted', handleDeleted)
      socket.off('messageHiddenForMe', handleHidden)
      socket.off(
        'connect',
        handleConnect,
      )

      socket.off(
        'receiveMessage',
        handleMessage,
      )

      socket.disconnect()

      socketRef.current =
        null
    }
  }, [
    loadRooms,
    markRead,
    mergeMessage,
    loadHistory,
    applyMessageAction,
  ])

  useEffect(() => {
    const requestedRoomId = normalizeId(initialRoomId)

    if (!requestedRoomId) {
      initialRoomHandledRef.current = ''
      return
    }

    if (initialRoomHandledRef.current === requestedRoomId || !rooms.some(room => room.id === requestedRoomId)) return

    initialRoomHandledRef.current = requestedRoomId
    setRoomFilter('dm')
    void selectRoom(requestedRoomId)
  }, [initialRoomId, selectRoom, rooms])

  const hydratedRoomId = activeRoom?.id
  const hydratedRoomRecipientId = activeRoom?.recipientId
  const hydratedRoomType = activeRoom?.roomType

  useEffect(() => {
    if (!hydratedRoomId) return
    startTransition(() => { setRoomFilter(hydratedRoomType) })
    if (hydratedRoomType === 'dm') {
      void hydrateMessageProfile(hydratedRoomId).catch(() => null)
    }
  }, [hydratedRoomId, hydratedRoomRecipientId, hydratedRoomType])

  useEffect(() => {
    const list =
      messageListRef.current

    if (!list) return

    requestAnimationFrame(
      () => {
        list.scrollTop =
          list.scrollHeight
      },
    )
  }, [
    activeRoomId,
    activeMessages.length,
  ])

  function openThread(roomId) {
    if (universal && normalizeId(initialRoomId) !== roomId) navigate(universalInboxPath(roomId))
    else void selectRoom(roomId)
  }

  const openConversation = async (kind, name, members, owner) => {
    if (!mountedRef.current || owner !== messagesOwner()) return false
    const isGroup = kind === "group"
    const member = members[0]
    await verifyUniversalMessaging()
    if (!mountedRef.current || owner !== messagesOwner()) return false
    const roomInput = isGroup
      ? { roomScope: 'universal', roomType: "group", name, memberUserIds: members.map(getMemberId) }
      : { roomScope: 'universal', roomType: "dm", targetUserId: getMemberId(member) }
    const result = await apiFetch("/api/realtime/rooms", {
      method: "POST",
      body: JSON.stringify(roomInput),
    })
    if (!mountedRef.current || owner !== messagesOwner()) return false
    if (!result?.room?.id || result.room.room_scope !== 'universal') throw new Error(isGroup ? "Group room was not created." : "Direct message room was not created.")
    if (!isGroup) rememberMessageProfile(member)
    const normalized = normalizeRoom(result.room, isGroup ? undefined : member)
    setRooms(current => [normalized, ...current.filter(entry => entry.id !== normalized.id)])
    setRoomFilter(kind)
    if (universal) openThread(normalized.id)
    else await selectRoom(normalized.id)
    void loadRooms(true).catch(() => {})
    return true
  }

  const sendMessage =
    async (event) => {
      event.preventDefault()

      const owner = messagesOwner()
      const roomId =
        activeRoomIdRef.current

      const text =
        composer.trim()

      if (
        !roomId ||
        !text ||
        sendPending ||
        isRoomBlocked(getMessagesInbox().find(room => room.id === roomId))
      ) {
        return
      }

      const socket =
        socketRef.current

      if (
        !socket ||
        !socket.connected
      ) {
        onToast?.(
          'Messaging connection is unavailable.',
          'error',
        )
        return
      }

      setSendPending(
        true,
      )

      try {
        const result =
          await new Promise(
            (
              resolve,
              reject,
            ) => {
              const timer =
                window.setTimeout(
                  () =>
                    reject(
                      new Error(
                        'Message send timed out.',
                      ),
                    ),
                  12000,
                )

              socket.emit(
                'sendMessage',
                {
                  room:
                    roomId,

                  roomId,

                  text,

                  clientMessageId:
                    `dashboard_dm_${Date.now()}_${Math.random()
                      .toString(
                        36,
                      )
                      .slice(
                        2,
                        8,
                      )}`,
                },
                (
                  response = {},
                ) => {
                  window.clearTimeout(
                    timer,
                  )

                  if (
                    response?.success ===
                    false
                  ) {
                    reject(
                      new Error(
                        response?.message ||
                          'Failed to send message.',
                      ),
                    )

                    return
                  }

                  resolve(
                    response,
                  )
                },
              )
            },
          )

        if (owner !== messagesOwner()) return
        if (
          result?.message
        ) {
          mergeMessage(
            result.message,
          )
        }

        setComposer('')

        await loadRooms(true)
      } catch (error) {
        onToast?.(
          error?.message ||
            'Failed to send message.',
          'error',
        )
      } finally {
        setSendPending(
          false,
        )
      }
    }

  const runAction =
    async (action) => {
      if (
        !activeRoom?.id || actionBusyRef.current
      ) {
        return
      }

      const memberName =
        activeRoom.name ||
        'this user'

      const config = {
        delete: {
          endpoint:
            'hide',

          body: {
            hidden: true,
          },

          message:
            `Delete your conversation with ${memberName}? ` +
            'This will remove the conversation and its current history for you only. The other user will keep their copy.',
        },

        block: {
          endpoint:
            'block',

          body: {
            blocked: true,
          },

          message:
            `Block ${memberName}? Direct messaging between you will be blocked.`,
        },

        restrict: {
          endpoint:
            'restrict',

          body: {
            restricted:
              true,
          },

          message:
            `Restrict ${memberName}? They will no longer be able to send you direct messages while restricted.`,
        },
      }[action]

      if (!config) return

      if (
        !window.confirm(
          config.message,
        )
      ) {
        setActionsOpen(
          false,
        )
        return
      }

      const targetRoomId = activeRoom.id
      const owner = messagesOwner()
      actionBusyRef.current = true
      setActionPending(action)
      try {
        const result =
          await apiFetch(
            `/api/realtime/rooms/${encodeURIComponent(
              targetRoomId,
            )}/${config.endpoint}`,
            {
              method: 'PATCH',

              body:
                JSON.stringify(
                  config.body,
                ),
            },
          )

        if (owner !== messagesOwner()) return
        if (
          action ===
          'delete'
        ) {
          setRooms(
            (current) =>
              current.filter(
                (room) =>
                  room.id !==
                  targetRoomId,
              ),
          )

          setMessagesByRoom(
            (current) => {
              const next = {
                ...current,
              }

              delete next[
                targetRoomId
              ]

              return next
            },
          )

          historyLoadsRef.current.delete(targetRoomId)
          arrivalsRef.current.delete(targetRoomId)
          if (activeRoomIdRef.current === targetRoomId) closeThread()
        }

        if (
          action ===
          'block'
        ) {
          setRooms(
            (current) =>
              current.map(
                (room) =>
                  room.id ===
                  targetRoomId
                    ? {
                        ...room,
                        __dashboardBlocked:
                          true,
                      }
                    : room,
              ),
          )
        }

        if (
          action ===
          'restrict'
        ) {
          setRooms(
            (current) =>
              current.map(
                (room) =>
                  room.id ===
                  targetRoomId
                    ? {
                        ...room,
                        __dashboardRestricted:
                          true,
                      }
                    : room,
              ),
          )
        }

        setActionsOpen(
          false,
        )

        onToast?.(
          result?.message ||
            (action ===
            'delete'
              ? 'Conversation deleted for you.'
              : action ===
                  'block'
                ? `${memberName} has been blocked.`
                : `${memberName} has been restricted.`),
          'success',
        )

        await loadRooms(true)
      } catch (error) {
        onToast?.(
          error?.message ||
            'Conversation action failed.',
          'error',
        )
      } finally {
        actionBusyRef.current = false
        if (mountedRef.current) setActionPending('')
      }
    }

  const composerLocked =
    isRoomBlocked(activeRoom)

  return (
    <section
      id="yh-dashboard-messages-workspace"
      data-yhu-universal-inbox={universal || undefined}
      className="yh-dashboard-system-workspace"
      aria-label={yhuReviewedCopy(universal ? "Universal Inbox" : "Direct Messages workspace")}
      data-yh-dm-thread-open={
        activeRoom
          ? 'true'
          : 'false'
      }
    >
      {dialogKind && (
        <ConversationDialog kind={dialogKind} showRecipientAvatar={universal && dialogKind === 'dm'} allowRecipientSelection={universal && dialogKind === 'dm'} returnFocus={dialogOpener.current} onCreate={openConversation} onClose={() => setDialogKind('')} />
      )}
      <div className="yh-dashboard-system-workspace-content">
        <section
          className="yh-dashboard-dm-shell"
          aria-label={yhuReviewedCopy("YH Direct Messages")}
        >
          {!universal && <header className="yh-dashboard-dm-head">
            <div>
              <small><YHUText value={"YH DIRECT MESSAGES"} /></small>

              <h2><YHUText value={universal ? "Universal Inbox" : "Messages"} /></h2>

              <p><YHUText value={universal ? "Private messages and groups with YH Universe members." : "Private one-to-one conversations with YH Universe members."} /></p>
            </div>

            <span className="yh-dashboard-dm-unread-summary">
              {unreadTotal > 99
                ? <YHUStaticCopy value={"99+ unread"} />
                : `${unreadTotal} unread`}
            </span>
          </header>}

          <div className="yh-dashboard-dm-layout">
            <aside className="yh-dashboard-dm-inbox">
              {universal ? (
                <UniversalInboxHeading menuRef={inboxMenuRef} menuOpen={inboxMenuOpen}
                  setMenuOpen={setInboxMenuOpen} loading={loadingRooms} unreadTotal={unreadTotal} copy={memberUiCopy}
                  onRefresh={() => void loadRooms(true)}
                  onNew={kind => {
                    dialogOpener.current = inboxMenuRef.current?.querySelector('button')
                    setInboxMenuOpen(false)
                    setDialogKind(kind)
                  }}
                  onSearch={() => {
                    setInboxMenuOpen(false)
                    setInboxSearchOpen(true)
                    inboxSearchRef.current?.focus()
                  }} />
              ) : <>
              <div className="yh-dashboard-dm-inbox-head">
                <div>
                  <small><YHUText value={"INBOX"} /></small>

                  <strong><YHUText value={"Conversations"} /></strong>
                </div>

                <button
                  type="button"
                  className="yh-dashboard-dm-refresh-btn"
                  aria-label={memberUiCopy("Refresh conversations")}
                  disabled={
                    loadingRooms
                  }
                  onClick={() =>
                    loadRooms()
                  }
                >
                  ↻
                </button>
              </div>

              <div className="yh-dashboard-dm-actions-row">
                <button
                  type="button"
                  className="yhu-member-primary"
                  onClick={event => showConversationDialog('dm', event)}
                >
                  <span aria-hidden="true">
                    ✉
                  </span>{' '}<YHUText value={"Start DM"} /></button>

                <button
                  type="button"
                  className="yhu-member-secondary"
                  onClick={event => showConversationDialog('group', event)}
                >
                  <span aria-hidden="true">
                    ◎
                  </span>{' '}<YHUText value={"Create Group"} /></button>
              </div>

              </>}

              <div className="yh-dashboard-dm-filter-row">
                <button
                  type="button"
                  className={`yhu-member-secondary ${
                    roomFilter ===
                    'dm'
                      ? 'is-active'
                      : ''
                  }`}
                  aria-pressed={roomFilter === 'dm'}
                  onClick={() => changeRoomFilter('dm')}
                ><YHUText value={"DMs"} /></button>

                <button
                  type="button"
                  className={`yhu-member-secondary ${
                    roomFilter ===
                    'group'
                      ? 'is-active'
                      : ''
                  }`}
                  aria-pressed={roomFilter === 'group'}
                  onClick={() => changeRoomFilter('group')}
                ><YHUText value={"Groups"} /></button>
              </div>

              {(!universal || inboxSearchOpen) && <form
                className="yh-dashboard-dm-search"
                role="search"
                onSubmit={(
                  event,
                ) =>
                  event.preventDefault()
                }
              >
                <input
                  ref={inboxSearchRef}
                  type="search"
                  placeholder={memberUiCopy("Search conversations...")}
                  aria-label={memberUiCopy("Search conversations")}
                  autoComplete="off"
                  value={
                    searchQuery
                  }
                  onChange={(
                    event,
                  ) =>
                    setSearchQuery(
                      event.target
                        .value,
                    )
                  }
                />
                {universal && <button type="button" className="yhu-inbox-icon" aria-label={memberUiCopy("Close conversation search")}
                  onClick={() => {
                    setSearchQuery('')
                    setInboxSearchOpen(false)
                    inboxMenuRef.current?.querySelector('button')?.focus()
                  }}>×</button>}
              </form>}

              <div className="yh-dashboard-dm-status" aria-busy={loadingRooms}
                hidden={universal && filteredRooms.length > 0 && !inboxSearchOpen}>
                {loadingRooms && !rooms.length
                  ? <YHUText value={"Loading conversations"} />
                  : filteredRooms.length
                    ? `${filteredRooms.length} ${
                        roomFilter ===
                        'group'
                          ? 'group'
                          : 'conversation'
                      }${
                        filteredRooms.length ===
                        1
                          ? ''
                          : 's'
                      }`
                    : searchQuery
                      ? <YHUStaticCopy value={"No matching conversations."} />
                      : roomFilter ===
                          'group'
                        ? memberUiCopy("No groups yet.")
                        : memberUiCopy("No direct messages yet.")}
              </div>

              <div className="yh-dashboard-dm-room-list">
                {filteredRooms.map(
                  (room) => {
                    const preview = getMessageMutations().get(room.id)?.get(room.last_message_id)?.removed ? "" : room.lastMessage
                    const author = universal && (room.last_message_author || room.lastMessageAuthor)
                    const timestamp = universal ? messageTimeIso(room.lastMessageAt) : undefined
                    return (
                    <div
                      key={
                        room.id
                      }
                      className={`yh-dashboard-dm-room yhu-room-card-with-profile ${
                        room.id ===
                        activeRoomId
                          ? 'is-active'
                          : ''
                      }`}
                    >
                      <button type="button" className="yhu-open-thread-hit-area"
                        aria-label={memberUiCopy("Open conversation") + ": " + room.name} onClick={() => openThread(room.id)} />
                      <span className="yh-dashboard-dm-room-avatar">
                        <MemberProfileLink memberId={room.roomType === 'dm' ? room.recipientId : ''} name={room.name}
                          returnTo={universal ? universalInboxPath(room.id) : undefined}>
                          <MemberAvatar src={room.avatar} />
                        </MemberProfileLink>
                      </span>

                      <span className="yh-dashboard-dm-room-copy">
                        <strong>
                          <MemberProfileLink memberId={room.roomType === 'dm' ? room.recipientId : ''} name={room.name}
                            returnTo={universal ? universalInboxPath(room.id) : undefined}>{room.name}</MemberProfileLink>
                        </strong>

                        <span>
                          {(preview && (author ? author + ': ' + preview : preview)) ||
                            (room.roomType ===
                            'group'
                              ? <YHUStaticCopy value={"Group conversation"} />
                              : <YHUStaticCopy value={universal ? "Direct message" : "Start the conversation."} />)}
                        </span>
                      </span>

                      {timestamp && <time className="yhu-inbox-room-time" dateTime={timestamp}>
                        {new Date(timestamp).toLocaleString()}
                      </time>}
                      {room.unreadCount >
                        0 && (
                        <span className="yh-dashboard-dm-room-unread">
                          {room.unreadCount >
                          99
                            ? '99+'
                            : room.unreadCount}
                        </span>
                      )}
                    </div>
                    )
                  },
                )}
              </div>
            </aside>

            <section
              className="yh-dashboard-dm-thread"
              aria-label={memberUiCopy("Active direct message")}
            >
              {!activeRoom ? (
                <div className="yh-dashboard-dm-empty">
                  <strong><YHUText value={universal ? "Your inbox" : "Messages Inbox"} /></strong>

                  <span><YHUText value={universal ? "Select a conversation from the inbox to open that private thread." : "Choose a DM or Group from the inbox, or start a new conversation."} /></span>
                </div>
              ) : (
                <div className="yh-dashboard-dm-active">
                  <header className="yh-dashboard-dm-thread-head">
                    <button
                      type="button"
                      className="yhu-member-secondary yh-dashboard-dm-mobile-back"
                      aria-label={memberUiCopy("Back to Messages inbox")}
                      onClick={closeThread}
                    >
                      ←
                    </button>

                    <div className="yh-dashboard-dm-thread-person">
                      <MemberProfileLink memberId={activeRoom.roomType === 'dm' ? activeRoom.recipientId : ''} name={activeRoom.name}
                        fallbackTag="div" className="yhu-member-profile-link--message-person"
                        returnTo={universal ? universalInboxPath(activeRoom.id) : undefined}>
                      <div className="yh-dashboard-dm-thread-avatar">
                        <MemberAvatar src={activeRoom.avatar} />
                      </div>

                      <div className="yh-dashboard-dm-thread-identity">
                        <strong title={activeRoom.name}>
                          {
                            activeRoom.name
                          }
                        </strong>

                        <span>
                          {activeRoom.roomType ===
                          'group'
                            ? activeRoom.username ||
                              <YHUStaticCopy value={"Group conversation"} />
                            : activeRoom.username
                              ? `@${activeRoom.username}`
                              : <YHUStaticCopy value={"YH Universe member"} />}
                        </span>
                      </div>
                      </MemberProfileLink>
                    </div>

                    {activeRoom.roomType ===
                      'dm' && (
                      <div className="yh-dashboard-dm-thread-actions">
                        <button
                          type="button"
                          className="yhu-member-secondary yh-dashboard-dm-view-profile-btn"
                          onClick={() =>
                            onProfileOpen?.(
                              activeRoom,
                            )
                          }
                        ><YHUText value={"View Profile"} /></button>

                        <div ref={actionsRef} className="yh-dashboard-dm-thread-more">
                          <button
                            type="button"
                            className="yh-dashboard-dm-more-toggle"
                            aria-label={memberUiCopy("Conversation options")}
                            aria-haspopup="menu"
                            aria-expanded={
                              actionsOpen
                            }
                            onClick={() =>
                              setActionsOpen(
                                (open) =>
                                  !open,
                              )
                            }
                          >
                            <span aria-hidden="true">
                              •••
                            </span>
                          </button>

                          {actionsOpen && (
                            <div
                              className="yh-dashboard-dm-actions-menu"
                              role="menu"
                            >
                              {universal && (
                                <button type="button" role="menuitem" className="yh-dashboard-dm-menu-profile"
                                  onClick={() => {
                                    setActionsOpen(false)
                                    onProfileOpen?.(activeRoom)
                                  }}>
                                  <YHUText value="View Profile" />
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                className="is-danger"
                                disabled={Boolean(actionPending)}
                                onClick={() =>
                                  runAction(
                                    'delete',
                                  )
                                }
                              ><YHUText value={"Delete conversation"} /></button>

                              <button
                                type="button"
                                role="menuitem"
                                className="is-danger"
                                disabled={
                                  Boolean(actionPending) || isRoomBlocked(
                                    activeRoom,
                                  )
                                }
                                onClick={() =>
                                  runAction(
                                    'block',
                                  )
                                }
                              >
                                {isRoomBlocked(
                                  activeRoom,
                                )
                                  ? <YHUStaticCopy value={"User blocked"} />
                                  : <YHUStaticCopy value={"Block user"} />}
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                disabled={
                                  Boolean(actionPending) || isRoomRestricted(
                                    activeRoom,
                                  ) ||
                                  isRoomBlocked(
                                    activeRoom,
                                  )
                                }
                                onClick={() =>
                                  runAction(
                                    'restrict',
                                  )
                                }
                              >
                                {isRoomRestricted(
                                  activeRoom,
                                )
                                  ? <YHUStaticCopy value={"User restricted"} />
                                  : <YHUStaticCopy value={"Restrict user"} />}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </header>

                  <div
                    ref={
                      messageListRef
                    }
                    className="yh-dashboard-dm-message-list"
                    aria-busy={loadingThread}
                  >
                    {historyError && (
                      <div className="yh-dashboard-dm-status" role="alert">
                        <span><YHUText value={"Could not load messages."} /></span>{' '}
                        <button type="button" className="yhu-member-secondary" onClick={() => void loadHistory(activeRoomId)}>
                          <YHUText value={"Try Again"} />
                        </button>
                      </div>
                    )}
                    {historyState === 'empty' && (
                      <div className="yh-dashboard-dm-status"><YHUText value={"This is the beginning of your conversation."} /></div>
                    )}
                    {historyState === 'messages' && (
                      activeMessages.map(
                        (
                          message,
                          index,
                        ) => {
                          const mine = typeof message.isOwnMessage === 'boolean'
                            ? message.isOwnMessage
                            : Boolean(currentViewerId && message.authorId === currentViewerId)

                          return (
                            <article
                              key={
                                message.id ||
                                `${message.roomId}-${index}`
                              }
                              className={`yh-dashboard-dm-message ${
                                mine
                                  ? 'is-mine'
                                  : ''
                              }`}
                            >
                              {universal && mine && message.id && (
                                <UniversalMessageActions message={message} onAction={submitMessageAction} />
                              )}
                              <p>
                                {
                                  message.text
                                }
                              </p>

                              <small className="yh-dashboard-dm-message-meta">
                                {universal && (message.editedAt || message.edited_at) && <span><YHUText value="Edited" /></span>}
                                <span className="yh-dashboard-dm-message-author">
                                  {mine
                                    ? <YHUStaticCopy value={"You"} />
                                    : <MemberProfileLink memberId={message.authorId} name={message.author || activeRoom.name}
                                        returnTo={universal ? universalInboxPath(activeRoom.id) : undefined}>
                                        {message.author || activeRoom.name}
                                      </MemberProfileLink>}
                                </span>

                                {formatMessageTime(
                                  message.time,
                                ) && (
                                  <time className="yh-dashboard-dm-message-time" dateTime={messageTimeIso(message.time)}>
                                    {formatMessageTime(
                                      message.time,
                                    )}
                                  </time>
                                )}
                              </small>
                            </article>
                          )
                        },
                      )
                    )}
                  </div>

                  <form
                    className="yh-dashboard-dm-composer"
                    onSubmit={
                      sendMessage
                    }
                  >
                    <textarea
                      ref={composerRef}
                      rows="1"
                      maxLength="1600"
                      placeholder={
                        composerLocked
                          ? 'You blocked this user.'
                          : 'Write a message...'
                      }
                      aria-label="Write a direct message"
                      disabled={
                        composerLocked
                      }
                      value={
                        composer
                      }
                      onChange={(
                        event,
                      ) =>
                        setComposer(
                          event.target
                            .value,
                        )
                      }
                      onKeyDown={(
                        event,
                      ) => {
                        if (
                          event.key ===
                            'Enter' &&
                          !event.shiftKey
                        ) {
                          event.preventDefault()

                          event.currentTarget
                            .form
                            ?.requestSubmit()
                        }
                      }}
                    />

                    <button
                      type="submit"
                      className="yhu-member-primary"
                      disabled={
                        sendPending ||
                        composerLocked ||
                        !composer.trim()
                      }
                    >
                      {sendPending
                        ? yhuReviewedCopy("Sending...")
                        : yhuReviewedCopy("Send")}
                    </button>
                  </form>
                </div>
              )}
            </section>
          </div>
        </section>
      </div>
    </section>
  )
}
