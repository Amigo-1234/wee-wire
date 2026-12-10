/**
 * Scripted conversation engine for the WeeWire assistant prototype.
 *
 * Answers come only from AssistantKnowledge, which is built from the site's
 * own content (services, pricing, business facts). Unconfirmed details are
 * always caveated, and nothing is invented: no prices beyond those published,
 * no partnerships, no guarantees. Intent matching is keyword-based; a
 * LanguageModelAdapter can replace it later (see integrations.ts).
 */

import type { AssistantKnowledge, Block, BotReply, ContactMethod, Lead, LeadKind, QuickReply } from './types';

/* ---------------------------------------------------------------- state */

type FlowName = 'quote' | 'callback' | 'consultation' | 'message';

interface FlowState {
  name: FlowName;
  step: string;
  data: Record<string, string>;
}

type Pending =
  | { kind: 'cable_runs' }
  | { kind: 'offer_quote'; service?: string }
  | { kind: 'fiber_status' }
  | { kind: 'urgent' }
  | { kind: 'agent_chat' };

export interface EngineState {
  flow: FlowState | null;
  pending: Pending | null;
  profile: { fullName?: string; email?: string; phone?: string; businessName?: string };
  intents: string[];
  services: string[];
  handoffRequested: boolean;
  ultatelInquiry: boolean;
  estimate?: { runs: string; low: number; high: number };
}

export function initialState(): EngineState {
  return { flow: null, pending: null, profile: {}, intents: [], services: [], handoffRequested: false, ultatelInquiry: false };
}

export interface EngineHooks {
  /** Persist a captured lead (demo: this browser only). */
  onLead(lead: Lead): void;
  /** Whether the simulated representative is online. */
  isAgentOnline(): boolean;
  conversationId(): string;
}

/* -------------------------------------------------------------- helpers */

const norm = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9@.+\s/-]/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (text: string, ...phrases: string[]) => phrases.some((p) => text.includes(` ${p} `) || text.includes(` ${p}s `));
const t = (text: string): Block => ({ type: 'text', text });
const qr = (...labels: string[]): QuickReply[] => labels.map((l) => ({ label: l, value: l }));
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
const priceNum = (p: string) => Number(p.replace(/[^0-9.]/g, '')) || 0;

const SERVICE_KEYWORDS: Record<string, string[]> = {
  'structured-cabling': ['cabling', 'cable', 'cat6', 'cat 6', 'cat5e', 'cat5', 'ethernet', 'network drop', 'drop', 'wiring', 'structured', 'cable run', 'run', 'pull'],
  'fiber-troubleshooting': ['fiber', 'fibre', 'otdr', 'optic', 'optical', 'splice'],
  'data-center-deployment': ['data center', 'datacenter', 'data centre', 'server', 'rack', 'racking', 'spine', 'leaf', 'firewall', 'switches'],
  'service-calls-smart-hands': ['smart hands', 'service call', 'troubleshoot', 'troubleshooting', 'maintenance', 'technician', 'on site', 'onsite', 'repair', 'outage', 'not working', 'is down', 'went down'],
  'starlink-installation': ['starlink', 'satellite'],
  'tv-mounting': ['tv', 'television', 'mounting', 'mount', 'display', 'screen'],
  'voip-internet': ['voip', 'phone system', 'business phone', 'phones', 'pbx', 'internet service', 'telephony', 'desk phone'],
};

const WORDS = {
  human: ['human', 'person', 'representative', 'rep', 'agent', 'someone', 'real person', 'talk to', 'speak to', 'speak with', 'sales team', 'salesperson', 'live chat'],
  callback: ['call me', 'callback', 'call back', 'ring me', 'phone me'],
  schedule: ['schedule', 'appointment', 'book', 'booking', 'consultation', 'consult', 'meeting', 'site survey', 'survey', 'visit'],
  quote: ['quote', 'estimate', 'proposal', 'bid', 'request service', 'get started', 'hire', 'request a quote'],
  price: ['price', 'pricing', 'cost', 'how much', 'rate', 'charge', 'fee', 'expensive', 'cheap', 'budget', 'afford'],
  license: ['license', 'licence', 'licensed', 'insured', 'bonded', 'roc', 'certified', 'credential'],
  warranty: ['warranty', 'guarantee'],
  hours: ['hours', 'open', '24/7', '24 7', 'emergency', 'urgent', 'weekend', 'after hours', 'on call', 'asap'],
  location: ['where', 'located', 'location', 'area', 'service area', 'come to', 'travel', 'maricopa', 'phoenix', 'arizona', 'tempe', 'chandler', 'mesa', 'near'],
  contact: ['contact', 'email', 'phone number', 'reach', 'number'],
  services: ['services', 'service', 'what do you do', 'offer', 'help with', 'what can you', 'provide', 'do you do'],
  greeting: ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening', 'howdy', 'yo'],
  thanks: ['thanks', 'thank you', 'thx', 'cheers', 'appreciate'],
  bye: ['bye', 'goodbye', 'see you', 'that is all', 'thats all', 'done', 'no thanks'],
  privacy: ['privacy', 'my data', 'stored', 'store my', 'gdpr', 'personal information'],
  yes: ['yes', 'yeah', 'yep', 'sure', 'ok', 'okay', 'please', 'go ahead', 'lets do it', 'sounds good', 'absolutely', 'y'],
  no: ['no', 'nope', 'not now', 'not right now', 'later', 'no thanks', 'n'],
  cancel: ['cancel', 'stop', 'never mind', 'nevermind', 'quit', 'exit'],
  skip: ['skip', 'none', 'n/a', 'na', 'no business', 'personal', 'home', 'residential'],
};

function detectService(text: string): string | null {
  let best: string | null = null;
  let bestScore = 0;
  for (const [id, words] of Object.entries(SERVICE_KEYWORDS)) {
    const score = words.reduce((s, w) => s + (has(text, w) ? (w.includes(' ') ? 2 : 1) : 0), 0);
    // Service calls match generic words ("down", "repair"), so a named
    // technology (fiber, cabling, Starlink...) takes precedence over them.
    const weighted = id === 'service-calls-smart-hands' ? score * 0.5 : score;
    if (weighted > bestScore) {
      best = id;
      bestScore = weighted;
    }
  }
  return best;
}

function parseCount(text: string): { low: number; high: number; label: string } | null {
  const range = text.match(/(\d+)\s*(?:-|–|to)\s*(\d+)/);
  if (range) return { low: +range[1], high: +range[2], label: `${range[1]}–${range[2]}` };
  if (/under\s*10|less than 10|few/.test(text)) return { low: 1, high: 9, label: 'under 10' };
  if (/over\s*50|more than 50|50\+/.test(text)) return { low: 50, high: 50, label: '50 or more' };
  const n = text.match(/\b(\d{1,4})\b/);
  if (n && +n[1] > 0) return { low: +n[1], high: +n[1], label: n[1] };
  return null;
}

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
const digits = (s: string) => s.replace(/\D/g, '');

function nextWeekdays(count: number): string[] {
  const out: string[] = [];
  const d = new Date();
  while (out.length < count) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) out.push(d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
  }
  return out;
}

function score(lead: Partial<Lead>): number {
  let s = 0;
  if (lead.fullName) s += 10;
  if (lead.email) s += 20;
  if (lead.phone) s += 15;
  if (lead.businessName) s += 10;
  if (lead.service) s += 15;
  if (lead.location) s += 10;
  const req = lead.requirements?.length ?? 0;
  s += req >= 40 ? 20 : req >= 10 ? 10 : 0;
  return Math.min(100, s);
}

/* --------------------------------------------------------------- engine */

export class AssistantEngine {
  constructor(
    private readonly k: AssistantKnowledge,
    public state: EngineState,
    private readonly hooks: EngineHooks,
  ) {}

  /* ---------- copy helpers ---------- */

  private service(id: string) {
    return this.k.services.find((s) => s.id === id);
  }

  private pricingCaveat(): string {
    return this.k.pricing.confirmed ? '' : ` These figures come from ${this.k.brandName}’s current website and are still being confirmed.`;
  }

  private contactLine(): string {
    const parts: string[] = [];
    if (this.k.email) parts.push(`email [${this.k.email.value}](mailto:${this.k.email.value})`);
    if (this.k.phone) parts.push(`call ${this.k.phone.value}`);
    return parts.length ? `You can also ${parts.join(' or ')}.` : '';
  }

  private serviceTitles(): QuickReply[] {
    return [...this.k.services.map((s) => ({ label: s.title, value: s.title })), { label: 'Something else', value: 'Something else' }];
  }

  private menu(): QuickReply[] {
    return qr('What services do you offer?', 'How much does installation cost?', 'Request a quote', 'Talk to a person');
  }

  private track(intent: string) {
    this.state.intents.push(intent);
  }

  private noteService(id: string | null) {
    if (id && !this.state.services.includes(id)) this.state.services.push(id);
  }

  /* ---------- public API ---------- */

  welcome(): BotReply {
    return {
      blocks: [
        t(`Hi! I’m the ${this.k.brandName} assistant. I can answer questions about our services and pricing, help you request a quote, or connect you with the team.`),
        {
          type: 'card',
          variant: 'info',
          title: 'Prototype assistant',
          note: `Scripted answers based on the website’s content. Anything you type stays in this browser and is not sent to ${this.k.brandName}.`,
        },
      ],
      quickReplies: this.menu(),
    };
  }

  respond(input: string): BotReply[] {
    const raw = input.trim();
    if (!raw) return [];
    const text = norm(raw);

    // Global escapes while a guided flow is running.
    if (this.state.flow) {
      if (has(text, ...WORDS.cancel) && raw.split(/\s+/).length <= 4) {
        this.state.flow = null;
        this.track('flow_cancelled');
        return [{ blocks: [t('No problem, I’ve cancelled that. What would you like to do instead?')], quickReplies: this.menu() }];
      }
      if (has(text, 'human', 'representative', 'real person') && !['name', 'requirements', 'message'].includes(this.state.flow.step)) {
        this.state.flow = null;
        return this.handoff();
      }
      return this.continueFlow(raw, text);
    }

    if (this.state.pending) {
      const handled = this.handlePending(raw, text);
      if (handled) return handled;
    }

    return this.route(raw, text);
  }

  /* ---------- routing ---------- */

  private route(raw: string, text: string): BotReply[] {
    const service = detectService(text);

    if (has(text, 'keep chatting')) return this.resumeAssistant();
    if (has(text, 'leave a message', 'leave message', 'message the team')) return this.startFlow('message');
    if (has(text, 'something else', 'other')) return this.somethingElse();
    if (has(text, 'ultatel', 'ulta tel')) return this.ultatel();
    if (has(text, ...WORDS.human)) return this.handoff();
    if (has(text, ...WORDS.callback)) return this.startFlow('callback');
    if (has(text, ...WORDS.schedule)) return this.startFlow('consultation');
    if (has(text, ...WORDS.quote)) return this.startFlow('quote', service ? { service: this.service(service)!.title } : {});
    if (has(text, ...WORDS.price)) return this.pricing(service);
    if (has(text, ...WORDS.license)) return this.license();
    if (has(text, ...WORDS.warranty)) return this.warranty();
    if (has(text, ...WORDS.privacy)) return this.privacy();
    if (has(text, ...WORDS.hours)) return this.hours(service);
    if (service) return this.serviceDetail(service);
    if (has(text, ...WORDS.location)) return this.location();
    if (has(text, ...WORDS.contact)) return this.contact();
    if (has(text, ...WORDS.services)) return this.servicesOverview();
    if (has(text, ...WORDS.thanks)) return this.thanks();
    if (has(text, ...WORDS.bye)) return this.goodbye();
    if (has(text, ...WORDS.greeting)) return this.greeting();
    return this.fallback(raw);
  }

  private handlePending(raw: string, text: string): BotReply[] | null {
    const pending = this.state.pending!;
    const yes = has(text, ...WORDS.yes);
    const no = has(text, ...WORDS.no);

    if (pending.kind === 'agent_chat') {
      if (has(text, 'quote')) return this.startFlow('quote');
      if (has(text, 'callback', 'call me', 'call back')) return this.startFlow('callback');
      if (has(text, 'end chat', 'back to assistant', 'assistant')) {
        this.state.pending = null;
        return [{ blocks: [t('You’re back with the assistant. What else can I help with?')], quickReplies: this.menu() }];
      }
      this.track('agent_message');
      return [
        {
          speaker: 'agent',
          blocks: [t('Thanks, I’ve noted that. In the live version I’d reply to you directly here. For this demo, I can set up a quote or a callback so the team has everything they need.')],
          quickReplies: qr('Request a quote', 'Request a callback', 'Back to assistant'),
        },
      ];
    }

    if (pending.kind === 'cable_runs') {
      // Parse the raw text: normalising strips the en dash in "10–25".
      const count = parseCount(raw.toLowerCase());
      if (count) {
        this.state.pending = null;
        return this.cablingEstimate(count);
      }
      if (has(text, 'not sure', 'dont know', 'unsure', 'no idea')) {
        this.state.pending = { kind: 'offer_quote', service: 'structured-cabling' };
        return [
          {
            blocks: [t('That’s common. New installations start with a site survey, so the team can count runs and check pathways before quoting.'), t('Shall I start a quote request?')],
            quickReplies: qr('Yes, request a quote', 'Not right now'),
          },
        ];
      }
      this.state.pending = null;
      return null;
    }

    if (pending.kind === 'fiber_status') {
      this.state.pending = null;
      if (has(text, 'down', 'outage', 'dead', 'completely', 'no signal')) {
        return [
          {
            blocks: [
              t('Sorry to hear the link is down. Fiber troubleshooting narrows a fault to a location and a cause, so the fix is targeted rather than guessed.'),
              t(`On-site work is handled as a service call (${this.k.pricing.serviceCall.price} ${this.k.pricing.serviceCall.unit}).${this.pricingCaveat()} The quickest way to get someone out is to talk to the team.`),
            ],
            quickReplies: qr('Talk to a person', 'Request a callback', 'Request a quote'),
          },
        ];
      }
      this.state.pending = { kind: 'offer_quote', service: 'fiber-troubleshooting' };
      return [
        {
          blocks: [t('Intermittent or degraded links are worth tracing properly: the problem could be a connector, a patch, a splice or the run itself.'), t('Would you like to request a visit?')],
          quickReplies: qr('Yes, request a quote', 'Talk to a person', 'Not right now'),
        },
      ];
    }

    if (pending.kind === 'urgent') {
      this.state.pending = null;
      if (yes || has(text, 'urgent', 'asap', 'now', 'today', 'down', 'outage', 'emergency')) return this.handoff();
      this.state.pending = { kind: 'offer_quote', service: 'service-calls-smart-hands' };
      return [{ blocks: [t('Understood. I can take the details now so the team can schedule it. Shall I start a request?')], quickReplies: qr('Yes, request a quote', 'Not right now') }];
    }

    if (pending.kind === 'offer_quote') {
      if (yes || has(text, 'quote')) {
        const svc = pending.service ? this.service(pending.service)?.title : undefined;
        return this.startFlow('quote', svc ? { service: svc } : {});
      }
      if (no) {
        this.state.pending = null;
        return [{ blocks: [t('No problem. Is there anything else I can help with?')], quickReplies: this.menu() }];
      }
      this.state.pending = null;
      return null;
    }

    return null;
  }

  /* ---------- answers ---------- */

  private greeting(): BotReply[] {
    this.track('greeting');
    return [{ blocks: [t('Hello! What can I help you with today?')], quickReplies: this.menu() }];
  }

  private thanks(): BotReply[] {
    this.track('thanks');
    return [{ blocks: [t('You’re welcome! Anything else I can help with?')], quickReplies: qr('Request a quote', 'Talk to a person', 'No, that’s all') }];
  }

  private goodbye(): BotReply[] {
    this.track('goodbye');
    return [{ blocks: [t(`Thanks for visiting ${this.k.brandName}. If anything comes up, I’m here. ${this.contactLine()}`.trim())] }];
  }

  private servicesOverview(): BotReply[] {
    this.track('services_overview');
    const core = this.k.services.filter((s) => s.tier === 'core');
    const extra = this.k.services.filter((s) => s.tier === 'additional');
    return [
      {
        blocks: [
          t(`${this.k.brandName} works on the physical side of business networks:\n${core.map((s) => `- **${s.title}**: ${s.summary}`).join('\n')}`),
          t(`Also available: ${extra.map((s) => s.title + (s.qualifier ? ` (${s.qualifier.toLowerCase()})` : '')).join(', ')}. [See all services](${this.k.links.services})`),
          t('Which of these is closest to what you need?'),
        ],
        quickReplies: [...core.map((s) => ({ label: s.title, value: `Tell me about ${s.title.toLowerCase()}` })), { label: 'Something else', value: 'Something else' }],
      },
    ];
  }

  private serviceDetail(id: string): BotReply[] {
    const s = this.service(id);
    if (!s) return this.servicesOverview();
    this.track(`service:${id}`);
    this.noteService(id);
    const scope = s.scope.length ? `\nTypical scope:\n${s.scope.map((x) => `- ${x}`).join('\n')}` : '';
    const intro = t(`**${s.title}**${s.qualifier ? ` (${s.qualifier.toLowerCase()})` : ''}: ${s.summary}${scope}`);

    switch (id) {
      case 'structured-cabling':
        this.state.pending = { kind: 'cable_runs' };
        return [
          {
            blocks: [intro, t('Roughly how many cable runs are you thinking about? I can give you an indicative figure from the published per-pull pricing.')],
            quickReplies: qr('Under 10', '10–25', '25–50', 'Over 50', 'Not sure'),
          },
        ];
      case 'fiber-troubleshooting':
        this.state.pending = { kind: 'fiber_status' };
        return [{ blocks: [intro, t('Is the link completely down, or is it slow or intermittent?')], quickReplies: qr('It’s completely down', 'Slow or intermittent') }];
      case 'service-calls-smart-hands':
        this.state.pending = { kind: 'urgent' };
        return [
          {
            blocks: [intro, t(`Service calls are listed at **${this.k.pricing.serviceCall.price} ${this.k.pricing.serviceCall.unit}**.${this.pricingCaveat()}`), t('Is this urgent?')],
            quickReplies: qr('Yes, it’s urgent', 'No, it can be scheduled'),
          },
        ];
      default:
        this.state.pending = { kind: 'offer_quote', service: id };
        return [
          {
            blocks: [intro, t(`Scope and pricing for ${s.title.toLowerCase()} are confirmed when the work is quoted. Would you like to request a quote?`)],
            quickReplies: qr('Yes, request a quote', 'Talk to a person', 'Not right now'),
          },
        ];
    }
  }

  private cablingEstimate(count: { low: number; high: number; label: string }): BotReply[] {
    const pulls = this.k.pricing.pulls;
    const cat6 = pulls.find((p) => /cat6/i.test(p.cable)) ?? pulls[0];
    const cat5 = pulls.find((p) => /cat5/i.test(p.cable));
    const p6 = priceNum(cat6.price);
    const low = count.low * (cat5 ? priceNum(cat5.price) : p6);
    const high = count.high * p6;
    this.state.estimate = { runs: count.label, low, high };
    this.track('cabling_estimate');
    const rows: [string, string][] = [
      ['Cable runs', count.label],
      [`${cat6.cable} per pull`, cat6.price],
      ...(cat5 ? ([[`${cat5.cable} per pull`, cat5.price]] as [string, string][]) : []),
      ['Indicative range', low === high ? money(low) : `${money(low)} – ${money(high)}`],
    ];
    this.state.pending = { kind: 'offer_quote', service: 'structured-cabling' };
    return [
      {
        blocks: [
          {
            type: 'card',
            variant: 'summary',
            title: 'Indicative cabling figure',
            rows,
            note: `Based on per-pull pricing for runs ${cat6.maxLength.toLowerCase()} at ${cat6.maxHeight.toLowerCase()} working height. Not a quote: the final price follows a site survey.${this.pricingCaveat()}`,
          },
          t('Would you like to turn this into a quote request?'),
        ],
        quickReplies: qr('Yes, request a quote', 'Talk to a person', 'Not right now'),
      },
    ];
  }

  private pricing(serviceId: string | null): BotReply[] {
    this.track('pricing');
    this.noteService(serviceId);
    if (serviceId === 'structured-cabling') return this.serviceDetail('structured-cabling');
    if (serviceId && serviceId !== 'service-calls-smart-hands') {
      const s = this.service(serviceId)!;
      this.state.pending = { kind: 'offer_quote', service: serviceId };
      return [
        {
          blocks: [t(`Pricing for ${s.title.toLowerCase()} isn’t published; it depends on the site and scope, so it’s quoted after the details are known.${this.surveyLine()}`), t('Shall I start a quote request?')],
          quickReplies: qr('Yes, request a quote', 'Talk to a person', 'Not right now'),
        },
      ];
    }
    const p = this.k.pricing;
    const terms = p.terms.filter((x) => /minimum|survey|cancellation|travel/i.test(x.term));
    this.state.pending = { kind: 'offer_quote' };
    return [
      {
        blocks: [
          {
            type: 'card',
            variant: 'summary',
            title: 'Published rates',
            badge: p.confirmed ? undefined : 'Pending confirmation',
            rows: [[`Service calls`, `${p.serviceCall.price} ${p.serviceCall.unit}`], ...p.pulls.map((x) => [`${x.cable} cable pull`, `${x.price} per pull`] as [string, string])],
            note: `${p.pullNote} ${terms.map((x) => x.detail).join(' ')}`.trim(),
          },
          t(`Installation projects are quoted individually. [Full pricing and terms](${this.k.links.pricing})${this.pricingCaveat()}`),
          t('Would you like a quote for a specific project?'),
        ],
        quickReplies: qr('Yes, request a quote', 'Estimate cabling cost', 'Not right now'),
      },
    ];
  }

  private surveyLine(): string {
    const survey = this.k.pricing.terms.find((x) => /survey/i.test(x.term));
    return survey ? ` ${survey.detail}` : '';
  }

  private ultatel(): BotReply[] {
    this.track('ultatel');
    this.state.ultatelInquiry = true;
    const voip = this.service('voip-internet');
    this.state.pending = { kind: 'offer_quote', service: 'voip-internet' };
    return [
      {
        blocks: [
          t(
            `Thanks for asking about ULTATEL. I don’t have confirmed details about ULTATEL plans, features or pricing to share yet, so I don’t want to guess.${voip ? ` ${this.k.brandName} does offer ${voip.title.toLowerCase()}${voip.qualifier ? ` (${voip.qualifier.toLowerCase()})` : ''}.` : ''}`,
          ),
          t('The team can talk you through business phone options directly. Would you like a callback or a quote?'),
        ],
        quickReplies: qr('Request a callback', 'Request a quote', 'Talk to a person'),
      },
    ];
  }

  private license(): BotReply[] {
    this.track('license');
    const l = this.k.license;
    if (!l) return [{ blocks: [t('Licensing details are being confirmed. The team can answer that directly.')], quickReplies: qr('Talk to a person') }];
    return [
      {
        blocks: [
          t(`${this.k.legalName} lists **${l.label}** (${l.classification}) with the Arizona Registrar of Contractors.${l.confirmed ? '' : ' This detail is still being confirmed by the owner.'}`),
          t('Arizona contractor licenses can be checked on the [Arizona Registrar of Contractors](https://roc.az.gov/) website.'),
        ],
        quickReplies: qr('What services do you offer?', 'Request a quote'),
      },
    ];
  }

  private warranty(): BotReply[] {
    this.track('warranty');
    const w = this.k.pricing.terms.find((x) => /warranty/i.test(x.term));
    return [
      {
        blocks: [t(w ? `${w.detail}${this.pricingCaveat()}` : 'Warranty terms are confirmed with each quote.')],
        quickReplies: qr('Request a quote', 'Talk to a person'),
      },
    ];
  }

  private hours(serviceId: string | null): BotReply[] {
    this.track('hours');
    this.noteService(serviceId);
    const oc = this.k.onCall;
    return [
      {
        blocks: [
          t(oc ? `The current website lists **${oc.value.toLowerCase()}**.${oc.confirmed ? '' : ' Exact hours are still being confirmed.'}` : 'Business hours are still being confirmed.'),
          t('If something isn’t working right now, the fastest route is to reach the team directly.'),
        ],
        quickReplies: qr('Talk to a person', 'Request a callback'),
      },
    ];
  }

  private location(): BotReply[] {
    this.track('location');
    const travel = this.k.pricing.terms.find((x) => /travel/i.test(x.term));
    return [
      {
        blocks: [
          t(`${this.k.brandName} is based in **${this.k.locality ?? 'Arizona'}**.${travel ? ` ${travel.detail}` : ''} The exact service area is still being confirmed, so tell me where your site is and the team will confirm.`),
        ],
        quickReplies: qr('Request a quote', 'Talk to a person'),
      },
    ];
  }

  private contact(): BotReply[] {
    this.track('contact');
    const line = this.contactLine();
    return [
      {
        blocks: [t(`${line || 'Contact details are being confirmed.'} I can also take your details right here and have someone follow up.`)],
        quickReplies: qr('Request a callback', 'Request a quote', 'Talk to a person'),
      },
    ];
  }

  private privacy(): BotReply[] {
    this.track('privacy');
    return [
      {
        blocks: [t(`In this prototype, everything you type stays in your browser; nothing is sent to ${this.k.brandName} or anyone else. You can clear it anytime with **Restart** in the chat menu. [Privacy policy](${this.k.links.privacy})`)],
        quickReplies: this.menu(),
      },
    ];
  }

  private fallback(raw: string): BotReply[] {
    this.track('fallback');
    const lastService = this.state.services.at(-1);
    const svc = lastService ? this.service(lastService) : undefined;
    return [
      {
        blocks: [
          t(`I’m not sure I understood${raw.length < 60 ? ` “${raw}”` : ' that'}. I’m a scripted prototype, so I work best with questions about services, pricing, quotes and getting in touch.`),
        ],
        quickReplies: [...(svc ? [{ label: `More about ${svc.title.toLowerCase()}`, value: `Tell me about ${svc.title.toLowerCase()}` }] : []), ...this.menu()],
      },
    ];
  }

  private somethingElse(): BotReply[] {
    this.track('something_else');
    return [
      {
        blocks: [t('Tell me a little about what you need, in your own words, and I’ll point you in the right direction. Or I can take your details for the team.')],
        quickReplies: qr('Request a quote', 'Talk to a person'),
      },
    ];
  }

  /* ---------- handoff ---------- */

  private handoff(): BotReply[] {
    this.track('handoff');
    this.state.handoffRequested = true;
    this.state.pending = null;
    const online = this.hooks.isAgentOnline();
    const connecting: BotReply = {
      blocks: [{ type: 'status', state: 'connecting', title: `Connecting you to the ${this.k.brandName} team…`, detail: 'Simulated handoff (prototype)' }],
    };
    if (online) {
      this.state.pending = { kind: 'agent_chat' };
      return [
        connecting,
        { pauseBefore: 2600, blocks: [{ type: 'status', state: 'connected', title: 'Alex joined the chat', detail: 'Demo representative, simulated' }] },
        {
          speaker: 'agent',
          blocks: [t('Hi, I’m Alex (demo). I can see your conversation so far. How can I help?')],
          quickReplies: qr('Request a quote', 'Request a callback', 'Back to assistant'),
        },
      ];
    }
    return [
      connecting,
      {
        pauseBefore: 2600,
        blocks: [
          {
            type: 'status',
            state: 'unavailable',
            title: 'No one is available right now',
            detail: 'Simulated. Choose how you’d like the team to follow up.',
          },
        ],
        quickReplies: qr('Request a callback', 'Schedule a consultation', 'Leave a message', 'Keep chatting'),
      },
    ];
  }

  /* ---------- guided flows ---------- */

  private startFlow(name: FlowName, data: Record<string, string> = {}): BotReply[] {
    this.state.pending = null;
    this.track(`flow:${name}`);
    this.state.flow = { name, step: '', data: { ...data } };
    const intro: Record<FlowName, string> = {
      quote: 'Great, let’s put together a quote request. It takes about a minute.',
      callback: 'I’ll set up a callback request.',
      consultation: 'Let’s schedule a consultation.',
      message: 'I’ll take a message for the team.',
    };
    const next = this.advance();
    next[0].blocks.unshift(t(intro[name]));
    return next;
  }

  /** Moves to the first unanswered step and asks it. */
  private advance(): BotReply[] {
    const f = this.state.flow!;
    const p = this.state.profile;
    const d = f.data;
    const steps: Record<FlowName, string[]> = {
      quote: ['service', 'requirements', 'location', 'name', 'business', 'email', 'phone', 'method', 'confirm'],
      callback: ['name', 'phone', 'window', 'topic', 'confirm'],
      consultation: ['ctype', 'date', 'time', 'name', 'email', 'confirm'],
      message: ['name', 'email', 'message', 'confirm'],
    };
    const known: Record<string, string | undefined> = { name: p.fullName, email: p.email, phone: f.name === 'callback' ? p.phone : p.phone, business: p.businessName };
    const step = steps[f.name].find((s) => d[s] === undefined && known[s] === undefined) ?? 'confirm';
    // Carry known profile values into the flow data.
    for (const [key, value] of Object.entries(known)) if (value !== undefined && d[key] === undefined && steps[f.name].includes(key)) d[key] = value;
    f.step = step;
    return [this.ask(step)];
  }

  private ask(step: string): BotReply {
    const f = this.state.flow!;
    switch (step) {
      case 'service':
        return { blocks: [t('Which service is this for?')], quickReplies: this.serviceTitles() };
      case 'requirements':
        return {
          blocks: [t('Briefly describe the project: what needs doing, the type of building, and your timing.')],
          inputHint: { placeholder: 'e.g. 24 CAT6 runs for a new office, ceiling access, start next month' },
        };
      case 'location':
        return { blocks: [t('Where is the project? A city or the site address is fine.')], inputHint: { placeholder: 'City or site address' } };
      case 'name':
        return { blocks: [t('What’s your full name?')], inputHint: { placeholder: 'Full name' } };
      case 'business':
        return { blocks: [t('What’s the business name?')], quickReplies: qr('Skip, it’s residential'), inputHint: { placeholder: 'Business name' } };
      case 'email':
        return { blocks: [t('What email address should the team use?')], inputHint: { placeholder: 'name@company.com', type: 'email' } };
      case 'phone':
        return f.name === 'callback'
          ? { blocks: [t('What number should the team call?')], inputHint: { placeholder: 'Phone number', type: 'tel' } }
          : { blocks: [t('And a phone number? (Optional.)')], quickReplies: qr('Skip'), inputHint: { placeholder: 'Phone number', type: 'tel' } };
      case 'method':
        return { blocks: [t('How would you prefer to be contacted?')], quickReplies: qr('Email', 'Phone', 'Either') };
      case 'window':
        return { blocks: [t('When is a good time to call?')], quickReplies: qr('As soon as possible', 'Morning', 'Afternoon', 'Evening') };
      case 'topic':
        return { blocks: [t('What would you like to talk about? (Optional.)')], quickReplies: [{ label: 'Skip', value: 'Skip' }, ...this.serviceTitles().slice(0, 4)] };
      case 'ctype':
        return { blocks: [t('What kind of consultation would you like?')], quickReplies: qr('On-site site survey', 'Phone consultation', 'Video call') };
      case 'date':
        return { blocks: [t('Which day works for you?')], quickReplies: qr(...nextWeekdays(5)) };
      case 'time':
        return { blocks: [t('What time suits you?')], quickReplies: qr('9:00 AM', '11:00 AM', '1:00 PM', '3:00 PM') };
      case 'message':
        return { blocks: [t('What would you like the team to know?')], inputHint: { placeholder: 'Your message' } };
      default:
        return this.confirmCard();
    }
  }

  private continueFlow(raw: string, text: string): BotReply[] {
    const f = this.state.flow!;
    const step = f.step;
    const skip = has(text, ...WORDS.skip) || /^skip/i.test(raw);
    const retry = (msg: string): BotReply[] => [{ ...this.ask(step), blocks: [t(msg), ...this.ask(step).blocks] }];

    switch (step) {
      case 'service': {
        const match = this.k.services.find((s) => norm(s.title) === text) ?? (detectService(text) ? this.service(detectService(text)!) : undefined);
        f.data.service = match ? match.title : raw;
        if (match) this.noteService(match.id);
        if (match?.id === 'voip-internet') this.state.ultatelInquiry ||= has(text, 'ultatel');
        break;
      }
      case 'requirements':
      case 'message':
        if (raw.length < 8) return retry('Could you add a little more detail? A sentence is enough.');
        f.data[step] = raw;
        break;
      case 'location':
        if (raw.length < 2) return retry('Please enter a city or address.');
        f.data.location = raw;
        break;
      case 'name':
        if (raw.length < 2 || /\d{3}/.test(raw)) return retry('Please enter your name.');
        f.data.name = raw;
        this.state.profile.fullName = raw;
        break;
      case 'business':
        f.data.business = skip ? '' : raw;
        if (!skip) this.state.profile.businessName = raw;
        break;
      case 'email':
        if (!isEmail(raw)) return retry('That doesn’t look like an email address. Could you check it?');
        f.data.email = raw.trim();
        this.state.profile.email = raw.trim();
        break;
      case 'phone':
        if (skip && f.name !== 'callback') {
          f.data.phone = '';
          break;
        }
        if (digits(raw).length < 7) return retry('Please enter a phone number with at least 7 digits.');
        f.data.phone = raw.trim();
        this.state.profile.phone = raw.trim();
        break;
      case 'method':
        f.data.method = has(text, 'email') ? 'email' : has(text, 'phone', 'call') ? 'phone' : 'either';
        break;
      case 'window':
      case 'ctype':
      case 'date':
      case 'time':
        f.data[step] = raw;
        break;
      case 'topic':
        f.data.topic = skip ? '' : raw;
        break;
      case 'confirm':
        if (has(text, 'submit', 'confirm', 'send', 'yes', 'correct', 'looks good', 'book')) return this.submit();
        if (has(text, 'start over', 'restart', 'edit', 'change')) {
          const name = f.name;
          this.state.flow = { name, step: '', data: {} };
          const again = this.advance()[0];
          return [{ ...again, blocks: [t('Let’s start that again.'), ...again.blocks] }];
        }
        return [this.confirmCard('Please confirm, start over, or cancel.')];
    }
    return this.advance();
  }

  private confirmCard(prefix?: string): BotReply {
    const f = this.state.flow!;
    const d = f.data;
    const rows: [string, string][] = [];
    const add = (label: string, value?: string) => value && rows.push([label, value]);
    const titles: Record<FlowName, string> = {
      quote: 'Review your quote request',
      callback: 'Review your callback request',
      consultation: 'Review your consultation request',
      message: 'Review your message',
    };
    add('Service', d.service);
    add('Project', d.requirements);
    add('Location', d.location);
    add('Consultation', d.ctype);
    add('Date', d.date);
    add('Time', d.time);
    add('Name', d.name);
    add('Business', d.business);
    add('Email', d.email);
    add('Phone', d.phone);
    add('Preferred contact', d.method ? { email: 'Email', phone: 'Phone', either: 'Email or phone' }[d.method] : undefined);
    add('Best time', d.window);
    add('Topic', d.topic);
    add('Message', d.message);
    if (f.name === 'quote' && this.state.estimate) add('Indicative figure', `${money(this.state.estimate.low)} – ${money(this.state.estimate.high)} (${this.state.estimate.runs} runs)`);
    const submitLabel = f.name === 'consultation' ? 'Request this time' : f.name === 'message' ? 'Send message' : 'Submit request';
    return {
      blocks: [...(prefix ? [t(prefix)] : []), { type: 'card', variant: 'summary', title: titles[f.name], rows, note: `Prototype: this stays in your browser and is not sent to ${this.k.brandName}.` }],
      quickReplies: [{ label: submitLabel, value: 'Submit' }, ...qr('Start over', 'Cancel')],
    };
  }

  private submit(): BotReply[] {
    const f = this.state.flow!;
    const d = f.data;
    const kind: LeadKind = f.name;
    const ref = `WW-DEMO-${Math.floor(1000 + Math.random() * 9000)}`;
    const lead: Lead = {
      id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      reference: ref,
      kind,
      createdAt: new Date().toISOString(),
      status: 'new',
      fullName: d.name ?? this.state.profile.fullName ?? 'Website visitor',
      businessName: d.business || undefined,
      email: d.email || undefined,
      phone: d.phone || undefined,
      service: d.service || (d.topic && d.topic !== '' ? d.topic : undefined),
      location: d.location || undefined,
      requirements: d.requirements || d.message || undefined,
      contactMethod: (d.method as ContactMethod) || (kind === 'callback' ? 'phone' : undefined),
      callbackWindow: d.window || undefined,
      appointment: kind === 'consultation' ? { type: d.ctype, date: d.date, time: d.time } : undefined,
      score: 0,
      origin: 'local',
      conversationId: this.hooks.conversationId(),
      estimatedValue: kind === 'quote' && this.state.estimate ? Math.round((this.state.estimate.low + this.state.estimate.high) / 2) : undefined,
      ultatelInterest: this.state.ultatelInquiry || undefined,
    };
    lead.score = score(lead);
    this.hooks.onLead(lead);
    this.track(`lead:${kind}`);
    this.state.flow = null;

    const titles: Record<FlowName, string> = {
      quote: 'Quote request received',
      callback: 'Callback requested',
      consultation: 'Consultation requested',
      message: 'Message received',
    };
    const next: Record<FlowName, string> = {
      quote: 'In the live version, the team would review this and reply by your preferred contact method.',
      callback: 'In the live version, this would go to the team’s phone system for a callback.',
      consultation: 'In the live version, this would check the team’s calendar and send a confirmation.',
      message: 'In the live version, this would be emailed to the team.',
    };
    return [
      {
        blocks: [
          {
            type: 'card',
            variant: 'success',
            title: titles[kind],
            badge: 'Demo',
            rows: [['Reference', ref], ...(lead.appointment ? ([['When', `${lead.appointment.date}, ${lead.appointment.time}`]] as [string, string][]) : [])],
            note: `${next[kind]} Nothing was sent: this demo request is saved only in your browser.`,
          },
          t('Is there anything else I can help with?'),
        ],
        quickReplies: qr('What services do you offer?', 'Talk to a person', 'No, that’s all'),
      },
    ];
  }

  /** Visible state for quick replies typed as free text during "Keep chatting". */
  resumeAssistant(): BotReply[] {
    this.state.pending = null;
    return [{ blocks: [t('Sure, I’m still here. What would you like to know?')], quickReplies: this.menu() }];
  }
}

/** Phrases that map to special UI actions rather than engine input. */
export const KEEP_CHATTING = 'Keep chatting';
export const LEAVE_MESSAGE = 'Leave a message';
export const REQUEST_CALLBACK = 'Request a callback';
export const SCHEDULE_CONSULTATION = 'Schedule a consultation';
