import { computeStyle } from "../css/computed.ts";
import { declarationsFor, resolveVariables } from "../css/match.ts";
import { INHERITED, VECTOR_PROPERTIES } from "../css/properties.ts";
import type { ComputedStyle, Declaration } from "../css/types.ts";
import { faceFor } from "../fonts/faces.ts";
import { flatParts } from "../geometry/transform.ts";
import { type AnimationFrames, type AnimationTiming, WebAnimation } from "../motion/web-animation.ts";
import { computedColor, type Length, viewport } from "../values.ts";
import { toKebab } from "../vector/part.ts";
import { browserDefaults } from "./browser-defaults.ts";
import { eachInlineDeclaration } from "./element-helpers.ts";
import { host } from "./host.ts";
import { TransformNode } from "./node-transform.ts";
import type { StageNode } from "./node.ts";
import { PAINT_ONLY, STYLES, toCamel, tweenLength, UNITLESS } from "./style-names.ts";
import type { Tweenable } from "./types.ts";

const FLAT = JSON.stringify(flatParts());

export abstract class StyledNode extends TransformNode {
  abstract refresh(): void;
  abstract growPseudoElements(): void;

  readonly animations: WebAnimation[] = [];
  readonly animated = new Map<string, string>();
  room: { width: number; height: number } | null = null;
  #css!: ComputedStyle;
  #basis: { list: Declaration[]; parent: ComputedStyle | null; width: number; height: number } | null = null;
  #declarations: Declaration[] = [];
  readonly #overrides = new Map<string, string>();
  readonly #direct = new Set<string>();
  static readonly #waiting = new Map<StyledNode, Map<string, string>>();
  readonly #variables = new Map<string, string>();

  static settle(): void {
    while (StyledNode.#waiting.size) {
      const waiting = [...StyledNode.#waiting];
      StyledNode.#waiting.clear();
      for (const [node, changes] of waiting) {
        const share = (parent: StyledNode): void => {
          for (const child of parent.elements) {
            child.sheet = { ...child.sheet, variables: new Map([...child.sheet.variables, ...changes]) };
            share(child);
          }
        };
        share(node);
        node.refresh();
      }
    }
  }

  get css(): ComputedStyle {
    if (StyledNode.#waiting.size) StyledNode.settle();
    return this.#css;
  }

  set css(value: ComputedStyle) {
    this.#css = value;
    this.#basis = null;
  }

  #style(list: Declaration[]): void {
    const parent = this.parent?.css ?? this.ancestor;
    const room = this.container;
    const [width, height] = [room?.width ?? 0, room?.height ?? 0];
    const known = this.#basis;
    if (known && known.parent === parent && known.width === width && known.height === height && known.list.length === list.length && known.list.every((item, index) => item.property === list[index]!.property && item.value === list[index]!.value)) return;
    this.#css = computeStyle(this.tag, parent, list, room);
    this.#basis = { list, parent, width, height };
  }

  #read(): Declaration[] {
    if (this.pseudo) {
      const { element } = this.parent!;
      return declarationsFor(element, this.sheet.rules, this.sheet.variables, this.source, this.pseudo).map((declaration) =>
        declaration.property === "content" ? { ...declaration, value: declaration.value.replace(/attr\(\s*([\w-]+)\s*\)/g, (_, name: string) => JSON.stringify(element.attribs[name] ?? "")) } : declaration);
    }
    const assigned = [...this.#variables].map(([property, value]) => ({ property, value, source: this.source }));
    const own = declarationsFor(this.element, this.sheet.rules, this.sheet.variables, this.source, null, [...(this.pinned?.after ?? []), ...assigned, ...(this.element.attribs["data-hidden"] === undefined ? [] : [{ property: "display", value: "none", source: this.source }])]);
    const { hidden, dir } = this.element.attribs;
    const implied: Declaration[] = [];
    if (hidden !== undefined) implied.push({ property: "display", value: "none", source: this.source });
    if (dir === "rtl" || dir === "ltr") implied.push({ property: "direction", value: dir, source: this.source });
    return [...browserDefaults(this.element), ...implied, ...(this.pinned?.before ?? []), ...own];
  }

  #scripted(): Declaration[] {
    return [...this.#overrides].map(([property, value]) => ({ property, value: resolveVariables(value, this.sheet.variables), source: this.source }));
  }

  get container(): { width: number; height: number } | undefined {
    for (let node = this.parent; node; node = node.parent) if (node.css.containerType !== "normal") {
      if (node.room) return node.room;
      const { width, height } = node.css;
      const above: { width: number; height: number } = node.container ?? viewport;
      const read = (size: unknown, base: number) => (size && typeof size === "object" ? (size as Length).px + ((size as Length).percent / 100) * base : base);
      return (node.room = { width: read(width, above.width), height: read(height, above.height) });
    }
    return undefined;
  }

  vectorAttributes(): Record<string, string> {
    const { fontFamily, fontSize, fontWeight, fontStyle, letterSpacing } = this.css;
    const result: Record<string, string> = { "font-family": faceFor(fontFamily, fontWeight, fontStyle).family, "font-size": String(fontSize), "font-weight": fontWeight, "font-style": fontStyle };
    if (letterSpacing) result["letter-spacing"] = String(letterSpacing);
    for (const { property, value } of [...this.#declarations, ...this.#scripted()]) if (VECTOR_PROPERTIES.has(property)) result[property] = value;
    return result;
  }

  rereadStyles(): void {
    this.#declarations = this.#read();
    this.restyle(false);
    this.#takeStyle();
    this.growPseudoElements();
  }

  copyStylesTo(copy: StyledNode): void {
    for (const [property, value] of this.#overrides) copy.#overrides.set(property, value);
    for (const property of this.#direct) {
      copy.#direct.add(property);
      Object.assign(copy, { [property]: this[property as "opacity"] });
    }
  }

  compute(): void {
    this.attached = true;
    this.#declarations = this.#read();
    this.#style([...this.#declarations, ...this.#scripted()]);
    this.#takeStyle();
    this.growPseudoElements();
  }

  readonly #adopted = new Map<string, unknown>();

  #takeStyle(): void {
    for (const property of ["opacity", "filter", "transformOrigin"] as const) {
      if (this.#direct.has(property) || (this.#adopted.has(property) && this[property] !== this.#adopted.get(property))) continue;
      Object.assign(this, { [property]: this.css[property] });
      this.#adopted.set(property, this[property]);
    }
    if (!this.#direct.has("transform") && JSON.stringify(this.parts) === this.#styledParts) {
      this.transform = this.css.transform;
      this.#styledParts = JSON.stringify(this.parts);
    }
  }

  restyle(deep: boolean): void {
    this.#style([...this.#declarations, ...this.#scripted(), ...[...this.animated].map(([property, value]) => ({ property, value: resolveVariables(value, this.sheet.variables), source: this.source }))]);
    if (deep) for (const child of this.nodes) child.restyle(true);
  }

  animate(frames: AnimationFrames, timing: number | AnimationTiming = {}): WebAnimation {
    const animation = new WebAnimation(host.facadeOf(this as unknown as StageNode), frames, timing, toKebab);
    this.animations.push(animation);
    return animation;
  }

  getAnimations(): WebAnimation[] { return this.animations.filter(({ playState }) => playState !== "idle"); }
  readonly #still = new Map<string, string>();

  applyAnimated(given: Map<string, string>): void {
    const values = new Map([...given].filter(([property]) => !property.startsWith("--")));
    for (const [property, value] of given) if (property.startsWith("--")) {
      if (!this.#still.has(property)) this.#still.set(property, this.sheet.variables.get(property) ?? "");
      this.#assign(property, value);
    }
    for (const [property, value] of this.#still) if (!given.has(property)) {
      this.#assign(property, value);
      this.#still.delete(property);
    }
    let changed = values.size !== this.animated.size;
    let layout = false;
    let inherited = false;
    for (const [property, value] of values) {
      if (this.animated.get(property) === value) continue;
      if (property === "opacity" || property === "transform" || property === "filter") continue;
      changed = true;
      layout ||= !PAINT_ONLY.has(property);
      inherited ||= INHERITED.has(property);
    }
    this.animated.clear();
    for (const [property, value] of values) this.animated.set(property, value);
    if (!changed) return;
    this.restyle(inherited);
    if (layout) host.invalidateLayout();
  }

  initialText(property: string): string {
    if (property.startsWith("--")) return this.#still.get(property) ?? this.sheet.variables.get(property) ?? "";
    if (property === "transform") return this.#declarations.findLast((declaration) => declaration.property === property)?.value ?? "none";
    if (property === "opacity" || property === "filter") return String(this[property]);
    const value = this.readStyle(property);
    return typeof value === "number" && !UNITLESS.has(property) ? `${value}px` : String(value);
  }

  readStyle(property: string): Tweenable {
    if (property === "opacity") return this.opacity;
    if (property === "filter") return this.filter;
    if (property === "transform") return this.transform;
    const text = this.#overrides.get(property) ?? this.#declarations.findLast((declaration) => declaration.property === property)?.value;
    if (text !== undefined && text !== "auto") return /^-?[\d.]+(px)?$/.test(text) ? parseFloat(text) : text;
    switch (property) {
      case "width":
      case "height": host.ensureLayout(); return this.box[property];
      case "background-color": return this.#base().backgroundColor ?? "rgba(0,0,0,0)";
      case "border-radius": return tweenLength(this.#base().borderRadius[0][0]);
      case "box-shadow":
      case "text-shadow": return "none";
      default: return this.#computed(property);
    }
  }

  #base(): ComputedStyle {
    return this.animated.size ? computeStyle(this.tag, this.parent?.css ?? this.ancestor, [...this.#declarations, ...this.#scripted()], this.container) : this.css;
  }

  #computed(property: string): Tweenable {
    const base = this.#base();
    const [group, side] = property.split("-") as ["margin" | "padding", "top"];
    const sided = group === "margin" || group === "padding" ? base[group][side ?? "top"] : property in base.inset ? base.inset[property as "top"] : undefined;
    const value = sided ?? (base as unknown as Record<string, unknown>)[toCamel(property)];
    if (typeof value === "number" || typeof value === "string") return value === "auto" ? 0 : value;
    return value && typeof value === "object" && "percent" in value ? tweenLength(value as Length) : 0;
  }

  writeStyle(property: string, value: Tweenable | null | undefined): void {
    this.#direct.add(toCamel(property));
    if (property === "opacity") this.opacity = value === "" || value == null ? this.css.opacity : Number(value);
    else if (property === "filter") this.filter = String(value || "none");
    else if (property === "transform") this.transform = String(value || "none");
    else if (property === "transform-origin") this.transformOrigin = String(value || "50% 50%");
    else {
      const text = typeof value === "number" || /^-?[\d.]+(e-?\d+)?$/.test(value ?? "") ? (UNITLESS.has(property) ? String(value) : `${value}px`) : (value ?? "");
      if (this.#overrides.get(property) === text) return;
      this.#overrides.delete(property);
      if (text) this.#overrides.set(property, text);
      if (!this.attached) return;
      this.restyle(INHERITED.has(property));
      if (!PAINT_ONLY.has(property)) host.invalidateLayout();
    }
  }

  #styledParts = JSON.stringify(flatParts());

  get style(): Record<string, unknown> {
    return new Proxy({}, {
      get: (_, name) => {
        if (typeof name !== "string") return undefined;
        if (name === "setProperty") return (property: string, value: string) => this.#assign(property, value);
        if (name === "getPropertyPriority") return () => "";
        if (name === "removeProperty") return (property: string) => this.#assign(property, "");
        if (name === "getPropertyValue") return (property: string) => (property.startsWith("--") ? (StyledNode.settle(), this.sheet.variables.get(property) ?? "") : this.#text(property));
        return name === "transform" && this.baseTransform === "none" && JSON.stringify(this.parts) === FLAT ? "" : this.#text(toKebab(name));
      },
      set: (_, name, value) => {
        if (name === "cssText") eachInlineDeclaration(String(value), (property, text) => this.writeStyle(property, text));
        else this.#assign(toKebab(String(name)), value);
        return true;
      },
      has: (_, name) => typeof name === "string" && STYLES.has(toKebab(name)),
    });
  }

  #computedText(property: string): string {
    StyledNode.settle();
    const { css } = this;
    const resolved = (value: string) => (value.includes("var(") ? resolveVariables(value, this.sheet.variables) : value);
    if (property.startsWith("--")) return resolved(this.sheet.variables.get(property) ?? "").trim();
    if (property === "color") return computedColor(css.color);
    if (property === "background-color") return computedColor(css.backgroundColor);
    const side = property.match(/^border-(top|right|bottom|left)-color$/)?.[1] as keyof ComputedStyle["border"] | undefined;
    if (side) return computedColor(css.border[side].color ?? css.color);
    return resolved(this.#text(property));
  }

  get computedStyle(): Record<string, unknown> {
    const { style } = this;
    return new Proxy(style, {
      get: (_, name) => {
        if (name === "getPropertyValue") return (property: string) => this.#computedText(property);
        return typeof name !== "string" || typeof style[name] === "function" ? style[name as string] : this.#computedText(toKebab(name));
      },
      set: () => true,
    });
  }

  #assign(property: string, value: Tweenable): void {
    if (!property.startsWith("--")) return this.writeStyle(property, value);
    if (this.sheet.variables.get(property) === String(value)) return;
    if (value === "") this.#variables.delete(property);
    else this.#variables.set(property, String(value));
    this.sheet = { ...this.sheet, variables: new Map(this.sheet.variables).set(property, String(value)) };
    const changes = StyledNode.#waiting.get(this) ?? new Map<string, string>();
    StyledNode.#waiting.delete(this);
    StyledNode.#waiting.set(this, changes.set(property, String(value)));
    if (this.attached) host.invalidateLayout();
  }

  #text(property: string): string {
    const value = this.readStyle(property);
    return typeof value === "number" && !UNITLESS.has(property) ? `${value}px` : String(value);
  }

  clearProps(names: unknown): void {
    const listed = String(names).split(/[\s,]+/).filter(Boolean).map(toKebab);
    const whole = names === true || listed.includes("all") || listed.includes("true");
    const moves = whole || listed.some((name) => /^(transform|x|y|z|scale|scale-x|scale-y|rotation|rotate|x-percent|y-percent|skew-x|skew-y)$/.test(name));
    if (moves) this.transform = "none";
    for (const name of whole ? [...this.#overrides.keys(), "opacity", "filter"] : listed.flatMap((name) => (name === "auto-alpha" ? ["opacity", "visibility"] : [name]))) if (!/^(transform|x|y|z)$/.test(name)) this.writeStyle(name, "");
  }
}
