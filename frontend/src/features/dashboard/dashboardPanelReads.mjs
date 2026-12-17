const divisionReads = {
  academy: [
    ['academy', '/api/academy/progression'],
    ['leaderboard', '/api/academy/leaderboard?period=weekly&limit=5'],
    ['squad', '/api/academy/squad'],
  ],
  plazas: [['plaza', '/api/plaza/reputation?limit=50']],
  federation: [['federation', '/api/federation/influence?limit=50']],
}

export async function loadDashboardPanels({ verify, fallback, fetchPanel, isCurrent, onAccess, onPanel }) {
  await Promise.all(Object.entries(divisionReads).map(async ([division, reads]) => {
    let access
    try {
      access = await verify(division)
    } catch {
      access = fallback(division)
    }
    if (!isCurrent()) return
    onAccess(division, access)
    await Promise.all(reads.map(async ([key, url]) => {
      let payload = null
      if (access?.approved) {
        try {
          payload = await fetchPanel(url)
        } catch {
          // The individual panel gets its unavailable state without blocking others.
        }
      }
      if (isCurrent()) onPanel(key, payload)
    }))
  }))
}
