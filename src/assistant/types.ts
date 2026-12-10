/**
 * Shared types for the WeeWire assistant prototype (chat widget + dashboard).
 *
 * Field names mirror common CRM lead fields so records can later be mapped to
 * Zoho CRM (see integrations.ts) without reshaping the data.
 */

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'quote_sent' | 'won' | 'lost';

export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'quote_sent', label: 'Quote sent' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
];

export type LeadKind = 'quote' | 'callback' | 'consultation' | 'message';
export type ContactMethod = 'email' | 'phone' | 'either';

export interface Lead {
  id: string;
  /** Human-readable reference shown to the visitor, e.g. WW-DEMO-4821. */
  reference: string;
  kind: LeadKind;
  createdAt: string; // ISO 8601
  status: LeadStatus;
  fullName: string;
  businessName?: string;
  email?: string;
  phone?: string;
  service?: string;
  location?: string;
  requirements?: string;
  contactMethod?: ContactMethod;
  callbackWindow?: string;
  appointment?: { type: string; date: string; time: string };
  /** 0–100, computed from how complete and specific the request is. */
  score: number;
  /** Where the record came from: seeded demo data or this browser's chats. */
  origin: 'seed' | 'local';
  conversationId?: string;
  /** Indicative value for the demo pipeline report only. */
  estimatedValue?: number;
  ultatelInterest?: boolean;
}

export interface ConversationSummary {
  id: string;
  startedAt: string;
  updatedAt: string;
  messageCount: number;
  /** Intent names seen in this conversation, in order. */
  intents: string[];
  /** Services the visitor asked about. */
  services: string[];
  leadId?: string;
  handoffRequested: boolean;
  ultatelInquiry: boolean;
  firstMessage?: string;
  page?: string;
  origin: 'seed' | 'local';
  transcript?: { from: 'bot' | 'user' | 'agent' | 'system'; text: string; at: string }[];
}

/** Content the assistant renders. Text supports **bold**, [links](url) and "- " lists. */
export type Block =
  | { type: 'text'; text: string }
  | { type: 'card'; variant: 'summary' | 'success' | 'info' | 'warning'; title: string; rows?: [string, string][]; note?: string; badge?: string }
  | { type: 'status'; state: 'connecting' | 'unavailable' | 'connected'; title: string; detail: string };

export interface QuickReply {
  label: string;
  /** Text sent as the visitor's message when chosen. */
  value: string;
}

export interface BotReply {
  blocks: Block[];
  quickReplies?: QuickReply[];
  /** Who is speaking: the assistant or the (simulated) representative. */
  speaker?: 'bot' | 'agent';
  /** Extra pause before this reply, in ms (e.g. while "connecting"). */
  pauseBefore?: number;
  /** Input hint for the next answer. */
  inputHint?: { placeholder: string; type?: 'text' | 'email' | 'tel' };
}

/** Build-time data the assistant answers from (see AssistantWidget.astro). */
export interface AssistantKnowledge {
  brandName: string;
  legalName: string;
  locality: string | null;
  email: { value: string; confirmed: boolean } | null;
  phone: { value: string; confirmed: boolean } | null;
  onCall: { value: string; confirmed: boolean } | null;
  license: { label: string; classification: string; confirmed: boolean } | null;
  services: { id: string; title: string; summary: string; tier: 'core' | 'additional'; qualifier?: string; href: string; scope: string[] }[];
  pricing: {
    confirmed: boolean;
    serviceCall: { price: string; unit: string; detail: string };
    pulls: { cable: string; price: string; maxLength: string; maxHeight: string }[];
    pullNote: string;
    terms: { term: string; detail: string }[];
  };
  links: { home: string; services: string; pricing: string; contact: string; privacy: string; dashboard: string };
}
