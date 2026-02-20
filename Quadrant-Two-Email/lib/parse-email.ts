import Busboy from 'busboy'
import type { VercelRequest } from '@vercel/node'

export interface EmailData {
  from: string
  subject: string
  bodyPlain: string
  pdfBuffer: Buffer | null
  pdfFilename: string | null
}

/**
 * Parses the multipart/form-data payload that Mailgun sends to our webhook.
 *
 * When an email is received, Mailgun re-encodes it as an HTTP POST with
 * the following form fields:
 *   - from            → sender's "Name <email>" string
 *   - subject         → email subject line
 *   - body-plain      → plain-text body
 *   - body-html       → HTML body (we ignore this)
 *   - attachment-count → number of attachments (0, 1, 2, ...)
 *   - attachment-1    → first file (multipart file field)
 *   - attachment-2    → second file, etc.
 *
 * We use Busboy, a fast streaming multipart parser, to read the request
 * body without loading the entire thing into memory at once. This is
 * important for large PDF attachments.
 *
 * We pick out the first PDF attachment and return it as a Node.js Buffer
 * alongside the email metadata.
 */
export function parseMailgunWebhook(req: VercelRequest): Promise<EmailData> {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] ?? ''

    // Busboy needs the Content-Type header to know the multipart boundary string
    const bb = Busboy({ headers: { 'content-type': contentType } })

    const result: EmailData = {
      from: '',
      subject: '',
      bodyPlain: '',
      pdfBuffer: null,
      pdfFilename: null,
    }

    // Accumulates chunks from the PDF file stream
    const pdfChunks: Buffer[] = []
    let foundPdf = false

    // ── Field handler ──────────────────────────────────────────────────────────
    // Called once per non-file form field. We pull out the fields we care about.
    bb.on('field', (name: string, value: string) => {
      if (name === 'from')       result.from       = value
      if (name === 'subject')    result.subject    = value
      if (name === 'body-plain') result.bodyPlain  = value
    })

    // ── File handler ───────────────────────────────────────────────────────────
    // Called once per file attachment. Busboy gives us a readable stream for
    // each file. We collect chunks from the first PDF we encounter.
    bb.on('file', (fieldName: string, fileStream: NodeJS.ReadableStream, info: { filename: string; mimeType: string }) => {
      const { filename, mimeType } = info
      const isPDF = mimeType === 'application/pdf' || filename?.toLowerCase().endsWith('.pdf')

      if (!foundPdf && isPDF) {
        foundPdf = true
        result.pdfFilename = filename

        // Buffer the PDF data chunk by chunk
        fileStream.on('data', (chunk: Buffer) => {
          pdfChunks.push(chunk)
        })

        fileStream.on('end', () => {
          // Combine all chunks into a single Buffer when the stream finishes
          result.pdfBuffer = Buffer.concat(pdfChunks)
        })
      } else {
        // Drain streams for non-PDF attachments — if we don't do this,
        // Busboy stalls waiting for the stream to be consumed
        fileStream.resume()
      }
    })

    // ── Finish / Error handlers ────────────────────────────────────────────────
    bb.on('finish', () => resolve(result))
    bb.on('error', (err: Error) => reject(err))

    // Pipe the raw HTTP request body into Busboy for parsing
    req.pipe(bb)
  })
}
