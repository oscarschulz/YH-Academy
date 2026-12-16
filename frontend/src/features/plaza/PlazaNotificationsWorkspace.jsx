import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import { useNavigate } from 'react-router-dom'
import { plazaNotificationDestination } from './plazaNotificationDestination.js'
import { useWebLanguage } from '../../app/webLanguage'
import { clean, roleLabel, formatDate, relatedLabel } from './plazaNotificationViewUtils.js'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { io } from 'socket.io-client'
import {
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  PLAZA_NOTIFICATION_ROLES,
  markAllPlazaNotificationsRead,
  markPlazaNotificationRead,
  readPlazaNotifications,
} from './plazaNotifications'

import {
  readPlazaUiState,
  updatePlazaUiState,
} from './plazaUiState'

import './PlazaNotificationsWorkspace.css'

export default function PlazaNotificationsWorkspace({
  onToast,
  onWorkspaceOpen,
}) {
  const navigate = useNavigate()
  const notificationCopy = useUiCopy()
  /* YHU_PLAZA_PHASE2_SERVER_NOTIFICATION_AUTHORITY */
  const [localItems, setLocalItems] = useState(
    () => readPlazaNotifications()
  )
  const [serverItems, setServerItems] = useState([])
  const [serverError, setServerError] = useState('')

  const items = useMemo(
    () => [
      ...serverItems,
      ...localItems.map(item => ({
        ...item,
        storageSource: 'local'
      }))
    ],
    [serverItems, localItems]
  )

  const [
    role,
    setRole,
  ] = useState(
    () => {
      const saved =
        clean(
          readPlazaUiState()
            .activeNotificationRole,
        )

      return (
        PLAZA_NOTIFICATION_ROLES.some(
          ([key]) =>
            key === saved,
        )
          ? saved
          : 'all'
      )
    },
  )

  useEffect(() => {
    let active = true

    const refreshLocal = () => {
      if (active) setLocalItems(readPlazaNotifications())
    }

    const refreshServer = async () => {
      if (document.hidden) return

      try {
        const result = await apiFetch(
          '/api/realtime/notifications',
          { method: 'GET', cache: 'no-store' }
        )

        if (!active) return

        if (!Array.isArray(result?.notifications)) {
          throw Error('Invalid notification response.')
        }

        const records = result.notifications
          .filter(item => [
            item.source,
            item.notificationType,
            item.notification_type,
            item.target,
            item.targetType
          ].some(value =>
            /plaza|business.chat/i.test(String(value || ''))
          ))
          .filter(item => item.id)
          .map(item => ({
            ...item,
            id: 'server:' + item.id,
            serverId: String(item.id),
            storageSource: 'server',
            title: clean(item.title) || 'Plaza notification',
            text: clean(item.text || item.message || item.body),
            audienceRole: 'personal',
            relatedType: /conversation|directory-chat|business.chat/i.test(
              String(item.target || item.targetType || '')
            ) ? 'conversation' : /inbox/i.test(
              String(item.target || '')
            ) ? 'inbox' : /request/i.test(
              String(item.target || '')
            ) ? 'request' : 'general',
            relatedId: clean(item.targetId || item.target_id),
            status: item.isRead || item.is_read || item.read
              ? 'read' : 'unread',
            createdAt: item.createdAt || item.created_at
          }))

        setServerItems(records)
        setServerError('')
      } catch (error) {
        if (active) {
          setServerError(
            error?.message || true
          )
        }
      }
    }

    const refresh = () => {
      refreshLocal()
      void refreshServer()
    }

    refresh()
    window.addEventListener('storage', refreshLocal)
    window.addEventListener('focus', refresh)

    /* YHU_PLAZA_PHASE3_REALTIME_NOTIFICATIONS */

    const token = getStoredAuthToken()

    const socket = io({
      withCredentials: true,
      transports: [
        'websocket',
        'polling'
      ],
      auth: token ? { token } : {}
    })

    const onRealtimeNotification = () => {
      void refreshServer()
    }

    socket.on(
      'realtimeNotification',
      onRealtimeNotification
    )

    socket.on(
      'connect',
      onRealtimeNotification
    )

    const interval = window.setInterval(refreshServer, 45000)

    return () => {
      active = false

      socket.off(
        'realtimeNotification',
        onRealtimeNotification
      )

      socket.off(
        'connect',
        onRealtimeNotification
      )

      socket.disconnect()

      window.clearInterval(interval)
      window.removeEventListener('storage', refreshLocal)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const visible =
    useMemo(
      () =>
        items
          .filter(
            (item) =>
              role ===
                'all' ||
              item.audienceRole ===
                'all' ||
              item.audienceRole ===
                role,
          )
          .sort(
            (a, b) =>
              new Date(
                b.createdAt,
              ).getTime() -
              new Date(
                a.createdAt,
              ).getTime(),
          ),
      [
        items,
        role,
      ],
    )

  const unreadCount =
    items.filter(
      (item) =>
        item.status ===
        'unread',
    ).length

  const openNotification = async (notification) => {
    let updated

    if (notification.storageSource === 'server') {
      try {
        const result = await apiFetch(
          '/api/realtime/notifications/' +
            encodeURIComponent(notification.serverId) +
            '/read',
          {
            method: 'POST',
            body: JSON.stringify({})
          }
        )

        if (result?.success !== true) {
          throw Error('Backend did not confirm read status.')
        }

        updated = { ...notification, status: 'read' }

        setServerItems(current => current.map(item =>
          item.serverId === notification.serverId
            ? updated : item
        ))
      } catch (error) {
        onToast?.(
          error?.message || 'Read status was not saved.',
          'error'
        )
        return
      }
    } else {
      updated = markPlazaNotificationRead(notification.id)
      if (!updated) return
      setLocalItems(readPlazaNotifications())
    }

    const destination = plazaNotificationDestination(
      updated.target || updated.targetType,
      updated.relatedId,
    )
    if (destination) {
      navigate(destination)
      return
    }

    if (updated.relatedType === 'conversation' && updated.relatedId) {
      try {
        sessionStorage.setItem(
          'yh_plaza_open_conversation_id',
          updated.relatedId
        )
      } catch { /* Optional browser storage unavailable; continue without persistence. */ }

      onWorkspaceOpen?.('plazas-conversations')
      return
    }

    if (updated.relatedType === 'inbox') {
      if (updated.relatedId) {
        try {
          sessionStorage.setItem(
            'yh_plaza_open_inbox_id',
            updated.relatedId
          )
        } catch { /* Optional browser storage unavailable; continue without persistence. */ }
      }

      onWorkspaceOpen?.('plazas-inbox')
      return
    }

    if (updated.relatedType === 'request') {
      navigate('/plaza/requests' + (updated.relatedId
        ? '?' + new URLSearchParams({ requestId: updated.relatedId }) : ''))
      return
    }

    onToast?.(notificationCopy('Notification marked as read.'), 'success')
  }

  const markAllRead = async () => {
    const unread = serverItems.filter(item => item.status !== 'read')

    const results = await Promise.allSettled(
      unread.map(item => apiFetch(
        '/api/realtime/notifications/' +
          encodeURIComponent(item.serverId) +
          '/read',
        {
          method: 'POST',
          body: JSON.stringify({})
        }
      ))
    )

    const saved = new Set()

    results.forEach((result, index) => {
      if (
        result.status === 'fulfilled' &&
        result.value?.success === true
      ) {
        saved.add(unread[index].serverId)
      }
    })

    setServerItems(current => current.map(item =>
      saved.has(item.serverId)
        ? { ...item, status: 'read' }
        : item
    ))

    setLocalItems(markAllPlazaNotificationsRead())

    const failed = unread.length - saved.size

    onToast?.(
      failed
        ? failed + ' server notifications failed to save.'
        : notificationCopy('Plaza notifications marked as read.'),
      failed ? 'error' : 'success'
    )
  }

  return <PlazaNotificationsView items={items} visible={visible} role={role} unreadCount={unreadCount} serverError={serverError} onRoleChange={key => {
    setRole(key)
    updatePlazaUiState({ activeNotificationRole: key })
  }} markAllRead={markAllRead} openNotification={openNotification} />
}

export function PlazaNotificationsView({items, visible, role, unreadCount, serverError, onRoleChange, markAllRead, openNotification}) {
  const { code } = useWebLanguage()
  const ui = useUiCopy()
  const count = new Intl.NumberFormat(code)
  const queues = PLAZA_NOTIFICATION_ROLES.map(([key, label]) => ({
    key,
    label,
    count: count.format(items.filter(item =>
      key === 'all' || item.audienceRole === 'all' || item.audienceRole === key
    ).length),
  }))
  return (
    <section
      className="yh-dashboard-react-workspace yh-plaza-react-workspace"
      data-yh-dashboard-react-surface="plazas-notifications"
    >
      <div className="yh-plaza-notifications-scroll">
        <div className="yh-plaza-notifications-shell">
          <header className="yh-plaza-notifications-header">
            <span className="yh-plaza-react-kicker"><YHUText value="Plaza Operations" /></span>
            <h1><YHUText value="Notifications" /></h1>
            <p><YHUText value="Updates on your Plaza activity." /></p>
          </header>

          {serverError && (
            <div className="yh-plaza-react-state is-error" role="status">
              <YHUText value="Server notifications unavailable." />{typeof serverError === 'string' && <> {' '}{serverError}</>}
            </div>
          )}

          <div className="yh-plaza-notifications-toolbar">
            <div className="yh-plaza-notifications-counts">
              <strong>{count.format(unreadCount)} <YHUText value="unread" /></strong>
              <span>{count.format(items.length)} <YHUText value="total" /></span>
            </div>
            <button
              type="button"
              className="yh-plaza-notifications-action"
              disabled={unreadCount === 0}
              onClick={markAllRead}
            ><YHUText value="Mark all read" /></button>
          </div>

          <label className="yh-plaza-notifications-mobile-filter">
            <span><YHUText value="Queue" /></span>
            <select value={role} onChange={event => onRoleChange(event.target.value)}>
              {queues.map(queue => (
                <option key={queue.key} value={queue.key}>{ui(queue.label)} ({queue.count})</option>
              ))}
            </select>
          </label>

          <div className="yh-plaza-notifications-filters" role="group" aria-label={ui('Notification queues')}>
            {queues.map(queue => (
              <button
                key={queue.key}
                type="button"
                aria-pressed={role === queue.key}
                onClick={() => onRoleChange(queue.key)}
              >
                <YHUText value={queue.label} /> <span>{queue.count}</span>
              </button>
            ))}
          </div>

          {!visible.length ? (
            <div className="yh-plaza-notifications-empty" role="status">
              <strong><YHUText value="No notifications yet" /></strong>
              <p><YHUText value="New updates for this queue will appear here." /></p>
            </div>
          ) : (
            <div className="yh-plaza-notifications-list">
              {visible.map(item => {
                const unread = item.status === 'unread'
                const date = formatDate(item.createdAt, code)
                return (
                  <article key={item.id} className={'yh-plaza-notifications-row' + (unread ? ' is-unread' : '')}>
                    <div className="yh-plaza-notifications-row-top">
                      <span><YHUText value={roleLabel(item.audienceRole)} /></span>
                      <span className="yh-plaza-notifications-read-state">
                        {item.status === 'read' || unread ? <YHUText value={unread ? 'Unread' : 'Read'} /> : item.status}
                      </span>
                    </div>
                    <h3>{item.title}</h3>
                    {item.text && <p>{item.text}</p>}
                    <div className="yh-plaza-notifications-row-foot">
                      <div className="yh-plaza-notifications-row-meta">
                        <span>{relatedLabel(item.relatedType)}</span>
                        {date && <time>{date}</time>}
                      </div>
                      <button type="button" className="yh-plaza-notifications-action"
                        aria-label={ui('Open') + ': ' + item.title}
                        onClick={() => openNotification(item)}><YHUText value="Open" /></button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
