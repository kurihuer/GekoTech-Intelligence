/*
 * Utilidades de Web Push (VAPID) compartidas por las Functions.
 * Archivo con "_": Netlify no lo publica como endpoint.
 */
import { setVapidDetails, sendNotification } from 'web-push'
import { createHash } from 'node:crypto'

export const PUSH_STORE = 'push'

export function pushKeys() {
  return {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || ''
  }
}

export function pushReady() {
  const keys = pushKeys()
  return Boolean(keys.publicKey && keys.privateKey)
}

export function configurePush() {
  if (!pushReady()) return false
  const keys = pushKeys()
  const subject = process.env.VAPID_SUBJECT || process.env.SITE_URL || 'mailto:admin@example.com'
  setVapidDetails(subject, keys.publicKey, keys.privateKey)
  return true
}

export function subscriptionKey(endpoint) {
  return createHash('sha256').update(String(endpoint || '')).digest('hex').slice(0, 40)
}

export function validSubscription(subscription) {
  if (!subscription || typeof subscription !== 'object') return false
  const endpoint = String(subscription.endpoint || '')
  const keys = subscription.keys || {}
  return (
    /^https:\/\//i.test(endpoint) &&
    endpoint.length < 2048 &&
    typeof keys.p256dh === 'string' &&
    keys.p256dh.length > 20 &&
    typeof keys.auth === 'string' &&
    keys.auth.length > 4
  )
}

export { sendNotification }
