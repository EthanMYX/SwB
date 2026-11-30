import { slowFactor } from './www-spring';

export type Beat = 'open' | 'talks' | 'www' | 'close' | 'pick';
export const BEATS: [Beat, number][] = [['open', 0], ['talks', 3.2], ['www', 5.6], ['close', 6.7], ['pick', 8.3]];
export const PERIOD = 9.5;

const listeners = new Set<(beat: Beat) => void>();
const marks = new Map<string, readonly string[]>();
let timers: number[] = [];
let reduced: MediaQueryList | null = null;

export const busyMarks = (except?: string) => new Set([...marks].flatMap(([key, kinds]) => key === except ? [] : kinds));
export const showMarks = (key: string, kinds: readonly string[]) => { marks.set(key, kinds); };

function stop() {
  timers.forEach(clearTimeout);
  timers = [];
}

function run() {
  stop();
  if (!listeners.size || document.hidden || reduced!.matches) return;
  const slow = slowFactor() * 1000;
  const lap = () => {
    timers = BEATS.map(([beat, at]) => window.setTimeout(() => listeners.forEach((fn) => fn(beat)), at * slow));
    timers.push(window.setTimeout(lap, PERIOD * slow));
  };
  timers.push(window.setTimeout(lap, 1200 * slowFactor()));
}

export function onBeat(fn: (beat: Beat) => void) {
  if (!reduced) {
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
    reduced.addEventListener('change', run);
    document.addEventListener('visibilitychange', run);
  }
  listeners.add(fn);
  if (listeners.size === 1) run();
  return () => {
    listeners.delete(fn);
    if (!listeners.size) stop();
  };
}
