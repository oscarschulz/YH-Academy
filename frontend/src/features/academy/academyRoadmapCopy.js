// Display formatting only. The Roadmap counts and stored values are left intact.
export function roadmapNumber(locale, value) {
  return locale === 'en' ? String(value) : new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 10 }).format(value)
}

export function roadmapPercent(locale, value) {
  if(locale === 'en') return String(value) + '%'
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 10 }).format(Number(value) / 100)
}

export function roadmapRatio(locale, done, total) {
  return roadmapNumber(locale, done) + '/' + roadmapNumber(locale, total)
}

export function roadmapTemplate(template, slots) {
  return template.replace(/\{([a-z]+)\}/g, (token,key)=>Object.hasOwn(slots,key) ? String(slots[key]) : token)
}
