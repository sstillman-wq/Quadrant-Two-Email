import type { DealInfo } from './extract-deal'

export interface HubSpotDeal {
  id: string
  properties: Record<string, string>
  createdAt: string
  updatedAt: string
}

/**
 * Creates a new deal in HubSpot using the CRM v3 REST API.
 *
 * HubSpot deal property reference for your "Deals pipeline":
 * ┌──────────────────────────┬─────────────────────────────────────────┐
 * │ Stage ID                 │ Stage Label                             │
 * ├──────────────────────────┼─────────────────────────────────────────┤
 * │ appointmentscheduled     │ Teaser Received                         │
 * │ qualifiedtobuy           │ CIM Requested                           │
 * │ presentationscheduled    │ CIM Received                            │
 * │ decisionmakerboughtin    │ Preliminary Call (Mgt/Broker)           │
 * │ closedwon                │ Initial IC Review                       │
 * │ contractsent             │ Diligence; Pre-LOI                      │
 * │ closedlost               │ Confirmatory Diligence; Post LOI        │
 * │ 3167975102               │ Closing                                 │
 * │ 3167975103               │ Acquired                                │
 * │ 3167975104               │ Passed                                  │
 * └──────────────────────────┴─────────────────────────────────────────┘
 *
 * @param dealInfo  Structured deal data extracted by Claude
 * @returns         The created HubSpot deal object (includes the new deal's ID)
 */
export async function createHubSpotDeal(dealInfo: DealInfo): Promise<HubSpotDeal> {
  const apiKey = process.env.HUBSPOT_API_KEY
  if (!apiKey) {
    throw new Error('HUBSPOT_API_KEY environment variable is not set')
  }

  // Build the properties object.
  // HubSpot's API requires a flat { key: value } map under a "properties" wrapper.
  // Only include fields that Claude actually found — sending null values can
  // overwrite existing data or cause validation errors.
  const properties: Record<string, string> = {
    dealname:   dealInfo.dealname,
    pipeline:   'default',                                    // Your "Deals pipeline"
    dealstage:  dealInfo.dealstage || 'appointmentscheduled', // Default: Teaser Received
    description: dealInfo.description,
  }

  // Optional fields — only add if Claude extracted a value
  if (dealInfo.amount)    properties.amount    = dealInfo.amount
  if (dealInfo.closedate) properties.closedate = dealInfo.closedate

  // Note: "company" and "industry" are not standard HubSpot deal properties.
  // We include the company name in dealname and industry in description.
  // If you want to associate the deal with a Company object or set a custom
  // property, that would be a separate API call after deal creation.

  const response = await fetch('https://api.hubapi.com/crm/v3/objects/deals', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({ properties }),
  })

  if (!response.ok) {
    // Parse HubSpot's error response for a useful message
    const errorBody = await response.text()
    throw new Error(`HubSpot API error (${response.status}): ${errorBody}`)
  }

  return response.json() as Promise<HubSpotDeal>
}
