import MemberProfileLink from '../../app/MemberProfileLink.jsx'
import AcademyLoungeDialog from './AcademyLoungeDialog.jsx'
import AcademyEndLiveDialog from './AcademyEndLiveDialog.jsx'
import { canEndAcademyLiveRoom } from './academyLiveRoomHost.js'
import { ACADEMY_LIVE_ROOM_MAX_AGE_MS as MAX_ROOM_AGE_MS, scheduleAcademyRoomExpiry } from './academyLiveRoomExpiry.js'
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText } from "../../app/YHUText.jsx"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'

import {
  apiFetch,
  getStoredAuthToken,
} from '../../services/api/apiClient'
import { io } from 'socket.io-client'


const VIDEO_ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

function VideoPeer({ peer }) {
  const videoRef = useRef(null)

  useEffect(() => {
    const node = videoRef.current
    if (!node) return
    node.srcObject = peer.stream
    void node.play().catch(() => {})
    return () => { node.srcObject = null }
  }, [peer.stream])

  return (
    <figure className="yhu-video-tile">
      <video ref={videoRef} autoPlay playsInline />
      <figcaption className="yhu-video-tile-caption">
        <span>{peer.name || 'Academy Member'}</span>
        <button type="button" className="yhu-video-audio"
          onClick={() => { void videoRef.current?.play().catch(() => {}) }}>
          Play audio
        </button>
      </figcaption>
    </figure>
  )
}

function videoRoomStatus({ connected, isHost, hostPresent, remoteCount }) {
  if (!connected) return 'Connecting to video…'
  if (remoteCount > 0) return 'Connected to room.'
  if (isHost) return 'Room open. Waiting for participants.'
  return hostPresent ? 'Room joined. Waiting for media.' : 'Room joined. Waiting for host.'
}

function VideoRtcSession({ room, ensureMedia, onToast, onRoomEnded, previewRef, onLeave, leaving, isHost, hostPresent }) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const id = roomId(room)
  const roomEndedRef = useRef(onRoomEnded)
  const socketRef = useRef(null)
  const localRef = useRef(null)
  const peerMap = useRef(new Map())
  const iceMap = useRef(new Map())
  const toastRef = useRef(onToast)

  const [peers, setPeers] = useState([])
  const [connected, setConnected] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [micOn, setMicOn] = useState(true)

  useEffect(() => {
    toastRef.current = onToast
  }, [onToast])

  useEffect(() => {
    roomEndedRef.current = onRoomEnded
  }, [onRoomEnded])

  useEffect(() => {
    let cancelled = false
    let socket = null

    function closePeers() {
      for (const pc of peerMap.current.values()) {
        pc.ontrack = null
        pc.onicecandidate = null
        pc.onconnectionstatechange = null
        pc.close()
      }
      peerMap.current.clear()
      iceMap.current.clear()
    }

    function dropPeer(peerId) {
      const pc = peerMap.current.get(peerId)
      if (pc) {
        pc.ontrack = null
        pc.onicecandidate = null
        pc.onconnectionstatechange = null
        pc.close()
        peerMap.current.delete(peerId)
      }
      iceMap.current.delete(peerId)
      if (!cancelled) {
        setPeers(items => items.filter(item => item.id !== peerId))
      }
    }

    function createPeer(peerId, name = '') {
      if (cancelled || !localRef.current || !peerId) return null

      if (peerMap.current.has(peerId)) {
        return peerMap.current.get(peerId)
      }

      const pc = new RTCPeerConnection(VIDEO_ICE_CONFIG)
      peerMap.current.set(peerId, pc)

      for (const track of localRef.current.getTracks()) {
        pc.addTrack(track, localRef.current)
      }

      pc.ontrack = event => {
        if (cancelled || peerMap.current.get(peerId) !== pc) return
        const stream = event.streams?.[0]
        if (!stream) return

        setPeers(items => [
          ...items.filter(item => item.id !== peerId),
          { id: peerId, name, stream },
        ])
      }

      pc.onicecandidate = event => {
        if (!event.candidate || !socket?.connected || cancelled) return

        socket.emit('academyVoice:ice', {
          roomId: id,
          targetSocketId: peerId,
          candidate: event.candidate,
        })
      }

      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
          dropPeer(peerId)
        }
      }

      return pc
    }

    async function flushIce(peerId, pc) {
      const pending = iceMap.current.get(peerId) || []
      iceMap.current.delete(peerId)

      for (const candidate of pending) {
        try {
          await pc.addIceCandidate(candidate)
        } catch (error) {
          console.warn('Video ICE candidate:', error)
        }
      }
    }

    async function start() {
      try {
        const stream = await ensureMedia()
        if (cancelled) return
        localRef.current = stream

        const token = getStoredAuthToken()

        const options = {
          autoConnect: false,
          withCredentials: true,
          transports: ['websocket', 'polling'],
          auth: token ? { token } : {},
        }
        const nativeRuntime = window.YHNativeRuntime
        // The bundled Socket.IO import bypasses the native window.io bridge.
        // Resolve the native host explicitly; web and Vite stay same-origin.
        const nativeOrigin = nativeRuntime?.isNativeApp?.() === true
          ? nativeRuntime.productionOrigin
          : undefined
        socket = nativeOrigin
          ? io(nativeOrigin, { ...options, tryAllTransports: true })
          : io(options)

        socketRef.current = socket

        async function offerToRoster(payload) {
          if (cancelled || !socket.connected || clean(payload?.roomId) !== id) return

          for (const peer of Array.isArray(payload.peers) ? payload.peers : []) {
            const peerId = clean(peer.socketId)
            if (!peerId || peerId === socket.id || peerMap.current.has(peerId)) {
              continue
            }

            try {
              const pc = createPeer(peerId, clean(peer.displayName))
              if (!pc) continue

              await pc.setLocalDescription(await pc.createOffer())

              if (cancelled || !socket.connected) {
                dropPeer(peerId)
                continue
              }

              socket.emit('academyVoice:offer', {
                roomId: id,
                targetSocketId: peerId,
                offer: pc.localDescription,
              })
            } catch (error) {
              dropPeer(peerId)
              console.warn('Video offer:', error)
            }
          }
        }

        socket.on('connect', () => {
          socket.timeout(12000).emit('academyVoice:join', {
            roomId: id,
          }, (error, reply) => {
            if (cancelled) return
            if (error || !reply?.success) {
              setConnected(false)
              toastRef.current?.(
                reply?.message || 'Video signaling failed.',
                'error'
              )
            } else {
              setConnected(true)
              // The join acknowledgement already includes the peer roster.
              void offerToRoster(reply)
            }
          })
        })

        socket.on('disconnect', () => {
          if (cancelled) return
          setConnected(false)
          closePeers()
          setPeers([])
        })

        socket.on('academyVoice:peers', offerToRoster)

        socket.on('academyVoice:offer', async payload => {
          if (cancelled || clean(payload?.roomId) !== id || !payload.offer) {
            return
          }

          const peerId = clean(payload.fromSocketId)
          if (!peerId) return

          try {
            const pc = createPeer(peerId, clean(payload.fromDisplayName))
            if (!pc) return

            await pc.setRemoteDescription(payload.offer)
            await flushIce(peerId, pc)
            await pc.setLocalDescription(await pc.createAnswer())

            if (!cancelled && socket.connected) {
              socket.emit('academyVoice:answer', {
                roomId: id,
                targetSocketId: peerId,
                answer: pc.localDescription,
              })
            }
          } catch (error) {
            dropPeer(peerId)
            console.warn('Video answer:', error)
          }
        })

        socket.on('academyVoice:answer', async payload => {
          if (cancelled || clean(payload?.roomId) !== id || !payload.answer) {
            return
          }

          const peerId = clean(payload.fromSocketId)
          const pc = peerMap.current.get(peerId)
          if (!pc) return

          try {
            await pc.setRemoteDescription(payload.answer)
            await flushIce(peerId, pc)
          } catch (error) {
            console.warn('Video remote answer:', error)
          }
        })

        socket.on('academyVoice:ice', async payload => {
          if (cancelled || clean(payload?.roomId) !== id || !payload.candidate) {
            return
          }

          const peerId = clean(payload.fromSocketId)
          if (!peerId) return

          const pc = peerMap.current.get(peerId)

          if (!pc?.remoteDescription) {
            const pending = iceMap.current.get(peerId) || []
            iceMap.current.set(peerId, [...pending, payload.candidate])
            return
          }

          try {
            await pc.addIceCandidate(payload.candidate)
          } catch (error) {
            console.warn('Video ICE:', error)
          }
        })

        socket.on('academyVoice:peerLeft', payload => {
          if (clean(payload?.roomId) === id) {
            dropPeer(clean(payload.socketId))
          }
        })

        socket.on('academyVoice:roomEnded', payload => {
          if (cancelled || clean(payload?.roomId) !== id) return
          roomEndedRef.current?.(payload.reason)
        })

        socket.on('academyVoice:error', payload => {
          if (cancelled) return
          if (payload?.roomId && clean(payload.roomId) !== id) return

          toastRef.current?.(
            payload?.message || 'Video signaling error.',
            'error'
          )
        })

        socket.on('connect_error', error => {
          if (!cancelled) {
            toastRef.current?.(
              error?.message || 'Video connection failed.',
              'error'
            )
          }
        })

        socket.connect()
      } catch (error) {
        if (!cancelled) {
          toastRef.current?.(
            error?.message || 'Could not initialize video.',
            'error'
          )
        }
      }
    }

    void start()

    return () => {
      cancelled = true

      if (socket?.connected) {
        socket.emit('academyVoice:leave', { roomId: id })
      }

      socket?.disconnect()
      if (socketRef.current === socket) socketRef.current = null
      closePeers()
      localRef.current = null
    }
  }, [id, ensureMedia])

  function toggle(kind) {
    const stream = localRef.current
    if (!stream) return

    const tracks = kind === 'video'
      ? stream.getVideoTracks()
      : stream.getAudioTracks()

    if (!tracks.length) return

    const enabled = !tracks.some(track => track.enabled)
    tracks.forEach(track => { track.enabled = enabled })

    if (kind === 'video') {
      setCameraOn(enabled)
    } else {
      setMicOn(enabled)
      socketRef.current?.emit('academyVoice:mute', {
        roomId: id,
        muted: !enabled,
      })
    }
  }

  return (
    <section className="yhu-video-stage" aria-label="Video call">
      <div className="yhu-video-toolbar" role="group" aria-label="Video room controls">
        <button type="button" className="yhu-video-control"
          aria-label={cameraOn ? 'Turn Camera Off' : 'Turn Camera On'}
          onClick={() => toggle('video')}>
          {cameraOn ? 'Cam on' : 'Cam off'}
        </button>
        <button type="button" className="yhu-video-control"
          aria-label={micOn ? 'Mute Microphone' : 'Unmute Microphone'}
          onClick={() => toggle('audio')}>
          {micOn ? 'Mute' : 'Unmute'}
        </button>
        <button type="button" className="yhu-video-control yhu-video-control--leave"
          disabled={leaving} onClick={onLeave}>
          {leaving ? 'Leaving...' : yhuReviewedCopy("Leave Room")}
        </button>
      </div>
      <div className="yhu-video-grid">
        {peers.map(peer => <VideoPeer key={peer.id} peer={peer} />)}
        <figure className="yhu-video-tile yhu-video-tile--local">
          <video ref={previewRef} autoPlay playsInline muted />
          <figcaption className="yhu-video-tile-caption"><span><YHUText value={"You"} /></span></figcaption>
        </figure>
      </div>
      <p role="status" className="yhu-video-status">
        {videoRoomStatus({ connected, isHost, hostPresent, remoteCount: peers.length })}
      </p>
    </section>
  )
}

function clean(value = '') {
  return String(
    value ?? '',
  ).trim()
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
      '',
  ).toLowerCase()
}

function roomStatus(room = {}) {
  return clean(
    room.status ||
      room.room_status ||
      'live',
  ).toLowerCase()
}

function startedAt(room = {}) {
  const raw =
    room.started_at ||
    room.startedAt ||
    room.created_at ||
    room.createdAt ||
    ''

  const value =
    new Date(raw).getTime()

  return Number.isFinite(
    value,
  )
    ? value
    : 0
}

function isJoinable(
  room = {},
) {
  if (
    roomType(room) !==
    'video'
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
    startedAt(room)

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
  const count = Number(
    room.connected_participant_count ?? 0,
  )
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0
}

function videoJoinError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'Allow camera and microphone access for this site, then try again.'
    case 'NotReadableError':
    case 'AbortError':
      return 'Could not open the camera or microphone. Close other apps or tabs using them, then try again.'
    case 'NotFoundError':
      return 'Connect a camera and microphone, then try again.'
    default:
      return error?.message || 'Failed to join the live video room. Please try again.'
  }
}

export default function AcademyVideoWorkspace({
  onToast,
}) {

  const streamRef =
    useRef(null)

  /* YHU_ACADEMY_A10_VIDEO_CAPTURE_LIFECYCLE_GUARD */
  const mediaRequestRef = useRef(null)
  const mediaGenerationRef = useRef(0)
  const mediaMountedRef = useRef(true)

  const previewRef =
    useRef(null)

  const [
    rooms,
    setRooms,
  ] = useState([])

  const [
    loading,
    setLoading,
  ] = useState(true)

  const [
    activeRoom,
    setActiveRoom,
  ] = useState(null)

  const [
    busyRoomId,
    setBusyRoomId,
  ] = useState('')

  const [
    createOpen,
    setCreateOpen,
  ] = useState(false)

  const [
    createBusy,
    setCreateBusy,
  ] = useState(false)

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

  const [
    title,
    setTitle,
  ] = useState('')

  const [
    topic,
    setTopic,
  ] = useState('')

  const [joinError, setJoinError] = useState(null)
  const isHost = canEndAcademyLiveRoom(activeRoom, getStoredAuthToken())
  const activeId = roomId(activeRoom || {})
  useEffect(() => {
    if (!isHost || confirmEndId !== activeId) setConfirmEndId(null)
  }, [activeId, isHost, confirmEndId])

  const latestActiveRoom = activeRoom
    ? rooms.find(room => roomId(room) === roomId(activeRoom)) ?? activeRoom
    : null

  const stopMedia =
    useCallback(() => {
      mediaGenerationRef.current += 1
      mediaRequestRef.current = null

      const stream =
        streamRef.current

      stream
        ?.getTracks?.()
        .forEach(
          (track) => {
            try {
              track.stop()
            } catch { /* Ignore media track stop failures. */ }
          },
        )

      streamRef.current =
        null

      if (
        previewRef.current
      ) {
        previewRef.current.srcObject =
          null
      }
    }, [])

  useEffect(() => {
    mediaMountedRef.current = true

    return () => {
      mediaMountedRef.current = false
      stopMedia()
    }
  }, [stopMedia])

  const ensureMedia =
    useCallback(async () => {
      const current = streamRef.current

      if (
        current?.getTracks?.().some(
          (track) => track.readyState === 'live',
        )
      ) {
        return current
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Camera and microphone are not supported on this device.',
        )
      }

      if (mediaRequestRef.current) {
        return mediaRequestRef.current
      }

      const generation = mediaGenerationRef.current

      const request = navigator.mediaDevices.getUserMedia({
        audio: true,
        video: true,
      }).then((stream) => {
        if (
          !mediaMountedRef.current ||
          mediaGenerationRef.current !== generation
        ) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop()
            } catch { /* Preserve existing non-throwing fallback behavior. */ }
          })

          throw new Error(
            'Camera and microphone request was cancelled.',
          )
        }

        streamRef.current = stream
        return stream
      })

      mediaRequestRef.current = request
      let mediaTimer

      try {
        return await Promise.race([
          request,
          new Promise((_, reject) => {
            mediaTimer = window.setTimeout(() => {
              reject(new Error('Camera and microphone access timed out. Check the browser prompt, then try again.'))
            }, 30000)
          }),
        ])
      } finally {
        window.clearTimeout(mediaTimer)
        if (mediaRequestRef.current === request) {
          mediaRequestRef.current = null
        }
      }
    }, [])

  useEffect(() => {
    const node =
      previewRef.current

    const stream =
      streamRef.current

    if (
      !node ||
      !stream ||
      !activeRoom
    ) {
      return
    }

    node.srcObject =
      stream

    node
      .play()
      .catch(() => {})
  }, [activeRoom])

  const loadRooms =
    useCallback(
      async (
        silent = false,
      ) => {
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
            Array.isArray(
              result?.rooms,
            )
              ? result.rooms.filter(
                  isJoinable,
                )
              : []

          setRooms(
            nextRooms,
          )

          return nextRooms
        } catch (
          error
        ) {
          if (!silent) {
            onToast?.(
              error?.message ||
                'Failed to load live video rooms.',
              'error',
            )
          }

          return []
        } finally {
          if (!silent) {
            setLoading(false)
          }
        }
      },
      [onToast],
    )

  useEffect(() => {
    const initialLoadTimer = window.setTimeout(() => {
      void loadRooms()
    }, 0)

    const timer =
      window.setInterval(
        () => {
          void loadRooms(
            true,
          )
        },
        5000,
      )

    return () => {
      window.clearTimeout(initialLoadTimer)
      window.clearInterval(
        timer,
      )

    }
  }, [
    loadRooms,
  ])

  const endedRoomRef = useRef(null)
  const handleRemoteRoomEnded = useCallback(reason => {
    if (!activeId || endedRoomRef.current === activeId) return
    endedRoomRef.current = activeId
    stopMedia()
    setActiveRoom(null)
    onToast?.(reason === 'auto_ended_24h' ? 'This video room auto-ended after 24 hours.' : 'This video room has ended.', 'success')
    void loadRooms(true)
  }, [activeId, loadRooms, onToast, stopMedia])

  const activeStartedAt = startedAt(activeRoom || {})
  useEffect(() => {
    if (!activeId) return undefined
    return scheduleAcademyRoomExpiry(activeStartedAt, () => handleRemoteRoomEnded('auto_ended_24h'))
  }, [activeId, activeStartedAt, handleRemoteRoomEnded])

  const joinRoom =
    async (room) => {
      const id =
        roomId(room)

      if (!id) return

      setBusyRoomId(id)
      setJoinError(null)

      try {
        await ensureMedia()

        const result =
          await apiFetch(
            '/api/realtime/live-rooms/' +
              encodeURIComponent(
                id,
              ) +
              '/join',
            {
              method:
                'POST',
            },
          )

        const joined =
          result?.room &&
          typeof result.room ===
            'object'
            ? result.room
            : room

        setActiveRoom({ ...joined, viewerCanEnd: result?.viewerCanEnd === true })

        onToast?.(
          'Live video room opened.',
          'success',
        )

        void loadRooms(
          true,
        )
      } catch (
        error
      ) {
        stopMedia()

        const message = videoJoinError(error)
        setJoinError({ roomId: id, message })
        onToast?.(message, 'error')
      } finally {
        setBusyRoomId('')
      }
    }

  const leaveRoom =
    async () => {
      const id =
        roomId(
          activeRoom || {},
        )

      if (!id) return

      setLeaving(true)

      try {
        try {
          await apiFetch(
            '/api/realtime/live-rooms/' +
              encodeURIComponent(
                id,
              ) +
              '/leave',
            {
              method:
                'POST',
            },
          )
        } catch { /* Continue local cleanup if the leave request fails. */ }

        stopMedia()

        setActiveRoom(
          null,
        )

        onToast?.(
          'You left the video room.',
          'success',
        )

        await loadRooms()
      } finally {
        setLeaving(false)
      }
    }

  const endRoom =
    async () => {
      const id =
        roomId(
          activeRoom || {},
        )

      if (!canEndAcademyLiveRoom(activeRoom, getStoredAuthToken()) || !id || id !== confirmEndId || endRequestRef.current) return

      endRequestRef.current = true
      setEnding(true)

      try {
        await apiFetch(
          '/api/realtime/live-rooms/' +
            encodeURIComponent(
              id,
            ) +
            '/end',
          {
            method:
              'POST',
          },
        )

        stopMedia()

        setActiveRoom(
          null,
        )

        onToast?.(
          'Video room ended.',
          'success',
        )

        await loadRooms()
      } catch (
        error
      ) {
        onToast?.(
          error?.message ||
            'Failed to end video room.',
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

      if (!cleanTitle) {
        onToast?.(
          'Room title is required.',
          'error',
        )
        return
      }

      setCreateBusy(true)

      try {
        await ensureMedia()

        const result =
          await apiFetch(
            '/api/realtime/live-rooms',
            {
              method:
                'POST',
              body:
                JSON.stringify({
                  roomType:
                    'video',
                  title:
                    cleanTitle,
                  topic:
                    clean(topic),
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
            'Failed to start live video room.',
          )
        }

        setCreateOpen(false)
        setTitle('')
        setTopic('')

        // Creation already registers the host. Older servers still use REST join.
        if (result.viewerCanEnd === true) {
          setJoinError(null)
          setActiveRoom({ ...created, viewerCanEnd: true })
          void loadRooms(true)
        } else {
          await joinRoom(created)
        }
      } catch (
        error
      ) {
        stopMedia()

        onToast?.(
          error?.message ||
            'Failed to start live video room.',
          'error',
        )
      } finally {
        setCreateBusy(false)
      }
    }

  return (
    <section
      className="yh-dashboard-react-workspace yh-dashboard-react-academy-workspace"
      data-yh-dashboard-react-surface="academy-video"
    >
      {!activeRoom ? (
        <div className="academy-lead-missions-scroll">
          <div className="academy-lead-missions-shell">
            <section className="academy-lead-missions-hero">
              <div>
                <div className="academy-profile-card-kicker"><YHUText value={"Live Video"} /></div>

                <h2 className="academy-lead-missions-title"><YHUText value={"Video Lounge"} /></h2>

                <p className="academy-lead-missions-copy">
                  <YHUText value={"Join live video networking rooms and breakdown sessions with Academy members."} />
                </p>
              </div>

              <div className="academy-lead-header-actions">
                <button
                  type="button"
                  className="academy-ui-button academy-ui-button--secondary"
                  disabled={loading}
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
                  <YHUText value={"+ Start Video Call"} />
                </button>
              </div>
            </section>

            {loading &&
              !rooms.length && (
                <div className="academy-profile-empty-state">
                  <YHUText value={"Loading live video rooms..."} />
                </div>
              )}

            {!loading &&
              !rooms.length && (
                <div className="academy-profile-empty-state">
                  <YHUText value={"No live video rooms yet."} />
                </div>
              )}

            <div className="academy-mission-playbook-grid">
              {rooms.map(
                (room) => {
                  const id =
                    roomId(room)

                  return (
                    <article
                      key={id}
                      className="academy-mission-playbook-card"
                    >
                      <span className="academy-mission-playbook-icon">
                        📹
                      </span>

                      <span className="academy-mission-playbook-body">
                        <span className="academy-mission-playbook-kicker">
                          {room.host_connected === true ? 'Live now' : 'Waiting for host'}
                        </span>

                        <span className="academy-mission-playbook-title">
                          {clean(
                            room.title ||
                              'Video Lounge',
                          )}
                        </span>

                        <span className="academy-mission-playbook-copy">
                          {clean(
                            room.topic ||
                              'Live Academy video networking',
                          )}
                        </span>

                        <span className="academy-mission-playbook-meta"><YHUText value={"Hosted by"} />{' '}
                          <MemberProfileLink memberId={room.host_user_id || room.hostUserId} name={hostName(room)}>{hostName(room)}</MemberProfileLink>
                          {room.host_connected === true && (
                            <> {' · '}{participantCount(room)} connected</>
                          )}
                        </span>
                      </span>

                      <button
                        type="button"
                        className="academy-ui-button academy-ui-button--primary"
                        disabled={
                          busyRoomId ===
                          id
                        }
                        onClick={() =>
                          void joinRoom(
                            room,
                          )
                        }
                      >
                        {busyRoomId ===
                        id
                          ? 'Joining...'
                          : room.viewer_is_host ? 'Rejoin as host' : 'Join Room'}
                      </button>
                      {joinError?.roomId === id && (
                        <p role="alert" className="academy-mission-playbook-copy">{joinError.message}</p>
                      )}
                    </article>
                  )
                },
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="yhu-video-room">
          <header className="yhu-video-room-header">
            <div>
              <span className="yhu-video-room-kind">Live Video Room</span>
              <h2>{clean(activeRoom.title || 'Video Lounge')}</h2>
              {clean(activeRoom.topic) && <p>{clean(activeRoom.topic)}</p>}
            </div>
            {isHost && (
              <button type="button" className="yhu-video-control yhu-video-control--end"
                disabled={ending} onClick={() => setConfirmEndId(activeId)}>
                {ending ? 'Ending...' : 'End Live'}
              </button>
            )}
          </header>

          <VideoRtcSession
            room={activeRoom}
            ensureMedia={ensureMedia}
            onToast={onToast}
            onRoomEnded={handleRemoteRoomEnded}
            previewRef={previewRef}
            onLeave={() => void leaveRoom()}
            leaving={leaving}
            isHost={isHost}
            hostPresent={latestActiveRoom?.host_connected === true}
          />
        </div>
      )}

      {isHost && activeId && confirmEndId === activeId && (
        <AcademyEndLiveDialog key={activeId} kind="video" busy={ending}
          onCancel={() => setConfirmEndId(null)} onConfirm={endRoom} />
      )}

      {createOpen && (
        <AcademyLoungeDialog variant="video" busy={createBusy}
          labelledBy="academy-video-create-heading" describedBy="academy-video-create-description"
          onClose={() => setCreateOpen(false)}>
          <form
            className="modal-content academy-lead-form-grid"
            onSubmit={
              createRoom
            }
          >
            <div className="academy-lead-form-span-2">
              <div className="academy-profile-card-kicker"><YHUText value={"Live Video"} /></div>

              <h2 id="academy-video-create-heading"><YHUText value={"Start Video Call"} /></h2>
              <p id="academy-video-create-description" className="academy-lounge-create-description">
                <YHUText value="Give your room a name and a topic before going live" />
              </p>
            </div>

            <label className="form-group academy-lead-form-span-2">
              <span><YHUText value={"Room Title"} /></span>

              <input
                className="input-field"
                required
                value={title}
                onChange={(
                  event,
                ) =>
                  setTitle(
                    event.target
                      .value,
                  )
                }
              />
            </label>

            <label className="form-group academy-lead-form-span-2">
              <span><YHUText value={"Topic"} /></span>

              <textarea
                className="input-field"
                rows="4"
                value={topic}
                onChange={(
                  event,
                ) =>
                  setTopic(
                    event.target
                      .value,
                  )
                }
              />
            </label>

            <div className="roadmap-mission-actions academy-lead-form-span-2">
              <button
                type="button"
                className="academy-ui-button academy-ui-button--secondary"
                disabled={createBusy}
                onClick={() =>
                  setCreateOpen(
                    false,
                  )
                }
              ><YHUText value={"Cancel"} /></button>

              <button
                type="submit"
                className="academy-ui-button academy-ui-button--primary"
                disabled={createBusy}
              >
                {createBusy
                  ? 'Starting...'
                  : 'Start Video Call'}
              </button>
            </div>
          </form>
        </AcademyLoungeDialog>
      )}
    </section>
  )
}
