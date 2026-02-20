import Anthropic from '@anthropic-ai/sdk'

/**
 * The structured deal data we want Claude to extract from the PDF.
 * These fields map directly to HubSpot deal properties.
 */
export interface DealInfo {
  dealname: string        // e.g. "Acme Corp — Acquisition Opportunity"
  amount: string | null   // Revenue, EBITDA, or asking price as a plain number
  company: string | null  // Target company name
  description: string     // 2–3 sentence summary of the opportunity
  dealstage: string       // HubSpot stage ID (see comments below for your pipeline)
  closedate: string | null // YYYY-MM-DD format, or null
  industry: string | null  // Sector (e.g. "Manufacturing", "Healthcare")
}

/**
 * Your HubSpot deal pipeline stages (Deals pipeline → "default"):
 *
 *   appointmentscheduled  → "Teaser Received"          ← use for teasers
 *   qualifiedtobuy        → "CIM Requested"
 *   presentationscheduled → "CIM Received"             ← use for CIMs
 *   decisionmakerboughtin → "Preliminary Call (Mgt/Broker)"
 *   closedwon             → "Initial IC Review"
 *   contractsent          → "Diligence; Pre-LOI"
 *   closedlost            → "Confirmatory Diligence; Post LOI"
 *   3167975102            → "Closing"
 *   3167975103            → "Acquired"
 *   3167975104            → "Passed"
 */

// Instantiate the Anthropic client once at module load time.
// It reads ANTHROPIC_API_KEY from the environment automatically.
const anthropic = new Anthropic()

/**
 * Sends the PDF to Claude as a base64-encoded document and asks it to
 * extract structured deal information as JSON.
 *
 * Why Claude for extraction?
 *   - Teasers and CIMs have no fixed layout, so regex/XPath-style parsers break constantly.
 *   - Claude reads the full document semantically and understands context like
 *     "EBITDA: $4.2M" → amount field, or "Teaser" in the header → stage = appointmentscheduled.
 *
 * @param pdfBuffer  Raw bytes of the PDF attachment
 * @param subject    Email subject line (helps Claude understand context)
 * @param from       Sender's email/name (helps identify the broker/bank)
 */
export async function extractDealFromPDF(
  pdfBuffer: Buffer,
  subject: string,
  from: string,
): Promise<DealInfo> {
  // Convert the Buffer to a base64 string — the format the Anthropic API expects
  const pdfBase64 = pdfBuffer.toString('base64')

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5-20251101',  // Use Opus for best document comprehension
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: [
          // The PDF is sent as a "document" content block.
          // Claude can natively read PDFs this way — no text extraction needed.
          {
            type: 'document',
            source: {
              type: 'base64',
              media_type: 'application/pdf',
              data: pdfBase64,
            },
          },
          {
            type: 'text',
            text: `You are an M&A analyst reviewing a document forwarded via email.
Extract deal information and return ONLY valid JSON — no explanation, no markdown fences.

Email subject: "${subject}"
Sent from: "${from}"

Return a JSON object with EXACTLY these keys (use null for any field you cannot find):
{
  "dealname": "Target company name + document type, e.g. 'Acme Corp — Teaser'",
  "amount": "The most relevant financial figure (revenue, EBITDA, or asking price) as a plain number in USD, e.g. 4200000. Null if not found.",
  "company": "Legal or trade name of the target company",
  "description": "2-3 sentence summary: what the company does, key financial highlights, and why this is an interesting opportunity",
  "dealstage": "One of these exact stage IDs based on the document type: 'appointmentscheduled' if this is a teaser or blind profile, 'presentationscheduled' if this is a CIM or offering memorandum, 'qualifiedtobuy' if this is a call for bids or NDA request",
  "closedate": "Bid deadline or expected close date in YYYY-MM-DD format, or null",
  "industry": "Industry sector, e.g. 'Business Services', 'Healthcare', 'Manufacturing', 'Technology', 'Consumer', 'Financial Services'"
}`,
          },
        ],
      },
    ],
  })

  // Claude's response is a text content block containing the raw JSON
  const rawText = response.content[0].type === 'text' ? response.content[0].text : ''

  try {
    // Strip accidental markdown code fences if Claude adds them
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()

    return JSON.parse(cleaned) as DealInfo
  } catch (err) {
    // If JSON parsing fails, log the raw output and return a safe fallback
    // so the webhook still creates a deal rather than failing silently
    console.warn('⚠️  Could not parse Claude JSON response. Raw output:', rawText)
    console.warn('Parse error:', err)

    return {
      dealname: subject || 'New Deal (from email)',
      amount: null,
      company: null,
      description: `Deal received from ${from}. PDF could not be parsed — manual review required.`,
      dealstage: 'appointmentscheduled', // Default to "Teaser Received"
      closedate: null,
      industry: null,
    }
  }
}
