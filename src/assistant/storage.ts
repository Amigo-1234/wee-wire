/**
 * Browser-only persistence for the assistant prototype.
 *
 * Demo leads, conversation logs and dashboard edits live in this browser's
 * localStorage and are never transmitted. The active conversation lives in
 * sessionStorage so it follows the visitor between pages. Every access is
 * guarded: in private windows storage can be unavailable, and the assistant
 * must keep working without it.
 */

import type { ConversationSummary, Lead, LeadStatus } from './types';

const KEYS = {
  leads: 'weewire-demo:leads:v1',
  conversations: 'weewire-demo:conversations:v1',
  statusOverrides: 'weewire-demo:lead-status:v1',
  session: 'weewire-demo:chat-session:v1',
  settings: 'weewire-demo:settings:v1',
} as const;

function read<T>(storage: 'local' | 'session', key: string, fallback: T): T {
  try {
    const store = storage === 'local' ? window.localStorage : window.sessionStorage;
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(storage: 'local' | 'session', key: string, value: unknown): void {
  try {
    const store = storage === 'local' ? window.localStorage : window.sessionStorage;
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable or full: the demo continues in memory */
  }
}

function remove(storage: 'local' | 'session', key: string): void {
  try {
    (storage === 'local' ? window.localStorage : window.sessionStorage).removeItem(key);
  } catch {
    /* ignore */
  }
}

/* Leads ------------------------------------------------------------------ */

export function loadLocalLeads(): Lead[] {
  return read<Lead[]>('local', KEYS.leads, []);
}

export function saveLead(lead: Lead): void {
  const leads = loadLocalLeads().filter((l) => l.id !== lead.id);
  leads.unshift(lead);
  write('local', KEYS.leads, leads.slice(0, 200));
  notify();
}

export function loadStatusOverrides(): Record<string, LeadStatus> {
  return read<Record<string, LeadStatus>>('local', KEYS.statusOverrides, {});
}

export function setLeadStatus(id: string, status: LeadStatus): void {
  const overrides = loadStatusOverrides();
  overrides[id] = status;
  write('local', KEYS.statusOverrides, overrides);
  notify();
}

/* Conversations ---------------------------------------------------------- */

export function loadLocalConversations(): ConversationSummary[] {
  return read<ConversationSummary[]>('local', KEYS.conversations, []);
}

export function saveConversation(summary: ConversationSummary): void {
  const all = loadLocalConversations().filter((c) => c.id !== summary.id);
  all.unshift(summary);
  write('local', KEYS.conversations, all.slice(0, 200));
  notify();
}

/* Active chat session ---------------------------------------------------- */

export function loadSession<T>(): T | null {
  return read<T | null>('session', KEYS.session, null);
}

export function saveSession(value: unknown): void {
  write('session', KEYS.session, value);
}

export function clearSession(): void {
  remove('session', KEYS.session);
}

/* Demo settings ---------------------------------------------------------- */

export interface DemoSettings {
  /** Simulate a representative being online for the handoff demo. */
  agentOnline: boolean;
  teaserDismissed: boolean;
}

export function loadSettings(): DemoSettings {
  return { agentOnline: false, teaserDismissed: false, ...read<Partial<DemoSettings>>('local', KEYS.settings, {}) };
}

export function saveSettings(patch: Partial<DemoSettings>): void {
  write('local', KEYS.settings, { ...loadSettings(), ...patch });
}

/* Housekeeping ----------------------------------------------------------- */

/** Removes every demo record this browser created. */
export function clearAllDemoData(): void {
  Object.values(KEYS).forEach((key) => {
    remove('local', key);
    remove('session', key);
  });
  notify();
}

const CHANGE_EVENT = 'weewire-demo:change';

function notify(): void {
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    /* ignore */
  }
}

/** Calls back when demo data changes in this tab or another tab. */
export function onDemoDataChange(callback: () => void): void {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', (event) => {
    if (event.key && event.key.startsWith('weewire-demo:')) callback();
  });
}
