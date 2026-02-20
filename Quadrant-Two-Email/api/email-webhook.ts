import type { VercelRequest, VercelResponse } from '@vercel/node'
import { parseMailgunWebhook } from '../lib/parse-email'
import { extractDealFromPDF } from '../lib/extract-deal'
import { createHubSpotDeal } from '../lib/hubspot'
import { verifyMailgunSignature } from '../lib/verify-signature'

/**
 * Vercel disables its automatic body parser for this route so we can
 * handle the raw multipart/form-data stream ourselves with Busboy.
 * Without this, Vercel would buffer the request as JSON and we'd lose
 * the file attachment data.
 */
export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Only accept POST requests — Mailgun sends a POST to our webhook URL
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // ── Security: Verify the request is actually from Mailgun ──────────────────
  // Mailgun signs every webhook with HMAC-SHA256. We verify the signature
  // before processing anything to prevent spoofed requests.
  const signingKey = process.env.MAILGUN_WEBHOOK_SIGNING_KEY
  if (signingKey) {
    const timestamp = req.headers['x-mailgun-timestamp'] as string
    const token     = req.headers['x-mailgun-token'] as string
    const signature = req.headers['x-mailgun-signature'] as string

    if (!verifyMailgunSignature(signingKey, timestamp, token, signature)) {
      console.warn('⚠️  Invalid Mailgun signature — rejecting request')
      return res.status(401).json({ error: 'Invalid signature' })
    }
  }

  try {
    // ── Step 1: Parse the multipart form data sent by Mailgun ─────────────────
    // Mailgun encodes the full email (fields + attachments) as multipart/form-data.
    // parseMailgunWebhook extracts: from, subject, body, and the first PDF buffer.
    const emailData = await parseMailgunWebhook(req)

    if (!emailData.pdfBuffer) {
      // Mailgun will retry on non-2xx, so return 200 to acknowledge receipt
      console.log(`📧 Email received (no PDF): "${emailData.subject}" — skipping deal creation`)
      return res.status(200).json({ message: 'No PDF attachment — deal not created' })
    }

    console.log(`📄 PDF found: "${emailData.pdfFilename}" in email: "${emailData.subject}"`)

    // ── Step 2: Use Claude to read the PDF and extract deal data ──────────────
    // We send the raw PDF bytes to Claude as a base64-encoded document.
    // Claude reads the teaser/CIM and returns structured JSON with deal fields.
    const dealInfo = await extractDealFromPDF(
      emailData.pdfBuffer,
      emailData.subject,
      emailData.from,
    )

    console.log(`🤖 Claude extracted deal: "${dealInfo.dealname}" | Stage: ${dealInfo.dealstage}`)

    // ── Step 3: Create the deal in HubSpot ────────────────────────────────────
    // POST the structured deal properties to HubSpot's CRM v3 API.
    const deal = await createHubSpotDeal(dealInfo)

    console.log(`✅ HubSpot deal created: ID ${deal.id} — "${dealInfo.dealname}"`)

    return res.status(200).json({
      success: true,
      dealId: deal.id,
      dealname: dealInfo.dealname,
      dealstage: dealInfo.dealstage,
    })
  } catch (error) {
    console.error('❌ Error processing email webhook:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
}
