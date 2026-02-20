# Quadrant Two Email → HubSpot Deal Pipeline

Forwards a PDF (teaser, CIM, offering memo) to a Mailgun email address → Claude reads it → a HubSpot deal is automatically created in the right pipeline stage.

---

## How it works

```
You forward a PDF email
        │
        ▼
Mailgun receives it
(at deals@your-domain.com)
        │  HTTP POST (multipart/form-data)
        ▼
Vercel serverless function
(api/email-webhook.ts)
        │
        ├─ lib/parse-email.ts   → extracts PDF bytes from the multipart body
        ├─ lib/extract-deal.ts  → sends PDF to Claude, gets back structured JSON
        └─ lib/hubspot.ts       → POSTs the deal to HubSpot CRM v3 API
```

Claude reads the document and maps it to the correct pipeline stage:
- **Teaser / blind profile** → `Teaser Received`
- **CIM / offering memo** → `CIM Received`
- **Bid call / NDA request** → `CIM Requested`

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/sstillman-wq/Quadrant-Two-Email.git
cd Quadrant-Two-Email
npm install
```

### 2. Get your API keys

**Anthropic (Claude)**
1. Go to [console.anthropic.com](https://console.anthropic.com)
2. API Keys → Create Key
3. Copy the `sk-ant-...` value

**HubSpot**
1. HubSpot → Settings (gear icon) → Integrations → Private Apps
2. Create a Private App named "Email Deal Pipeline"
3. Under Scopes, enable: `crm.objects.deals.write` and `crm.objects.deals.read`
4. Click Create App → copy the `pat-na1-...` access token

**Mailgun**
1. Sign up at [mailgun.com](https://mailgun.com) (free tier: 100 emails/day)
2. Add and verify your sending domain (e.g. `quadrantmgt.com`) OR use the sandbox domain for testing
3. Settings → Webhooks → copy the **HTTP webhook signing key** (not the API key)

### 3. Deploy to Vercel

```bash
npx vercel
```

Follow the prompts to link to your Vercel account. When asked about the project settings, accept the defaults.

Then set your environment variables:

```bash
npx vercel env add ANTHROPIC_API_KEY
npx vercel env add HUBSPOT_API_KEY
npx vercel env add MAILGUN_WEBHOOK_SIGNING_KEY
```

After setting env vars, redeploy:

```bash
npx vercel --prod
```

Your webhook URL will be: `https://your-project.vercel.app/api/email-webhook`

### 4. Configure Mailgun Inbound Routing

1. In Mailgun → **Receiving** → **Create Route**
2. Set the filter expression:
   ```
   match_recipient("deals@your-domain.com")
   ```
   Or to catch all emails to your domain:
   ```
   catch_all()
   ```
3. Under Actions, add **Forward**:
   ```
   https://your-project.vercel.app/api/email-webhook
   ```
4. Set Priority: `10`
5. Save the route

### 5. Set your forwarding address

You now have an email address to forward deal PDFs to:
```
deals@your-domain.com
```

Forward any teaser or CIM to this address. Within ~10 seconds, a new deal will appear in HubSpot.

---

## Project structure

```
├── api/
│   └── email-webhook.ts      Main Vercel endpoint — orchestrates the pipeline
├── lib/
│   ├── parse-email.ts        Parses Mailgun's multipart webhook payload
│   ├── extract-deal.ts       Calls Claude API to read the PDF and return JSON
│   ├── hubspot.ts            Creates the HubSpot deal via CRM v3 API
│   └── verify-signature.ts   HMAC-SHA256 signature verification for security
├── .env.example              Template for required environment variables
├── vercel.json               Vercel config (60s max duration for large PDFs)
├── package.json
└── tsconfig.json
```

---

## Your HubSpot deal stages

| Stage ID | Stage Label |
|---|---|
| `appointmentscheduled` | Teaser Received ← default for teasers |
| `qualifiedtobuy` | CIM Requested |
| `presentationscheduled` | CIM Received ← default for CIMs |
| `decisionmakerboughtin` | Preliminary Call (Mgt/Broker) |
| `closedwon` | Initial IC Review |
| `contractsent` | Diligence; Pre-LOI |
| `closedlost` | Confirmatory Diligence; Post LOI |
| `3167975102` | Closing |
| `3167975103` | Acquired |
| `3167975104` | Passed |

---

## Local development

Create a `.env` file (copy from `.env.example`) and run:

```bash
npx vercel dev
```

To test locally, use [ngrok](https://ngrok.com) to expose your local server:

```bash
ngrok http 3000
# then set your Mailgun route to https://abc123.ngrok.io/api/email-webhook
```

Or test by curling directly with a sample multipart payload.
