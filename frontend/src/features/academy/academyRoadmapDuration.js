// Tagged bounds are for display only; form values stay unchanged.
const durations = {
  "30 minutes": [
    "minutes",
    30
  ],
  "1 hour": [
    "hour",
    1
  ],
  "2 hours": [
    "hour",
    2
  ],
  "3+ hours": [
    "atLeast",
    3
  ],
  "3-5 hours": [
    "range",
    3,
    5
  ],
  "6-10 hours": [
    "range",
    6,
    10
  ],
  "11-20 hours": [
    "range",
    11,
    20
  ],
  "20+ hours": [
    "atLeast",
    20
  ],
  "less than 5 hours": [
    "below",
    5
  ],
  "5-6 hours": [
    "range",
    5,
    6
  ],
  "7-8 hours": [
    "range",
    7,
    8
  ],
  "8+ hours": [
    "atLeast",
    8
  ]
}

export function roadmapDurationLabel(locale, value, english) {
  if (locale === 'en' || !Object.hasOwn(durations, value)) return english
  const [kind, start, end] = durations[value]
  // Filipino provides the same minute/hour terms used in Cebuano.
  const language = locale === 'ceb' ? 'fil' : locale
  const format = new Intl.NumberFormat(language, {
    style: 'unit',
    unit: kind === 'minutes' ? 'minute' : 'hour',
    unitDisplay: 'long',
  })
  if (kind === 'range') {
    return typeof format.formatRange === 'function'
      ? format.formatRange(start, end)
      : format.format(start) + '\u2013' + format.format(end)
  }
  const time = format.format(start)
  if (kind === 'atLeast') return '\u2265 ' + time
  if (kind === 'below') return '< ' + time
  return time
}
