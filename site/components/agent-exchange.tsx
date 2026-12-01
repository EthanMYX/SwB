'use client';

import { Settings2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MarkTile, markTone } from './mark-tile';
import { agentNames, exchangeCopy, exchangeScenes, type ExchangeScene } from '@/lib/exchange-copy';
import type { Locale } from '@/lib/i18n';
import { getStartedHref } from '@/lib/setup';

export const EXCHANGE_BEAT = 2800;
export const EXCHANGE_TYPING = 700;
const FIRST_BEAT = 600;

function transcriptOverflow(viewport: HTMLDivElement, transcript: HTMLDivElement) {
  const padding = parseFloat(getComputedStyle(viewport).paddingBottom);
  return Math.max(0, transcript.offsetHeight + padding - viewport.clientHeight);
}

function lastMessage(transcript: HTMLDivElement) {
  return [...transcript.querySelectorAll<HTMLElement>('.swb-win-message')].at(-1) ?? null;
}

function ExchangeWindow({ scene: { app, apps, title, messages }, lang, shown, typing }: { scene: ExchangeScene; lang: Locale; shown: number; typing: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const lastMessageTop = useRef(0);

  useLayoutEffect(() => {
    const body = viewport.current;
    const transcript = history.current;
    if (!body || !transcript) return;
    const observer = new ResizeObserver(() => {
      body.scrollTop = transcriptOverflow(body, transcript);
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const body = viewport.current;
    const transcript = history.current;
    if (!body || !transcript) return;
    const items = transcript.querySelectorAll<HTMLElement>('.swb-win-message');
    if (shown > messages.length * 2 && !typing) {
      const previous = items[items.length - 2];
      if (previous) body.scrollTop += previous.offsetTop - lastMessageTop.current;
    }
    lastMessageTop.current = lastMessage(transcript)?.offsetTop ?? 0;
    if (shown === messages.length && !typing) return;
    const bottom = transcriptOverflow(body, transcript);
    if (bottom > body.scrollTop) body.scrollTo({ top: bottom, behavior: 'smooth' });
  }, [shown, typing, messages.length]);

  const name = (speaker: typeof messages[number][0]) => speaker === 'you' ? exchangeCopy[lang].you : agentNames[speaker];
  const renderMessage = ([speaker, text]: typeof messages[number], key: number, enter = false) => (
    <div key={key} className="swb-win-message flex shrink-0 items-start gap-2" data-new={enter ? '' : undefined}>
      {speaker === 'you'
        ? <span className="swb-mark-tile swb-win-avatar swb-win-you"><UserRound className="swb-mark-glyph" /></span>
        : <MarkTile kind={speaker} className="swb-win-avatar" />}
      <div className="min-w-0">
        <p className="text-sm font-semibold">
          {name(speaker)}
          {speaker !== 'you' && speaker !== app && <img src="/avatars/swb.png" className="swb-win-bot mark-halo" data-tone={markTone('avatars/swb.png')} alt="SwB" title="SwB" />}
        </p>
        <p className="text-sm leading-5">{text[lang]}</p>
      </div>
    </div>
  );

  const start = Math.max(0, shown - messages.length * 2);
  const next = messages[shown % messages.length][0];
  const href = getStartedHref(lang, apps);

  return (
    <div className="swb-win overflow-hidden rounded-lg border" data-exchange-window={app}>
      <div className="swb-win-bar flex items-center justify-between gap-2 border-b px-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <span className="swb-win-marks flex shrink-0" data-exchange-apps={apps.join(' ')}>
            {apps.map((kind) => <MarkTile key={kind} kind={kind} className="swb-win-avatar" />)}
          </span>
          <span className="swb-win-title min-w-0 leading-5" data-exchange-title>
            {/^(zh|ja|ko)/.test(lang) ? title[lang].split(/([A-Z][\w.]*(?: [A-Z][\w.]*)*)/).map((part, i) => i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part) : title[lang]}
          </span>
        </h3>
        <Link className="swb-win-setup swb-text-link shrink-0 items-center gap-1.5 self-stretch whitespace-nowrap text-xs"
          data-setup-label={exchangeCopy[lang].setup} href={href} prefetch={false}>
          <Settings2 aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{exchangeCopy[lang].setup}</span>
        </Link>
      </div>
      <div className="relative min-w-0">
        <div className="swb-win-body swb-win-final" aria-hidden="true">
          {messages.map((message, i) => renderMessage(message, i))}
        </div>
        <div className="swb-win-body swb-win-live" ref={viewport} aria-hidden="true">
          <div className="swb-win-history" ref={history}>
            {Array.from({ length: shown - start }, (_, i) => {
              const entry = start + i;
              return renderMessage(messages[entry % messages.length], entry, shown > messages.length && entry === shown - 1);
            })}
            {typing && (
              <div className="swb-win-typing flex shrink-0 items-center gap-2" data-new="">
                {next === 'you'
                  ? <span className="swb-mark-tile swb-win-avatar swb-win-you"><UserRound className="swb-mark-glyph" /></span>
                  : <MarkTile kind={next} className="swb-win-avatar" />}
                <span className="swb-win-dots" aria-hidden="true"><i /><i /><i /></span>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="sr-only">
        {messages.map(([speaker, text], i) => <p key={i}><strong>{name(speaker)}</strong> {text[lang]}</p>)}
      </div>
    </div>
  );
}

export function AgentExchange({ lang }: { lang: Locale }) {
  const grid = useRef<HTMLDivElement>(null);
  const [counts, setCounts] = useState<number[]>(() => exchangeScenes.map(({ messages }) => messages.length));
  const [typing, setTyping] = useState<number | null>(null);
  useEffect(() => {
    const node = grid.current;
    if (!node) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onScreen = false;
    let turn = 0;
    let phase: 'type' | 'send' = 'type';
    let wait = FIRST_BEAT;
    let due = 0;
    const active = () => onScreen && !document.hidden && !motion.matches;
    const step = () => {
      timer = undefined;
      if (phase === 'type') {
        setTyping(turn);
        phase = 'send';
        wait = EXCHANGE_TYPING;
      } else {
        const target = turn;
        setTyping(null);
        setCounts((current) => current.map((count, i) => i === target ? count + 1 : count));
        turn = (turn + 1) % exchangeScenes.length;
        phase = 'type';
        wait = EXCHANGE_BEAT - EXCHANGE_TYPING;
      }
      schedule();
    };
    const schedule = () => {
      if (timer || !active()) return;
      due = performance.now() + wait;
      timer = setTimeout(step, wait);
    };
    const pause = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = undefined;
      wait = Math.max(0, due - performance.now());
    };
    const sync = () => {
      node.toggleAttribute('data-playing', active());
      if (active()) schedule();
      else pause();
    };
    const reset = () => {
      pause();
      turn = 0;
      phase = 'type';
      wait = FIRST_BEAT;
      setTyping(null);
      setCounts(exchangeScenes.map(({ messages }) => messages.length));
      sync();
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    observer.observe(node);
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', reset);
    return () => {
      pause();
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motion.removeEventListener('change', reset);
    };
  }, []);
  return (
    <div className="swb-exchange mt-7" ref={grid}>
      {exchangeScenes.map((scene, index) => <ExchangeWindow key={scene.app} scene={scene} lang={lang} shown={counts[index]} typing={typing === index} />)}
    </div>
  );
}
