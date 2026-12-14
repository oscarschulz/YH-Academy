/** Keep the provider and its return URL in the requesting browser tab. */
export function navigateToBadgeCheckout(value, location = window.location) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('The payment provider did not return a valid checkout link.')
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('The payment provider did not return a secure checkout link.')
  }
  location.assign(url.href)
}
