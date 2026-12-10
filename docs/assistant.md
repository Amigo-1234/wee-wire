# Website assistant & lead dashboard (prototype)

A frontend-only prototype of an AI-style sales and support assistant for the Weewire website, plus a demo dashboard for the leads it captures. It runs entirely in the browser: **no backend, no AI service, no external calls, and nothing a visitor types leaves their device.**

- Chat demo: any page, or open it directly with `?chat=open` (e.g. `/wee-wire/?chat=open` on GitHub Pages)
- Dashboard: `/dashboard` (excluded from the sitemap and marked `noindex`)

## What it does

**Chat widget** (`src/components/AssistantWidget.astro`, `src/assistant/widget.ts`)

- Floating launcher (bottom right) with online indicator and unread badge; a one-time proactive teaser after 7 seconds.
- Animated panel; full-screen sheet on phones. Typing indicator, realistic reply delays, timestamps, quick replies.
- Menu: restart conversation, "simulate a representative online", link to the dashboard, data notice.
- Conversation persists across pages (sessionStorage) and survives reloads within the tab.
- Accessible: dialog semantics, `role="log"` live region, keyboard menu (arrows/Escape), Escape to minimise, focus management, reduced-motion support.

**Conversation engine** (`src/assistant/engine.ts`)

- Keyword intent matching with context: follow-up questions (e.g. number of cable runs → indicative figure → offer a quote).
- Guided flows: quote request, callback, consultation booking, leave a message. Input validation (email, phone), review card, confirmation with a demo reference.
- Human handoff states: connecting → unavailable (callback / consultation / message options) or, with the demo toggle on, connected to a simulated representative.
- Lead scoring (0–100) from completeness and specificity.

**Dashboard** (`src/pages/dashboard.astro`, `src/assistant/dashboard.ts`, `src/assistant/demoData.ts`)

- KPIs with period comparison (7/30 days): conversations, captured leads, qualified leads, quote requests, chat → lead conversion, ULTATEL inquiries.
- Trend chart (with an accessible data table), conversion funnel, most requested services, pipeline by status.
- Leads table with search, status filter, status management, CSV export, and a detail panel showing contact details, request, transcript and the Zoho CRM field mapping.
- Recent conversations with transcripts; integrations roadmap panel.
- Data = fictional seed data (fixed seed, relative to today) + anything captured by the chat in this browser.

## Content rules

The assistant answers only from the site's own data, built at compile time from `src/config/business.ts`, `src/data/pricing.ts` and the services collection:

- Unconfirmed facts (pricing, on-call claim, licence, email) are caveated as "still being confirmed".
- It never invents prices, partnerships or guarantees. Installation projects are "quoted after a site survey".
- **ULTATEL is not mentioned anywhere in the owner-supplied content.** The assistant acknowledges ULTATEL questions, counts them as ULTATEL inquiries, and offers a callback or quote — it does not claim a partnership, plans or pricing. Update `ultatel()` in `engine.ts` once the owner confirms what to say.
- The cabling figure is labelled indicative and computed only from the published per-pull prices.

## Where data is stored

| Data | Storage | Key |
| --- | --- | --- |
| Active conversation | sessionStorage | `weewire-demo:chat-session:v1` |
| Captured demo leads | localStorage | `weewire-demo:leads:v1` |
| Conversation summaries | localStorage | `weewire-demo:conversations:v1` |
| Dashboard status changes | localStorage | `weewire-demo:lead-status:v1` |
| Demo settings | localStorage | `weewire-demo:settings:v1` |

All access is wrapped in try/catch; with storage blocked, the demo still works in memory. "Restart conversation" and "Clear my demo requests" remove it.

## Integration seams (`src/assistant/integrations.ts`)

Each external system has an interface and a local demo implementation. To go live, implement the interface against a **server-side** endpoint (keys never belong in the browser) and swap it in:

| Interface | Planned system | Notes |
| --- | --- | --- |
| `CrmAdapter` | Zoho CRM (Leads) | `mapLeadToZoho()` already maps leads to standard Leads fields; `Service_Interest` and `Chat_Reference` would be custom fields. |
| `TelephonyAdapter` | ULTATEL | Callback requests and click-to-call. |
| `LanguageModelAdapter` | AI model API | Return `null` to fall back to the scripted engine. |
| `EmailFollowUpAdapter` | Email provider | Confirmations and follow-ups. |
| `SchedulingAdapter` | Calendar / booking | Replace the demo time slots and "requested" state. |
| `LiveAgentAdapter` | Live chat | Replace the simulated "Alex" representative. |
| `CommissionTracker` | Commission rules | Attribute won deals. |

### Adding a language model later

Keep the scripted flows (quote, callback, consultation) — they produce structured leads — and use a model only for free-form questions:

1. Add a server function (Astro server endpoint or serverless function) that receives the conversation and returns a reply. With Claude, use the official `@anthropic-ai/sdk` on the server with model `claude-opus-5-5`.
2. Ground it in the same `AssistantKnowledge` object the widget already receives, and instruct it to caveat unconfirmed facts and never invent prices or partnerships.
3. Implement `LanguageModelAdapter.reply()` to call that endpoint, and call it from the engine's `fallback()` before the scripted fallback text.

This needs a backend host and an API key, which is why it is not part of the GitHub Pages prototype.

## Turning it off

Set `PUBLIC_ASSISTANT=false` at build time to remove the widget from every page.
