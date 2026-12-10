/**
 * Fictional demonstration data for the sales dashboard.
 *
 * Every person, business, email address (example.com/.org/.net, reserved for
 * documentation) and phone number (555-01xx, reserved for fiction) here is
 * invented. Data is generated from a fixed seed relative to today, so the
 * dashboard always shows a recent, stable 30-day picture.
 */

import type { ConversationSummary, Lead, LeadKind, LeadStatus } from './types';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SERVICES: { title: string; weight: number; openers: string[]; requirement: string; value: [number, number] }[] = [
  {
    title: 'Structured network cabling',
    weight: 32,
    openers: ['How much for 20 CAT6 drops?', 'We need cabling for a new office', 'Do you run ethernet in warehouses?', 'Need network cabling for a remodel'],
    requirement: 'New CAT6 runs for an office build-out; drop ceiling, roughly {n} drops, start within the month.',
    value: [1800, 9500],
  },
  {
    title: 'Service calls and smart hands',
    weight: 18,
    openers: ['Our network is down at the front desk', 'Need a tech on site tomorrow', 'Can someone reboot equipment at our rack?', 'Wi-Fi keeps dropping in the back office'],
    requirement: 'Intermittent outages at the front desk; need a technician on site to trace the issue.',
    value: [340, 1200],
  },
  {
    title: 'VoIP and internet service solutions',
    weight: 14,
    openers: ['Tell me about ULTATEL phone systems', 'We want to replace our old phone system', 'Do you set up VoIP for small offices?', 'Looking at business phones for 12 staff'],
    requirement: 'Replacing an aging phone system for about {n} users; interested in VoIP options.',
    value: [1500, 7000],
  },
  {
    title: 'Data center deployment',
    weight: 12,
    openers: ['We are deploying two new server racks', 'Need help racking firewalls and switches', 'Spine-leaf deployment next quarter'],
    requirement: 'Rack and cable two new server racks, including firewall deployment and patching.',
    value: [4500, 18000],
  },
  {
    title: 'Fiber optic troubleshooting',
    weight: 10,
    openers: ['Our fiber link between buildings is down', 'Fiber connection keeps dropping', 'Need someone to test a fiber run'],
    requirement: 'Fiber link between two buildings is intermittent; need fault location and repair.',
    value: [600, 3200],
  },
  {
    title: 'Starlink installation',
    weight: 9,
    openers: ['Do you install Starlink?', 'Need Starlink at a remote job site', 'Starlink install for a ranch office'],
    requirement: 'Starlink installation for a remote site office, including mounting and indoor network hookup.',
    value: [450, 1600],
  },
  {
    title: 'TV mounting',
    weight: 5,
    openers: ['Can you mount TVs in our conference rooms?', 'Need displays mounted in a lobby'],
    requirement: 'Mount {n} displays in conference rooms and the lobby.',
    value: [300, 1400],
  },
];

const FIRST = ['Maria', 'James', 'Priya', 'Daniel', 'Aisha', 'Tom', 'Elena', 'Marcus', 'Grace', 'Luis', 'Hannah', 'Owen', 'Sofia', 'Ravi', 'Nora', 'Caleb', 'Ines', 'Jordan', 'Mei', 'Victor', 'Leah', 'Andre', 'Talia', 'Wes'];
const LAST = ['Alvarez', 'Bennett', 'Chandra', 'Dawson', 'Ellis', 'Fuentes', 'Garrow', 'Hale', 'Ibarra', 'Jensen', 'Kowalski', 'Lindqvist', 'Moreau', 'Nakamura', 'Okafor', 'Pruitt', 'Quinlan', 'Reyes', 'Salazar', 'Thornton'];
const BUSINESSES = [
  'Ironwood Ridge Pediatrics',
  'Copperline Freight',
  'Saguaro Point Realty',
  'Bluefinch Coffee Roasters',
  'Halcyon Self Storage',
  'Northgate Charter Academy',
  'Red Mesa Auto Body',
  'Pinecrest Senior Living',
  'Vantage Peak Credit Union',
  'Desert Bloom Dental',
  'Cobalt Creek Brewing',
  'Sunvale Veterinary Clinic',
  'Granite Arch Law Group',
  'Mesquite Lane Apartments',
  'Highline Fitness Studio',
  'Clearwater Title & Escrow',
];
const CITIES = ['Maricopa, AZ', 'Chandler, AZ', 'Tempe, AZ', 'Mesa, AZ', 'Gilbert, AZ', 'Casa Grande, AZ', 'Phoenix, AZ', 'Queen Creek, AZ'];
const STATUS_BY_AGE: LeadStatus[][] = [
  ['new', 'new', 'contacted'],
  ['contacted', 'qualified', 'new', 'quote_sent'],
  ['qualified', 'quote_sent', 'won', 'lost', 'contacted'],
];

export interface DemoDataset {
  conversations: ConversationSummary[];
  leads: Lead[];
}

let cache: DemoDataset | null = null;

export function demoDataset(now = new Date()): DemoDataset {
  if (cache) return cache;
  const rand = mulberry32(20261210);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const weighted = () => {
    const total = SERVICES.reduce((s, x) => s + x.weight, 0);
    let r = rand() * total;
    for (const s of SERVICES) if ((r -= s.weight) < 0) return s;
    return SERVICES[0];
  };

  const conversations: ConversationSummary[] = [];
  const leads: Lead[] = [];
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  for (let day = 59; day >= 0; day--) {
    const date = new Date(startOfToday);
    date.setDate(date.getDate() - day);
    const weekday = date.getDay();
    const base = weekday === 0 || weekday === 6 ? 2 : 5;
    const growth = day < 30 ? 1.25 : 1; // recent period trends up
    const count = Math.round((base + rand() * 4) * growth);
    for (let i = 0; i < count; i++) {
      const at = new Date(date);
      at.setHours(7 + Math.floor(rand() * 12), Math.floor(rand() * 60));
      if (at > now) continue;
      const svc = weighted();
      const opener = pick(svc.openers);
      const ultatel = /ULTATEL/i.test(opener) || (svc.title.startsWith('VoIP') && rand() < 0.45);
      const engaged = rand() < 0.78;
      const converts = engaged && rand() < (svc.title.startsWith('Data') ? 0.5 : 0.34);
      const handoff = rand() < 0.16;
      const id = `seed-conv-${day}-${i}`;
      const intents = ['greeting', `service:${svc.title}`];
      if (rand() < 0.4) intents.push('pricing');
      if (ultatel) intents.push('ultatel');
      if (handoff) intents.push('handoff');

      let leadId: string | undefined;
      if (converts) {
        const kind: LeadKind = handoff ? (rand() < 0.5 ? 'callback' : 'consultation') : rand() < 0.85 ? 'quote' : 'message';
        const first = pick(FIRST);
        const last = pick(LAST);
        const business = rand() < 0.85 ? pick(BUSINESSES) : undefined;
        const n = 4 + Math.floor(rand() * 30);
        const requirement = svc.requirement.replace('{n}', String(n));
        const hasPhone = rand() < 0.75;
        const score = Math.min(100, 30 + (hasPhone ? 15 : 0) + (business ? 10 : 0) + Math.floor(rand() * 45));
        const ageBucket = day < 4 ? 0 : day < 14 ? 1 : 2;
        let status = pick(STATUS_BY_AGE[ageBucket]);
        if (status === 'won' && score < 60) status = 'quote_sent';
        const [lo, hi] = svc.value;
        leadId = `seed-lead-${day}-${i}`;
        leads.push({
          id: leadId,
          reference: `WW-${(1000 + leads.length * 7 + day).toString()}`,
          kind,
          createdAt: new Date(at.getTime() + 6 * 60000).toISOString(),
          status,
          fullName: `${first} ${last}`,
          businessName: business,
          email: `${first}.${last}`.toLowerCase() + '@' + pick(['example.com', 'example.org', 'example.net']),
          phone: hasPhone ? `(480) 555-01${String(Math.floor(rand() * 100)).padStart(2, '0')}` : undefined,
          service: svc.title,
          location: pick(CITIES),
          requirements: requirement,
          contactMethod: hasPhone ? pick(['email', 'phone', 'either'] as const) : 'email',
          callbackWindow: kind === 'callback' ? pick(['Morning', 'Afternoon', 'As soon as possible']) : undefined,
          appointment: kind === 'consultation' ? { type: pick(['On-site site survey', 'Phone consultation']), date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), time: pick(['9:00 AM', '11:00 AM', '1:00 PM']) } : undefined,
          score,
          origin: 'seed',
          conversationId: id,
          estimatedValue: Math.round((lo + rand() * (hi - lo)) / 10) * 10,
          ultatelInterest: ultatel || undefined,
        });
        intents.push(`lead:${kind}`);
      }

      conversations.push({
        id,
        startedAt: at.toISOString(),
        updatedAt: new Date(at.getTime() + 8 * 60000).toISOString(),
        messageCount: engaged ? 6 + Math.floor(rand() * 14) : 2 + Math.floor(rand() * 2),
        intents,
        services: [svc.title],
        leadId,
        handoffRequested: handoff,
        ultatelInquiry: ultatel,
        firstMessage: opener,
        page: pick(['/', '/services', '/pricing', '/contact']),
        origin: 'seed',
      });
    }
  }

  cache = { conversations: conversations.reverse(), leads: leads.reverse() };
  return cache;
}
