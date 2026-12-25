interface Tween {
  _start: number;
  _ts: number;
  _repeat?: number;
  parent: Tween | null;
  vars: Record<string, unknown>;
  targets(): object[];
  totalDuration(): number;
}

interface TweenTimeline {
  totalTime(time?: number, quiet?: boolean): number;
  getChildren?(nested: boolean, tweens: boolean, timelines: boolean): Tween[];
}

const OPTIONS = new Set(["duration", "delay", "ease", "stagger", "repeat", "repeatDelay", "yoyo", "overwrite", "immediateRender", "startAt", "id", "data", "paused", "parent", "callbackScope", "onStart", "onUpdate", "onComplete", "onRepeat", "lazy", "runBackwards", "force3D"]);

const releases = new WeakMap<object, { size: number; ends: number[] }>();

const startIn = (tween: Tween, owner: unknown): number | null => {
  let start = tween._start;
  for (let parent = tween.parent; parent && parent !== owner; parent = parent.parent) {
    if (parent._repeat || !parent._ts) return null;
    start = parent._start + start / parent._ts;
  }
  return start;
};

const releasesOf = (timeline: TweenTimeline): number[] => {
  const tweens = timeline.getChildren?.(true, true, false) ?? [];
  const known = releases.get(timeline);
  if (known?.size === tweens.length) return known.ends;
  const writes = new Map<object, { start: number; end: number; names: string[] }[]>();
  const ends = new Set<number>();
  for (const tween of tweens) {
    const start = startIn(tween, timeline);
    if (start === null) continue;
    const write = { start, end: start + tween.totalDuration() / (tween._ts || 1), names: Object.keys(tween.vars).filter((name) => !OPTIONS.has(name)) };
    for (const target of tween.targets()) {
      const others = writes.get(target) ?? [];
      for (const other of others) {
        const [outer, inner] = other.start <= write.start ? [other, write] : [write, other];
        if (inner.start < outer.end && inner.end < outer.end && inner.names.some((name) => outer.names.includes(name))) ends.add(inner.end);
      }
      writes.set(target, [...others, write]);
    }
  }
  const sorted = [...ends].sort((a, b) => a - b);
  releases.set(timeline, { size: tweens.length, ends: sorted });
  return sorted;
};

export const seekThroughOverlaps = (timeline: TweenTimeline, time: number): void => {
  const from = timeline.totalTime();
  for (const end of releasesOf(timeline)) if (end > from && end < time) timeline.totalTime(end, false);
  timeline.totalTime(time, false);
};
