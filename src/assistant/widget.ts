/**
 * Chat widget controller: renders the conversation, animates it, and keeps
 * it in sessionStorage so it follows the visitor between pages.
 * Markup and styles live in src/components/AssistantWidget.astro.
 */

import { AssistantEngine, initialState, type EngineState } from './engine';
import { DemoCrm } from './integrations';
import { clearSession, loadSession, loadSettings, saveConversation, saveLead, saveSession, saveSettings } from './storage';
import type { AssistantKnowledge, Block, BotReply, QuickReply } from './types';

interface StoredMessage {
  id: string;
  from: 'bot' | 'user' | 'agent';
  blocks: Block[];
  at: string;
  quickReplies?: QuickReply[];
}

interface Session {
  conversationId: string;
  startedAt: string;
  messages: StoredMessage[];
  state: EngineState;
  open: boolean;
  unread: number;
  leadId?: string;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Minimal, safe formatter: **bold**, [label](url) and "- " lists. */
function formatText(text: string): string {
  const inline = (line: string) =>
    escapeHtml(line)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
        const safe = /^(https?:|mailto:|\/)/.test(href) ? href : '#';
        const external = /^https?:/.test(safe) && !safe.includes(location.host);
        return `<a href="${safe}"${external ? ' target="_blank" rel="noopener"' : ''}>${label}${external ? '<span class="wwa-vh"> (opens in a new tab)</span>' : ''}</a>`;
      });
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) list.push(line.slice(2));
    else {
      flush();
      if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join('');
}

const ICONS = {
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5M10 6.2v.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  clock: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 5.5V10l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  person: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="7" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.8 17c.9-3.2 3.3-4.8 6.2-4.8s5.3 1.6 6.2 4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

export function mountAssistant(root: HTMLElement): void {
  const knowledge = JSON.parse(root.querySelector<HTMLScriptElement>('[data-assistant-knowledge]')!.textContent!) as AssistantKnowledge;
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  const launcher = $<HTMLButtonElement>('[data-launcher]');
  const badge = $<HTMLElement>('[data-unread]');
  const panel = $<HTMLElement>('[data-panel]');
  const log = $<HTMLElement>('[data-log]');
  const form = $<HTMLFormElement>('[data-composer]');
  const input = $<HTMLTextAreaElement>('[data-input]');
  const sendBtn = $<HTMLButtonElement>('[data-send]');
  const minimizeBtn = $<HTMLButtonElement>('[data-minimize]');
  const menuBtn = $<HTMLButtonElement>('[data-menu-button]');
  const menu = $<HTMLElement>('[data-menu]');
  const agentToggle = $<HTMLButtonElement>('[data-agent-toggle]');
  const teaser = $<HTMLElement>('[data-teaser]');
  const announcer = $<HTMLElement>('[data-announcer]');

  const crm = new DemoCrm();
  let settings = loadSettings();
  agentToggle.setAttribute('aria-checked', String(settings.agentOnline));

  let session: Session = loadSession<Session>() ?? newSession();
  let busy = false;

  function newSession(): Session {
    return { conversationId: `conv-${Date.now().toString(36)}-${uid()}`, startedAt: new Date().toISOString(), messages: [], state: initialState(), open: false, unread: 0 };
  }

  let engine = createEngine();

  function createEngine() {
    return new AssistantEngine(knowledge, session.state, {
      onLead: (lead) => {
        saveLead(lead);
        session.leadId = lead.id;
        void crm.upsertLead(lead); // demo adapter: no network
      },
      isAgentOnline: () => settings.agentOnline,
      conversationId: () => session.conversationId,
    });
  }

  function persist() {
    session.state = engine.state;
    saveSession(session);
    const userMessages = session.messages.filter((m) => m.from === 'user');
    if (!userMessages.length) return;
    const plain = (s: string) =>
      s
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\n- /g, ' • ')
        .replace(/\n/g, ' ');
    const textOf = (m: StoredMessage) =>
      m.blocks.map((b) => (b.type === 'text' ? plain(b.text) : `[${b.title}]`)).join(' ');
    saveConversation({
      id: session.conversationId,
      startedAt: session.startedAt,
      updatedAt: new Date().toISOString(),
      messageCount: session.messages.length,
      intents: engine.state.intents,
      services: engine.state.services.map((id) => knowledge.services.find((s) => s.id === id)?.title ?? id),
      leadId: session.leadId,
      handoffRequested: engine.state.handoffRequested,
      ultatelInquiry: engine.state.ultatelInquiry,
      firstMessage: textOf(userMessages[0]).slice(0, 140),
      page: location.pathname,
      origin: 'local',
      transcript: session.messages.slice(-60).map((m) => ({ from: m.from, text: textOf(m).slice(0, 400), at: m.at })),
    });
  }

  /* ---------------------------------------------------------- rendering */

  function renderBlock(block: Block): string {
    if (block.type === 'text') return `<div class="wwa-text">${formatText(block.text)}</div>`;
    if (block.type === 'card') {
      const icon = block.variant === 'success' ? ICONS.check : block.variant === 'summary' ? '' : ICONS.info;
      const rows = block.rows?.length
        ? `<dl class="wwa-card__rows">${block.rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>`
        : '';
      return `<div class="wwa-card wwa-card--${block.variant}">
        <div class="wwa-card__head">${icon ? `<span class="wwa-card__icon">${icon}</span>` : ''}<span class="wwa-card__title">${escapeHtml(block.title)}</span>${
          block.badge ? `<span class="wwa-pill">${escapeHtml(block.badge)}</span>` : ''
        }</div>${rows}${block.note ? `<div class="wwa-card__note">${formatText(block.note)}</div>` : ''}</div>`;
    }
    const icon = block.state === 'connecting' ? '<span class="wwa-pulse" aria-hidden="true"><i></i><i></i><i></i></span>' : block.state === 'connected' ? ICONS.person : ICONS.clock;
    return `<div class="wwa-status wwa-status--${block.state}" ${block.state === 'connecting' ? 'aria-busy="true"' : ''}>
      <span class="wwa-status__icon">${icon}</span>
      <span><span class="wwa-status__title">${escapeHtml(block.title)}</span><span class="wwa-status__detail">${escapeHtml(block.detail)}</span></span></div>`;
  }

  function messageEl(m: StoredMessage, animate: boolean): HTMLElement {
    const el = document.createElement('div');
    el.className = `wwa-msg wwa-msg--${m.from}${animate && !reducedMotion() ? ' wwa-enter' : ''}`;
    el.dataset.id = m.id;
    const who = m.from === 'user' ? 'You' : m.from === 'agent' ? 'Alex · demo representative' : `${knowledge.brandName} Assistant`;
    const avatar =
      m.from === 'user' ? '' : `<span class="wwa-avatar ${m.from === 'agent' ? 'wwa-avatar--agent' : ''}" aria-hidden="true">${m.from === 'agent' ? 'A' : ''}</span>`;
    const body = m.blocks.map(renderBlock).join('');
    el.innerHTML = `${avatar}<div class="wwa-msg__col">
      <span class="wwa-vh">${escapeHtml(who)} said:</span>
      <div class="wwa-bubble">${body}</div>
      <span class="wwa-meta">${m.from === 'agent' ? 'Alex (demo) · ' : ''}<time datetime="${m.at}">${timeLabel(m.at)}</time></span>
    </div>`;
    return el;
  }

  function renderQuickReplies(replies: QuickReply[] | undefined) {
    log.querySelector('.wwa-quick')?.remove();
    if (!replies?.length) return;
    const wrap = document.createElement('div');
    wrap.className = `wwa-quick${reducedMotion() ? '' : ' wwa-enter'}`;
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Suggested replies');
    for (const r of replies) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'wwa-chip';
      b.textContent = r.label;
      b.addEventListener('click', () => send(r.value, r.label));
      wrap.append(b);
    }
    log.append(wrap);
  }

  function scrollToEnd(smooth = true) {
    log.scrollTo({ top: log.scrollHeight, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }

  function renderAll() {
    log.innerHTML = '';
    session.messages.forEach((m) => log.append(messageEl(m, false)));
    const last = session.messages.at(-1);
    if (last && last.from !== 'user') renderQuickReplies(last.quickReplies);
    scrollToEnd(false);
  }

  function updateBadge() {
    badge.hidden = session.unread === 0;
    badge.textContent = String(session.unread);
    launcher.setAttribute('aria-label', session.unread ? `Open chat, ${session.unread} unread message${session.unread > 1 ? 's' : ''}` : `Open chat with the ${knowledge.brandName} assistant`);
  }

  function showTyping(from: 'bot' | 'agent') {
    const el = document.createElement('div');
    el.className = `wwa-msg wwa-msg--${from} wwa-typing`;
    el.innerHTML = `<span class="wwa-avatar ${from === 'agent' ? 'wwa-avatar--agent' : ''}" aria-hidden="true">${from === 'agent' ? 'A' : ''}</span>
      <div class="wwa-msg__col"><div class="wwa-bubble"><span class="wwa-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="wwa-vh">${
        from === 'agent' ? 'Alex is typing' : 'Assistant is typing'
      }</span></div></div>`;
    log.append(el);
    scrollToEnd();
    return el;
  }

  function typingDelay(reply: BotReply): number {
    if (reducedMotion()) return 250;
    const chars = reply.blocks.reduce((n, b) => n + (b.type === 'text' ? b.text.length : 120), 0);
    return Math.min(2000, 450 + chars * 9);
  }

  async function deliver(replies: BotReply[]) {
    for (const reply of replies) {
      if (reply.pauseBefore) await sleep(reducedMotion() ? 600 : reply.pauseBefore);
      const typing = showTyping(reply.speaker === 'agent' ? 'agent' : 'bot');
      await sleep(typingDelay(reply));
      typing.remove();
      const msg: StoredMessage = { id: uid(), from: reply.speaker === 'agent' ? 'agent' : 'bot', blocks: reply.blocks, at: new Date().toISOString(), quickReplies: reply.quickReplies };
      session.messages.push(msg);
      log.append(messageEl(msg, true));
      renderQuickReplies(reply.quickReplies);
      applyInputHint(reply);
      announcer.textContent = '';
      if (!session.open) {
        session.unread += 1;
        updateBadge();
      }
      persist();
      scrollToEnd();
    }
  }

  function applyInputHint(reply: BotReply) {
    const hint = reply.inputHint;
    input.placeholder = hint?.placeholder ?? 'Ask about services, pricing or quotes…';
    input.inputMode = hint?.type === 'email' ? 'email' : hint?.type === 'tel' ? 'tel' : 'text';
    input.setAttribute('autocomplete', hint?.type === 'email' ? 'email' : hint?.type === 'tel' ? 'tel' : 'off');
  }

  function setBusy(value: boolean) {
    busy = value;
    root.toggleAttribute('data-busy', value);
  }

  async function send(value: string, label = value) {
    const text = value.trim();
    if (!text || busy) return;
    setBusy(true);
    sendBtn.disabled = true;
    log.querySelector('.wwa-quick')?.remove();
    const msg: StoredMessage = { id: uid(), from: 'user', blocks: [{ type: 'text', text: label }], at: new Date().toISOString() };
    session.messages.push(msg);
    log.append(messageEl(msg, true));
    scrollToEnd();
    persist();
    try {
      await deliver(engine.respond(text));
    } finally {
      setBusy(false);
      sendBtn.disabled = input.value.trim() === '';
      if (session.open && !matchMedia('(pointer: coarse)').matches) input.focus();
    }
  }

  /* ---------------------------------------------------------- open/close */

  async function open(focus = true) {
    session.open = true;
    session.unread = 0;
    updateBadge();
    hideTeaser(true);
    panel.hidden = false;
    root.classList.add('is-open');
    launcher.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.toggle('wwa-lock', matchMedia('(max-width: 639px)').matches);
    requestAnimationFrame(() => panel.classList.add('is-visible'));
    if (!session.messages.length) {
      renderAll();
      setBusy(true);
      await deliver([engine.welcome()]);
      setBusy(false);
    }
    scrollToEnd(false);
    if (focus) input.focus();
    persist();
  }

  function close(returnFocus = true) {
    session.open = false;
    panel.classList.remove('is-visible');
    root.classList.remove('is-open');
    launcher.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('wwa-lock');
    closeMenu();
    const finish = () => {
      if (!session.open) panel.hidden = true;
    };
    if (reducedMotion()) finish();
    else setTimeout(finish, 220);
    if (returnFocus) launcher.focus();
    persist();
  }

  async function restart() {
    closeMenu();
    clearSession();
    session = newSession();
    session.open = true;
    engine = createEngine();
    input.value = '';
    applyInputHint({ blocks: [] });
    renderAll();
    setBusy(true);
    await deliver([engine.welcome()]);
    setBusy(false);
    input.focus();
  }

  /* ---------------------------------------------------------- menu */

  function openMenu() {
    menu.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')?.focus();
  }

  function closeMenu() {
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }

  menuBtn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
      menuBtn.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node) && e.target !== menuBtn && !menuBtn.contains(e.target as Node)) closeMenu();
  });
  root.querySelector('[data-restart]')!.addEventListener('click', () => void restart());
  agentToggle.addEventListener('click', () => {
    const on = agentToggle.getAttribute('aria-checked') !== 'true';
    agentToggle.setAttribute('aria-checked', String(on));
    settings = { ...settings, agentOnline: on };
    saveSettings({ agentOnline: on });
  });

  /* ---------------------------------------------------------- teaser */

  function hideTeaser(dismiss: boolean) {
    teaser.classList.remove('is-visible');
    setTimeout(() => (teaser.hidden = true), reducedMotion() ? 0 : 200);
    if (dismiss) {
      settings = { ...settings, teaserDismissed: true };
      saveSettings({ teaserDismissed: true });
    }
  }

  function maybeShowTeaser() {
    if (settings.teaserDismissed || session.open || session.messages.length) return;
    setTimeout(() => {
      if (session.open || settings.teaserDismissed) return;
      teaser.hidden = false;
      requestAnimationFrame(() => teaser.classList.add('is-visible'));
      session.unread = Math.max(session.unread, 1);
      updateBadge();
    }, 7000);
  }

  teaser.querySelector('[data-teaser-open]')!.addEventListener('click', () => void open());
  teaser.querySelector('[data-teaser-close]')!.addEventListener('click', () => {
    hideTeaser(true);
    session.unread = 0;
    updateBadge();
  });

  /* ---------------------------------------------------------- events */

  launcher.addEventListener('click', () => (session.open ? close() : void open()));
  minimizeBtn.addEventListener('click', () => close());
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.hidden) {
      e.preventDefault();
      close();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = input.value;
    if (!value.trim() || busy) return;
    input.value = '';
    autosize();
    void send(value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
    sendBtn.disabled = busy || input.value.trim() === '';
  };
  input.addEventListener('input', autosize);

  // Links that ask to open the chat, e.g. <a href="#chat" data-open-assistant>.
  document.addEventListener('click', (e) => {
    const trigger = (e.target as HTMLElement).closest('[data-open-assistant]');
    if (trigger) {
      e.preventDefault();
      void open();
    }
  });

  /* ---------------------------------------------------------- init */

  renderAll();
  updateBadge();
  applyInputHint({ blocks: [] });
  root.hidden = false;
  const params = new URLSearchParams(location.search);
  if (params.get('chat') === 'open' || location.hash === '#chat') void open(false);
  else if (session.open) {
    panel.hidden = false;
    root.classList.add('is-open');
    launcher.setAttribute('aria-expanded', 'true');
    panel.classList.add('is-visible');
    document.documentElement.classList.toggle('wwa-lock', matchMedia('(max-width: 639px)').matches);
    scrollToEnd(false);
  } else maybeShowTeaser();
}
