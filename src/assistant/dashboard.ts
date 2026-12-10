/**
 * Demo sales & assistant dashboard. Combines the fictional seed dataset with
 * leads and conversations captured by the chat widget in this browser.
 * Markup shell and styles: src/pages/dashboard.astro.
 */

import { demoDataset } from './demoData';
import { mapLeadToZoho, PLANNED_INTEGRATIONS } from './integrations';
import { clearAllDemoData, loadLocalConversations, loadLocalLeads, loadStatusOverrides, onDemoDataChange, setLeadStatus } from './storage';
import { LEAD_STATUSES, type ConversationSummary, type Lead, type LeadStatus } from './types';

const DAY = 86_400_000;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
const isQualified = (l: Lead) => l.score >= 70 || ['qualified', 'quote_sent', 'won'].includes(l.status);

interface Data {
  conversations: ConversationSummary[];
  leads: Lead[];
}

function loadData(): Data {
  const seed = demoDataset();
  const overrides = loadStatusOverrides();
  const leads = [...loadLocalLeads(), ...seed.leads].map((l) => (overrides[l.id] ? { ...l, status: overrides[l.id] } : l));
  const conversations = [...loadLocalConversations(), ...seed.conversations];
  leads.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  conversations.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return { conversations, leads };
}

function within<T>(items: T[], date: (t: T) => string, from: number, to: number) {
  return items.filter((x) => {
    const t = new Date(date(x)).getTime();
    return t >= from && t < to;
  });
}

/* ------------------------------------------------------------ charts */

function sparkline(values: number[], color: string): string {
  const max = Math.max(1, ...values);
  const step = 100 / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(28 - (v / max) * 24).toFixed(1)}`).join(' ');
  return `<svg class="wwd-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function trendChart(days: { label: string; conversations: number; leads: number }[]): string {
  const W = 640;
  const H = 220;
  const pad = { l: 34, r: 12, t: 12, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = Math.max(4, ...days.map((d) => d.conversations));
  const nice = Math.ceil(max / 4) * 4;
  const x = (i: number) => pad.l + (days.length === 1 ? iw / 2 : (i / (days.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / nice) * ih;
  const line = (key: 'conversations' | 'leads') => days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = `${line('conversations')} L${x(days.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const grid = [0, 1, 2, 3, 4]
    .map((g) => {
      const v = (nice / 4) * g;
      return `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="wwd-grid"/><text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end" class="wwd-axis">${v}</text>`;
    })
    .join('');
  const every = Math.ceil(days.length / 7);
  const xl = days
    .map((d, i) => {
      const last = i === days.length - 1;
      if (!(i % every === 0 || last) || (!last && days.length - 1 - i < every / 2)) return '';
      return `<text x="${x(i)}" y="${H - 6}" text-anchor="${last ? 'end' : i === 0 ? 'start' : 'middle'}" class="wwd-axis">${esc(d.label)}</text>`;
    })
    .join('');
  const dots = days.map((d, i) => (d.leads ? `<circle cx="${x(i)}" cy="${y(d.leads)}" r="3" class="wwd-dot"/>` : '')).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="wwd-chart" role="img" aria-label="Daily conversations and captured leads">
    <defs><linearGradient id="wwd-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#00707d" stop-opacity="0.28"/><stop offset="1" stop-color="#00707d" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${area}" fill="url(#wwd-fill)"/><path d="${line('conversations')}" class="wwd-line-conv"/><path d="${line('leads')}" class="wwd-line-leads"/>${dots}${xl}
  </svg>`;
}

/* ------------------------------------------------------------ main */

export function mountDashboard(root: HTMLElement): void {
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  let windowDays = 30;
  let query = '';
  let statusFilter: LeadStatus | 'all' = 'all';
  let limit = 12;
  let data = loadData();

  const drawer = $<HTMLDialogElement>('[data-drawer]');
  const drawerBody = $<HTMLElement>('[data-drawer-body]');

  function render() {
    const now = Date.now();
    const from = now - windowDays * DAY;
    const prevFrom = from - windowDays * DAY;
    const conv = within(data.conversations, (c) => c.startedAt, from, now + 1);
    const convPrev = within(data.conversations, (c) => c.startedAt, prevFrom, from);
    const leads = within(data.leads, (l) => l.createdAt, from, now + 1);
    const leadsPrev = within(data.leads, (l) => l.createdAt, prevFrom, from);

    // Daily series
    const days: { label: string; start: number; conversations: number; leads: number }[] = [];
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    for (let i = windowDays - 1; i >= 0; i--) {
      const s = start.getTime() - i * DAY;
      days.push({ label: new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), start: s, conversations: 0, leads: 0 });
    }
    const bucket = (iso: string) => days.find((d) => new Date(iso).getTime() >= d.start && new Date(iso).getTime() < d.start + DAY);
    conv.forEach((c) => bucket(c.startedAt) && bucket(c.startedAt)!.conversations++);
    leads.forEach((l) => bucket(l.createdAt) && bucket(l.createdAt)!.leads++);

    const kpi = (cur: number, prev: number) => ({ cur, prev, delta: prev ? (cur - prev) / prev : cur ? 1 : 0 });
    const k = {
      conversations: kpi(conv.length, convPrev.length),
      leads: kpi(leads.length, leadsPrev.length),
      qualified: kpi(leads.filter(isQualified).length, leadsPrev.filter(isQualified).length),
      quotes: kpi(leads.filter((l) => l.kind === 'quote').length, leadsPrev.filter((l) => l.kind === 'quote').length),
      conversion: kpi(conv.length ? leads.length / conv.length : 0, convPrev.length ? leadsPrev.length / convPrev.length : 0),
      ultatel: kpi(conv.filter((c) => c.ultatelInquiry).length, convPrev.filter((c) => c.ultatelInquiry).length),
    };
    const series = {
      conversations: days.map((d) => d.conversations),
      leads: days.map((d) => d.leads),
    };

    const tile = (label: string, value: string, d: { delta: number }, spark: number[], color: string, hint: string, pctPoints = false) => {
      const up = d.delta >= 0;
      const deltaText = pctPoints ? `${up ? '+' : ''}${(d.delta * 100).toFixed(0)}%` : `${up ? '+' : ''}${(d.delta * 100).toFixed(0)}%`;
      return `<article class="wwd-kpi">
        <p class="wwd-kpi__label">${esc(label)}</p>
        <p class="wwd-kpi__value">${esc(value)}</p>
        <p class="wwd-kpi__delta ${up ? 'is-up' : 'is-down'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> ${deltaText} <span class="wwd-muted">vs previous ${windowDays} days</span></p>
        ${sparkline(spark, color)}
        <p class="wwd-vh">${esc(hint)}</p>
      </article>`;
    };
    const ultatelDaily = days.map((d) => conv.filter((c) => c.ultatelInquiry && new Date(c.startedAt).getTime() >= d.start && new Date(c.startedAt).getTime() < d.start + DAY).length);
    $('[data-kpis]').innerHTML = [
      tile('Total conversations', String(k.conversations.cur), k.conversations, series.conversations, '#00707d', 'Chats started with the assistant'),
      tile('Captured leads', String(k.leads.cur), k.leads, series.leads, '#b04a0c', 'Visitors who left contact details'),
      tile('Qualified leads', String(k.qualified.cur), k.qualified, series.leads, '#2f7a52', 'Score 70+ or progressed in the pipeline'),
      tile('Quote requests', String(k.quotes.cur), k.quotes, series.leads, '#b04a0c', 'Leads from the quote flow'),
      tile('Chat → lead conversion', pct(k.conversion.cur), k.conversion, days.map((d) => (d.conversations ? d.leads / d.conversations : 0)), '#00707d', 'Captured leads divided by conversations', true),
      tile('ULTATEL inquiries', String(k.ultatel.cur), k.ultatel, ultatelDaily, '#5a636d', 'Conversations that asked about ULTATEL'),
    ].join('');

    // Trend chart + accessible table
    $('[data-trend]').innerHTML = trendChart(days);
    $('[data-trend-table]').innerHTML = `<table><caption>Daily conversations and leads</caption><thead><tr><th>Date</th><th>Conversations</th><th>Leads</th></tr></thead><tbody>${days
      .map((d) => `<tr><td>${esc(d.label)}</td><td>${d.conversations}</td><td>${d.leads}</td></tr>`)
      .join('')}</tbody></table>`;

    // Funnel
    const engaged = conv.filter((c) => c.messageCount >= 4).length;
    const won = leads.filter((l) => l.status === 'won').length;
    const steps: [string, number][] = [
      ['Conversations', conv.length],
      ['Engaged (4+ messages)', engaged],
      ['Leads captured', leads.length],
      ['Qualified', k.qualified.cur],
      ['Won (demo)', won],
    ];
    $('[data-funnel]').innerHTML = steps
      .map(([label, n], i) => {
        const w = conv.length ? Math.max(2, (n / conv.length) * 100) : 0;
        const rate = i && steps[i - 1][1] ? `${pct(n / steps[i - 1][1])} of previous` : '';
        return `<li><div class="wwd-funnel__row"><span>${esc(label)}</span><strong>${n}</strong></div><div class="wwd-funnel__bar"><span style="width:${w.toFixed(1)}%"></span></div>${rate ? `<p class="wwd-muted">${rate}</p>` : ''}</li>`;
      })
      .join('');

    // Services
    const counts = new Map<string, number>();
    conv.forEach((c) => c.services.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1)));
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const top = ranked[0]?.[1] ?? 1;
    $('[data-services]').innerHTML = ranked.length
      ? ranked.map(([name, n]) => `<li><div class="wwd-bar__label"><span>${esc(name)}</span><strong>${n}</strong></div><div class="wwd-bar"><span style="width:${((n / top) * 100).toFixed(1)}%"></span></div></li>`).join('')
      : '<li class="wwd-muted">No conversations in this period.</li>';

    // Pipeline by status
    const pipeline = LEAD_STATUSES.map((s) => {
      const ls = leads.filter((l) => l.status === s.value);
      return { ...s, count: ls.length, amount: ls.reduce((sum, l) => sum + (l.estimatedValue ?? 0), 0) };
    });
    const openValue = pipeline.filter((p) => !['won', 'lost'].includes(p.value)).reduce((s, p) => s + p.amount, 0);
    $('[data-pipeline]').innerHTML = `<p class="wwd-pipeline__total"><span class="wwd-muted">Open pipeline (indicative)</span><strong>${money(openValue)}</strong></p><ul>${pipeline
      .map((p) => `<li><span class="wwd-status wwd-status--${p.value}">${esc(p.label)}</span><span>${p.count}</span><span class="wwd-muted">${money(p.amount)}</span></li>`)
      .join('')}</ul>`;

    renderLeads();
    renderConversations(conv);
  }

  function renderLeads() {
    const q = query.trim().toLowerCase();
    const list = data.leads.filter(
      (l) =>
        (statusFilter === 'all' || l.status === statusFilter) &&
        (!q || [l.fullName, l.businessName, l.email, l.service, l.location, l.reference].some((v) => v?.toLowerCase().includes(q))),
    );
    const rows = list.slice(0, limit);
    $('[data-lead-count]').textContent = `${list.length} lead${list.length === 1 ? '' : 's'}`;
    $('[data-leads]').innerHTML = rows.length
      ? rows
          .map(
            (l) => `<tr data-lead="${esc(l.id)}">
        <th scope="row"><button type="button" class="wwd-link" data-open-lead="${esc(l.id)}">${esc(l.fullName)}</button>
          <span class="wwd-sub">${esc(l.businessName ?? 'Residential')}</span>
          ${l.origin === 'local' ? '<span class="wwd-tag wwd-tag--local">This browser</span>' : ''}${l.ultatelInterest ? '<span class="wwd-tag">ULTATEL</span>' : ''}</th>
        <td>${esc(l.service ?? 'General enquiry')}<span class="wwd-sub">${esc({ quote: 'Quote request', callback: 'Callback', consultation: 'Consultation', message: 'Message' }[l.kind])}</span></td>
        <td><span class="wwd-score" style="--s:${l.score}"><span class="wwd-vh">Score </span>${l.score}</span></td>
        <td>${statusSelect(l)}</td>
        <td class="wwd-nowrap">${fmtDate(l.createdAt)}</td>
      </tr>`,
          )
          .join('')
      : `<tr><td colspan="5" class="wwd-empty">No leads match.</td></tr>`;
    $<HTMLButtonElement>('[data-more]').hidden = list.length <= limit;
  }

  function statusSelect(l: Lead) {
    return `<label class="wwd-vh" for="st-${esc(l.id)}">Status for ${esc(l.fullName)}</label><select id="st-${esc(l.id)}" class="wwd-select wwd-select--${l.status}" data-status="${esc(l.id)}">${LEAD_STATUSES.map(
      (s) => `<option value="${s.value}"${s.value === l.status ? ' selected' : ''}>${s.label}</option>`,
    ).join('')}</select>`;
  }

  function renderConversations(conv: ConversationSummary[]) {
    const recent = conv.slice(0, 8);
    $('[data-conversations]').innerHTML = recent.length
      ? recent
          .map((c) => {
            const tags = [
              c.leadId ? '<span class="wwd-tag wwd-tag--ok">Lead</span>' : '',
              c.handoffRequested ? '<span class="wwd-tag">Handoff</span>' : '',
              c.ultatelInquiry ? '<span class="wwd-tag">ULTATEL</span>' : '',
              c.origin === 'local' ? '<span class="wwd-tag wwd-tag--local">This browser</span>' : '',
            ].join('');
            return `<li>
              <div class="wwd-conv__top"><span class="wwd-conv__msg">“${esc(c.firstMessage ?? '…')}”</span><time class="wwd-muted wwd-nowrap" datetime="${c.startedAt}">${fmtDateTime(c.startedAt)}</time></div>
              <div class="wwd-conv__meta"><span class="wwd-muted">${c.messageCount} messages · ${esc(c.services[0] ?? 'General')}</span>${tags}
              ${c.transcript?.length ? `<button type="button" class="wwd-link" data-open-conv="${esc(c.id)}">View transcript</button>` : ''}
              ${c.leadId ? `<button type="button" class="wwd-link" data-open-lead="${esc(c.leadId)}">View lead</button>` : ''}</div>
            </li>`;
          })
          .join('')
      : '<li class="wwd-muted">No conversations in this period. Start one with the chat on the website.</li>';
  }

  /* ---------------------------------------------------------- drawer */

  function openLead(id: string) {
    const l = data.leads.find((x) => x.id === id);
    if (!l) return;
    const conv = data.conversations.find((c) => c.id === l.conversationId);
    const row = (k: string, v?: string) => (v ? `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>` : '');
    const zoho = mapLeadToZoho(l);
    drawerBody.innerHTML = `
      <header class="wwd-drawer__head">
        <div><p class="wwd-eyebrow">${esc(l.reference)} · ${l.origin === 'local' ? 'Captured in this browser' : 'Fictional demo lead'}</p>
        <h2 id="wwd-drawer-title">${esc(l.fullName)}</h2><p class="wwd-muted">${esc(l.businessName ?? 'Residential')}</p></div>
        <button type="button" class="wwd-icon" data-close-drawer aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      </header>
      <div class="wwd-drawer__grid">
        <section><h3>Contact</h3><dl class="wwd-dl">
          ${row('Email', l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : undefined)}
          ${row('Phone', l.phone ? esc(l.phone) : undefined)}
          ${row('Preferred contact', l.contactMethod ? esc({ email: 'Email', phone: 'Phone', either: 'Email or phone' }[l.contactMethod]) : undefined)}
          ${row('Callback window', l.callbackWindow ? esc(l.callbackWindow) : undefined)}
          ${row('Location', l.location ? esc(l.location) : undefined)}
        </dl></section>
        <section><h3>Request</h3><dl class="wwd-dl">
          ${row('Type', esc({ quote: 'Quote request', callback: 'Callback', consultation: 'Consultation', message: 'Message' }[l.kind]))}
          ${row('Service', l.service ? esc(l.service) : undefined)}
          ${row('Details', l.requirements ? esc(l.requirements) : undefined)}
          ${row('Appointment', l.appointment ? esc(`${l.appointment.type}: ${l.appointment.date}, ${l.appointment.time}`) : undefined)}
          ${row('Lead score', `${l.score} / 100${isQualified(l) ? ' · qualified' : ''}`)}
          ${row('Indicative value', l.estimatedValue ? money(l.estimatedValue) : undefined)}
          ${row('Received', esc(fmtDateTime(l.createdAt)))}
        </dl></section>
      </div>
      <section class="wwd-drawer__status"><h3>Status</h3>${statusSelect(l)}</section>
      ${
        conv?.transcript?.length
          ? `<section><h3>Conversation</h3><ol class="wwd-transcript">${conv.transcript
              .map((m) => `<li class="from-${m.from}"><span class="wwd-muted">${m.from === 'user' ? 'Visitor' : m.from === 'agent' ? 'Rep (demo)' : 'Assistant'}</span>${esc(m.text)}</li>`)
              .join('')}</ol></section>`
          : conv
            ? `<section><h3>Conversation</h3><p class="wwd-muted">Opened with “${esc(conv.firstMessage)}” · ${conv.messageCount} messages (fictional summary)</p></section>`
            : ''
      }
      <section><h3>Zoho CRM mapping <span class="wwd-tag">Not connected</span></h3>
        <p class="wwd-muted">How this lead would be created in Zoho CRM’s Leads module once the integration is built.</p>
        <table class="wwd-map"><tbody>${Object.entries(zoho).map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
        <button type="button" class="wwd-btn" disabled aria-describedby="wwd-zoho-note">Sync to Zoho CRM</button>
        <p id="wwd-zoho-note" class="wwd-muted">Disabled in the prototype: no CRM is connected and nothing leaves this browser.</p>
      </section>`;
    drawer.showModal();
  }

  function openConversation(id: string) {
    const c = data.conversations.find((x) => x.id === id);
    if (!c?.transcript) return;
    drawerBody.innerHTML = `<header class="wwd-drawer__head"><div><p class="wwd-eyebrow">Conversation · ${esc(fmtDateTime(c.startedAt))}</p><h2 id="wwd-drawer-title">Chat transcript</h2>
      <p class="wwd-muted">${c.messageCount} messages · started on ${esc(c.page ?? '/')}</p></div>
      <button type="button" class="wwd-icon" data-close-drawer aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></header>
      <ol class="wwd-transcript">${c.transcript.map((m) => `<li class="from-${m.from}"><span class="wwd-muted">${m.from === 'user' ? 'Visitor' : m.from === 'agent' ? 'Rep (demo)' : 'Assistant'} · ${esc(new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</span>${esc(m.text)}</li>`).join('')}</ol>`;
    drawer.showModal();
  }

  /* ---------------------------------------------------------- export */

  function exportCsv() {
    const cols: (keyof Lead)[] = ['reference', 'createdAt', 'kind', 'status', 'fullName', 'businessName', 'email', 'phone', 'service', 'location', 'requirements', 'contactMethod', 'score', 'origin'];
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...data.leads.map((l) => cols.map((c) => cell(l[c])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `weewire-demo-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------------------------------------------------------- events */

  root.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLSelectElement && el.dataset.status) {
      setLeadStatus(el.dataset.status, el.value as LeadStatus);
      // setLeadStatus triggers a data refresh via onDemoDataChange
    }
    if (el instanceof HTMLSelectElement && el.dataset.filterStatus !== undefined) {
      statusFilter = el.value as LeadStatus | 'all';
      limit = 12;
      renderLeads();
    }
  });
  root.addEventListener('input', (e) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLInputElement && el.dataset.search !== undefined) {
      query = el.value;
      limit = 12;
      renderLeads();
    }
  });
  root.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-open-lead],[data-open-conv],[data-range],[data-more],[data-export],[data-clear],[data-close-drawer]');
    if (!el) return;
    if (el.dataset.openLead) openLead(el.dataset.openLead);
    else if (el.dataset.openConv) openConversation(el.dataset.openConv);
    else if (el.dataset.range) {
      windowDays = Number(el.dataset.range);
      root.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      render();
    } else if (el.hasAttribute('data-more')) {
      limit += 12;
      renderLeads();
    } else if (el.hasAttribute('data-export')) exportCsv();
    else if (el.hasAttribute('data-clear')) {
      if (confirm('Remove the demo requests, conversations and status changes saved in this browser? The fictional sample data stays.')) clearAllDemoData();
    } else if (el.hasAttribute('data-close-drawer')) drawer.close();
  });
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) drawer.close(); // click on backdrop
  });

  onDemoDataChange(() => {
    data = loadData();
    const openId = drawer.open ? drawerBody.querySelector<HTMLSelectElement>('[data-status]')?.dataset.status : undefined;
    render();
    if (openId) {
      const sel = drawerBody.querySelector<HTMLSelectElement>('[data-status]');
      const lead = data.leads.find((l) => l.id === openId);
      if (sel && lead) sel.className = `wwd-select wwd-select--${lead.status}`;
    }
  });

  $('[data-integrations]').innerHTML = PLANNED_INTEGRATIONS.map(
    (i) => `<li><div><strong>${esc(i.name)}</strong><p class="wwd-muted">${esc(i.detail)}</p></div><span class="wwd-tag">Planned</span></li>`,
  ).join('');

  render();
}
