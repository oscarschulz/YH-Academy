import { YHUText as YHUStaticCopy } from "../../app/YHUText.jsx"
import { useUiCopy as useYhuReviewedCopy } from '../../app/YHUText.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import UniverseLoading from '../../app/UniverseLoading'
import { clearOwnProfileRequests, readOwnProfile, uploadProfileAsset } from './profileApi.js'
import { rememberMessageProfile, updateMessagesInbox, normalizeRoom, messagesOwner, verifyUniversalMessaging } from '../messages/messagesUtils.js'
import { clean, splitList, normalizeProfile } from './profileUtils.js'
import { startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { useNavigate } from 'react-router-dom'
import { universalInboxPath } from '../../app/memberNavigation.js'
import { createPortal } from 'react-dom'
import ProfilePostActions from './ProfilePostActions.jsx'
import { getProfilePostActions, isUsableProfileCover } from './profilePostActions.mjs'
import ProfilePhotoViewer from './ProfilePhotoViewer.jsx'
import './ProfileWorkspace.css'
import { isValidProfileUsername, profileUsername, readProfileUsernameAvailability } from './profileUsername.js'


/* Current uploads are cropped to a wide cover; keep old portrait logos out of the banner. */
function ProfileCoverImage({ src }) {
  const [visible, setVisible] = useState(false)
  return <img src={src} alt="" className={visible ? "yhu-profile-cover-image is-cover-ready" : "yhu-profile-cover-image"}
    onLoad={({ currentTarget }) => setVisible(isUsableProfileCover(currentTarget.naturalWidth, currentTarget.naturalHeight))} />
}

function DefaultProfileAvatar() {
  return (
    <svg className="yhu-profile-avatar-placeholder" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a8 8 0 0 1 16 0v1z" />
    </svg>
  )
}

function ProfileAvatarImage({ src, onReady }) {
  const [status, setStatus] = useState('loading')
  if (status === 'failed') return null
  return <img
    className={status === 'ready' ? 'yhu-profile-avatar-photo is-avatar-ready' : 'yhu-profile-avatar-photo'}
    src={src}
    alt=""
    onLoad={({ currentTarget }) => {
      const ready = currentTarget.naturalWidth > 0
      setStatus(ready ? 'ready' : 'failed')
      if (ready) onReady?.()
    }}
    onError={() => setStatus('failed')}
  />
}

function ProfileAvatar({ src, viewable = false }) {
  const [readySrc, setReadySrc] = useState('')
  return <>
    {src && <ProfileAvatarImage key={src} src={src} onReady={viewable ? () => setReadySrc(src) : undefined} />}
    <DefaultProfileAvatar />
    {viewable && src && readySrc === src && <ProfilePhotoViewer src={src} />}
  </>
}

function YHUProfileMediaCropper({ file, kind, onApply, onCancel, onToast }) {
  const memberUiCopy = useUiCopy()

  const frameRef = useRef(null)
  const imageRef = useRef(null)
  const pointers = useRef(new Map())
  const gesture = useRef(null)

  const previewRef = useRef(null)
  const [natural, setNatural] = useState({ w: 0, h: 0 })
  const [frame, setFrame] = useState({ w: 300, h: 300 })
  const [zoom, setZoom] = useState(1.2)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  const maximum = kind === 'cover' ? 3.5 : 4

  const reportImageLoadError = useEffectEvent(
    message => onToast?.(message, 'error')
  )

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    let active = true

    imageRef.current = null
    pointers.current.clear()
    gesture.current = null

    image.onload = () => {
      if (!active) return
      imageRef.current = image
      setNatural({
        w: image.naturalWidth,
        h: image.naturalHeight
      })
    }

    image.onerror = () => {
      if (active) {
        reportImageLoadError('Could not load the selected image.')
      }
    }

    image.src = url

    return () => {
      active = false
      imageRef.current = null
      image.onload = null
      image.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  useEffect(() => {
    const node = frameRef.current
    if (!node) return

    const measure = () => setFrame({
      w: node.clientWidth || 300,
      h: node.clientHeight || 300
    })

    measure()

    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [kind])

  const scale = natural.w && natural.h
    ? Math.max(frame.w / natural.w, frame.h / natural.h)
    : 1

  const imageWidth = natural.w * scale * zoom
  const imageHeight = natural.h * scale * zoom

  const clamp = (point, targetZoom = zoom) => {
    const x = Math.max(
      0,
      (natural.w * scale * targetZoom - frame.w) / 2
    )
    const y = Math.max(
      0,
      (natural.h * scale * targetZoom - frame.h) / 2
    )

    return {
      x: Math.max(-x, Math.min(x, point.x)),
      y: Math.max(-y, Math.min(y, point.y))
    }
  }

  const updateZoom = value => {
    const nextZoom = Math.max(
      1,
      Math.min(maximum, Number(value) || 1)
    )
    setZoom(nextZoom)
    setOffset(current => clamp(current, nextZoom))
  }

  const pointerDown = event => {
    event.preventDefault()
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY
    })

    frameRef.current?.setPointerCapture?.(event.pointerId)

    const active = [...pointers.current.values()]

    if (active.length >= 2) {
      gesture.current = {
        type: 'pinch',
        distance: Math.hypot(
          active[1].x - active[0].x,
          active[1].y - active[0].y
        ),
        zoom
      }
    } else {
      gesture.current = {
        type: 'drag',
        x: event.clientX,
        y: event.clientY,
        offset
      }
    }
  }

  const pointerMove = event => {
    if (!pointers.current.has(event.pointerId)) return

    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY
    })

    const active = [...pointers.current.values()]
    const start = gesture.current
    if (!start) return

    if (active.length >= 2 && start.type === 'pinch') {
      const distance = Math.hypot(
        active[1].x - active[0].x,
        active[1].y - active[0].y
      )
      updateZoom(
        start.zoom * distance / Math.max(1, start.distance)
      )
    } else if (active.length === 1 && start.type === 'drag') {
      setOffset(clamp({
        x: start.offset.x + event.clientX - start.x,
        y: start.offset.y + event.clientY - start.y
      }))
    }
  }

  const pointerEnd = event => {
    pointers.current.delete(event.pointerId)
    const active = [...pointers.current.values()]

    if (active.length === 1) {
      gesture.current = {
        type: 'drag',
        x: active[0].x,
        y: active[0].y,
        offset
      }
    } else if (!active.length) {
      gesture.current = null
    }
  }


  /* Single crop geometry for preview and export. */
  const drawCrop = useCallback(context => {
    const image = imageRef.current
    if (!image || !natural.w || !natural.h ||
        !frame.w || !frame.h) return

    context.drawImage(
      image,
      (frame.w - imageWidth) / 2 + offset.x,
      (frame.h - imageHeight) / 2 + offset.y,
      imageWidth,
      imageHeight
    )
  }, [
    natural.w,
    natural.h,
    frame.w,
    frame.h,
    imageWidth,
    imageHeight,
    offset.x,
    offset.y,
  ])

  useEffect(() => {
    const canvas = previewRef.current
    if (!canvas || !imageRef.current ||
        !natural.w || !frame.w) return

    const ratio = Math.min(window.devicePixelRatio || 1, 3)
    canvas.width = Math.round(frame.w * ratio)
    canvas.height = Math.round(frame.h * ratio)

    const context = canvas.getContext('2d')
    if (!context) return

    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, frame.w, frame.h)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'

    drawCrop(context)
  }, [natural, frame, zoom, offset, drawCrop])

  const apply = () => {
    const img = imageRef.current
    if (!img || !natural.w || !natural.h) return

    const canvas = document.createElement('canvas')
    canvas.width = kind === 'cover' ? 1600 : 512
    canvas.height = kind === 'cover' ? 600 : 512

    const context = canvas.getContext('2d')
    if (!context) {
      onToast?.('Your browser could not prepare the image crop.', 'error')
      return
    }

    context.setTransform(
      canvas.width / frame.w,
      0, 0,
      canvas.height / frame.h,
      0, 0
    )

    drawCrop(context)

    canvas.toBlob(blob => {
      if (!blob) {
        onToast?.('Could not generate cropped image.', 'error')
        return
      }

      onApply(
        new File(
          [blob],
          kind + '-cropped.jpg',
          { type: 'image/jpeg', lastModified: Date.now() }
        ),
        kind
      )
    }, 'image/jpeg', 0.76)
  }

  return (
    <div className="yhu-p2-crop-overlay"
      role="dialog" aria-modal="true" aria-label={memberUiCopy("Crop Image")}>
      <div className="yhu-p2-crop-panel">
        <header>
          <div>
            <span><YHUText value={"Image Cropper"} /></span>
            <h3>
              {kind === 'cover'
                ? <YHUStaticCopy value={"Crop Cover Photo"} />
                : <YHUStaticCopy value={"Crop Profile Picture"} />}
            </h3>
            <p><YHUText value={"Drag and zoom the image before applying."} /></p>
          </div>

          <button type="button" aria-label={memberUiCopy("Close cropper")}
            onClick={onCancel}>×</button>
        </header>

        <div
          ref={frameRef}
          className="yhu-p2-crop-frame"
          data-kind={kind}
          onWheel={event => {
            if (event.cancelable) event.preventDefault()
            event.stopPropagation()
            updateZoom(zoom + (event.deltaY < 0 ? 0.12 : -0.12))
          }}
          onDoubleClick={() => {
            setZoom(1.2)
            setOffset({ x: 0, y: 0 })
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerEnd}
          onPointerCancel={pointerEnd}
        >
          <canvas
            className="yhu-p2-crop-canvas"
            ref={previewRef}
            role="img"
            aria-label={memberUiCopy("Crop preview")}
          />
          <div className="yhu-p2-crop-grid" aria-hidden="true" />
        </div>

        <div className="yhu-p2-crop-zoom">
          <span><YHUText value={"Zoom / Size"} /></span>
          <output>{Math.round(zoom * 100)}%</output>
          <button type="button" onClick={() => updateZoom(zoom - 0.12)}>
            −
          </button>
          <input
            type="range" min="1" max={maximum} step="0.01"
            value={zoom} aria-label={memberUiCopy("Crop zoom")}
            onChange={event => updateZoom(event.target.value)}
          />
          <button type="button" onClick={() => updateZoom(zoom + 0.12)}>
            +
          </button>
        </div>

        <p>
          <YHUStaticCopy value={"Drag the photo to center the visible crop. Pinch on mobile or\n          use the size control on desktop."} />
        </p>

        <footer>
          <button type="button" className="yhu-profile-button is-quiet"
            onClick={onCancel}><YHUText value={"Cancel"} /></button>
          <button type="button" className="yhu-profile-button is-primary"
            disabled={!natural.w || !natural.h}
            onClick={apply}><YHUText value={"Apply Crop"} /></button>
        </footer>
      </div>
    </div>
  )
}

export default function ProfileWorkspace({
  memberId = '',
  onBack,
  backLabel = 'Back',
  onToast,
}) {
  const yhuReviewedCopy = useYhuReviewedCopy()

  const memberUiCopy = useUiCopy()

  const navigate = useNavigate()
  const isSelf =
    !clean(memberId)

  const [profile, setProfile] =
    useState(null)

  const [socialState, setSocialState] = useState('loading')

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [editing, setEditing] =
    useState(false)

  const [saving, setSaving] =
    useState(false)

  const [followBusy, setFollowBusy] =
    useState(false)

  const [friendBusy, setFriendBusy] =
    useState(false)

  const [messageBusy, setMessageBusy] =
    useState(false)

  const [avatarFile, setAvatarFile] =
    useState(null)

  const [coverFile, setCoverFile] =
    useState(null)

  const [draft, setDraft] = useState({})
  const [usernameCheck, setUsernameCheck] = useState(null)
  const usernameField = useRef(null)
  const usernameCandidate = profileUsername(draft.username)
  const currentUsername = profileUsername(profile?.username)
  const usernameChanged = usernameCandidate !== currentUsername
  const usernameStatus = !usernameCandidate ? '' : !usernameChanged ? 'current'
    : !isValidProfileUsername(usernameCandidate) ? 'invalid'
    : usernameCheck?.value === usernameCandidate ? usernameCheck.status : 'checking'
  const usernameFeedback = {
    current: 'This is your current username.',
    invalid: 'Use up to 32 letters, numbers, dots, underscores, or hyphens. Include a letter or number.',
    checking: 'Checking availability…',
    available: 'Username is available.',
    taken: 'That username is already taken. Choose another.',
    unavailable: 'Could not check availability. Try again when saving.',
  }[usernameStatus]

  useEffect(() => {
    if (!editing || !isSelf || !usernameChanged || !isValidProfileUsername(usernameCandidate)) {
      setUsernameCheck(null)
      return undefined
    }
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const available = await readProfileUsernameAvailability(usernameCandidate,
          AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]))
        if (!abort.signal.aborted) setUsernameCheck({ value: usernameCandidate, status: available ? 'available' : 'taken' })
      } catch {
        if (!abort.signal.aborted) setUsernameCheck({ value: usernameCandidate, status: 'unavailable' })
      }
    }, 450)
    return () => { clearTimeout(timer); abort.abort() }
  }, [editing, isSelf, usernameChanged, usernameCandidate])

  const [postBody, setPostBody] = useState('')
  const [postBusy, setPostBusy] = useState(false)

  /* YHU_PROFILE_MEDIA_P2_FIXED */
  const [removeAvatar, setRemoveAvatar] = useState(false)
  const [removeCover, setRemoveCover] = useState(false)
  const [cropTarget, setCropTarget] = useState(null)

  useEffect(() => {
    if (!cropTarget && !editing) return undefined

    const onEscape = event => {
      if (event.key !== 'Escape' || saving) return
      event.preventDefault()
      if (cropTarget) setCropTarget(null)
      else setEditing(false)
    }

    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [cropTarget, editing, saving])
  const [avatarPreview, setAvatarPreview] = useState('')
  const [coverPreview, setCoverPreview] = useState('')
  const avatarObjectUrlRef = useRef('')
  const coverObjectUrlRef = useRef('')

  const updateMediaPreview = (kind, file) => {
    const isCover = kind === 'cover'
    const urlRef = isCover ? coverObjectUrlRef : avatarObjectUrlRef
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    const nextUrl = file ? URL.createObjectURL(file) : ''
    urlRef.current = nextUrl
    if (isCover) setCoverPreview(nextUrl)
    else setAvatarPreview(nextUrl)
  }

  useEffect(() => {
    const avatarUrlRef = avatarObjectUrlRef
    const coverUrlRef = coverObjectUrlRef
    return () => {
      if (avatarUrlRef.current) URL.revokeObjectURL(avatarUrlRef.current)
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current)
    }
  }, [])

  const chooseMedia = (file, kind) => {
    if (!file) return
    const label = kind === 'cover' ? 'Cover photo' : 'Profile picture'

    if (!String(file.type || '').toLowerCase().startsWith('image/')) {
      onToast?.(label + ' must be an image file.', 'error')
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      onToast?.(label + ' is too large. Max 10MB allowed.', 'error')
      return
    }

    setCropTarget({ file, kind })
  }

  const applyMedia = (file, kind) => {
    if (kind === 'cover') {
      setCoverFile(file)
      updateMediaPreview('cover', file)
      setRemoveCover(false)
    } else {
      setAvatarFile(file)
      updateMediaPreview('avatar', file)
      setRemoveAvatar(false)
    }
    setCropTarget(null)
  }

  const clearMedia = kind => {
    if (kind === 'cover') {
      setCoverFile(null)
      updateMediaPreview('cover', null)
      setRemoveCover(true)
    } else {
      setAvatarFile(null)
      updateMediaPreview('avatar', null)
      setRemoveAvatar(true)
    }
  }

  /* YHU_PROFILE_REQUEST_GUARD_PATCH11 */
  const hydrateGenerationRef = useRef(0)

  const hydrate =
    useCallback(async () => {
      const generation = ++hydrateGenerationRef.current
      const owner = getStoredAuthToken()
      const isCurrent = () => generation === hydrateGenerationRef.current && owner === getStoredAuthToken()
      setSocialState('loading')
      setLoading(true)
      setError('')

      /* YHU_PROFILE_PROGRESSIVE_HYDRATE_R6 */
      const received = { academy: {}, universe: {} }

      const reveal = (sourceName, request) =>
        request.then(response => {
          const data = response?.profile

          if (
            data &&
            typeof data === 'object' &&
            Object.keys(data).length
          ) {
            received[sourceName] = data

            if (isCurrent()) {
              const updated = normalizeProfile(
                received.academy,
                received.universe,
                isSelf ? 'self' : 'visited'
              )

              setProfile(updated)
              setLoading(false)
            }
          }

          return response
        })

      try {
        let academyResult
        let universeResult

        if (isSelf) {
          ;[universeResult, academyResult] = await Promise.allSettled([
            reveal('universe', readOwnProfile('universe')),
            reveal('academy', readOwnProfile('academy')),
          ])
        } else {
          /* YHU_REACT_PROFILE_ACCESS_PARITY */
          const targetId =
            clean(memberId)

          if (!targetId) {
            throw new Error(
              'Missing member id.',
            )
          }

          /*
           * Preserve legacy privacy/block behavior:
           * verify profile visibility before requesting
           * any visited-member profile data.
           */
          await apiFetch(
            `/api/realtime/profile-access/${encodeURIComponent(
              targetId,
            )}`,
            {
              method: 'GET',
              cache: 'no-store',
            },
          )

          const id =
            encodeURIComponent(
              targetId,
            )

          ;[
            academyResult,
            universeResult,
          ] =
            await Promise.allSettled([
              reveal(
                'academy',
                apiFetch(
                  `/api/academy/community/members/${id}/profile`,
                  {
                    method: 'GET',
                  },
                ),
              ),

              reveal(
                'universe',
                apiFetch(
                  `/api/universe/profile/${id}`,
                  {
                    method: 'GET',
                  },
                ),
              ),
            ])
        }

        const academy =
          academyResult?.status ===
            'fulfilled'
            ? academyResult.value
                ?.profile || {}
            : {}

        const universe =
          universeResult?.status ===
            'fulfilled'
            ? universeResult.value
                ?.profile || {}
            : {}

        if (
          !Object.keys(academy)
            .length &&
          !Object.keys(universe)
            .length
        ) {
          const missing = [academyResult, universeResult].every(result => result?.reason?.status === 404)
          throw new Error(missing ? 'Profile not found.' : 'Could not load your profile. Please try again.')
        }

        const normalized =
          normalizeProfile(
            academy,
            universe,
            isSelf
              ? 'self'
              : 'visited',
          )

        if (!isCurrent()) {
          return null
        }

        setProfile(normalized)
        setSocialState(isSelf && (academyResult.status !== 'fulfilled' || academy.recentPostsAvailable === false) ? 'unavailable' : 'ready')

        return normalized
      } catch (loadError) {
        if (!isCurrent()) {
          return null
        }

        const message =
          loadError?.message ||
          'Failed to load profile.'

        setError(message)

        onToast?.(
          message,
          'error',
        )

        return null
      } finally {
        if (isCurrent()) {
          setLoading(false)
        }
      }
    }, [
      isSelf,
      memberId,
      onToast,
    ])

  useEffect(() => {
    startTransition(() => { void hydrate() })

    return () => {
      hydrateGenerationRef.current += 1
    }
  }, [hydrate])

  const openEditor = () => {
    if (!profile) return

    setDraft({
      displayName:
        profile.displayName,
      username:
        profile.username,
      bio: profile.bio,
      tags:
        profile.searchTags.join(
          ', ',
        ),
      roleTrack:
        profile.roleTrack,
      lookingFor:
        profile.lookingFor.join(
          ', ',
        ),
      canOffer:
        profile.canOffer.join(
          ', ',
        ),
      availability:
        profile.availability,
      workMode:
        profile.workMode,
      proofFocus:
        profile.proofFocus,
      marketplaceReady:
        profile.marketplaceReady
          ? 'yes'
          : 'no',
    })

    setAvatarFile(null)
    setCoverFile(null)
    updateMediaPreview('avatar', null)
    updateMediaPreview('cover', null)
    setRemoveAvatar(false)
    setRemoveCover(false)
    setCropTarget(null)
    setEditing(true)
  }

  const openEditorFromHandoff = useEffectEvent(
    () => openEditor()
  )

  const editorDeepLinkConsumedRef = useRef(false)

  /* YHU_ACADEMY_PROFILE_EDITOR_ENTRY_PARITY */
  useEffect(() => {
    if (!isSelf || !profile || editorDeepLinkConsumedRef.current) return

    let shouldOpen = false

    try {
      const params = new URLSearchParams(window.location.search)

      const academyHandoff =
        sessionStorage.getItem(
          'yh_react_academy_profile_edit_once_v1'
        ) === '1'

      const originalHandoff =
        sessionStorage.getItem(
          'yh_open_dashboard_profile_editor_v1'
        ) === '1'

      /* YHU_ORIGINAL_PROFILE_EDITOR_DEEPLINK_PARITY */
      shouldOpen =
        academyHandoff ||
        originalHandoff ||
        params.get('profile') === 'edit' ||
        params.get('open') === 'profile-editor'

      if (academyHandoff) {
        sessionStorage.removeItem(
          'yh_react_academy_profile_edit_once_v1'
        )
      }

      if (originalHandoff) {
        sessionStorage.removeItem(
          'yh_open_dashboard_profile_editor_v1'
        )
      }
    } catch { /* Optional browser storage unavailable; continue without persistence. */ }

    if (shouldOpen) {
      editorDeepLinkConsumedRef.current = true

      try {
        const params = new URLSearchParams(window.location.search)
        let changed = false

        if (params.get('profile') === 'edit') {
          params.delete('profile')
          changed = true
        }

        if (params.get('open') === 'profile-editor') {
          params.delete('open')
          changed = true
        }

        if (changed) {
          if (
            window.location.pathname === '/dashboard' &&
            !params.has('workspace')
          ) {
            params.set('workspace', 'profile')
          }

          const query = params.toString()

          window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname +
              (query ? '?' + query : '') +
              window.location.hash,
          )
        }
      } catch {
        /* Keep the editor available when History API is blocked. */
      }

      openEditorFromHandoff()
    }
  }, [isSelf, profile])

  const saveProfile =
    async (event) => {
      event.preventDefault()

      const displayName =
        clean(
          draft.displayName,
        )

      const username = usernameChanged ? usernameCandidate : clean(profile?.username)
      if (saving) return

      if (!displayName) {
        onToast?.(
          'Display name is required.',
          'error',
        )
        return
      }

      if (!username) {
        onToast?.(
          'Username is required.',
          'error',
        )
        return
      }

      if (usernameChanged && !isValidProfileUsername(username)) {
        usernameField.current?.focus()
        return
      }

      setSaving(true)
      try {
        // Check again before uploads or profile writes, since availability can change.
        if (usernameChanged) {
          let available
          try {
            available = await readProfileUsernameAvailability(username, AbortSignal.timeout(8000))
          } catch {
            setUsernameCheck({ value: username, status: 'unavailable' })
            usernameField.current?.focus()
            return
          }
          if (!available) {
            setUsernameCheck({ value: username, status: 'taken' })
            usernameField.current?.focus()
            return
          }
        }
        const payload = {
          display_name:
            displayName,

          username,

          bio:
            clean(
              draft.bio,
            ),

          search_tags:
            splitList(
              draft.tags,
            ),

          role_track:
            clean(
              draft.roleTrack,
            ),

          looking_for:
            splitList(
              draft.lookingFor,
            ),

          can_offer:
            splitList(
              draft.canOffer,
            ),

          availability:
            clean(
              draft.availability,
            ),

          work_mode:
            clean(
              draft.workMode,
            ),

          proof_focus:
            clean(
              draft.proofFocus,
            ),

          marketplace_ready:
            String(
              draft.marketplaceReady,
            ).toLowerCase() ===
            'yes',
        }

        if (removeAvatar) payload.remove_avatar = true
        if (removeCover) payload.remove_cover_photo = true

        if (avatarFile) {
          payload.avatar =
            await uploadProfileAsset(
              avatarFile,
              'avatar',
            )
        }

        if (coverFile) {
          payload.cover_photo =
            await uploadProfileAsset(
              coverFile,
              'cover',
            )
        }

        const result =
          await apiFetch(
            '/api/academy/profile',
            {
              method: 'PATCH',
              body:
                JSON.stringify(
                  payload,
                ),
            },
          )

        if (!result?.profile) {
          throw new Error(
            result?.message ||
              'Profile save succeeded but no profile was returned.',
          )
        }

        const saved = normalizeProfile(result.profile, {}, 'self')
        const savedName = clean(saved.displayName || displayName)

        const savedAvatar = removeAvatar
          ? ''
          : clean(payload.avatar || saved.avatar || profile?.avatar)

        const savedCover = removeCover
          ? ''
          : clean(payload.cover_photo || saved.coverPhoto || profile?.coverPhoto)

        try {
          let previousCache = {}

          try {
            previousCache = JSON.parse(
              localStorage.getItem('yh_academy_profile_cache_v1') || '{}',
            ) || {}
          } catch {
            /* An invalid cache is safe to replace. */
          }

          localStorage.setItem(
            'yh_academy_profile_cache_v1',
            JSON.stringify({
              ...previousCache,
              ...result.profile,
              display_name: savedName,
              displayName: savedName,
              fullName: savedName,
              name: savedName,
              username,
              avatar: savedAvatar,
              avatarUrl: savedAvatar,
              avatar_url: savedAvatar,
              profilePhoto: savedAvatar,
              photoURL: savedAvatar,
              cover_photo: savedCover,
              coverPhoto: savedCover,
              coverUrl: savedCover,
              profile_avatar_removed:
                removeAvatar ||
                result.profile.profile_avatar_removed === true,
              profile_cover_removed:
                removeCover ||
                result.profile.profile_cover_removed === true,
              updatedAt: new Date().toISOString(),
            }),
          )
        } catch {
          /* Profile save already succeeded; cache is optional. */
        }

        try {
          localStorage.setItem(
            'yh_user_name',
            savedName,
          )
          localStorage.setItem('yh_user_full_name', savedName)
          localStorage.setItem('yh_user_display_name', savedName)

          localStorage.setItem(
            'yh_user_username',
            username,
          )

          localStorage.setItem(
            'yh_user_profile_bio',
            payload.bio,
          )

          if (payload.avatar) {
            localStorage.setItem(
              'yh_user_avatar',
              payload.avatar,
            )
          }

          if (
            payload.cover_photo
          ) {
            localStorage.setItem(
              'yh_user_cover_photo',
              payload.cover_photo,
            )
          }
        } catch { /* Optional browser storage unavailable; continue without persistence. */ }

        if (removeAvatar || removeCover) {
          try {
            if (removeAvatar) localStorage.removeItem('yh_user_avatar')
            if (removeCover) localStorage.removeItem('yh_user_cover_photo')
          } catch { /* Optional browser storage unavailable; continue without persistence. */ }
        }

        setEditing(false)

        try {
          clearOwnProfileRequests()
          window.dispatchEvent(new CustomEvent('yh:profile-updated', {
            detail: {
              confirmedIdentity: {
                displayName: savedName,
                username,
                avatar: savedAvatar,
                profile_avatar_removed: removeAvatar || result.profile.profile_avatar_removed === true,
              },
            },
          }))
        } catch {
          /* Noncritical in restricted browser runtimes. */
        }

        await hydrate()

        onToast?.(
          'YH Universe profile updated.',
          'success',
        )
      } catch (saveError) {
        onToast?.(
          saveError?.message ||
            'Failed to save profile.',
          'error',
        )
      } finally {
        setSaving(false)
      }
    }

  const submitProfilePost = async event => {
    event.preventDefault()
    if (!isSelf || postBusy) return

    const body = clean(postBody)
    if (!body) return

    setPostBusy(true)
    try {
      await apiFetch('/api/academy/feed/posts', {
        method: 'POST',
        body: JSON.stringify({
          body,
          mediaReceipt: '',
          feedScope: 'global',
          nicheKey: '',
          nicheLabel: '',
          audience: 'global'
        })
      })

      setPostBody('')
      onToast?.('Posted to Global Community.', 'success')
      clearOwnProfileRequests()
      void hydrate()
    } catch (postError) {
      onToast?.(
        postError?.message || 'Failed to create post.',
        'error'
      )
    } finally {
      setPostBusy(false)
    }
  }

  const toggleFollow =
    async () => {
      if (!profile?.id) return

      setFollowBusy(true)

      try {
        const result =
          await apiFetch(
            `/api/academy/community/members/${encodeURIComponent(
              profile.id,
            )}/follow`,
            {
              method: 'POST',

              body:
                JSON.stringify({
                  following:
                    !profile.followedByMe,
                }),
            },
          )

        const nextFollowing =
          typeof result
            ?.following ===
          'boolean'
            ? result.following
            : !profile.followedByMe

        setProfile(
          (current) => ({
            ...current,

            followedByMe:
              nextFollowing,

            followersCount:
              Number(
                result
                  ?.followersCount ??
                  result
                    ?.followers_count ??
                  current
                    .followersCount,
              ),
          }),
        )

        onToast?.(
          nextFollowing
            ? 'User followed.'
            : 'User unfollowed.',
          'success',
        )
      } catch (followError) {
        onToast?.(
          followError?.message ||
            'Failed to update follow status.',
          'error',
        )
      } finally {
        setFollowBusy(false)
      }
    }

  const addFriend =
    async () => {
      if (!profile?.id) return

      setFriendBusy(true)

      try {
        await apiFetch(
          '/api/academy/feed/friend-requests',
          {
            method: 'POST',

            body:
              JSON.stringify({
                receiverId:
                  profile.id,
              }),
          },
        )

        setProfile(
          (current) => ({
            ...current,

            outgoingFriendRequestPending:
              true,
          }),
        )

        onToast?.(
          'Friend request sent.',
          'success',
        )
      } catch (friendError) {
        onToast?.(
          friendError?.message ||
            'Failed to send friend request.',
          'error',
        )
      } finally {
        setFriendBusy(false)
      }
    }

  const acceptFriendRequest = async () => {
    const requestId = clean(profile?.incomingFriendRequestId)

    if (!requestId) {
      onToast?.('Missing friend request id.', 'error')
      return
    }

    setFriendBusy(true)

    try {
      await apiFetch(
        '/api/academy/feed/friend-requests/' +
          encodeURIComponent(requestId) +
          '/respond',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'accept' }),
        },
      )

      setProfile(current => ({
        ...current,
        isFriend: true,
        incomingFriendRequestPending: false,
        incomingFriendRequestId: '',
        outgoingFriendRequestPending: false,
      }))

      onToast?.('Friend request accepted.', 'success')
      void hydrate()
    } catch (requestError) {
      onToast?.(
        requestError?.message || 'Failed to accept friend request.',
        'error',
      )
    } finally {
      setFriendBusy(false)
    }
  }

  const openingMessageRef = useRef(false)
  const openMessage =
    async () => {
      if (!profile?.id || isSelf || openingMessageRef.current) return
      openingMessageRef.current = true

      setMessageBusy(true)
      const owner = messagesOwner()

      try {
        await verifyUniversalMessaging()
        if (owner !== messagesOwner()) return
        const result =
          await apiFetch(
            '/api/realtime/rooms',
            {
              method: 'POST',

              body:
                JSON.stringify({
                  roomType: 'dm',
                  roomScope: 'universal',

                  targetUserId:
                    profile.id,
                }),
            },
          )

        if (!result?.room?.id || result.room.room_scope !== 'universal') {
          throw new Error(
            'Failed to create direct message room.',
          )
        }

        if (owner !== messagesOwner()) return
        rememberMessageProfile(profile)
        const room = normalizeRoom(result.room, profile)
        updateMessagesInbox(current => [room, ...current.filter(item => item.id !== room.id)])
        navigate(universalInboxPath(room.id))
      } catch (messageError) {
        onToast?.(
          messageError?.message ||
            'Failed to open direct message.',
          'error',
        )
      } finally {
        openingMessageRef.current = false
        setMessageBusy(false)
      }
    }

  const openPostInFeed = (postId = '') => {
    const id = clean(postId)
    if (!id) return

    navigate(
      '/academy/community?postId=' + encodeURIComponent(id),
    )
  }

  const posts =
    useMemo(
      () =>
        Array.isArray(
          profile?.recentPosts,
        )
          ? profile.recentPosts
          : [],
      [profile],
    )

  /* YHU_PROFILE_UI_REDESIGN_20261028 */

  // Match the app fallback so opening Profile keeps the original loader, without a second panel.
  if (loading) return <UniverseLoading />

  if (error || !profile) {
    return (
      <section className="yhu-profile-workspace yhu-profile-workspace--pending" aria-label={memberUiCopy("YH Universe profile")}>
        <header className="yhu-profile-toolbar">
          <div className="yhu-profile-page-heading"><h1><YHUText value={isSelf ? "My Profile" : "Member Profile"} /></h1></div>
          {onBack && <button type="button" className="yhu-profile-button" onClick={onBack}>{backLabel}</button>}
        </header>
        <div className="yhu-profile-status" role="status">
          {error && error !== 'Profile not found.' ? error : memberUiCopy("Profile not found.")}
          <button type="button" className="yhu-profile-button"
            onClick={() => void hydrate()}><YHUText value={"Try Again"} /></button>
        </div>
      </section>
    )
  }

  const signals = [
    ['Looking For', profile.lookingFor],
    ['Can Offer', profile.canOffer],
    ['Availability', profile.availability],
    ['Work Mode', profile.workMode],
    ['Proof Focus', profile.proofFocus],
  ].filter(([, value]) =>
    Array.isArray(value) ? value.length > 0 : Boolean(value)
  )

  const editFields = [
    ['displayName', 'Display Name'],
    ['username', 'Username'],
    ['roleTrack', 'Role Track'],
    ['tags', 'Search Tags'],
    ['lookingFor', 'Looking For'],
    ['canOffer', 'Can Offer'],
    ['availability', 'Availability'],
    ['workMode', 'Work Mode'],
    ['proofFocus', 'Proof Focus'],
  ]

  return (
    <section
      id="yh-dashboard-profile-view-workspace"
      className="yh-dashboard-system-workspace yhu-profile-workspace"
      aria-label={memberUiCopy("YH Universe profile")}
      data-yh-dashboard-react-surface="profile"
    >
      <div
        id="academy-profile-view"
        className="yhu-profile-scroll"
        data-profile-layout={isSelf ? 'self' : 'visited'}
      >
        <div className="yhu-profile-container">
          <header className="yhu-profile-toolbar">
            <div className="yhu-profile-page-heading">
              <span className="yhu-profile-eyebrow">
                YH UNIVERSE / PROFILE
              </span>
              <h1><YHUText value={isSelf ? "My Profile" : "Member Profile"} /></h1>
            </div>

            {!isSelf && (
              <div className="yhu-profile-member-actions" role="group" aria-label={memberUiCopy("Member actions")}>
                  <button type="button" className="yhu-profile-button is-primary yhu-profile-direct-message"
                    disabled={messageBusy} onClick={openMessage}>
                    {messageBusy ? <YHUStaticCopy value={"Opening..."} /> : yhuReviewedCopy("Message")}
                  </button>
                  <button type="button" className="yhu-profile-button"
                    aria-pressed={profile.followedByMe} disabled={followBusy} onClick={toggleFollow}>
                    {followBusy ? <YHUStaticCopy value={"Updating..."} />
                      : profile.followedByMe ? yhuReviewedCopy("Following") : <YHUStaticCopy value={"Follow"} />}
                  </button>

                  <button
                    type="button"
                    className="yhu-profile-button"
                    disabled={
                      friendBusy ||
                      profile.isFriend ||
                      (
                        profile.outgoingFriendRequestPending &&
                        !profile.incomingFriendRequestPending
                      )
                    }
                    onClick={
                      profile.incomingFriendRequestPending
                        ? acceptFriendRequest
                        : addFriend
                    }
                  >
                    {profile.isFriend
                      ? yhuReviewedCopy("Friends")
                      : profile.incomingFriendRequestPending
                        ? friendBusy ? <YHUStaticCopy value={"Accepting..."} /> : <YHUStaticCopy value={"Accept Request"} />
                        : profile.outgoingFriendRequestPending
                          ? <YHUStaticCopy value={"Request Sent"} />
                          : friendBusy ? yhuReviewedCopy("Sending...") : <YHUStaticCopy value={"Add Friend"} />}
                  </button>
              </div>
            )}

            <div className="yhu-profile-toolbar-actions">
              {onBack && <button type="button" className="yhu-profile-button" onClick={onBack}>{backLabel}</button>}


              {isSelf && (
                <button type="button" className="yhu-profile-button is-primary"
                  onClick={openEditor}><YHUText value={"Edit Profile"} /></button>
              )}
            </div>
          </header>

          {/* YHU_PROFILE_RESUME_FEED_V1 */}
          <div className="yhu-profile-resume-layout">
            <aside className="yhu-profile-resume-sidebar" aria-label={memberUiCopy("Profile information")}>
              <section className="yhu-profile-hero" aria-label={memberUiCopy("Profile overview")}>
            <div className="yhu-profile-resume-banner">
              {profile.coverPhoto && (
                <ProfileCoverImage key={profile.coverPhoto} src={profile.coverPhoto} />
              )}


            </div>

            <div className="yhu-profile-resume-identity">
              <div className="yhu-profile-resume-avatar">
                <ProfileAvatar src={profile.avatar} key={profile.avatar} viewable />
              </div>
              <div className="yhu-profile-resume-identity-copy">
                <h2>{profile.displayName}</h2>
                <p>{profile.username ? '@' + profile.username : '@yh-member'}</p>
                {profile.verificationBadges?.length > 0 && (
                  <div className="yhu-profile-tags" aria-label={memberUiCopy("Verification badges")}>
                    {profile.verificationBadges.map(division => {
                      const code = division === 'academy' ? 'YHA' : 'YHF'
                      return (
                        <span key={division}>
                          <img src={'/images/' + code.toLowerCase() + '%20badge.png'} alt="" width="18" height="18" />
                          {code}<YHUText value={" Verified"} /></span>
                      )
                    })}
                  </div>
                )}


              </div>


            </div>



              <div className="yhu-profile-social"
              aria-label={memberUiCopy("Profile social statistics")}>
              <div><strong>{profile.followersCount}</strong><span><YHUText value={"Followers"} /></span></div>
              <div><strong>{profile.followingCount}</strong><span><YHUText value={"Following"} /></span></div>
              <div><strong>{profile.friendsCount}</strong><span><YHUText value={"Friends"} /></span></div>
            </div>
            </section>
              <section className="yhu-profile-card yhu-profile-about">
              <div className="yhu-profile-card-heading">
                <span><YHUText value={"ABOUT"} /></span>
                <h3><YHUText value={"About Me"} /></h3>
              </div>

              <p className="yhu-profile-bio">{profile.bio}</p>

              {profile.roleTrack && (
                <div className="yhu-profile-mini-detail">
                  <span><YHUText value={"Role Track"} /></span>
                  <strong>{profile.roleTrack}</strong>
                </div>
              )}

              {profile.searchTags.length > 0 && (
                <div className="yhu-profile-tags">
                  {profile.searchTags.map(tag => (
                    <span key={tag}>{'#' + tag.replace(/^#/, '')}</span>
                  ))}
                </div>
              )}
            </section>

              {/* YHU_PROFILE_IDENTITY_R7 */}
              <section
                className="yhu-profile-card yhu-profile-identity-details"
                aria-label={memberUiCopy("Membership and profile information")}
              >
                <div className="yhu-profile-card-heading">
                  <span><YHUText value={"MEMBERSHIP & PROFILE"} /></span>
                  <h3><YHUText value={"Profile details"} /></h3>
                </div>

                <div className="yhu-profile-identity-grid">
                  <div className="yhu-profile-identity-item">
                    <span><YHUText value={"Member Role"} /></span>
                    <strong>{profile.roleLabel}</strong>
                  </div>

                  <div className="yhu-profile-identity-item">
                    <span><YHUText value={"Profile Type"} /></span>
                    <strong>
                      {isSelf ? yhuReviewedCopy("Unified profile") : yhuReviewedCopy("Member profile")}
                    </strong>
                  </div>

                  {profile.marketplaceReady && (
                    <div className="yhu-profile-identity-item">
                      <span><YHUText value={"Marketplace"} /></span>
                      <strong><YHUText value={"Marketplace Ready"} /></strong>
                    </div>
                  )}
                </div>



              </section>
              <section className="yhu-profile-card">
                <div className="yhu-profile-card-heading">
                  <span><YHUStaticCopy value={"PROFILE SIGNALS"} /></span>
                  <h3><YHUText value={"Collaboration profile"} /></h3>
                </div>

                {signals.length > 0 ? (
                  <div className="yhu-profile-signal-grid">
                    {signals.map(([label, value]) => (
                      <div key={label} className="yhu-profile-signal">
                        <span>{label}</span>
                        <strong>
                          {Array.isArray(value) ? value.join(', ') : value}
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="yhu-profile-muted"><YHUText value={"No collaboration details added yet."} /></p>
                )}
              </section>
            </aside>

            <div className="yhu-profile-resume-feed">
              {isSelf && (
                <section className="yhu-profile-card yhu-profile-composer" aria-label={memberUiCopy("Create a post")}>
                  <div className="yhu-profile-card-heading">
                    <span><YHUText value={"SHARE WITH THE ACADEMY"} /></span>
                    <h3><YHUText value={"Create a post"} /></h3>
                  </div>
                  <form onSubmit={submitProfilePost}>
                    <label className="yhu-profile-composer-label" htmlFor="yhu-profile-post-body"><YHUText value={"What's on your mind?"} /></label>
                    <textarea id="yhu-profile-post-body" rows={3}
                      placeholder="Share an update with the Academy..."
                      value={postBody} disabled={postBusy}
                      onChange={event => setPostBody(event.target.value)} />
                    <div className="yhu-profile-composer-actions">
                      <span><YHUText value={"Posting to the Academy global feed"} /></span>
                      <button type="submit" className="yhu-profile-button is-primary"
                        disabled={postBusy || !clean(postBody)}>
                        {postBusy ? <YHUStaticCopy value={"Posting..."} /> : <YHUStaticCopy value={"Post"} />}
                      </button>
                    </div>
                  </form>
                </section>
              )}
              <section className="yhu-profile-card">
                <div className="yhu-profile-card-heading">
                  <span><YHUText value={"POSTS"} /></span>
                  <h3><YHUText value={"Posts & shared posts"} /></h3>
                </div>

                {posts.length > 0 ? (
                  <div className="yhu-profile-post-list">
                    {posts.map((post, index) => (
                      <article key={post.id || index} className="yhu-profile-post">
                        <div className="yhu-profile-post-head">
                          <div className="yhu-profile-post-avatar">
                            <ProfileAvatar src={profile.avatar} />
                          </div>
                          <div className="yhu-profile-post-author">
                            <strong>{profile.displayName}</strong>
                            <span>{post.created_at || post.createdAt
                              ? new Date(post.created_at || post.createdAt).toLocaleDateString()
                              : <YHUStaticCopy value={"Recently"} />} · {post.share ? <YHUStaticCopy value={"Shared post"} /> : <YHUStaticCopy value={"Post"} />}</span>
                          </div>
                          {isSelf && socialState !== 'loading' && getProfilePostActions(post, profile.id).length > 0 && (
                            <ProfilePostActions
                              post={post}
                              profileId={profile.id}
                              onToast={onToast}
                              onSaved={(updated) => {
                                clearOwnProfileRequests()
                                setProfile(current => {
                                  if (!current || current.id !== profile.id) return current
                                  return {
                                    ...current,
                                    recentPosts: updated
                                      ? current.recentPosts.map(item => item.id === post.id ? { ...item, ...updated } : item)
                                      : current.recentPosts.filter(item => item.id !== post.id),
                                  }
                                })
                              }}
                            />
                          )}
                        </div>
                        <p>{clean(post.body || post.text) || (post.share ? <YHUStaticCopy value={"Shared a post from the Academy feed."} /> : '')}</p>
                        <div className="yhu-profile-post-engagement">
                          <span>{Number(post.like_count ?? post.likeCount ?? 0)} <YHUStaticCopy value={"likes"} /></span>
                          <span>{Number(post.comment_count ?? post.commentCount ?? 0)}{" "}<YHUText value={"comments"} /></span>
                        </div>

                        {post.id && (
                          <button
                            type="button"
                            className="yhu-profile-button"
                            onClick={() => openPostInFeed(post.id)}
                          ><YHUText value={"Open in Feed"} /></button>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="yhu-profile-muted">
                    {socialState === 'loading' ? <YHUStaticCopy value={"Loading recent posts…"} /> : socialState === 'unavailable'
                      ? <YHUStaticCopy value={"Recent posts could not be loaded."} />
                      : isSelf ? <YHUStaticCopy value={"You have not shared any posts yet."} /> : <YHUStaticCopy value={"This member has not shared any posts yet."} />}
                  </p>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>

      {cropTarget && createPortal(
<YHUProfileMediaCropper
          key={`${cropTarget.kind}:${cropTarget.file?.name}:${cropTarget.file?.size}:${cropTarget.file?.lastModified}`}
          file={cropTarget.file}
          kind={cropTarget.kind}
          onApply={applyMedia}
          onCancel={() => setCropTarget(null)}
          onToast={onToast}
        />,
        document.body
      )}

      {editing && createPortal(
<div className="yhu-profile-editor-overlay" role="dialog"
          aria-modal="true" aria-labelledby="yhu-profile-editor-title">
          <div className="yhu-profile-editor-panel">
            <header className="yhu-profile-editor-head">
              <div>
                <span className="yhu-profile-eyebrow"><YHUText value={"UNIFIED PROFILE"} /></span>
                <h2 id="yhu-profile-editor-title"><YHUText value={"Edit Profile"} /></h2>
                <p><YHUText value={"Update your profile information and photos."} /></p>
              </div>

              <button aria-label={memberUiCopy("Close")} title={yhuReviewedCopy("Close")} data-yhu-profile-close-compact="true" type="button" className="yhu-profile-button is-quiet"
                disabled={saving} onClick={() => setEditing(false)}>×</button>
            </header>

            <form className="yhu-profile-editor-form" onSubmit={saveProfile}>
              <div className="yhu-profile-editor-fields">

                <div className="yhu-p2-media">
                  <div className="yhu-p2-cover">
                    <div className="yhu-p2-cover-preview">
                      {!removeCover && (coverPreview || profile.coverPhoto) && (
                        <ProfileCoverImage key={coverPreview || profile.coverPhoto} src={coverPreview || profile.coverPhoto} />
                      )}
                      <span><YHUText value={"Cover Photo"} /></span>
                    </div>

                    <div className="yhu-p2-actions">
                      <label className="yhu-profile-button is-quiet"><YHUText value={"Change Cover"} /><input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={event => {
                            chooseMedia(event.target.files?.[0], 'cover')
                            event.target.value = ''
                          }}
                        />
                      </label>

                      <button type="button"
                        className="yhu-profile-button is-quiet"
                        disabled={
                          removeCover ||
                          (!coverFile && !profile?.coverPhoto)
                        }
                        onClick={() => clearMedia('cover')}><YHUText value={"Remove Cover"} /></button>
                    </div>
                  </div>

                  <div className="yhu-p2-avatar-row">
                    <div className="yhu-p2-avatar">
                      <ProfileAvatar src={removeAvatar ? '' : avatarPreview || profile?.avatar} />
                    </div>

                    <div className="yhu-p2-avatar-controls">
                      <strong><YHUText value={"Profile Picture"} /></strong>
                      <div className="yhu-p2-actions">
                        <label className="yhu-profile-button is-quiet"><YHUText value={"Change Profile Picture"} /><input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={event => {
                              chooseMedia(event.target.files?.[0], 'avatar')
                              event.target.value = ''
                            }}
                          />
                        </label>

                        <button type="button"
                          className="yhu-profile-button is-quiet"
                          disabled={
                            removeAvatar ||
                            (!avatarFile && !profile?.avatar)
                          }
                          onClick={() => clearMedia('avatar')}>
                          <YHUStaticCopy value={"Remove Profile Picture"} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {editFields.map(([key, label]) => (
                  <label key={key} className="yhu-profile-field">
                    <span>{label}</span>
                    <input type="text" value={draft[key] || ''}
                      required={key === 'displayName' || key === 'username'}
                      autoFocus={key === 'displayName'}
                      ref={key === 'username' ? usernameField : undefined}
                      aria-describedby={key === 'username' ? 'yhu-profile-username-feedback' : undefined}
                      aria-invalid={key === 'username' && ['taken', 'invalid'].includes(usernameStatus) ? true : undefined}
                      autoCapitalize={key === 'username' ? 'none' : undefined}
                      spellCheck={key === 'username' ? false : undefined}
                      disabled={key === 'username' && saving}
                      onChange={event =>
                        setDraft(current => ({
                          ...current,
                          [key]: event.target.value
                        }))
                      }
                    />
                    {key === 'username' && (
                      <small id="yhu-profile-username-feedback" className="yhu-profile-username-feedback"
                        data-status={usernameStatus} role="status">
                        {usernameFeedback && <YHUText value={usernameFeedback} />}
                      </small>
                    )}
                  </label>
                ))}

                <label className="yhu-profile-field is-full">
                  <span><YHUText value={"Bio"} /></span>
                  <textarea rows={4} value={draft.bio || ''}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        bio: event.target.value
                      }))
                    }
                  />
                </label>

                <label className="yhu-profile-field">
                  <span><YHUText value={"Marketplace Ready"} /></span>
                  <select value={draft.marketplaceReady || 'no'}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        marketplaceReady: event.target.value
                      }))
                    }
                  >
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </label>


              </div>

              <footer className="yhu-profile-editor-actions">
                <button type="button" className="yhu-profile-button is-quiet"
                  disabled={saving} onClick={() => setEditing(false)}><YHUText value={"Cancel"} /></button>
                <button type="submit" className="yhu-profile-button is-primary"
                  disabled={saving || ['checking', 'taken', 'invalid'].includes(usernameStatus)}>
                  {saving ? <YHUStaticCopy value={"Saving Profile..."} /> : yhuReviewedCopy("Save Changes")}
                </button>
              </footer>
            </form>
          </div>
        </div>,
        document.body
      )}
    </section>
  )

}
