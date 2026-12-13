#!/usr/bin/env node
/*
 * Genera un par de claves VAPID para Web Push.
 *   node tools/gen-vapid.mjs   (o: npm run vapid)
 * Copia la salida a .env / Netlify → Environment variables (ámbito Runtime).
 */
import { generateVAPIDKeys } from 'web-push'

const keys = generateVAPIDKeys()
console.log('\nAñade estas variables a .env y a Netlify (ámbito Runtime):\n')
console.log('VAPID_PUBLIC_KEY=' + keys.publicKey)
console.log('VAPID_PRIVATE_KEY=' + keys.privateKey)
console.log('VAPID_SUBJECT=mailto:admin@tudominio.com\n')
