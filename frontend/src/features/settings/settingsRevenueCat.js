import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'

function normalizeVerifiedBadgeDivision(division = 'academy') {
  return String(division || '').trim().toLowerCase() === 'federation'
    ? 'federation'
    : 'academy'
}

function verifiedBadgeCode(division = 'academy') {
  return normalizeVerifiedBadgeDivision(division) === 'federation'
    ? 'YHF'
    : 'YHA'
}

function verifiedBadgeOfferingId(division = 'academy') {
  return normalizeVerifiedBadgeDivision(division) === 'federation'
    ? 'yhf_offering'
    : 'yha_offering'
}

function verifiedBadgeOneTimePackageId(division = 'academy') {
  return normalizeVerifiedBadgeDivision(division) === 'federation'
    ? 'yhf_30day'
    : 'yha_30day'
}

export function academyYhaRevenueCatRuntime() {
  try {
    return window?.YHNativeRuntime?.revenueCat || null
  } catch {
    return null
  }
}

export function academyYhaIsNativeIos() {
  try {
    const runtime =
      window?.YHNativeRuntime

    if (
      !runtime ||
      !runtime.revenueCat
    ) {
      return false
    }

    if (
      typeof runtime.revenueCat.isAvailable === 'function' &&
      runtime.revenueCat.isAvailable() !== true
    ) {
      return false
    }

    if (
      typeof runtime.isIOSApp === 'function'
    ) {
      return runtime.isIOSApp() === true
    }

    if (
      typeof runtime.getPlatform === 'function'
    ) {
      return (
        String(
          runtime.getPlatform() || ''
        )
          .trim()
          .toLowerCase() === 'ios'
      )
    }

    return false
  } catch {
    return false
  }
}

export function academyYhaIsNativeAndroid() {
  try {
    const runtime = window?.YHNativeRuntime
    return runtime?.getPlatform?.() === 'android' && runtime?.isNativeApp?.() !== false
  } catch { return false }
}

export function academyYhaIsNativeStoreAvailable() {
  return academyYhaIsNativeIos() ||
    (academyYhaIsNativeAndroid() && academyYhaRevenueCatRuntime()?.isAvailable?.() === true)
}

function nativeBadgeSession() {
  if (!academyYhaIsNativeAndroid()) return null
  const token = getStoredAuthToken()
  if (!token) throw new Error('Sign in to your original YHU account before using Google Play billing')
  return token
}

function assertNativeBadgeSession(token) {
  if (token !== null && (!token || getStoredAuthToken() !== token)) {
    throw new Error('Your YHU account changed. Sign in to the original account and restore purchases')
  }
}

async function badgeSessionRequest(token, url, options) {
  assertNativeBadgeSession(token)
  try {
    const androidOptions = token === null ? options : { ...options, headers: { ...options?.headers, 'X-YHU-Native-Store': 'google_play' } }
    const result = await apiFetch(url, androidOptions)
    assertNativeBadgeSession(token)
    return result
  } catch (error) {
    assertNativeBadgeSession(token)
    throw error
  }
}

async function assertGooglePlayReady(division, restore = false, token = nativeBadgeSession()) {
  if (!academyYhaIsNativeAndroid()) return
  const status = await badgeSessionRequest(token, '/api/payments/badges/' + encodeURIComponent(division) + '/eligibility')
  if (status?.alreadyActive) return status
  if (status?.googlePlayBillingReady !== true || status?.qaOnly !== true || (restore && status?.googlePlayRestoreReady !== true) || !academyYhaIsNativeStoreAvailable()) {
    throw new Error('Google Play billing is not ready. No payment has been started')
  }
  return status
}

export function academyYhaIsRevenueCatUserCancelled(error = null) {
  return Boolean(
    error?.userCancelled === true ||
    error?.userCanceled === true ||
    error?.userInfo?.userCancelled === true ||
    error?.userInfo?.userCanceled === true ||
    error?.details?.userCancelled === true ||
    error?.details?.userCanceled === true
  )
}

export function academyYhaPackageFromOffering(
  offering,
  billingPlan = 'monthly',
  division = 'academy',
) {
  if (!offering) {
    return null
  }

  const plan =
    String(
      billingPlan || 'monthly'
    )
      .trim()
      .toLowerCase()

  if (plan === 'monthly') {
    return (
      offering.monthly ||
      offering.availablePackages?.find(
        item =>
          item?.identifier ===
          '$rc_monthly'
      ) ||
      null
    )
  }

  if (
    plan === 'one_time' ||
    plan === 'one-time'
  ) {
    const identifier =
      verifiedBadgeOneTimePackageId(
        division
      )

    return (
      offering.availablePackages?.find(
        item =>
          item?.identifier ===
          identifier
      ) ||
      null
    )
  }

  if (plan === 'lifetime') {
    return (
      offering.lifetime ||
      offering.availablePackages?.find(
        item =>
          item?.identifier ===
          '$rc_lifetime'
      ) ||
      null
    )
  }

  return null
}

export async function readVerifiedBadgeEligibility(division, token = nativeBadgeSession()) {
  const result = await badgeSessionRequest(token, '/api/payments/badges/' + encodeURIComponent(division) + '/eligibility')
  if (result?.alreadyActive === true) return result
  if (result?.eligible !== true) throw new Error(result?.message || 'Approved division access is required')
  return result
}

// The modal may display plans before payment readiness. Purchase and recovery
// must still fail closed on the actual server eligibility check.
export async function requireVerifiedBadgeEligibility(division, token = nativeBadgeSession()) {
  const result = await readVerifiedBadgeEligibility(division, token)
  if (result?.alreadyActive === true) return result
  if (academyYhaIsNativeAndroid() && (result?.googlePlayBillingReady !== true || result?.qaOnly !== true)) throw new Error('Google Play billing is not ready. No payment has been started')
  return result
}

export async function recoverVerifiedBadgeBeforePurchase(division, token = nativeBadgeSession()) {
  const eligibility = await requireVerifiedBadgeEligibility(division, token)
  assertNativeBadgeSession(token)
  if (eligibility.alreadyActive) return {success: true, badge: eligibility.badge}
  try {
    const existing = await badgeSessionRequest(token, '/api/payments/badges/' + encodeURIComponent(division) + '/revenuecat-sync', {
      method: 'POST', body: JSON.stringify({}),
    })
    if (existing?.badge?.active === true || existing?.pendingMembershipApproval === true) return existing
    throw new Error(existing?.message || 'Existing purchases could not be verified. Please restore purchases')
  } catch (error) {
    if (error?.status === 409 && error?.code === 'revenuecat_entitlement_inactive') return null
    throw error
  }
}

export async function academyYhaPurchaseWithRevenueCat(
  billingPlan = 'monthly',
  division = 'academy',
) {
  const cleanDivision =
    normalizeVerifiedBadgeDivision(
      division
    )

  const code =
    verifiedBadgeCode(
      cleanDivision
    )

  const session = nativeBadgeSession()
  if (academyYhaIsNativeAndroid()) {
    const existing = await assertGooglePlayReady(cleanDivision, false, session)
    assertNativeBadgeSession(session)
    if (existing?.alreadyActive) return {success: true, badge: existing.badge}
    if (billingPlan === 'one_time' || billingPlan === 'one-time') {
      throw new Error('Google Play 30-day access is not available yet')
    }
  }

  const revenueCat =
    academyYhaRevenueCatRuntime()

  if (
    !revenueCat ||
    typeof revenueCat.getOfferings !== 'function' ||
    typeof revenueCat.purchasePackage !== 'function'
  ) {
    throw new Error(
      academyYhaIsNativeAndroid() ? 'Google Play billing is unavailable.' : 'Apple In-App Purchase is unavailable.'
    )
  }

  const offerings =
    await revenueCat.getOfferings()
  assertNativeBadgeSession(session)

  const offering =
    offerings?.all?.[
      verifiedBadgeOfferingId(
        cleanDivision
      )
    ] ||
    null

  if (!offering) {
    throw new Error(
      `${code} App Store offering is unavailable.`
    )
  }

  const packageToBuy =
    academyYhaPackageFromOffering(
      offering,
      billingPlan,
      cleanDivision,
    )

  if (!packageToBuy) {
    throw new Error(
      `This ${code} App Store plan is unavailable right now.`
    )
  }

  if (academyYhaIsNativeAndroid()) {
    const prefix = cleanDivision === 'federation' ? 'yhf' : 'yha'
    const base = 'com.younghustlersuniverse.' + prefix + '.'
    const productId = String(packageToBuy.product?.identifier || '')
    const optionId = String(packageToBuy.product?.defaultOption?.id || '')
    const exact = billingPlan === 'monthly'
      ? productId === base + 'monthly:monthly' ||
        (productId === base + 'monthly' && optionId === 'monthly')
      : billingPlan === 'lifetime' && productId === base + 'lifetime'
    if (!exact) throw new Error('Google Play product or billing plan could not be verified')
  }

  const recovered = await recoverVerifiedBadgeBeforePurchase(cleanDivision, session)
  assertNativeBadgeSession(session)
  if (recovered) return recovered

  await revenueCat.purchasePackage(
    packageToBuy
  )
  assertNativeBadgeSession(session)

  const syncResult =
    await badgeSessionRequest(session,
      `/api/payments/badges/${encodeURIComponent(
        cleanDivision
      )}/revenuecat-sync`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )

  if (
    syncResult?.success !== true ||
    (syncResult?.badge?.active !== true && syncResult?.pendingMembershipApproval !== true)
  ) {
    throw new Error(
      `Your App Store purchase was received, but ${code} access could not be verified yet.`,
    )
  }

  return syncResult
}

export async function academyYhaRestoreWithRevenueCat(
  division = 'academy'
) {
  const cleanDivision =
    normalizeVerifiedBadgeDivision(
      division
    )

  const code =
    verifiedBadgeCode(
      cleanDivision
    )

  const session = nativeBadgeSession()
  if (academyYhaIsNativeAndroid()) {
    const existing = await assertGooglePlayReady(cleanDivision, true, session)
    assertNativeBadgeSession(session)
    if (existing?.alreadyActive) return {success: true, badge: existing.badge}
  }

  const revenueCat =
    academyYhaRevenueCatRuntime()

  if (
    !revenueCat ||
    typeof revenueCat.restorePurchases !== 'function'
  ) {
    throw new Error(
      academyYhaIsNativeAndroid() ? 'Google Play purchase restoration is unavailable.' : 'App Store purchase restoration is unavailable.'
    )
  }

  await revenueCat.restorePurchases()
  assertNativeBadgeSession(session)

  const syncResult =
    await badgeSessionRequest(session,
      `/api/payments/badges/${encodeURIComponent(
        cleanDivision
      )}/revenuecat-sync`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )

  if (
    syncResult?.success !== true ||
    (syncResult?.badge?.active !== true && syncResult?.pendingMembershipApproval !== true)
  ) {
    throw new Error(
      `No active ${code} App Store purchase was found to restore.`
    )
  }

  return syncResult
}
