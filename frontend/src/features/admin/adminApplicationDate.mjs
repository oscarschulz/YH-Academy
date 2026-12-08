export function formatApplicationSubmittedAt(value, locale, timeZone) {
  if (typeof value !== 'string' || !value.trim()) return null
  const raw = value.trim()

  // The API supplies ISO timestamps. Preserve a calendar-only legacy value
  // without inventing a time or shifting its day in the viewer's time zone.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(raw)
  if (!day && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return null
  const calendar = new Date(raw.slice(0, 10) + 'T00:00:00.000Z')
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== raw.slice(0, 10)) return null
  const date = new Date(raw)
  if (!Number.isFinite(date.getTime())) return null
  const dateFields = { year: 'numeric', month: 'short', day: 'numeric' }
  const format = new Intl.DateTimeFormat(locale, day
    ? { ...dateFields, timeZone: 'UTC' }
    : { ...dateFields, hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone })
  return { iso: day ? raw : date.toISOString(), label: format.format(date) }
}
