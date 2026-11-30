import { BEATS, PERIOD, type Beat } from './hero-timing';
import { slowFactor } from './www-spring';

export type { Beat };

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
  lap();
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
