export const TALKS_HOLD = 4.5;
export const WWW_HOLD = 1.2;
export const REST_HOLD = 1.5;
export const MORPH = .7;
export const FLIP = .7;

export const FLIP_SPRING = [.95, .72] as const;
export const W_SPRING = [.8, .62] as const;
export const SQUEEZE_SPRING = [.9, .8] as const;
export const FLIP_STAGGER = .08;
export const W_STAGGER = .07;

export const ROSETTE_CELL_MS = [630, 1470];
export const ROSETTE_FLIP_MS = 700;

export const HEADER_SPRING = [.63, .62] as const;
export const HEADER_STAGGER = .09;

export type Beat = 'fold' | 'close' | 'pick' | 'talks';
const FOLD = TALKS_HOLD, CLOSE = FOLD + MORPH + WWW_HOLD, PICK = CLOSE + FLIP + REST_HOLD, TALKS = PICK + FLIP + WWW_HOLD;
export const BEATS: [Beat, number][] = [['fold', FOLD], ['close', CLOSE], ['pick', PICK], ['talks', TALKS]];
export const PERIOD = TALKS + MORPH;
