import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import { useSearchParams } from 'react-router-dom'
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import { readMessagesTab, writeMessagesTab } from './academyMessagesTab.js'
import { MAX_ATTACHMENT_BYTES, clean, safeArray, authToken, viewerId, viewerName, viewerAvatar, getRoomId, normalizeRoom, getMessageId, getMessageRoomId, getMessageText, getMessageAuthor, getMessageProfileId, isOwnMessage, getMessageDate, getAttachment, mergeMessage, roomTime, createClientMessageId } from './academyMessagesUtils.js'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
} from 'react'
import { io } from 'socket.io-client'
import { apiFetch } from '../../services/api/apiClient'
import AcademyInboxAvatar from './AcademyInboxAvatar.jsx'
import AcademyMessageActions from './AcademyMessageActions.jsx'
import { academyInboxAvatarPatchSources, academyInboxAvatarSources } from './academyInboxAvatar.js'

function MessageAttachment({
  attachment,
}) {
  if (
    !attachment?.url
  ) {
    return null
  }

  const mime =
    clean(
      attachment.mimeType ||
        attachment.type,
    ).toLowerCase()

  if (
    mime.startsWith(
      'image/',
    )
  ) {
    return (
      <img
        className="academy-message-attachment-image"
        src={
          attachment.url
        }
        alt=""
      />
    )
  }

  if (
    mime.startsWith(
      'video/',
    )
  ) {
    return (
      <video
        className="academy-message-attachment-video"
        src={
          attachment.url
        }
        controls
        preload="metadata"
      />
    )
  }

  if (
    mime.startsWith(
      'audio/',
    )
  ) {
    return (
      <audio
        src={
          attachment.url
        }
        controls
      />
    )
  }

  return (
    <a
      href={
        attachment.url
      }
      target="_blank"
      rel="noreferrer"
      className="academy-ui-button academy-ui-button--secondary"
    >
      📎{' '}
      {clean(
        attachment.originalName ||
          attachment.name ||
          'Attachment',
      )}
    </a>
  )
}

export default function AcademyMessagesWorkspace({
  onToast,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()
  const [routeParams, setRouteParams] = useSearchParams()
  const routeRoomId = routeParams.get('messagesRoomId')?.trim() || ''

  const socketRef =
    useRef(null)

  const activeRoomRef =
    useRef('')

  /* YHU_ACADEMY_A09_THREAD_LOADING_TIMER_GUARD */
  const threadLoadingTimerRef = useRef(null)

  const sendPendingRoomRef =
    useRef('')

  const bottomRef =
    useRef(null)

  const [
    rooms,
    setRooms,
  ] = useState([])

  const [
    roomsLoading,
    setRoomsLoading,
  ] = useState(true)

  const [
    activeTab,
    setActiveTab,
  ] = useState(
    () =>
      readMessagesTab(),
  )

  const [
    activeRoomId,
    setActiveRoomId,
  ] = useState('')

  const [
    messages,
    setMessages,
  ] = useState([])

  const [
    threadLoading,
    setThreadLoading,
  ] = useState(false)

  const [
    connected,
    setConnected,
  ] = useState(false)

  const [
    composer,
    setComposer,
  ] = useState('')

  const [
    attachment,
    setAttachment,
  ] = useState(null)

  const [
    uploadBusy,
    setUploadBusy,
  ] = useState(false)

  const [
    sendBusy,
    setSendBusy,
  ] = useState(false)

  const [
    roomActionBusy,
    setRoomActionBusy,
  ] = useState('')

  const [
    messageActionBusy,
    setMessageActionBusy,
  ] = useState('')

  const [
    newMessageOpen,
    setNewMessageOpen,
  ] = useState(false)
  const newRoomDialog = useRef(null)
  const newRoomTitleId = useId()

  useLayoutEffect(() => {
    if (!newMessageOpen) return
    const dialog = newRoomDialog.current
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [newMessageOpen])

  const [
    memberQuery,
    setMemberQuery,
  ] = useState('')

  const [
    memberResults,
    setMemberResults,
  ] = useState([])

  const [
    memberSearchBusy,
    setMemberSearchBusy,
  ] = useState(false)

  const [
    selectedMembers,
    setSelectedMembers,
  ] = useState([])

  const [
    groupName,
    setGroupName,
  ] = useState('')

  const [
    createRoomBusy,
    setCreateRoomBusy,
  ] = useState(false)

  const closeNewConversation = () => {
    setNewMessageOpen(false)
    setSelectedMembers([])
    setMemberQuery('')
    setMemberResults([])
    setMemberSearchBusy(false)
    setGroupName('')
  }

  const filteredRooms =
    useMemo(
      () =>
        rooms.filter(
          (room) =>
            room.type ===
            activeTab,
        ),
      [
        rooms,
        activeTab,
      ],
    )

  const activeRoom =
    useMemo(
      () =>
        rooms.find(
          (room) =>
            room.roomId ===
            activeRoomId,
        ) ||
        null,
      [
        rooms,
        activeRoomId,
      ],
    )

  const loadRooms =
    useCallback(
      async (
        silent = false,
      ) => {
        if (!silent) {
          setRoomsLoading(true)
        }

        try {
          const result =
            await apiFetch(
              '/api/realtime/rooms',
              {
                method:
                  'GET',
                cache:
                  'no-store',
              },
            )

          const nextRooms =
            safeArray(
              result?.rooms,
            )
              .filter(room => room?.room_scope !== 'universal')
              .map(
                normalizeRoom,
              )
              .filter(
                (room) =>
                  room.roomId &&
                  !room.isHidden,
              )

          setRooms(
            nextRooms,
          )

          return nextRooms
        } catch (
          roomError
        ) {
          onToast?.(
            roomError?.message ||
              'Failed to load conversations.',
            'error',
          )

          return []
        } finally {
          if (!silent) {
            setRoomsLoading(
              false,
            )
          }
        }
      },
      [onToast],
    )

  useEffect(() => {
    startTransition(() => { void loadRooms() })
  }, [loadRooms])

  useEffect(() => {
    activeRoomRef.current =
      activeRoomId
  }, [activeRoomId])

  useEffect(() => {
    writeMessagesTab(
      activeTab,
    )

    if (
      activeRoom &&
      activeRoom.type !==
        activeTab
    ) {
      activeRoomRef.current =
        ''

      startTransition(() => {
        setActiveRoomId('')
        setMessages([])
      })
    }
  }, [
    activeTab,
    activeRoom,
  ])

  const reportSocketError = useEffectEvent(
    (message, kind) => onToast?.(message, kind)
  )

  useEffect(() => {
    const socket =
      io({
        withCredentials:
          true,

        transports: [
          'websocket',
          'polling',
        ],

        auth:
          authToken()
            ? {
                token:
                  authToken(),
              }
            : {},
      })

    socketRef.current =
      socket

    const handleConnect =
      () => {
        setConnected(true)

        if (
          activeRoomRef.current
        ) {
          socket.emit(
            'joinRoom',
            activeRoomRef.current,
          )
        }
      }

    const handleDisconnect =
      () => {
        setConnected(false)
      }

    const handleHistory =
      (payload = {}) => {
        const incoming =
          Array.isArray(payload)
            ? payload
            : safeArray(
                payload?.messages,
              )

        const payloadRoomId =
          Array.isArray(payload)
            ? activeRoomRef.current
            : getMessageRoomId(
                payload,
              ) ||
              activeRoomRef.current

        if (
          !activeRoomRef.current ||
          (payloadRoomId &&
            payloadRoomId !== activeRoomRef.current)
        ) {
          return
        }

        setMessages(
          incoming,
        )

        setThreadLoading(
          false,
        )
      }

    const handleMessage =
      (message = {}) => {
        if (message.room_scope === 'universal') return
        const incomingRoomId =
          getMessageRoomId(
            message,
          )

        if (
          incomingRoomId &&
          incomingRoomId ===
            activeRoomRef.current
        ) {
          setMessages(
            (current) =>
              mergeMessage(
                current,
                message,
              ),
          )

          void apiFetch(
            `/api/realtime/rooms/${encodeURIComponent(
              incomingRoomId,
            )}/read`,
            {
              method:
                'POST',
            },
          ).catch(
            () => {},
          )
        }

        void loadRooms(
          true,
        )
      }

    const handleDeleted =
      (payload = {}) => {
        const id =
          clean(
            typeof payload ===
              'string'
              ? payload
              : payload.id ||
                  payload.messageId,
          )

        if (!id) return

        setMessages(
          (current) =>
            current.filter(
              (message) =>
                getMessageId(
                  message,
                ) !== id,
            ),
        )
      }

    const handleEdited =
      (payload = {}) => {
        const id =
          clean(
            payload.id ||
              payload.messageId,
          )

        const text =
          clean(payload.text)

        if (!id || !text) return

        setMessages(
          (current) =>
            current.map(
              (message) =>
                getMessageId(message) === id
                  ? {
                      ...message,
                      text,
                      body: text,
                    }
                  : message,
            ),
        )
      }

    const handleHiddenForMe =
      (payload = {}) => {
        const id =
          clean(
            typeof payload === 'string'
              ? payload
              : payload.id ||
                  payload.messageId,
          )

        if (!id) return

        setMessages(
          (current) =>
            current.filter(
              (message) =>
                getMessageId(message) !== id,
            ),
        )
      }

    const handleSocketRoomError = async (payload = {}) => {
      const deniedRoomId = clean(payload.roomId || payload.room_id)
      if (!deniedRoomId || deniedRoomId !== activeRoomRef.current) return

      if (threadLoadingTimerRef.current !== null) {
        window.clearTimeout(threadLoadingTimerRef.current)
        threadLoadingTimerRef.current = null
      }

      setMessages([])
      setThreadLoading(false)
      setComposer('')
      setAttachment(null)

      const refreshedRooms = await loadRooms(true)
      if (deniedRoomId !== activeRoomRef.current) return

      const currentRoom = refreshedRooms.find(
        room => room.roomId === deniedRoomId,
      )
      if (currentRoom?.isBlockedByMe === true) return

      activeRoomRef.current = ''
      setActiveRoomId('')
      reportSocketError(payload.message || 'Failed to load this conversation.', 'error')
    }

    const handleMessageError =
      (payload = {}) => {
        reportSocketError(
          payload?.message ||
            'Message action failed.',
          'error',
        )

        setMessageActionBusy('')
      }

    const handleSendMessageError =
      (payload = {}) => {
        const roomId =
          getMessageRoomId(
            payload,
          )

        /*
         * Ack-driven sends already surface their own error.
         * Ignore the matching socket error while that send
         * is still pending.
         */
        if (
          roomId &&
          sendPendingRoomRef.current ===
            roomId
        ) {
          return
        }

        if (
          roomId &&
          activeRoomRef.current &&
          roomId !==
            activeRoomRef.current
        ) {
          return
        }

        setSendBusy(false)

        reportSocketError(
          payload?.message ||
            'Message could not be sent.',
          'error',
        )
      }

    const handleRoomStateUpdated =
      async (
        payload = {},
      ) => {
        const id =
          clean(
            payload.roomId ||
              payload.room_id ||
              payload?.room?.id ||
              payload?.room
                ?.roomId,
          )

        if (
          payload?.room &&
          typeof payload.room ===
            'object'
        ) {
          if (payload.room.room_scope === 'universal') return
          const updated =
            normalizeRoom(
              payload.room,
            )

          if (
            updated.roomId
          ) {
            setRooms(
              (current) => {
                const exists =
                  current.some(
                    (room) =>
                      room.roomId ===
                      updated.roomId,
                  )

                if (!exists) {
                  return [
                    updated,
                    ...current,
                  ]
                }

                return current.map(
                  (room) =>
                    room.roomId ===
                    updated.roomId
                      ? {
                          ...room,
                          ...updated,
                          recipientId: updated.recipientId || (updated.type === 'dm' ? room.recipientId : ''),
                          avatarSources: academyInboxAvatarPatchSources(payload.room, room.avatarSources),
                        }
                      : room,
                )
              },
            )
          }
        }

        /*
         * Canonical refresh keeps unread counts,
         * restrictions, blocks and room metadata
         * synchronized with the backend.
         */
        await loadRooms(
          true,
        )

        if (
          id &&
          id ===
            activeRoomRef.current
        ) {
          setThreadLoading(
            false,
          )
        }
      }

    const handleRoomAccessUpdated =
      async (
        payload = {},
      ) => {
        const roomId =
          clean(
            payload.roomId ||
              payload.room_id,
          )

        const blockedUserIds =
          safeArray(
            payload.blockedUserIds ||
              payload.blocked_user_ids,
          )
            .map(clean)
            .filter(Boolean)

        const me =
          viewerId()

        const blockedCurrentUser =
          Boolean(
            payload.blocked === true &&
              me &&
              blockedUserIds.includes(
                me,
              ),
          )

        if (
          blockedCurrentUser &&
          roomId &&
          roomId ===
            activeRoomRef.current
        ) {
          activeRoomRef.current =
            ''

          setActiveRoomId('')
          setMessages([])
          setComposer('')
          setAttachment(null)

          reportSocketError(
            'This conversation is no longer available.',
            'error',
          )
        }

        await loadRooms(
          true,
        )
      }

    const handleUpvoted =
      (payload = {}) => {
        const id =
          clean(
            payload.id ||
              payload.messageId,
          )

        if (!id) return

        setMessages(
          (current) =>
            current.map(
              (message) =>
                getMessageId(
                  message,
                ) === id
                  ? {
                      ...message,
                      upvotes:
                        payload.upvotes ??
                        message.upvotes,
                    }
                  : message,
            ),
        )
      }

    socket.on(
      'connect',
      handleConnect,
    )

    socket.on(
      'disconnect',
      handleDisconnect,
    )

    socket.on(
      'chatHistory',
      handleHistory,
    )

    socket.on('socketRoomError', handleSocketRoomError)

    socket.on(
      'receiveMessage',
      handleMessage,
    )

    socket.on(
      'messageDeleted',
      handleDeleted,
    )

    socket.on(
      'messageEdited',
      handleEdited,
    )

    socket.on(
      'messageHiddenForMe',
      handleHiddenForMe,
    )

    socket.on(
      'messageEditError',
      handleMessageError,
    )

    socket.on(
      'messageHideError',
      handleMessageError,
    )

    socket.on(
      'messageDeleteError',
      handleMessageError,
    )

    socket.on(
      'sendMessageError',
      handleSendMessageError,
    )

    socket.on(
      'roomAccessUpdated',
      handleRoomAccessUpdated,
    )

    socket.on(
      'academyRoomStateUpdated',
      handleRoomStateUpdated,
    )

    socket.on(
      'messageUpvoted',
      handleUpvoted,
    )

    return () => {
      socket.off(
        'connect',
        handleConnect,
      )

      socket.off(
        'disconnect',
        handleDisconnect,
      )

      socket.off(
        'chatHistory',
        handleHistory,
      )

      socket.off('socketRoomError', handleSocketRoomError)

      socket.off(
        'receiveMessage',
        handleMessage,
      )

      socket.off(
        'messageDeleted',
        handleDeleted,
      )

      socket.off(
        'messageEdited',
        handleEdited,
      )

      socket.off(
        'messageHiddenForMe',
        handleHiddenForMe,
      )

      socket.off(
        'messageEditError',
        handleMessageError,
      )

      socket.off(
        'messageHideError',
        handleMessageError,
      )

      socket.off(
        'messageDeleteError',
        handleMessageError,
      )

      socket.off(
        'sendMessageError',
        handleSendMessageError,
      )

      socket.off(
        'roomAccessUpdated',
        handleRoomAccessUpdated,
      )

      socket.off(
        'academyRoomStateUpdated',
        handleRoomStateUpdated,
      )

      socket.off(
        'messageUpvoted',
        handleUpvoted,
      )

      socket.disconnect()

      socketRef.current =
        null
    }
  }, [loadRooms])

  useEffect(() => {
    bottomRef.current
      ?.scrollIntoView({
        block: 'end',
      })
  }, [messages])

  useEffect(() => {
    const query =
      clean(memberQuery)

    if (
      !newMessageOpen || query.length < 2 ||
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        query,
      )
    ) {
      return undefined
    }

    /* YHU_ACADEMY_A07_MEMBER_SEARCH_ABORT_GUARD */
    const controller = new AbortController()

    const timer =
      window.setTimeout(
        async () => {
          if (controller.signal.aborted) return

          setMemberSearchBusy(
            true,
          )

          try {
            const result =
              await apiFetch(
                `/api/academy/community/members?limit=24&query=${encodeURIComponent(
                  query,
                )}`,
                {
                  method:
                    'GET',
                  signal: controller.signal,
                },
              )

            if (controller.signal.aborted) return

            setMemberResults(
              safeArray(
                result?.members,
              ),
            )
          } catch {
            if (controller.signal.aborted) return

            setMemberResults(
              [],
            )
          } finally {
            if (!controller.signal.aborted) {
              setMemberSearchBusy(false)
            }
          }
        },
        250,
      )

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [memberQuery, newMessageOpen])

  useEffect(() => {
    return () => {
      if (threadLoadingTimerRef.current !== null) {
        window.clearTimeout(threadLoadingTimerRef.current)
        threadLoadingTimerRef.current = null
      }
    }
  }, [])

  const openRoom =
    async (room) => {
      const id =
        getRoomId(room)

      if (!id) return

      activeRoomRef.current =
        id

      /* YHU_ACADEMY_MESSAGE_THREAD_TAB_PARITY */
      setActiveTab(room.type === 'group' ? 'group' : 'dm')
      setActiveRoomId(id)
      /* YHU_ACADEMY_PROFILE_FULL_RETURN_PARITY: original conversation return */
      try {
        const last = JSON.parse(
          sessionStorage.getItem(
            'yh_academy_last_non_profile_view_v2'
          ) || '{}'
        ) || {}

        sessionStorage.setItem(
          'yh_academy_last_non_profile_view_v2',
          JSON.stringify({
            ...last,
            sourceView: 'messages',
            activeRoomId: id,
            updatedAt: new Date().toISOString(),
          }),
        )
      } catch { /* Optional browser storage unavailable; continue without persistence. */ }

      setMessages([])
      setThreadLoading(
        true,
      )

      if (threadLoadingTimerRef.current !== null) {
        window.clearTimeout(threadLoadingTimerRef.current)
        threadLoadingTimerRef.current = null
      }

      socketRef.current?.emit(
        'joinRoom',
        id,
      )

      try {
        await apiFetch(
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/read`,
          {
            method:
              'POST',
          },
        )
      } catch { /* Preserve existing non-throwing fallback behavior. */ }

      setRooms(
        (current) =>
          current.map(
            (item) =>
              item.roomId ===
              id
                ? {
                    ...item,
                    unreadCount:
                      0,
                  }
                : item,
          ),
      )

      threadLoadingTimerRef.current = window.setTimeout(
        () => {
          threadLoadingTimerRef.current = null
          if (activeRoomRef.current !== id) return
          setThreadLoading(false)
        },
        2500,
      )
    }

  // Old Dashboard links and profile actions point here. Only open a room the
  // authenticated inbox has returned; do not join a room from the URL alone.
  useEffect(() => {
    if (!routeRoomId || roomsLoading) return
    const targetRoom = rooms.find(room => room.roomId === routeRoomId)
    const timer = window.setTimeout(() => {
      if (!targetRoom) return
      const next = new URLSearchParams(routeParams)
      next.delete('messagesRoomId')
      setRouteParams(next, { replace: true })
      if (activeRoomRef.current !== routeRoomId) void openRoom(targetRoom)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [routeRoomId, routeParams, rooms, roomsLoading, setRouteParams])

  useEffect(() => {
    if (!rooms.length) {
      return
    }

    let targetRoomId = ''

    try {
      targetRoomId =
        sessionStorage.getItem(
          'yh_academy_open_message_room_id',
        ) || ''


    } catch { /* Optional browser storage unavailable; continue without persistence. */ }

    if (!targetRoomId) {
      return
    }

    const targetRoom =
      rooms.find(
        (room) =>
          room.roomId ===
          targetRoomId,
      )

    if (targetRoom) {
      const timer = window.setTimeout(() => {
        try {
          const currentTarget = sessionStorage.getItem(
            'yh_academy_open_message_room_id',
          )

          if (currentTarget !== targetRoomId) return

          sessionStorage.removeItem(
            'yh_academy_open_message_room_id',
          )
        } catch {
          return
        }

        void openRoom(targetRoom)
      }, 0)

      return () => window.clearTimeout(timer)
    }
  }, [rooms])

  const uploadFile =
    async (file) => {
      if (!file) return

      if (
        file.size >
        MAX_ATTACHMENT_BYTES
      ) {
        onToast?.(
          'File must be 50MB or smaller.',
          'error',
        )

        return
      }

      setUploadBusy(true)

      try {
        const token =
          authToken()

        const response =
          await fetch(
            '/api/academy/messages/uploads',
            {
              method:
                'POST',

              credentials:
                'include',

              headers: {
                ...(token
                  ? {
                      Authorization:
                        `Bearer ${token}`,
                    }
                  : {}),

                'Content-Type':
                  file.type ||
                  'application/octet-stream',

                'X-File-Name':
                  encodeURIComponent(
                    file.name ||
                      'upload',
                  ),

                'X-File-Mime':
                  file.type ||
                  'application/octet-stream',

                'X-File-Size':
                  String(
                    file.size ||
                      0,
                  ),
              },

              body: file,
            },
          )

        const result =
          await response
            .json()
            .catch(
              () => ({}),
            )

        if (
          !response.ok ||
          result?.success !==
            true ||
          !result?.attachment
            ?.url
        ) {
          throw new Error(
            result?.message ||
              'Failed to upload message file.',
          )
        }

        setAttachment(
          result.attachment,
        )
      } catch (
        uploadError
      ) {
        onToast?.(
          uploadError?.message ||
            'Failed to upload message file.',
          'error',
        )
      } finally {
        setUploadBusy(false)
      }
    }

  const sendMessage =
    async (event) => {
      event?.preventDefault?.()

      if (
        sendBusy ||
        !activeRoom
      ) {
        return
      }

      const text =
        clean(composer)

      const hasAttachment =
        Boolean(
          attachment?.url,
        )

      if (
        !text &&
        !hasAttachment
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
          'Realtime socket is not ready yet. Refresh and try again.',
          'error',
        )

        return
      }

      setSendBusy(true)

      const id =
        activeRoom.roomId

      sendPendingRoomRef.current =
        id

      const clientMessageId =
        createClientMessageId(
          id,
        )

      const names =
        Array.from(
          new Set([
            viewerName(),
            ...safeArray(
              activeRoom.participantNames,
            ),
          ]),
        ).filter(Boolean)

      const memberIds =
        Array.from(
          new Set(
            safeArray(
              activeRoom.memberIds,
            ).filter(Boolean),
          ),
        )

      const payload = {
        roomId: id,
        room: id,

        roomName:
          activeRoom.name,

        text:
          text ||
          (hasAttachment
            ? `📎 ${
                attachment.originalName ||
                'Attachment'
              }`
            : ''),

        attachment:
          hasAttachment
            ? attachment
            : null,

        author:
          viewerName(),

        authorId:
          viewerId(),

        initial:
          viewerName()
            .charAt(0)
            .toUpperCase(),

        avatar:
          viewerAvatar(),

        time:
          `Today at ${new Date().toLocaleTimeString(
            [],
            {
              hour:
                '2-digit',
              minute:
                '2-digit',
            },
          )}`,

        type:
          activeRoom.type,

        privacy:
          'private',

        participants:
          names,

        memberNames:
          names,

        memberIds,

        recipientName:
          activeRoom.type ===
          'dm'
            ? activeRoom.name
            : '',

        recipientId:
          activeRoom.type ===
          'dm'
            ? activeRoom.recipientId
            : '',

        clientMessageId,
        client_message_id:
          clientMessageId,
      }

      try {
        const ack =
          await new Promise(
            (
              resolve,
              reject,
            ) => {
              let settled =
                false

              const timeout =
                window.setTimeout(
                  () => {
                    if (
                      settled
                    ) {
                      return
                    }

                    settled =
                      true

                    reject(
                      new Error(
                        'Message delivery timed out. Your draft was kept.',
                      ),
                    )
                  },
                  15000,
                )

              socket.emit(
                'sendMessage',
                payload,
                (
                  result = {},
                ) => {
                  if (
                    settled
                  ) {
                    return
                  }

                  settled =
                    true

                  window.clearTimeout(
                    timeout,
                  )

                  if (
                    result?.success !==
                    true
                  ) {
                    reject(
                      new Error(
                        result?.message ||
                          'Message could not be sent.',
                      ),
                    )

                    return
                  }

                  resolve(
                    result,
                  )
                },
              )
            },
          )

        const confirmed =
          ack?.message &&
          typeof ack.message ===
            'object'
            ? ack.message
            : payload

        if (activeRoomRef.current === id) {
          setMessages(
            (current) =>
              mergeMessage(
                current,
                confirmed,
              ),
          )

          setComposer('')
          setAttachment(null)
        }

        await loadRooms(
          true,
        )
      } catch (
        sendError
      ) {
        onToast?.(
          sendError?.message ||
            'Message could not be sent.',
          'error',
        )
      } finally {
        if (
          sendPendingRoomRef.current ===
          id
        ) {
          sendPendingRoomRef.current =
            ''
        }

        setSendBusy(false)
      }
    }

  const runMessageAction =
    async (
      action,
      message,
    ) => {
      const id =
        getMessageId(message)

      const socket =
        socketRef.current

      if (!id || !socket?.connected) {
        onToast?.(
          'Realtime socket is not ready yet. Refresh and try again.',
          'error',
        )
        return
      }

      if (action === 'edit') {
        const currentText =
          getMessageText(message)

        const nextRaw =
          window.prompt(
            'Edit message',
            currentText,
          )

        if (nextRaw === null) return

        const nextText =
          clean(nextRaw)

        if (!nextText) {
          onToast?.(
            'Message cannot be empty.',
            'error',
          )
          return
        }

        setMessageActionBusy(
          `edit:${id}`,
        )

        socket.emit(
          'editMessage',
          {
            id,
            text: nextText,
          },
          (ack = {}) => {
            setMessageActionBusy('')

            if (ack?.success === false) {
              onToast?.(
                ack?.message ||
                  'Message edit failed.',
                'error',
              )
              return
            }

            setMessages(
              (current) =>
                current.map(
                  (item) =>
                    getMessageId(item) === id
                      ? {
                          ...item,
                          text: nextText,
                          body: nextText,
                        }
                      : item,
                ),
            )

            onToast?.(
              'Message edited.',
              'success',
            )
          },
        )

        return
      }

      if (action === 'unsend-me') {
        setMessageActionBusy(
          `hide:${id}`,
        )

        socket.emit(
          'hideMessageForMe',
          { id },
          (ack = {}) => {
            setMessageActionBusy('')

            if (ack?.success === false) {
              onToast?.(
                ack?.message ||
                  'Could not unsend this message for you.',
                'error',
              )
              return
            }

            setMessages(
              (current) =>
                current.filter(
                  (item) =>
                    getMessageId(item) !== id,
                ),
            )

            onToast?.(
              'Message removed for you.',
              'success',
            )
          },
        )

        return
      }

      if (action === 'unsend-everyone') {
        if (
          !window.confirm(
            'Unsend this message for everyone? This cannot be undone.',
          )
        ) {
          return
        }

        setMessageActionBusy(
          `delete:${id}`,
        )

        socket.emit(
          'deleteMessage',
          id,
          () => {
            setMessageActionBusy('')
          },
        )
      }
    }

  const applyRoomAction =
    async (
      action,
    ) => {
      if (!activeRoom) {
        return
      }

      const id =
        activeRoom.roomId

      const endpointMap = {
        mute:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/mute`,

        restrict:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/restrict`,

        unrestrict:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/restrict`,

        hide:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/hide`,

        block:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/block`,

        unblock:
          `/api/realtime/rooms/${encodeURIComponent(
            id,
          )}/block`,
      }

      const endpoint =
        endpointMap[action]

      if (!endpoint) return

      const bodyMap = {
        mute: {
          muted: true,
        },

        restrict: {
          restricted:
            true,
        },

        unrestrict: {
          restricted:
            false,
        },

        hide: {},

        block: {
          blocked: true,
        },

        unblock: {
          blocked:
            false,
        },
      }

      if (
        action === 'hide' &&
        !window.confirm(
          'Delete this conversation from your inbox?',
        )
      ) {
        return
      }

      setRoomActionBusy(
        action,
      )

      try {
        await apiFetch(
          endpoint,
          {
            method:
              'PATCH',

            body:
              JSON.stringify(
                bodyMap[
                  action
                ],
              ),
          },
        )

        const labels = {
          mute:
            'Conversation muted.',

          restrict:
            'User restricted. They can no longer send messages to you.',

          unrestrict:
            'User unrestricted. They can message you again.',

          hide:
            'Conversation deleted from your inbox only.',

          block:
            'User blocked. They can no longer contact you.',

          unblock:
            'User unblocked. They can contact you again.',
        }

        onToast?.(
          labels[action] ||
            'Conversation updated.',
          'success',
        )

        if (
          action === 'hide'
        ) {
          activeRoomRef.current =
            ''

          setActiveRoomId('')
          setMessages([])
        }

        await loadRooms()
      } catch (
        actionError
      ) {
        onToast?.(
          actionError?.message ||
            'Failed to update conversation.',
          'error',
        )
      } finally {
        setRoomActionBusy('')
      }
    }

  const createRoom =
    async (
      type,
    ) => {
      const recipientIds = selectedMembers.map(({ id }) => id)

      if (
        type === 'dm' &&
        recipientIds.length !==
          1
      ) {
        onToast?.(
          'Select one Academy member for a direct message.',
          'error',
        )

        return
      }

      if (
        type === 'group' &&
        recipientIds.length < 2
      ) {
        onToast?.(
          'Select at least two Academy members for a private group.',
          'error',
        )

        return
      }

      if (
        type === 'group' &&
        !clean(groupName)
      ) {
        onToast?.(
          'Enter a group name.',
          'error',
        )

        return
      }

      setCreateRoomBusy(
        true,
      )

      try {
        const payload =
          type === 'dm'
            ? {
                roomType:
                  'dm',

                targetUserId:
                  recipientIds[0],
              }
            : {
                roomType:
                  'group',

                name:
                  clean(
                    groupName,
                  ),

                memberUserIds:
                  recipientIds,
              }

        const result =
          await apiFetch(
            '/api/realtime/rooms',
            {
              method:
                'POST',

              body:
                JSON.stringify(
                  payload,
                ),
            },
          )

        const createdRoom =
          normalizeRoom(
            result?.room ||
              {},
          )

        if (
          !createdRoom.roomId
        ) {
          throw new Error(
            type === 'dm'
              ? 'Failed to create direct message room.'
              : 'Failed to create private group.',
          )
        }

        const nextRooms =
          await loadRooms(
            true,
          )

        const room =
          nextRooms.find(
            (item) =>
              item.roomId ===
              createdRoom.roomId,
          ) ||
          createdRoom

        closeNewConversation()

        setActiveTab(
          type === 'group'
            ? 'group'
            : 'dm',
        )

        writeMessagesTab(
          type === 'group'
            ? 'group'
            : 'dm',
        )

        await openRoom(
          room,
        )

        onToast?.(
          type === 'dm'
            ? 'Direct message ready.'
            : 'Private group created.',
          'success',
        )
      } catch (
        createError
      ) {
        onToast?.(
          createError?.message ||
            'Failed to create conversation.',
          'error',
        )
      } finally {
        setCreateRoomBusy(
          false,
        )
      }
    }

  return (
    <section
      className="yh-dashboard-react-workspace yh-dashboard-react-academy-workspace"
      data-yh-dashboard-react-surface="academy-messages"
    >
      <div className="academy-messages-react-shell">
        <aside className={`academy-messages-react-inbox ${
          activeRoom
            ? 'has-active-room'
            : ''
        }`}>
          <div className="academy-messages-react-inbox-head">
            <div>
              <div className="academy-profile-card-kicker"><YHUText value={"The Academy"} /></div>

              <h2><YHUText value={"Messages"} /></h2>

              <small>
                {connected
                  ? yhuReviewedCopy("Realtime connected")
                  : yhuReviewedCopy("Connecting realtime...")}
              </small>
            </div>

            <div className="academy-messages-head-actions">
              <button
                type="button"
                className="academy-messages-icon-button"
                aria-label={memberUiCopy("New conversation")}
                title={yhuReviewedCopy("New conversation")}
                onClick={() =>
                  setNewMessageOpen(
                    true,
                  )
                }
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              </button>

              <button
                type="button"
                className="academy-messages-icon-button"
                aria-label={memberUiCopy("Refresh conversations")}
                title={yhuReviewedCopy("Refresh conversations")}
                disabled={roomsLoading}
                aria-busy={roomsLoading}
                onClick={() =>
                  void loadRooms()
                }
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/></svg>
              </button>
            </div>
          </div>

          <div
            className="academy-messages-inbox-tabs"
            role="tablist"
            aria-label="Conversation type"
          >
            <button
              type="button"
              role="tab"
              className={`academy-messages-inbox-tab ${
                activeTab === 'dm'
                  ? 'is-active'
                  : ''
              }`}
              aria-selected={
                activeTab === 'dm'
                  ? 'true'
                  : 'false'
              }
              onClick={() =>
                setActiveTab(
                  'dm',
                )
              }
            ><YHUText value={"DMs"} /></button>

            <button
              type="button"
              role="tab"
              className={`academy-messages-inbox-tab ${
                activeTab === 'group'
                  ? 'is-active'
                  : ''
              }`}
              aria-selected={
                activeTab === 'group'
                  ? 'true'
                  : 'false'
              }
              onClick={() =>
                setActiveTab(
                  'group',
                )
              }
            ><YHUText value={"Groups"} /></button>
          </div>

          <div
            className="academy-messages-inbox-list"
            data-academy-active-message-tab={
              activeTab
            }
          >
            {roomsLoading &&
              !rooms.length && (
                <div className="academy-profile-empty-state"><YHUText value={"Loading conversations..."} /></div>
              )}

            {!roomsLoading &&
              !filteredRooms.length && (
                <div className="academy-profile-empty-state">
                  {activeTab ===
                  'group'
                    ? 'No group conversations yet. Create a group to see it here.'
                    : 'No direct messages yet. Start a DM to see it here.'}
                </div>
              )}

            {filteredRooms.map(
              (room) => (
                <div
                  className={`academy-messages-inbox-card yhu-room-card-with-profile ${
                    activeRoomId ===
                    room.roomId
                      ? 'is-active'
                      : ''
                  }`}
                  key={
                    room.roomId
                  }
                >
                  <button type="button" className="yhu-open-thread-hit-area"
                    aria-label={memberUiCopy("Open conversation") + ": " + room.name} onClick={() => void openRoom(room)} />
                  <MemberProfileLink memberId={room.type === 'dm' ? room.recipientId : ''} name={room.name}
                    returnTo={'/academy/messages?messagesRoomId=' + encodeURIComponent(room.roomId)}>
                    <AcademyInboxAvatar sources={room.avatarSources} />
                  </MemberProfileLink>

                  <span className="academy-messages-inbox-copy">
                    <strong>
                      <MemberProfileLink memberId={room.type === 'dm' ? room.recipientId : ''} name={room.name}
                        returnTo={'/academy/messages?messagesRoomId=' + encodeURIComponent(room.roomId)}>{room.name}</MemberProfileLink>
                    </strong>

                    <small>
                      {room.lastMessage
                        ? `${
                            room.lastMessageAuthor
                              ? `${room.lastMessageAuthor}: `
                              : ''
                          }${room.lastMessage}`
                        : room.type ===
                            'dm'
                          ? 'Direct message'
                          : 'Private group'}
                    </small>
                  </span>

                  <span className="academy-messages-inbox-meta">
                    <small>
                      {roomTime(
                        room,
                      )}
                    </small>

                    {room.unreadCount >
                      0 && (
                      <strong className="academy-sidebar-unread-badge">
                        {room.unreadCount >
                        99
                          ? '99+'
                          : room.unreadCount}
                      </strong>
                    )}
                  </span>
                </div>
              ),
            )}
          </div>
        </aside>

        <main className={`academy-messages-react-thread ${
          activeRoom
            ? 'is-open'
            : ''
        }`}>
          {!activeRoom ? (
            <div className="academy-messages-react-empty">
              <h3>
                Your inbox
              </h3>

              <p>
                Select a
                conversation from
                the inbox to open
                that private
                thread.
              </p>
            </div>
          ) : (
            <>
              <header className="academy-messages-thread-head">
                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--secondary academy-messages-mobile-back"
                  onClick={() => {
                    activeRoomRef.current =
                      ''

                    setActiveRoomId(
                      '',
                    )

                    setMessages([])
                  }}
                ><YHUText value={"← Inbox"} /></button>

                <div className="academy-messages-thread-identity">
                  <MemberProfileLink memberId={activeRoom.type === 'dm' ? activeRoom.recipientId : ''} name={activeRoom.name}
                    returnTo={'/academy/messages?messagesRoomId=' + encodeURIComponent(activeRoom.roomId)}
                    className="yhu-member-profile-link--message-person">
                    {activeRoom.type === 'dm' && <AcademyInboxAvatar sources={activeRoom.avatarSources} />}
                    <strong>{activeRoom.name}</strong>
                  </MemberProfileLink>
                  {' '}
                  <small>
                    {activeRoom.type ===
                    'dm'
                      ? 'Direct message'
                      : `${
                          activeRoom
                            .memberIds
                            .length ||
                          activeRoom
                            .participantNames
                            .length ||
                          0
                        } members`}
                  </small>
                </div>

                <div className="academy-lead-header-actions">
                  <button
                    type="button"
                    className="academy-ui-button academy-ui-button--secondary"
                    disabled={
                      Boolean(
                        roomActionBusy,
                      )
                    }
                    onClick={() =>
                      void applyRoomAction(
                        activeRoom.isRestrictedByMe
                          ? 'unrestrict'
                          : 'restrict',
                      )
                    }
                  >
                    {activeRoom.isRestrictedByMe
                      ? 'Unrestrict'
                      : 'Restrict'}
                  </button>

                  <button
                    type="button"
                    className="academy-ui-button academy-ui-button--secondary"
                    disabled={
                      Boolean(
                        roomActionBusy,
                      )
                    }
                    onClick={() =>
                      void applyRoomAction(
                        activeRoom.isBlockedByMe
                          ? 'unblock'
                          : 'block',
                      )
                    }
                  >
                    {activeRoom.isBlockedByMe
                      ? 'Unblock'
                      : 'Block'}
                  </button>

                  <button
                    type="button"
                    className="academy-ui-button academy-ui-button--secondary"
                    disabled={
                      Boolean(
                        roomActionBusy,
                      )
                    }
                    onClick={() =>
                      void applyRoomAction(
                        'hide',
                      )
                    }
                  ><YHUText value={"Delete"} /></button>
                </div>
              </header>

              <div className="academy-messages-thread-history">
                {threadLoading &&
                  !messages.length && (
                    <div className="academy-profile-empty-state">
                      Loading
                      messages...
                    </div>
                  )}

                {!threadLoading &&
                  !messages.length && (
                    <div className="academy-profile-empty-state">
                      This is the
                      beginning of
                      your private
                      history with{' '}
                      <strong>
                        {
                          activeRoom.name
                        }
                      </strong>
                      .
                    </div>
                  )}

                {messages.map(
                  (
                    message,
                    index,
                  ) => {
                    const own =
                      isOwnMessage(message, activeRoom)

                    const messageAttachment =
                      getAttachment(
                        message,
                      )

                    const actionMessageId = own ? getMessageId(message) : ''

                    return (
                      <article
                        className={`academy-message-bubble ${
                          own
                            ? 'is-own'
                            : 'is-other'
                        }${actionMessageId ? ' has-message-actions' : ''}`}
                        key={
                          getMessageId(
                            message,
                          ) ||
                          `${activeRoomId}-${index}`
                        }
                      >
                        {!own && (
                          <strong>
                            <MemberProfileLink memberId={getMessageProfileId(message, activeRoom)}
                              name={getMessageAuthor(message)} returnTo={'/academy/messages?messagesRoomId=' + encodeURIComponent(activeRoom.roomId)}>
                              {getMessageAuthor(message)}
                            </MemberProfileLink>
                          </strong>
                        )}

                        {getMessageText(
                          message,
                        ) && (
                          <p>
                            {getMessageText(
                              message,
                            )}
                          </p>
                        )}

                        <MessageAttachment
                          attachment={
                            messageAttachment
                          }
                        />

                        <small>
                          {getMessageDate(
                            message,
                          )}
                        </small>

                        {actionMessageId && (
                          <AcademyMessageActions
                            messageId={actionMessageId}
                            busy={messageActionBusy}
                            onAction={action => void runMessageAction(action, message)}
                          />
                        )}
                      </article>
                    )
                  },
                )}

                <div
                  ref={
                    bottomRef
                  }
                />
              </div>

              <form
                className="academy-messages-thread-composer"
                onSubmit={
                  sendMessage
                }
              >
                {attachment && (
                  <div className="academy-message-upload-preview">
                    <span>
                      📎{' '}
                      {clean(
                        attachment.originalName ||
                          attachment.name ||
                          'Attachment',
                      )}
                    </span>

                    <button
                      type="button"
                      className="academy-ui-button academy-ui-button--secondary"
                      onClick={() =>
                        setAttachment(
                          null,
                        )
                      }
                    ><YHUText value={"Remove"} /></button>
                  </div>
                )}

                <div className="academy-messages-composer-row">
                  <label className="academy-ui-button academy-ui-button--secondary">
                    {uploadBusy
                      ? 'Uploading...'
                      : '＋'}

                    <input
                      type="file"
                      hidden
                      disabled={
                        uploadBusy
                      }
                      onChange={(
                        event,
                      ) => {
                        const file =
                          event.target
                            .files?.[0]

                        if (file) {
                          void uploadFile(
                            file,
                          )
                        }

                        event.target.value =
                          ''
                      }}
                    />
                  </label>

                  <textarea
                    className="input-field"
                    rows="1"
                    value={
                      composer
                    }
                    disabled={
                      activeRoom.isBlocked ||
                      activeRoom.isBlockedByMe
                    }
                    placeholder={
                      activeRoom.isBlocked ||
                      activeRoom.isBlockedByMe
                        ? 'Messaging is unavailable for this conversation.'
                        : 'Message...'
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
                        void sendMessage(
                          event,
                        )
                      }
                    }}
                  />

                  <button
                    type="submit"
                    className="academy-ui-button academy-ui-button--primary"
                    disabled={
                      sendBusy ||
                      uploadBusy ||
                      activeRoom.isBlocked ||
                      activeRoom.isBlockedByMe
                    }
                  >
                    {sendBusy
                      ? yhuReviewedCopy("Sending...")
                      : yhuReviewedCopy("Send")}
                  </button>
                </div>
              </form>
            </>
          )}
        </main>
      </div>

      {newMessageOpen && (
        <dialog
          ref={newRoomDialog}
          className="academy-messages-new-room-modal"
          aria-labelledby={newRoomTitleId}
          onCancel={event => {
            event.preventDefault()
            if (!createRoomBusy) closeNewConversation()
          }}
          onClick={event => {
            if (event.target !== event.currentTarget || createRoomBusy) return
            const rect = event.currentTarget.getBoundingClientRect()
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) closeNewConversation()
          }}
        >
          <div className="academy-messages-new-room-body">
            <div className="academy-profile-card-kicker">
              Academy
              Messages
            </div>

            <h2 id={newRoomTitleId}><YHUText value={"New Conversation"} /></h2>

            <input
              className="input-field"
              value={
                memberQuery
              }
              aria-label={memberUiCopy("Search Academy members")}
              placeholder={memberUiCopy("Search Academy members...")}
              onChange={(event) => {
                const next = event.target.value
                setMemberQuery(next)
                const normalized = clean(next)
                setMemberResults([])
                setMemberSearchBusy(normalized.length >= 2 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
              }}
            />

            {selectedMembers.length > 0 && (
              <ul className="academy-messages-selected-members" aria-label={memberUiCopy("Selected members")}>
                {selectedMembers.map(({ id, label }) => (
                  <li key={id}>
                    <button
                      type="button"
                      className="academy-ui-button academy-ui-button--secondary"
                      aria-label={memberUiCopy("Remove") + ' ' + label}
                      disabled={createRoomBusy}
                      onClick={() => setSelectedMembers(current => current.filter(recipient => recipient.id !== id))}
                    >
                      <span dir="auto">{label}</span> <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {memberSearchBusy && <div role="status"><YHUText value="Searching..." /></div>}
            {!memberSearchBusy && memberResults.length > 0 && (
              <ul className="academy-messages-member-picker">
                {memberResults.map(
                  (member) => {
                    const id =
                      clean(
                        member.id ||
                          member.userId ||
                          member.user_id,
                      )

                    const selected =
                      selectedMembers.some(recipient => recipient.id === id)

                    if (!id) return null
                    const name = clean(member.display_name || member.displayName ||
                      member.fullName || member.full_name || member.username || 'Academy Member')
                    const username = clean(member.username).replace(/^@+/, '')
                    const handle = username && username.toLowerCase() !== name.replace(/^@+/, '').toLowerCase() ? '@' + username : ''
                    const recipientLabel = handle ? name + ' (' + handle + ')' : name

                    return (
                      <li key={id} className="academy-messages-member-result">
                        <MemberProfileLink memberId={id} name={recipientLabel} className="academy-messages-member-identity">
                          <AcademyInboxAvatar sources={academyInboxAvatarSources(member)} />
                          <span className="academy-messages-member-label">
                            <strong dir="auto">{name}</strong>
                            {handle && <small dir="auto">{handle}</small>}
                          </span>
                        </MemberProfileLink>
                        <button
                          type="button"
                          className="academy-ui-button academy-ui-button--secondary academy-messages-member-select"
                          aria-label={memberUiCopy("Select") + ' ' + recipientLabel}
                          aria-pressed={selected}
                          disabled={createRoomBusy}
                          onClick={() => setSelectedMembers(current => current.some(recipient => recipient.id === id)
                            ? current.filter(recipient => recipient.id !== id)
                            : [...current, { id, label: recipientLabel }])}
                        >
                          <YHUText value={selected ? 'Selected' : 'Select'} />
                        </button>
                      </li>
                    )
                  },
                )}
              </ul>
            )}

            {selectedMembers.length >=
              2 && (
              <input
                className="input-field"
                value={
                  groupName
                }
                placeholder="Private group name"
                onChange={(
                  event,
                ) =>
                  setGroupName(
                    event.target
                      .value,
                  )
                }
              />
            )}

            <div className="academy-messages-new-room-actions">
              <button
                type="button"
                className="academy-ui-button academy-ui-button--secondary"
                disabled={
                  createRoomBusy
                }
                onClick={closeNewConversation}
              ><YHUText value={"Cancel"} /></button>

              {selectedMembers.length ===
                1 && (
                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--primary"
                  disabled={
                    createRoomBusy
                  }
                  onClick={() =>
                    void createRoom(
                      'dm',
                    )
                  }
                >
                  {createRoomBusy
                    ? 'Opening...'
                    : yhuReviewedCopy("Start DM")}
                </button>
              )}

              {selectedMembers.length >=
                2 && (
                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--primary"
                  disabled={
                    createRoomBusy
                  }
                  onClick={() =>
                    void createRoom(
                      'group',
                    )
                  }
                >
                  {createRoomBusy
                    ? 'Creating...'
                    : 'Create Private Group'}
                </button>
              )}
            </div>
          </div>
        </dialog>
      )}
    </section>
  )
}
