import { getWorkspace, getWorkspaceSection } from '../config/workspaceRegistry.js'

export function academyWorkspacePath(key) {
  if (typeof key !== 'string') return null
  const section = key === 'academy'
    ? getWorkspace('academy')?.defaultSection
    : key.startsWith('academy-') ? key.slice('academy-'.length) : null
  const match = getWorkspaceSection('academy', section)
  return match ? '/academy/' + match.id : null
}

export function legacyDashboardAcademyTarget(pathname, search, hash = '') {
  if (pathname.toLowerCase().replace(/\/$/, '') !== '/dashboard') return null
  const params = new URLSearchParams(search)
  const pathnameTarget = academyWorkspacePath(params.get('workspace'))
  if (!pathnameTarget) return null
  params.delete('workspace')
  const query = params.toString()
  return pathnameTarget + (query ? '?' + query : '') + hash
}
