import crypto from 'crypto'

/**
 * Verifies that a webhook request actually came from Mailgun.
 *
 * How it works:
 *   Mailgun signs every webhook by concatenating timestamp + token,
 *   then HMAC-SHA256 hashing with your webhook signing key.
 *   We recompute the expected hash and compare it to the one Mailgun sent.
 *   If they match, the request is genuine.
 *
 * Header names Mailgun uses:
 *   x-mailgun-timestamp  → Unix timestamp (seconds) when Mailgun sent the request
 *   x-mailgun-token      → A random 50-char token Mailgun generates per request
 *   x-mailgun-signature  → HMAC-SHA256(timestamp + token, signingKey)
 *
 * Your webhook signing key is found in Mailgun → Settings → Webhooks → HTTP webhook signing key
 * It is DIFFERENT from your API key.
 *
 * @param signingKey  Your Mailgun webhook signing key (from env)
 * @param timestamp   x-mailgun-timestamp header value
 * @param token       x-mailgun-token header value
 * @param signature   x-mailgun-signature header value
 * @returns true if the signature is valid, false otherwise
 */
export function verifyMailgunSignature(
  signingKey: string,
  timestamp: string,
  token: string,
  signature: string,
): boolean {
  if (!timestamp || !token || !signature) return false

  // Reject requests older than 5 minutes to prevent replay attacks
  const now = Math.floor(Date.now() / 1000)
  const ts  = parseInt(timestamp, 10)
  if (Math.abs(now - ts) > 300) {
    console.warn('⚠️  Mailgun webhook timestamp is stale — possible replay attack')
    return false
  }

  // Recompute what the signature should be
  const value    = timestamp + token
  const expected = crypto
    .createHmac('sha256', signingKey)
    .update(value)
    .digest('hex')

  // Use timingSafeEqual to prevent timing-based side-channel attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, 'utf8'),
      Buffer.from(signature, 'utf8'),
    )
  } catch {
    return false
  }
}
