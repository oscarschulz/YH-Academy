import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import AcademyLoungeDialog from './AcademyLoungeDialog.jsx'
import AcademyEndLiveDialog from './AcademyEndLiveDialog.jsx'
import { canEndAcademyLiveRoom } from './academyLiveRoomHost.js'
import { ACADEMY_LIVE_ROOM_MAX_AGE_MS as MAX_ROOM_AGE_MS, scheduleAcademyRoomExpiry } from './academyLiveRoomExpiry.js'
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  startTransition,
} from 'react'
import { io } from 'socket.io-client'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'

const RTC_CONFIG = {
  iceServers: [
    {
      urls:
        'stun:stun.l.google.com:19302',
    },
    {
      urls:
        'stun:stun1.l.google.com:19302',
    },
  ],
}

function clean(value = '') {
  return String(
    value ?? '',
  ).trim()
}

function safeArray(value) {
  return Array.isArray(value)
    ? value
    : []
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

const token = getStoredAuthToken

function currentUserId() {
  return clean(
    stored('yh_user_id') ||
      stored('yh_user_uid'),
  )
}

function displayName() {
  return clean(
    stored('yh_user_name') ||
      stored('yh_user_username') ||
      'YH Member',
  )
}

function roomId(room = {}) {
  return clean(
    room.id ||
      room.roomId ||
      room.room_id,
  )
}

function roomType(room = {}) {
  return clean(
    room.room_type ||
      room.roomType ||
      room.type ||
      'voice',
  ).toLowerCase()
}

function roomStatus(room = {}) {
  return clean(
    room.status ||
      room.room_status ||
      'live',
  ).toLowerCase()
}

function roomStartedAt(
  room = {},
) {
  const raw =
    room.started_at ||
    room.startedAt ||
    room.created_at ||
    room.createdAt ||
    ''

  const time =
    new Date(raw).getTime()

  return Number.isFinite(
    time,
  )
    ? time
    : 0
}

function isJoinable(
  room = {},
) {
  if (
    roomType(room) !==
    'voice'
  ) {
    return false
  }

  if (
    roomStatus(room) !==
    'live'
  ) {
    return false
  }

  if (
    room.ended_at ||
    room.endedAt
  ) {
    return false
  }

  const started =
    roomStartedAt(room)

  if (
    started &&
    Date.now() -
      started >=
      MAX_ROOM_AGE_MS
  ) {
    return false
  }

  return true
}

function hostName(room = {}) {
  return clean(
    room.host_user_name ||
      room.hostUserName ||
      room.host_name ||
      room.hostName ||
      'YH Member',
  )
}

function participantCount(room = {}) {
  const count = Number(room.participant_count ?? room.participantCount ?? room.participants_count ?? 0)
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
}

/* YHU_ACADEMY_A14_STAGE_CHAT_ORIGINAL_PARITY */
function stageRoomId(message = {}) {
  return clean(message?.roomId || message?.room_id || message?.room)
}

function stageMessageId(message = {}) {
  return clean(message?.id || message?.messageId)
}

function stageClientId(message = {}) {
  return clean(message?.clientMessageId || message?.client_message_id)
}

function mergeStageMessage(existing, next) {
  const id = stageMessageId(next)
  const client = stageClientId(next)
  const index = existing.findIndex((item) =>
    (id && stageMessageId(item) === id) ||
    (client && (
      stageClientId(item) === client ||
      stageMessageId(item) === client
    )) ||
    (id && stageClientId(item) === id)
  )

  if (index < 0) return [...existing, next]
  return existing.map((item, i) =>
    i === index ? { ...item, ...next } : item
  )
}

function connectAcademyVoiceSocket(authToken, nativeRuntime) {
  const options = {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    auth: authToken ? { token: authToken } : {},
  }
  // Imported Socket.IO does not go through the Capacitor window.io bridge.
  const nativeOrigin = nativeRuntime?.isNativeApp?.() === true
    ? nativeRuntime.productionOrigin
    : undefined
  return nativeOrigin
    ? io(nativeOrigin, { ...options, tryAllTransports: true })
    : io(options)
}

export default function AcademyVoiceWorkspace({
  onToast,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const socketRef =
    useRef(null)

  const streamRef =
    useRef(null)

  /* YHU_ACADEMY_A11_VOICE_MIC_REQUEST_LIFECYCLE_GUARD */
  const mediaRequestRef = useRef(null)
  const mediaGenerationRef = useRef(0)
  const mediaMountedRef = useRef(true)

  const peersRef =
    useRef(new Map())

  const pendingIceRef = useRef(new Map())

  const audioRefs =
    useRef(new Map())

  const peerMutedRef =
    useRef(new Map())

  const audioBankRef =
    useRef(null)

  const activeRoomRef =
    useRef(null)

  const stageEpochRef = useRef(0)
  const stageTimersRef = useRef(new Set())
  const stageHistoryRef = useRef(null)
  const [stageMessages, setStageMessages] = useState([])
  const [stageDraft, setStageDraft] = useState('')
  const [stageSending, setStageSending] = useState(0)

  const mutedRef =
    useRef(false)

  const [
    rooms,
    setRooms,
  ] = useState([])

  const [
    loading,
    setLoading,
  ] = useState(true)

  const [
    connected,
    setConnected,
  ] = useState(false)

  const [
    signalingJoined,
    setSignalingJoined,
  ] = useState(false)

  const [
    mutedPeerCount,
    setMutedPeerCount,
  ] = useState(0)

  const [
    activeRoom,
    setActiveRoom,
  ] = useState(null)

  const [
    joiningRoomId,
    setJoiningRoomId,
  ] = useState('')

  const [
    muted,
    setMuted,
  ] = useState(false)

  const [
    createOpen,
    setCreateOpen,
  ] = useState(false)

  const [
    createBusy,
    setCreateBusy,
  ] = useState(false)

  const [
    title,
    setTitle,
  ] = useState('')

  const [
    topic,
    setTopic,
  ] = useState('')

  const [
    ending,
    setEnding,
  ] = useState(false)
  const endRequestRef = useRef(false)
  const [confirmEndId, setConfirmEndId] = useState(null)

  const [
    leaving,
    setLeaving,
  ] = useState(false)

  useEffect(() => {
    const node = stageHistoryRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [stageMessages])

  const resetStageChat = useCallback(() => {
    stageEpochRef.current += 1
    for (const timer of stageTimersRef.current) {
      window.clearTimeout(timer)
    }
    stageTimersRef.current.clear()
    setStageMessages([])
    setStageDraft('')
    setStageSending(0)
  }, [])

  const isHost = canEndAcademyLiveRoom(activeRoom, getStoredAuthToken())
  const activeId = roomId(activeRoom || {})
  useEffect(() => {
    if (!isHost || confirmEndId !== activeId) setConfirmEndId(null)
  }, [activeId, isHost, confirmEndId])

  const listedRoom = activeId ? rooms.find((room) => roomId(room) === activeId) : null

  const closePeer =
    useCallback(
      (peerSocketId) => {
        const id =
          clean(
            peerSocketId,
          )

        if (!id) return

        pendingIceRef.current.delete(id)

        const pc =
          peersRef.current.get(
            id,
          )

        if (pc) {
          try {
            pc.onicecandidate =
              null

            pc.ontrack =
              null

            pc.onconnectionstatechange =
              null

            pc.close()
          } catch { /* Preserve existing non-throwing fallback behavior. */ }

          peersRef.current.delete(
            id,
          )
        }

        const audio =
          audioRefs.current.get(
            id,
          )

        if (audio) {
          try {
            audio.pause()
            audio.srcObject =
              null
            audio.remove()
          } catch { /* Preserve existing non-throwing fallback behavior. */ }

          audioRefs.current.delete(
            id,
          )
        }

        if (
          peerMutedRef.current.has(
            id,
          )
        ) {
          peerMutedRef.current.delete(
            id,
          )

          setMutedPeerCount(
            Array.from(
              peerMutedRef.current.values(),
            ).filter(Boolean)
              .length,
          )
        }
      },
      [],
    )

  const stopLocalStream =
    useCallback(() => {
      mediaGenerationRef.current += 1
      mediaRequestRef.current = null

      const stream =
        streamRef.current

      if (stream) {
        safeArray(
          stream.getTracks?.(),
        ).forEach(
          (track) => {
            try {
              track.stop()
            } catch { /* Preserve existing non-throwing fallback behavior. */ }
          },
        )
      }

      streamRef.current =
        null
    }, [])

  const cleanupRtc =
    useCallback(
      ({
        emitLeave = false,
      } = {}) => {
        const currentRoom =
          activeRoomRef.current

        const id =
          roomId(
            currentRoom ||
              {},
          )

        if (
          emitLeave &&
          id &&
          socketRef.current
            ?.connected
        ) {
          socketRef.current.emit(
            'academyVoice:leave',
            {
              roomId: id,
            },
          )
        }

        Array.from(
          peersRef.current.keys(),
        ).forEach(
          closePeer,
        )
        pendingIceRef.current.clear()

        stopLocalStream()

        activeRoomRef.current =
          null

        mutedRef.current =
          false

        peerMutedRef.current.clear()

        setMuted(false)

        setMutedPeerCount(0)

        setSignalingJoined(
          false,
        )
      },
      [
        closePeer,
        stopLocalStream,
      ],
    )

  const ensureLocalStream =
    useCallback(async () => {
      const existing = streamRef.current

      if (
        existing?.getAudioTracks?.().some(
          (track) => track.readyState === 'live',
        )
      ) {
        return existing
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Microphone access is not supported on this device.',
        )
      }

      if (mediaRequestRef.current) {
        return mediaRequestRef.current
      }

      const generation = mediaGenerationRef.current

      const request = navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      }).then((stream) => {
        if (
          !mediaMountedRef.current ||
          mediaGenerationRef.current !== generation
        ) {
          safeArray(stream.getTracks?.()).forEach((track) => {
            try {
              track.stop()
            } catch { /* Preserve existing non-throwing fallback behavior. */ }
          })

          throw new Error(
            'Microphone request was cancelled.',
          )
        }

        streamRef.current = stream

        stream.getAudioTracks().forEach((track) => {
          track.enabled = !mutedRef.current
        })

        return stream
      })

      mediaRequestRef.current = request

      try {
        return await request
      } finally {
        if (mediaRequestRef.current === request) {
          mediaRequestRef.current = null
        }
      }
    }, [])

  const attachRemoteStream =
    useCallback(
      (
        peerSocketId,
        stream,
      ) => {
        const id =
          clean(
            peerSocketId,
          )

        if (
          !id ||
          !stream
        ) {
          return
        }

        let audio =
          audioRefs.current.get(
            id,
          )

        if (!audio) {
          audio =
            document.createElement(
              'audio',
            )

          audio.autoplay =
            true

          audio.playsInline =
            true

          audio.setAttribute(
            'data-academy-voice-peer',
            id,
          )

          audioBankRef.current?.appendChild(
            audio,
          )

          audioRefs.current.set(
            id,
            audio,
          )
        }

        if (
          audio.srcObject !==
          stream
        ) {
          audio.srcObject =
            stream
        }

        audio
          .play()
          .catch(() => {})
      },
      [],
    )

  const createPeer =
    useCallback(
      (peerSocketId) => {
        const id =
          clean(
            peerSocketId,
          )

        if (!id) {
          throw new Error(
            'Missing peer socket id.',
          )
        }

        const existing =
          peersRef.current.get(
            id,
          )

        if (existing) {
          return existing
        }

        const pc =
          new RTCPeerConnection(
            RTC_CONFIG,
          )

        const localStream =
          streamRef.current

        localStream
          ?.getAudioTracks?.()
          .forEach(
            (track) => {
              pc.addTrack(
                track,
                localStream,
              )
            },
          )

        pc.ontrack = (
          event,
        ) => {
          const remoteStream =
            event.streams?.[0]

          if (remoteStream) {
            attachRemoteStream(
              id,
              remoteStream,
            )
          }
        }

        pc.onicecandidate = (
          event,
        ) => {
          if (
            !event.candidate
          ) {
            return
          }

          const active =
            activeRoomRef.current

          const activeId =
            roomId(
              active || {},
            )

          if (!activeId) {
            return
          }

          socketRef.current?.emit(
            'academyVoice:ice',
            {
              roomId:
                activeId,

              targetSocketId:
                id,

              candidate:
                event.candidate,
            },
          )
        }

        pc.onconnectionstatechange =
          () => {
            if (
              [
                'failed',
                'closed',
                'disconnected',
              ].includes(
                pc.connectionState,
              )
            ) {
              closePeer(id)
            }
          }

        peersRef.current.set(
          id,
          pc,
        )

        return pc
      },
      [
        attachRemoteStream,
        closePeer,
      ],
    )

  const flushPendingIce = useCallback(async (peerId, pc) => {
    const queued = pendingIceRef.current.get(peerId) || []
    pendingIceRef.current.delete(peerId)

    for (const candidate of queued) {
      if (peersRef.current.get(peerId) !== pc || !pc.remoteDescription) break
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      } catch (error) {
        console.warn('Voice ICE candidate:', error)
      }
    }
  }, [])

  const roomListRequestRef = useRef(0)

  const loadRooms =
    useCallback(
      async (
        silent = false,
      ) => {
        const requestId = ++roomListRequestRef.current
        if (!silent) {
          setLoading(true)
        }

        try {
          const result =
            await apiFetch(
              '/api/realtime/live-rooms',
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
            ).filter(
              isJoinable,
            )

          if (requestId === roomListRequestRef.current) setRooms(nextRooms)

          return nextRooms
        } catch (
          error
        ) {
          onToast?.(
            error?.message ||
              'Failed to load live voice rooms.',
            'error',
          )

          return []
        } finally {
          if (!silent) {
            setLoading(false)
          }
        }
      },
      [onToast],
    )

  const closeEndedRoom = useCallback((id, reason) => {
    if (!id || roomId(activeRoomRef.current || {}) !== id) return
    cleanupRtc({ emitLeave: reason === 'auto_ended_24h' })
    resetStageChat()
    setActiveRoom(null)
    onToast?.(reason === 'auto_ended_24h' ? 'This voice room auto-ended after 24 hours.' : 'This voice room has ended.', 'success')
    void loadRooms()
  }, [cleanupRtc, loadRooms, onToast, resetStageChat])

  const activeStartedAt = roomStartedAt(activeRoom || {})
  useEffect(() => {
    if (!activeId) return undefined
    return scheduleAcademyRoomExpiry(activeStartedAt, () => closeEndedRoom(activeId, 'auto_ended_24h'))
  }, [activeId, activeStartedAt, closeEndedRoom])

  useEffect(() => {
    startTransition(() => { void loadRooms() })
  }, [loadRooms])

  useEffect(() => {
    mediaMountedRef.current = true

    const socket = connectAcademyVoiceSocket(token(), window.YHNativeRuntime)

    socketRef.current =
      socket

    const onConnect =
      () => {
        setConnected(true)

        const current =
          activeRoomRef.current

        const id =
          roomId(
            current || {},
          )

        if (id) {
          socket.emit(
            'joinRoom',
            id,
          )

          socket.emit(
            'academyVoice:join',
            {
              roomId: id,
              displayName:
                displayName(),
              attempt: 1,
            },
          )
        }
      }

    const onDisconnect =
      () => {
        setConnected(false)

        setSignalingJoined(
          false,
        )

        Array.from(
          peersRef.current.keys(),
        ).forEach(closePeer)

        pendingIceRef.current.clear()
        peerMutedRef.current.clear()
        setMutedPeerCount(0)
      }

    const onJoined =
      (payload = {}) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id
        ) {
          return
        }

        setSignalingJoined(
          true,
        )
      }

    const onPeers =
      async (
        payload = {},
      ) => {
        const current =
          activeRoomRef.current

        const id =
          roomId(
            current || {},
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id
        ) {
          return
        }

        await ensureLocalStream()

        for (
          const peer of
          safeArray(
            payload.peers,
          )
        ) {
          const peerId =
            clean(
              peer?.socketId,
            )

          if (!peerId) {
            continue
          }

          try {
            const pc =
              createPeer(
                peerId,
              )

            const offer =
              await pc.createOffer(
                {
                  offerToReceiveAudio:
                    true,
                  offerToReceiveVideo:
                    false,
                },
              )

            await pc.setLocalDescription(
              offer,
            )

            socket.emit(
              'academyVoice:offer',
              {
                roomId: id,
                targetSocketId:
                  peerId,
                offer:
                  pc.localDescription,
              },
            )
          } catch (
            error
          ) {
            console.error(
              'Voice offer error:',
              error,
            )
          }
        }
      }

    const onPeerJoined =
      (payload = {}) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id
        ) {
          return
        }

        onToast?.(
          `${clean(
            payload.displayName ||
              'A member',
          )} joined the voice room.`,
          'success',
        )

        void loadRooms(
          true,
        )
      }

    const onOffer =
      async (
        payload = {},
      ) => {
        const current =
          activeRoomRef.current

        const id =
          roomId(
            current || {},
          )

        const fromId =
          clean(
            payload.fromSocketId,
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id ||
          !fromId ||
          !payload.offer
        ) {
          return
        }

        try {
          await ensureLocalStream()

          const pc =
            createPeer(
              fromId,
            )

          await pc.setRemoteDescription(
            new RTCSessionDescription(
              payload.offer,
            ),
          )
          await flushPendingIce(fromId, pc)

          const answer =
            await pc.createAnswer()

          await pc.setLocalDescription(
            answer,
          )

          socket.emit(
            'academyVoice:answer',
            {
              roomId: id,
              targetSocketId:
                fromId,
              answer:
                pc.localDescription,
            },
          )
        } catch {
          onToast?.(
            'Failed to connect voice audio.',
            'error',
          )
        }
      }

    const onAnswer =
      async (
        payload = {},
      ) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        const fromId =
          clean(
            payload.fromSocketId,
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id ||
          !fromId ||
          !payload.answer
        ) {
          return
        }

        try {
          const pc =
            peersRef.current.get(
              fromId,
            )

          if (!pc) return

          await pc.setRemoteDescription(
            new RTCSessionDescription(
              payload.answer,
            ),
          )
          await flushPendingIce(fromId, pc)
        } catch { /* Preserve existing non-throwing fallback behavior. */ }
      }

    const onIce =
      async (
        payload = {},
      ) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        const fromId =
          clean(
            payload.fromSocketId,
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id ||
          !fromId ||
          !payload.candidate
        ) {
          return
        }

        try {
          const pc =
            peersRef.current.get(
              fromId,
            )

          if (!pc?.remoteDescription) {
            const queued = pendingIceRef.current.get(fromId) || []
            pendingIceRef.current.set(
              fromId,
              [...queued, payload.candidate].slice(-64),
            )
            return
          }

          await pc.addIceCandidate(
            new RTCIceCandidate(
              payload.candidate,
            ),
          )
        } catch { /* Preserve existing non-throwing fallback behavior. */ }
      }

    const onPeerLeft =
      (payload = {}) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id
        ) {
          return
        }

        const peerId =
          clean(
            payload.socketId,
          )

        if (peerId) {
          closePeer(
            peerId,
          )
        }

        void loadRooms(
          true,
        )
      }

    const onPeerMuted =
      (payload = {}) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        if (
          !id ||
          clean(
            payload.roomId,
          ) !== id
        ) {
          return
        }

        const socketId =
          clean(
            payload.socketId ||
              payload.peerSocketId ||
              payload.fromSocketId,
          )

        if (!socketId) {
          return
        }

        peerMutedRef.current.set(
          socketId,
          payload.muted === true,
        )

        setMutedPeerCount(
          Array.from(
            peerMutedRef.current.values(),
          ).filter(Boolean)
            .length,
        )
      }

    const onVoiceError =
      (payload = {}) => {
        const id =
          roomId(
            activeRoomRef.current ||
              {},
          )

        const payloadRoomId =
          clean(
            payload.roomId ||
              payload.room_id,
          )

        const message =
          clean(
            payload.message,
          ) ||
          'Voice connection error.'

        const localDev =
          [
            'localhost',
            '127.0.0.1',
            '0.0.0.0',
          ].includes(
            clean(
              window.location
                .hostname,
            ),
          )

        /*
         * Preserve the legacy localhost suppression.
         */
        if (
          localDev &&
          /liveRoomsCol is not defined/i.test(
            message,
          )
        ) {
          console.warn(
            'Academy local voice socket error suppressed:',
            message,
          )

          return
        }

        if (
          !payloadRoomId ||
          !id ||
          payloadRoomId === id
        ) {
          setSignalingJoined(
            false,
          )
        }

        onToast?.(
          message,
          'error',
        )
      }

    const onRoomEnded = (payload = {}) => closeEndedRoom(clean(payload.roomId), payload.reason)

    socket.on(
      'connect',
      onConnect,
    )

    const onStageHistory = (payload = {}) => {
      const activeId = roomId(activeRoomRef.current || {})
      const incomingId = Array.isArray(payload)
        ? ''
        : stageRoomId(payload)

      if (!activeId || (incomingId && incomingId !== activeId)) return

      const history = Array.isArray(payload)
        ? payload
        : safeArray(payload?.messages)

      setStageMessages((current) => {
        const inFlight = current.filter(
          (message) => message._stageStatus === 'sending'
        )
        return history.reduce(
          (list, message) => mergeStageMessage(list, message),
          inFlight
        )
      })
    }

    const onStageMessage = (message = {}) => {
      const activeId = roomId(activeRoomRef.current || {})
      if (!activeId || stageRoomId(message) !== activeId) return

      setStageMessages((current) =>
        mergeStageMessage(current, {
          ...message,
          _stageStatus: 'sent',
        })
      )
    }

    socket.on(
      'disconnect',
      onDisconnect,
    )

    socket.on('chatHistory', onStageHistory)
    socket.on('receiveMessage', onStageMessage)

    socket.on(
      'academyVoice:joined',
      onJoined,
    )

    socket.on(
      'academyVoice:peers',
      onPeers,
    )

    socket.on(
      'academyVoice:peerJoined',
      onPeerJoined,
    )

    socket.on(
      'academyVoice:offer',
      onOffer,
    )

    socket.on(
      'academyVoice:answer',
      onAnswer,
    )

    socket.on(
      'academyVoice:ice',
      onIce,
    )

    socket.on(
      'academyVoice:peerLeft',
      onPeerLeft,
    )

    socket.on(
      'academyVoice:peerMuted',
      onPeerMuted,
    )

    socket.on(
      'academyVoice:error',
      onVoiceError,
    )

    socket.on(
      'academyVoice:roomEnded',
      onRoomEnded,
    )

    return () => {
      mediaMountedRef.current = false

      cleanupRtc({
        emitLeave:
          true,
      })

      socket.off(
        'connect',
        onConnect,
      )

      socket.off(
        'disconnect',
        onDisconnect,
      )

      socket.off('chatHistory', onStageHistory)
      socket.off('receiveMessage', onStageMessage)
      resetStageChat()

      socket.off(
        'academyVoice:joined',
        onJoined,
      )

      socket.off(
        'academyVoice:peers',
        onPeers,
      )

      socket.off(
        'academyVoice:peerJoined',
        onPeerJoined,
      )

      socket.off(
        'academyVoice:offer',
        onOffer,
      )

      socket.off(
        'academyVoice:answer',
        onAnswer,
      )

      socket.off(
        'academyVoice:ice',
        onIce,
      )

      socket.off(
        'academyVoice:peerLeft',
        onPeerLeft,
      )

      socket.off(
        'academyVoice:peerMuted',
        onPeerMuted,
      )

      socket.off(
        'academyVoice:error',
        onVoiceError,
      )

      socket.off(
        'academyVoice:roomEnded',
        onRoomEnded,
      )

      socket.disconnect()

      socketRef.current =
        null
    }
  }, [
    cleanupRtc,
    closeEndedRoom,
    closePeer,
    createPeer,
    ensureLocalStream,
    flushPendingIce,
    loadRooms,
    onToast,
  ])

  const waitForSocket =
    async () => {
      const socket =
        socketRef.current

      if (!socket) {
        throw new Error(
          'Voice socket is not available. Refresh and try again.',
        )
      }

      if (
        socket.connected
      ) {
        return true
      }

      await new Promise(
        (
          resolve,
          reject,
        ) => {
          let finished =
            false

          const timer =
            window.setTimeout(
              () => {
                if (
                  finished
                ) {
                  return
                }

                finished =
                  true

                reject(
                  new Error(
                    'Voice socket connection timed out.',
                  ),
                )
              },
              4500,
            )

          socket.once(
            'connect',
            () => {
              if (
                finished
              ) {
                return
              }

              finished =
                true

              window.clearTimeout(
                timer,
              )

              resolve(true)
            },
          )
        },
      )

      return true
    }

  const joinSignaling =
    async (id) => {
      const socket =
        socketRef.current

      let lastError =
        null

      for (
        let attempt = 1;
        attempt <= 4;
        attempt += 1
      ) {
        try {
          const ack =
            await new Promise(
              (
                resolve,
                reject,
              ) => {
                let done =
                  false

                const timer =
                  window.setTimeout(
                    () => {
                      if (
                        done
                      ) {
                        return
                      }

                      done =
                        true

                      reject(
                        new Error(
                          'Voice signaling confirmation timed out.',
                        ),
                      )
                    },
                    3200 +
                      attempt *
                        700,
                  )

                socket.emit(
                  'academyVoice:join',
                  {
                    roomId:
                      id,

                    displayName:
                      displayName(),

                    attempt,
                  },
                  (
                    result = {},
                  ) => {
                    if (
                      done
                    ) {
                      return
                    }

                    done =
                      true

                    window.clearTimeout(
                      timer,
                    )

                    if (
                      result?.success ===
                      false
                    ) {
                      reject(
                        new Error(
                          result?.message ||
                            'Failed to join voice signaling.',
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

          return ack
        } catch (
          error
        ) {
          lastError =
            error

          if (
            attempt < 4
          ) {
            await new Promise(
              (resolve) =>
                window.setTimeout(
                  resolve,
                  450 +
                    attempt *
                      250,
                ),
            )
          }
        }
      }

      throw (
        lastError ||
        new Error(
          'Failed to join voice signaling.',
        )
      )
    }

  const joinRoom =
    async (room) => {
      const id =
        roomId(room)

      if (!id) return

      setJoiningRoomId(
        id,
      )

      try {
        await ensureLocalStream()

        await waitForSocket()

        const result =
          await apiFetch(
            `/api/realtime/live-rooms/${encodeURIComponent(
              id,
            )}/join`,
            {
              method:
                'POST',
            },
          )

        const joinedRoom = {
          ...(result?.room && typeof result.room === 'object' ? result.room : room),
          viewerCanEnd: result?.viewerCanEnd === true,
        }

        resetStageChat()
        activeRoomRef.current =
          joinedRoom

        setActiveRoom(
          joinedRoom,
        )

        socketRef.current.emit(
          'joinRoom',
          id,
        )

        await joinSignaling(
          id,
        )

        onToast?.(
          'Voice connected. You can now talk in this room.',
          'success',
        )

        await loadRooms(
          true,
        )
      } catch (
        error
      ) {
        cleanupRtc({
          emitLeave:
            false,
        })

        setActiveRoom(
          null,
        )

        onToast?.(
          error?.message ||
            'Failed to join live voice room.',
          'error',
        )
      } finally {
        setJoiningRoomId('')
      }
    }

  const sendStageChat = () => {
    const id = roomId(activeRoomRef.current || {})
    const socket = socketRef.current
    const text = clean(stageDraft)

    if (!id || !text) return

    if (!socket?.connected) {
      onToast?.('Stage chat is not connected.', 'error')
      return
    }

    const epoch = stageEpochRef.current

    const suffix = typeof window.crypto?.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : Date.now() + '_' + Math.random().toString(36).slice(2)

    const clientMessageId = ('academy_' + id + '_' + suffix)
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 160)

    const message = {
      id: clientMessageId,
      roomId: id,
      room: id,

      /* YHU_ACADEMY_A16_STAGE_METADATA_DOM_PARITY */
      roomName: clean(
        activeRoomRef.current?.title ||
        activeRoomRef.current?.name ||
        activeRoomRef.current?.room_name ||
        'Voice Lounge'
      ),

      text,
      type: 'live-voice',
      privacy: 'private',
      author: displayName(),
      authorId: currentUserId(),
      clientMessageId,
      client_message_id: clientMessageId,
      time: new Date().toISOString(),
      _stageStatus: 'sending',
    }

    setStageDraft('')
    setStageMessages((current) =>
      mergeStageMessage(current, message)
    )
    setStageSending((current) => current + 1)

    let finished = false
    let timeoutId = null

    const finish = (error, ack = {}) => {
      if (finished) return
      finished = true

      window.clearTimeout(timeoutId)
      stageTimersRef.current.delete(timeoutId)

      if (
        stageEpochRef.current !== epoch ||
        roomId(activeRoomRef.current || {}) !== id
      ) return

      setStageSending((current) => Math.max(0, current - 1))

      if (error) {
        setStageMessages((current) =>
          mergeStageMessage(current, {
            ...message,
            _stageStatus: 'failed',
          })
        )
        setStageDraft((current) => current.trim() ? current : text)
        onToast?.(
          error.message || 'Stage message failed; draft restored.',
          'error'
        )
      } else {
        const confirmed =
          ack?.message && typeof ack.message === 'object'
            ? ack.message
            : {}

        setStageMessages((current) =>
          mergeStageMessage(current, {
            ...message,
            ...confirmed,
            clientMessageId,
            client_message_id: clientMessageId,
            _stageStatus: 'sent',
          })
        )
      }
    }

    timeoutId = window.setTimeout(
      () => finish(new Error('Stage message timed out; draft restored.')),
      15000
    )

    stageTimersRef.current.add(timeoutId)

    socket.emit('sendMessage', message, (ack = {}) => {
      if (ack?.success !== true) {
        finish(
          new Error(
            clean(ack?.message) || 'Stage message could not be sent.'
          )
        )
      } else {
        finish(null, ack)
      }
    })
  }

  const leaveRoom =
    async () => {
      const room =
        activeRoomRef.current

      const id =
        roomId(room || {})

      if (!id) return

      setLeaving(true)

      try {
        try {
          await apiFetch(
            `/api/realtime/live-rooms/${encodeURIComponent(
              id,
            )}/leave`,
            {
              method:
                'POST',
            },
          )
        } catch { /* Preserve existing non-throwing fallback behavior. */ }

        cleanupRtc({
          emitLeave:
            true,
        })

        resetStageChat()
        setActiveRoom(
          null,
        )

        onToast?.(
          'You left the voice room.',
          'success',
        )

        await loadRooms()
      } finally {
        setLeaving(false)
      }
    }

  const toggleMute =
    () => {
      const next =
        !mutedRef.current

      mutedRef.current =
        next

      setMuted(next)

      streamRef.current
        ?.getAudioTracks?.()
        .forEach(
          (track) => {
            track.enabled =
              !next
          },
        )

      const id =
        roomId(
          activeRoomRef.current ||
            {},
        )

      if (
        id &&
        socketRef.current
          ?.connected
      ) {
        socketRef.current.emit(
          'academyVoice:mute',
          {
            roomId: id,
            muted: next,
          },
        )
      }

      onToast?.(
        next
          ? 'Microphone muted.'
          : 'Microphone active.',
        next
          ? 'error'
          : 'success',
      )
    }

  const endRoom =
    async () => {
      const room =
        activeRoomRef.current

      const id =
        roomId(room || {})

      if (!canEndAcademyLiveRoom(room, getStoredAuthToken()) || !id || id !== confirmEndId || endRequestRef.current) return

      endRequestRef.current = true
      setEnding(true)

      try {
        await apiFetch(
          `/api/realtime/live-rooms/${encodeURIComponent(
            id,
          )}/end`,
          {
            method:
              'POST',
          },
        )

        cleanupRtc({
          emitLeave:
            false,
        })

        setActiveRoom(
          null,
        )

        onToast?.(
          'Voice room ended.',
          'success',
        )

        await loadRooms()
      } catch (
        error
      ) {
        onToast?.(
          error?.message ||
            'Failed to end voice room.',
          'error',
        )
      } finally {
        endRequestRef.current = false
        setEnding(false)
      }
    }

  const createRoom =
    async (event) => {
      event.preventDefault()

      const cleanTitle =
        clean(title)

      const cleanTopic =
        clean(topic)

      if (!cleanTitle) {
        onToast?.(
          'Room title is required.',
          'error',
        )

        return
      }

      setCreateBusy(true)

      try {
        await ensureLocalStream()

        const result =
          await apiFetch(
            '/api/realtime/live-rooms',
            {
              method:
                'POST',

              body:
                JSON.stringify({
                  roomType:
                    'voice',

                  title:
                    cleanTitle,

                  topic:
                    cleanTopic,
                }),
            },
          )

        const created =
          result?.room &&
          typeof result.room ===
            'object'
            ? result.room
            : null

        if (
          !created ||
          !roomId(created)
        ) {
          throw new Error(
            'Failed to start live voice lounge.',
          )
        }

        setCreateOpen(false)
        setTitle('')
        setTopic('')

        onToast?.(
          'Live voice lounge started.',
          'success',
        )

        await loadRooms(
          true,
        )

        await joinRoom(
          created,
        )
      } catch (
        error
      ) {
        stopLocalStream()

        onToast?.(
          error?.message ||
            'Failed to start live voice lounge.',
          'error',
        )
      } finally {
        setCreateBusy(false)
      }
    }

  return (
    <section
      id={activeRoom ? 'center-stage-view' : undefined}
      className="yh-dashboard-react-workspace yh-dashboard-react-academy-workspace"
      data-yh-dashboard-react-surface="academy-voice"
    >
      <div
        ref={audioBankRef}
        className="academy-voice-audio-bank"
        aria-hidden="true"
      />

      {!activeRoom ? (
        <div className="academy-lead-missions-scroll">
          <div className="academy-lead-missions-shell">
            <section className="academy-lead-missions-hero">
              <div>
                <div className="academy-profile-card-kicker"><YHUText value={"Live Audio"} /></div>

                <h2 className="academy-lead-missions-title"><YHUText value={"Voice Lounge"} /></h2>

                <p className="academy-lead-missions-copy">
                  <YHUText value={"Join live conversations with Academy members or start your own room."} />
                </p>

                <div className="academy-voice-actions">
                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--secondary"
                  disabled={
                    loading
                  }
                  onClick={() =>
                    void loadRooms()
                  }
                >
                  <YHUText value={loading
                    ? 'Refreshing...'
                    : 'Refresh'} />
                </button>

                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--primary"
                  onClick={() =>
                    setCreateOpen(
                      true,
                    )
                  }
                >
                  <YHUText value={"+ Start Lounge"} />
                </button>
                </div>
              </div>
            </section>

            {loading &&
              !rooms.length && (
                <div className="academy-profile-empty-state">
                  <YHUText value={"Loading live lounges..."} />
                </div>
              )}

            {!loading &&
              !rooms.length && (
                <div className="academy-profile-empty-state">
                  No live voice
                  rooms yet. Start
                  the first one.
                </div>
              )}

            <div className="academy-mission-playbook-grid">
              {rooms.map(
                (room) => {
                  const id =
                    roomId(room)

                  return (
                    <article
                      className="academy-mission-playbook-card"
                      key={id}
                    >
                      <span className="academy-mission-playbook-icon">
                        🎙️
                      </span>

                      <span className="academy-mission-playbook-body">
                        <span className="academy-mission-playbook-kicker">
                          Live now
                        </span>

                        <span className="academy-mission-playbook-title">
                          {clean(
                            room.title ||
                              'Voice Lounge',
                          )}
                        </span>

                        <span className="academy-mission-playbook-copy">
                          {clean(
                            room.topic ||
                              'Live Academy voice networking',
                          )}
                        </span>

                        <span className="academy-mission-playbook-meta"><YHUText value={"Hosted by"} />{' '}
                          <MemberProfileLink memberId={room.host_user_id || room.hostUserId} name={hostName(room)}>{hostName(room)}</MemberProfileLink>{' '}
                          •{' '}
                          {participantCount(
                            room,
                          )}{' '}
                          live
                        </span>
                      </span>

                      <button
                        type="button"
                        className="academy-ui-button academy-ui-button--primary"
                        disabled={
                          joiningRoomId ===
                          id
                        }
                        onClick={() =>
                          void joinRoom(
                            room,
                          )
                        }
                      >
                        {joiningRoomId ===
                        id
                          ? 'Joining...'
                          : 'Join Stage'}
                      </button>
                    </article>
                  )
                },
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="academy-lead-missions-scroll">
          <div className="academy-lead-missions-shell">
            <section className="academy-lead-missions-hero">
              <div>
                <div className="academy-profile-card-kicker">
                  Live Voice Room
                </div>

                <h2 className="academy-lead-missions-title">
                  {clean(
                    activeRoom.title ||
                      'Voice Lounge',
                  )}
                </h2>

                <p className="academy-lead-missions-copy">
                  {clean(
                    activeRoom.topic ||
                      'Live Academy voice networking',
                  )}
                </p>
              </div>

              {isHost && (
                <button type="button" className="yhu-voice-control yhu-voice-control--exit"
                  disabled={ending} onClick={() => setConfirmEndId(activeId)}>
                  <YHUText value={ending ? 'Ending...' : 'End Live'} />
                </button>
              )}
            </section>

            <div className="yhu-voice-stage-grid">
              <div className="yhu-voice-stage-main">
              <div className="yhu-voice-toolbar" role="group" aria-label="Voice room controls">
                <button
                  type="button"
                  className="yhu-voice-control"
                  onClick={
                    toggleMute
                  }
                >
                  {muted
                    ? '🔇 Unmute'
                    : '🎤 Mute'}
                </button>

                <button
                  type="button"
                  className="yhu-voice-control yhu-voice-control--exit"
                  disabled={
                    leaving
                  }
                  onClick={() =>
                    void leaveRoom()
                  }
                >
                  {leaving
                    ? 'Leaving...'
                    : yhuReviewedCopy("Leave Room")}
                </button>

              </div>
            <section className="academy-mission-playbook-detail-card">
              <div className="academy-mission-playbook-detail-hero">
                <div className="academy-mission-playbook-detail-icon">
                  🎙️
                </div>

                <div>
                  <div className="academy-profile-card-kicker">
                    Connected
                  </div>

                  <h3>
                    {muted
                      ? 'Microphone muted'
                      : 'Microphone live'}
                  </h3>

                  <p><YHUText value={"Hosted by"} />{' '}
                    <MemberProfileLink memberId={activeRoom?.host_user_id || activeRoom?.hostUserId} name={hostName(activeRoom)}>{hostName(activeRoom)}</MemberProfileLink>
                  </p>

                  <div className="academy-mission-playbook-badges">
                    <span>
                      {participantCount(listedRoom || activeRoom)}{' '}
                      live
                    </span>

                    <span>
                      {connected
                        ? signalingJoined
                          ? 'Voice signaling joined'
                          : 'Realtime connected · syncing voice'
                        : 'Reconnecting...'}
                    </span>

                    {mutedPeerCount >
                      0 && (
                      <span>
                        {mutedPeerCount}{' '}
                        muted
                      </span>
                    )}

                    {isHost && (
                      <span>
                        Host
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>
              </div>

              <aside
                className="yhu-voice-chat"
                aria-label={memberUiCopy("Live Stage Chat")}
              >
                <div className="yhu-voice-chat-header">
                  <strong><YHUText value={"Live Stage Chat"} /></strong>
                  <span>Messages are visible to everyone in this room.</span>
                </div>

                <div
                  ref={stageHistoryRef}
                  className="yhu-voice-chat-history"
                  role="log"
                  aria-live="polite"
                >
                  {stageMessages.length === 0 ? (
                    <div className="yhu-voice-chat-welcome">
                      No messages yet. Say hello to the room.
                    </div>
                  ) : stageMessages.map((message, index) => (
                    <div
                      className="yhu-voice-chat-message"
                      key={
                        stageClientId(message) ||
                        stageMessageId(message) ||
                        index
                      }
                    >
                      <strong>
                        {clean(message.author) || 'YH Member'}
                      </strong>
                      <span>{clean(message.text)}</span>
                      {message._stageStatus === 'sending' &&
                        <small>Sending…</small>}
                      {message._stageStatus === 'failed' &&
                        <small>Failed</small>}
                    </div>
                  ))}
                </div>

                <form
                  className="yhu-voice-compose"
                  onSubmit={(event) => {
                    event.preventDefault()
                    sendStageChat()
                  }}
                >
                  <input
                    type="text"
                    className="yhu-voice-compose-input"
                    value={stageDraft}
                    aria-label="Message everyone in this stage"
                    placeholder="Write a message..."
                    onChange={(event) =>
                      setStageDraft(event.target.value)
                    }
                  />

                  <button
                    type="submit"
                    className="yhu-voice-compose-send"
                    aria-label={yhuReviewedCopy("Send message")}
                    aria-busy={stageSending > 0}
                    disabled={!connected || !stageDraft.trim()}
                  ><YHUText value={"Send"} /></button>
                </form>
              </aside>
            </div>
          </div>
        </div>
      )}

      {isHost && activeId && confirmEndId === activeId && (
        <AcademyEndLiveDialog key={activeId} kind="voice" busy={ending}
          onCancel={() => setConfirmEndId(null)} onConfirm={endRoom} />
      )}

      {createOpen && (
        <AcademyLoungeDialog variant="voice" busy={createBusy}
          labelledBy="academy-voice-create-heading" describedBy="academy-voice-create-description"
          onClose={() => setCreateOpen(false)}>
          <form className="academy-voice-create-dialog" onSubmit={createRoom}>
            <header className="academy-voice-create-header">
              <div className="academy-profile-card-kicker"><YHUText value={"Live Audio"} /></div>
              <h2 id="academy-voice-create-heading">
                Start Voice Lounge
              </h2>
              <p id="academy-voice-create-description">
                Give your room a name and a topic before going live.
              </p>
            </header>

            <label className="academy-voice-create-field">
              <span><YHUText value={"Room Title"} /></span>
              <input
                className="academy-voice-create-input"
                type="text"
                value={title}
                required
                autoFocus
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>

            <label className="academy-voice-create-field">
              <span><YHUText value={"Topic"} /></span>
              <textarea
                className="academy-voice-create-input academy-voice-create-topic"
                rows={4}
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
              />
            </label>

            <footer className="academy-voice-create-actions">
              <button
                type="button"
                className="academy-ui-button academy-ui-button--secondary"
                disabled={createBusy}
                onClick={() => setCreateOpen(false)}
              ><YHUText value={"Cancel"} /></button>
              <button
                type="submit"
                className="academy-ui-button academy-ui-button--primary"
                disabled={createBusy}
              >
                {createBusy ? 'Starting...' : 'Start Lounge'}
              </button>
            </footer>
          </form>
        </AcademyLoungeDialog>
      )}
    </section>
  )
}
