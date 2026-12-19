import { PLAZA_CANONICAL_REGIONS } from './plazaCanonicalRegions.js'

const clean = value => String(value ?? '').trim()
const safeArray = value => Array.isArray(value) ? value : []

function mergeKey(value = '') {
  return clean(value)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
}

export function normalizeRegion(
  item = {},
  index = 0,
) {
  const countries =
    safeArray(
      item.countries,
    )
      .map(clean)
      .filter(Boolean)

  return {
    ...item,

    id:
      clean(item.id) ||
      `plaza-region-${index}`,

    continent:
      clean(item.continent),

    network:
      clean(item.network),

    plazaNumber:
      Number(
        item.plazaNumber ||
          0,
      ) || 0,

    region:
      clean(
        item.region ||
          item.name,
      ) ||
      'Plaza Region',

    label:
      clean(
        item.label ||
          item.region ||
          item.name,
      ) ||
      'Region Hub',

    text:
      clean(
        item.text ||
          item.description,
      ),

    countries,

    countryCount:
      Number(
        item.countryCount ||
          countries.length ||
          0,
      ) || 0,

    count:
      Number(
        item.count ||
          item.memberCount ||
          0,
      ) || 0,

    patronStatus:
      clean(
        item.patronStatus,
      ),

    patronUserId:
      clean(
        item.patronUserId,
      ),

    patronName:
      clean(
        item.patronName,
      ),

    patronRole:
      clean(
        item.patronRole,
      ) ||
      'Regional Patron',

    patronBenefits:
      safeArray(
        item.patronBenefits,
      ),

    sourceUrl:
      clean(
        item.sourceUrl,
      ),
  }
}

export function mergeRegions(
  serverRegions = [],
  { includeUnlisted = true } = {},
) {
  const canonical =
    PLAZA_CANONICAL_REGIONS.map(
      normalizeRegion,
    )

  if (!serverRegions.length) {
    if (!includeUnlisted) return []
    return canonical.map(
      (item) => ({
        ...item,

        text:
          item.text ||
          `${item.network} regional hub covering ${item.countries.length} countries: ${item.countries.join(', ')}.`,
      }),
    )
  }

  const canonicalByKey =
    new Map()

  canonical.forEach(
    (item) => {
      ;[
        item.id,
        item.region,
        item.label,
      ].forEach(
        (value) => {
          const key =
            mergeKey(value)

          if (key) {
            canonicalByKey.set(
              key,
              item,
            )
          }
        },
      )
    },
  )

  const merged =
    serverRegions.map(
      (
        raw,
        index,
      ) => {
        const item =
          normalizeRegion(
            raw,
            index,
          )

        const base =
          [
            item.id,
            item.region,
            item.label,
          ]
            .map(
              mergeKey,
            )
            .map(
              (key) =>
                canonicalByKey.get(
                  key,
                ),
            )
            .find(Boolean) ||
          null

        if (!base) {
          return item
        }

        const countries =
          item.countries
            .length
            ? item.countries
            : base.countries

        return normalizeRegion(
          {
            ...base,
            ...item,

            label:
              item.label &&
              item.label.toLowerCase() !==
                'region hub'
                ? item.label
                : base.label,

            continent:
              item.continent ||
              base.continent,

            network:
              item.network ||
              base.network,

            plazaNumber:
              item.plazaNumber ||
              base.plazaNumber,

            countries,

            text:
              item.text ||
              `${base.network} regional hub covering ${countries.length} countries: ${countries.join(', ')}.`,
          },
          index,
        )
      },
    )

  if (!includeUnlisted) return merged

  const mergedKeys =
    new Set()

  merged.forEach(
    (item) => {
      ;[
        item.id,
        item.region,
        item.label,
      ].forEach(
        (value) => {
          const key =
            mergeKey(value)

          if (key) {
            mergedKeys.add(
              key,
            )
          }
        },
      )
    },
  )

  canonical.forEach(
    (item) => {
      const exists =
        [
          item.id,
          item.region,
          item.label,
        ].some(
          (value) =>
            mergedKeys.has(
              mergeKey(
                value,
              ),
            ),
        )

      if (!exists) {
        merged.push({
          ...item,

          text:
            item.text ||
            `${item.network} regional hub covering ${item.countries.length} countries: ${item.countries.join(', ')}.`,
        })
      }
    },
  )

  return merged
}

// Enrich listed rows without changing Explorer zones or adding unlisted rows.
export function withListedRegionCountries(items) {
  const resolved = mergeRegions(items, { includeUnlisted: false })
  return items.map((item, index) => ({ ...item, countries: resolved[index].countries }))
}
