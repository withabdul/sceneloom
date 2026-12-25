type Callback = (...values: any[]) => void;

interface Timer {
  id: number;
  callback: Callback;
  values: unknown[];
  due: number;
  every: number;
}

const { setTimeout, clearTimeout, setInterval, clearInterval } = globalThis;
const RealDate = Date;
const realNow = performance.now.bind(performance);
const FIRST_FILM_ID = 1_000_000_000;
const ROUNDING = 1e-6;
const LONGEST_SETUP = 100;

let milliseconds = 0;
let filming = false;
let firing = 0;
let nextId = FIRST_FILM_ID;
let randomState = 1;
let frames = new Map<number, (time: number) => void>();
let timers: Timer[] = [];
const setups = new Map<unknown, number>();

export const filmTime = (): number => milliseconds;
export const wallClock = realNow;
export const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
export const pause = (length: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, length));

export const setupTimersDone = async (): Promise<void> => {
  const longest = Math.max(0, ...setups.values());
  setups.clear();
  if (longest) await pause(longest + 5);
};

const startSetup = (callback: Callback, delay = 0, values: unknown[], repeats: boolean): unknown => {
  const id = (repeats ? setInterval : setTimeout)(callback, delay, ...values);
  if (delay <= LONGEST_SETUP) setups.set(id, delay);
  return id;
};

export const seedRandom = (moment: number): void => {
  randomState = (Math.imul(Math.max(0, Math.floor(moment)), -1640531527) + 0x9e3779b9) | 0;
};

const random = (): number => {
  randomState = (randomState + 0x6d2b79f5) | 0;
  let value = Math.imul(randomState ^ (randomState >>> 15), 1 | randomState);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
};

const addTimer = (callback: Callback, delay: unknown, values: unknown[], repeats: boolean): number => {
  const wait = Math.max(firing ? 1 : 0, Number(delay) || 0);
  timers.push({ id: nextId, callback, values, due: milliseconds + wait, every: repeats ? Math.max(1, wait) : 0 });
  return nextId++;
};

const dropTimer = (id: number): boolean => {
  const kept = timers.filter((timer) => timer.id !== id);
  const found = kept.length !== timers.length;
  timers = kept;
  return found;
};

const fireTimers = (until: number): void => {
  for (;;) {
    let next: Timer | null = null;
    for (const timer of timers) if (timer.due <= until + ROUNDING && (!next || timer.due < next.due)) next = timer;
    if (!next) return;
    milliseconds = next.due;
    if (next.every) next.due += next.every;
    else dropTimer(next.id);
    firing++;
    try {
      next.callback(...next.values);
    } finally {
      firing--;
    }
  }
};

export const runFrames = (moment = milliseconds): void => {
  const due = frames;
  frames = new Map();
  for (const callback of due.values()) callback(moment);
};

export const advanceTo = (moment: number): void => {
  if (!filming) {
    filming = true;
    if (moment > 0) advanceTo(0);
  }
  seedRandom(moment);
  fireTimers(moment);
  milliseconds = moment;
  runFrames();
};

class FilmDate extends RealDate {
  constructor(...values: any[]) {
    super(...((values.length ? values : [milliseconds]) as [number]));
  }
  static override now(): number { return milliseconds; }
}

export const installFilmClock = (): void => {
  milliseconds = 0;
  filming = false;
  frames = new Map();
  timers = [];
  seedRandom(0);
  Math.random = random;
  Object.defineProperty(globalThis, "Date", { value: FilmDate, configurable: true, writable: true });
  Object.defineProperty(performance, "now", { value: () => milliseconds, configurable: true, writable: true });
  Object.assign(globalThis, {
    setTimeout: (callback: Callback, delay?: number, ...values: unknown[]) => (filming && typeof callback === "function" ? addTimer(callback, delay, values, false) : startSetup(callback, delay, values, false)),
    setInterval: (callback: Callback, delay?: number, ...values: unknown[]) => (filming && typeof callback === "function" ? addTimer(callback, delay, values, true) : startSetup(callback, delay, values, true)),
    clearTimeout: (id: number) => {
      setups.delete(id);
      if (!dropTimer(id)) clearTimeout(id);
    },
    clearInterval: (id: number) => {
      setups.delete(id);
      if (!dropTimer(id)) clearInterval(id);
    },
    requestAnimationFrame: (callback: (time: number) => void) => (frames.set(nextId, callback), nextId++),
    cancelAnimationFrame: (id: number) => frames.delete(id),
    __HF_VIRTUAL_TIME__: { originalSetTimeout: setTimeout, originalClearTimeout: clearTimeout, originalSetInterval: setInterval, originalClearInterval: clearInterval, seekToTime: advanceTo, getTime: filmTime },
    __HF_PAGE_SIDE_COMPOSITING__: true,
  });
};
