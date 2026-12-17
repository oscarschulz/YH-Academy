// User-authored text and stored data are never rewritten by this display helper.
export function inlineEmphasisParts(value = '') {
  const text = String(value ?? '')
  const pattern = /(`+)([\s\S]*?)\1|(\*{2,3})(?!\*)([^\s*](?:[^\r\n*]*?[^\s*])?)\3(?!\*)/g
  const parts = []
  let cursor = 0

  for (const match of text.matchAll(pattern)) {
    const start = match.index
    if (match[1]) {
      // Keep code examples literal, including any asterisks they contain.
      if (cursor < start + match[0].length) parts.push({ text: text.slice(cursor, start + match[0].length) })
      cursor = start + match[0].length
      continue
    }

    if (start > 0 && (text[start - 1] === '*' || text[start - 1] === '\\')) continue
    if (cursor < start) parts.push({ text: text.slice(cursor, start) })
    parts.push({ text: match[4], bold: true })
    cursor = start + match[0].length
  }

  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}

const LEGACY_ROADMAP_CONTEXT = /\s+Use this context from your Roadmap activation:\s*[\s\S]+?\s+Do this as one focused action, not a full-life overhaul\.\s*$/i

export function cleanAcademyMissionCopy(value = '') {
  // This exact old generated suffix repeated all intake answers in each card.
  // The member's stored Roadmap, answers and progress remain unchanged.
  return String(value ?? '').trim().replace(LEGACY_ROADMAP_CONTEXT, '').trim()
}

export function cleanFederationOpportunityCopy(title) {
  return String(title ?? '').replace(/^Connect with a Owner(?= in |$)/i, 'Connect with an owner')
}
