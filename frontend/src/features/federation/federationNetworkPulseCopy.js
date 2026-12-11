export const FEDERATION_PULSE_CARDS = [
  [
    "Federation Status",
    "Selective Access",
    "A private strategic circle for trusted operators, leaders, founders, professionals, and connectors."
  ],
  [
    "Core Principle",
    "Quality over Volume",
    "Applications are manually reviewed for trust, leverage, and long-term strategic value."
  ],
  [
    "Account State",
    "Server Synced",
    "Federation access, applications, approvals, and member state sync automatically from the signed-in YH account."
  ],
  [
    "High-Value Cluster",
    null,
    "Focus on strategic categories, regional connectors, and trusted profiles."
  ]
]
export const FEDERATION_PULSE_TAGS = ["Connector","Investor","Media","Legal","Regional Key","Operator"]
const priorityRegions = [
  [
    "NG",
    "Nigeria"
  ],
  [
    "GB",
    "United Kingdom"
  ],
  [
    "AE",
    "UAE"
  ],
  [
    "CA",
    "Canada"
  ],
  [
    "IN",
    "India"
  ],
  [
    "PH",
    "Philippines"
  ]
]

export function federationPriorityRegions(locale) {
  if (locale === 'en') return priorityRegions
  try {
    const regions = new Intl.DisplayNames(locale === 'ceb' ? 'fil' : locale, { type: 'region', fallback: 'none' })
    return priorityRegions.map(([code, fallback]) => [code, regions.of(code) || fallback])
  } catch {
    return priorityRegions
  }
}
