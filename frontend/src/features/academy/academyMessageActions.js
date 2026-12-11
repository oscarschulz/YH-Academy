export const academyMessageActions = [
  { action: 'edit', busyPrefix: 'edit', label: 'Edit' },
  { action: 'unsend-me', busyPrefix: 'hide', label: 'Unsend for Me' },
  { action: 'unsend-everyone', busyPrefix: 'delete', label: 'Unsend for Everyone', danger: true },
]

export function positionAcademyMessageActions(anchor, menu, viewport) {
  const gap = 6
  const edge = 8
  const below = viewport.height - anchor.bottom - edge
  const above = anchor.top - edge
  const opensAbove = below < menu.height + gap && above > below
  const maxHeight = Math.max(0, (opensAbove ? above : below) - gap)
  const height = Math.min(menu.height, maxHeight)
  return {
    left: Math.max(edge, Math.min(anchor.right - menu.width, viewport.width - edge - menu.width)),
    top: opensAbove ? anchor.top - gap - height : anchor.bottom + gap,
    maxHeight,
  }
}
