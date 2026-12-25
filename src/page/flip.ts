interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface FlipElement {
  getAttribute(name: string): string | null;
  getBoundingClientRect(): Rect;
}

interface FlipState {
  places: Map<FlipElement, Rect>;
  targets: FlipElement[];
}

interface Timeline {
  fromTo(target: unknown, from: object, to: object, position?: number): Timeline;
  set(target: unknown, vars: object, position?: number): Timeline;
}

interface Gsap {
  timeline(vars: object): Timeline;
  getProperty(target: unknown, name: string): string | number;
  utils: { toArray(targets: unknown): FlipElement[] };
}

type Vars = Record<string, unknown> & { targets?: unknown; scale?: boolean; duration?: number; ease?: unknown; delay?: number; stagger?: number | { each?: number; amount?: number } };

const TIMELINE = /^(delay|paused|on(Start|Update|Complete)(Params)?|repeat|repeatDelay|yoyo|defaults|id)$/;
const OWN = /^(targets|scale|absolute|absoluteOnLeave|nested|prune|simple|props|spin|fade|zIndex|toggleClass|onEnter|onLeave|stagger|duration|ease)$/;

const centreOf = ({ left, top, width, height }: Rect) => ({ x: left + width / 2, y: top + height / 2 });

export const createFlip = (gsap: Gsap) => {
  const getState = (targets: unknown): FlipState => {
    const elements = gsap.utils.toArray(targets);
    return { targets: elements, places: new Map(elements.map((element) => [element, element.getBoundingClientRect()])) };
  };

  const placeIn = ({ places }: FlipState, element: FlipElement): Rect | undefined => {
    const id = element.getAttribute("data-flip-id");
    return places.get(element) ?? (id === null ? undefined : [...places].find(([other]) => other.getAttribute("data-flip-id") === id)?.[1]);
  };

  const between = (element: FlipElement, there: Rect, scaled: boolean): { away: object; home: object } => {
    const here = element.getBoundingClientRect();
    const read = (name: string) => Number(gsap.getProperty(element, name)) || 0;
    const [x, y] = [read("x"), read("y")];
    if (!scaled) return { away: { x: x + there.left - here.left, y: y + there.top - here.top, width: there.width, height: there.height }, home: { x, y, width: here.width, height: here.height } };
    const [from, to] = [centreOf(there), centreOf(here)];
    const [scaleX, scaleY] = [read("scaleX"), read("scaleY")];
    return {
      away: { x: x + from.x - to.x, y: y + from.y - to.y, scaleX: (scaleX * there.width) / (here.width || 1), scaleY: (scaleY * there.height) / (here.height || 1) },
      home: { x, y, scaleX, scaleY },
    };
  };

  const move = (state: FlipState, vars: Vars, backwards: boolean): Timeline => {
    const entries = Object.entries(vars);
    const timeline = gsap.timeline(Object.fromEntries(entries.filter(([name]) => TIMELINE.test(name))));
    const extra = Object.fromEntries(entries.filter(([name]) => !TIMELINE.test(name) && !OWN.test(name)));
    const elements = vars.targets ? gsap.utils.toArray(vars.targets) : state.targets;
    const { stagger = 0, duration = 0.5, ease = "power1.inOut" } = vars;
    const step = typeof stagger === "number" ? stagger : (stagger.each ?? (stagger.amount ?? 0) / Math.max(1, elements.length - 1));
    const changes = elements.map((element) => ({ element, there: placeIn(state, element) })).flatMap(({ element, there }) => (there ? [{ element, ...between(element, there, vars.scale === true) }] : []));
    changes.forEach(({ element, away, home }, index) => {
      const [first, last] = backwards ? [away, home] : [home, away];
      timeline.fromTo(element, first, { ...last, ...extra, duration, ease, immediateRender: true }, index * step);
    });
    return timeline;
  };

  return {
    getState,
    from: (state: FlipState, vars: Vars = {}) => move(state, vars, true),
    to: (state: FlipState, vars: Vars = {}) => move(state, vars, false),
    fit: (target: unknown, destination: unknown, vars: Vars = {}) => {
      const [element] = gsap.utils.toArray(target);
      const [other] = gsap.utils.toArray(destination);
      const { away } = between(element!, other!.getBoundingClientRect(), vars.scale === true);
      return vars.getVars ? away : gsap.timeline({}).set(element, away, 0);
    },
    isFlipping: () => false,
    killFlipsOf() {},
  };
};
