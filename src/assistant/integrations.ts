/**
 * Integration seams for the WeeWire assistant.
 *
 * Every external system the production version will talk to has an interface
 * here and a DEMO implementation that only works inside this browser. To go
 * live, replace a demo class with a real one that calls a server-side endpoint
 * (never put API keys in the browser). Nothing in this file sends data
 * anywhere.
 *
 * Planned production implementations:
 *  - CrmAdapter          → Zoho CRM (Leads module) via a server function
 *  - TelephonyAdapter    → ULTATEL (click-to-call / callback queue)
 *  - LanguageModelAdapter→ an LLM API called from a server function. With
 *                          Claude: the official @anthropic-ai/sdk, model
 *                          "claude-opus-5-5", answers grounded in the same
 *                          AssistantKnowledge used by the scripted engine.
 *  - EmailFollowUpAdapter→ transactional email provider
 *  - SchedulingAdapter   → calendar / booking service
 *  - LiveAgentAdapter    → real-time human chat (websocket service)
 *  - CommissionTracker   → sales commission rules on won deals
 */

import type { Lead, LeadStatus } from './types';

export interface CrmAdapter {
  readonly name: string;
  readonly connected: boolean;
  upsertLead(lead: Lead): Promise<{ externalId: string }>;
  updateStatus(leadId: string, status: LeadStatus): Promise<void>;
}

export interface TelephonyAdapter {
  readonly name: string;
  readonly connected: boolean;
  requestCallback(lead: Lead): Promise<{ queued: boolean }>;
}

export interface LanguageModelAdapter {
  readonly name: string;
  readonly connected: boolean;
  /** Returns a reply, or null to fall back to the scripted engine. */
  reply(history: { role: 'user' | 'assistant'; text: string }[]): Promise<string | null>;
}

export interface EmailFollowUpAdapter {
  readonly name: string;
  readonly connected: boolean;
  scheduleFollowUp(lead: Lead): Promise<void>;
}

export interface SchedulingAdapter {
  readonly name: string;
  readonly connected: boolean;
  availableSlots(date: Date): Promise<string[]>;
  book(lead: Lead): Promise<{ confirmed: boolean }>;
}

export interface LiveAgentAdapter {
  readonly name: string;
  readonly connected: boolean;
  /** Whether a human is available right now. */
  available(): Promise<boolean>;
}

export interface CommissionTracker {
  readonly name: string;
  readonly connected: boolean;
  recordWonDeal(lead: Lead): Promise<void>;
}

/* ---------- Demo implementations (local only, nothing is transmitted) ---- */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DemoCrm implements CrmAdapter {
  readonly name = 'Zoho CRM (not connected)';
  readonly connected = false;
  async upsertLead(lead: Lead) {
    return { externalId: `demo-${lead.id}` };
  }
  async updateStatus() {}
}

export class DemoTelephony implements TelephonyAdapter {
  readonly name = 'ULTATEL (not connected)';
  readonly connected = false;
  async requestCallback() {
    await wait(300);
    return { queued: true };
  }
}

export class ScriptedLanguageModel implements LanguageModelAdapter {
  readonly name = 'Scripted responses (no AI model connected)';
  readonly connected = false;
  async reply() {
    return null; // always defer to the scripted engine
  }
}

export class DemoEmail implements EmailFollowUpAdapter {
  readonly name = 'Email follow-ups (not connected)';
  readonly connected = false;
  async scheduleFollowUp() {}
}

export class DemoScheduling implements SchedulingAdapter {
  readonly name = 'Scheduling (not connected)';
  readonly connected = false;
  async availableSlots() {
    return ['9:00 AM', '11:00 AM', '1:00 PM', '3:00 PM'];
  }
  async book() {
    return { confirmed: false };
  }
}

export class DemoLiveAgent implements LiveAgentAdapter {
  readonly name = 'Live chat (simulated)';
  readonly connected = false;
  constructor(private readonly simulateOnline: () => boolean) {}
  async available() {
    await wait(2200);
    return this.simulateOnline();
  }
}

export class DemoCommissions implements CommissionTracker {
  readonly name = 'Commission tracking (not connected)';
  readonly connected = false;
  async recordWonDeal() {}
}

/** Catalogue shown on the dashboard's integrations panel. */
export const PLANNED_INTEGRATIONS = [
  { key: 'crm', name: 'Zoho CRM', detail: 'Sync captured leads and status changes to the Leads module.' },
  { key: 'phone', name: 'ULTATEL phone system', detail: 'Route callback requests and click-to-call to the sales line.' },
  { key: 'llm', name: 'AI language model', detail: 'Free-form answers grounded in Weewire’s confirmed content, via a server function.' },
  { key: 'email', name: 'Automated email follow-ups', detail: 'Confirmation and follow-up emails for new requests.' },
  { key: 'live', name: 'Real-time human support', detail: 'Hand conversations to an available team member.' },
  { key: 'calendar', name: 'Appointment scheduling', detail: 'Book site surveys and consultations into a shared calendar.' },
  { key: 'commission', name: 'Sales commission tracking', detail: 'Attribute won deals to the rep and channel that closed them.' },
] as const;

/**
 * How a lead maps onto Zoho CRM's standard Leads module fields. A real
 * CrmAdapter would send this record from a server function. "Service_Interest"
 * and "Chat_Reference" would be custom fields created in Zoho.
 */
export function mapLeadToZoho(lead: Lead): Record<string, string> {
  const [first, ...rest] = lead.fullName.trim().split(/\s+/);
  const status: Record<LeadStatus, string> = {
    new: 'Not Contacted',
    contacted: 'Contacted',
    qualified: 'Pre-Qualified',
    quote_sent: 'Contact in Future',
    won: 'Converted',
    lost: 'Lost Lead',
  };
  const fields: Record<string, string | undefined> = {
    First_Name: rest.length ? first : '',
    Last_Name: rest.length ? rest.join(' ') : first,
    Company: lead.businessName ?? 'Residential',
    Email: lead.email,
    Phone: lead.phone,
    City: lead.location,
    Lead_Source: 'Website chat',
    Lead_Status: status[lead.status],
    Description: lead.requirements,
    Service_Interest: lead.service,
    Chat_Reference: lead.reference,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as Record<string, string>;
}
