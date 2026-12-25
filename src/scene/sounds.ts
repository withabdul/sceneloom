import type { Element } from "domhandler";
import type { AudioTrack } from "../project.ts";
import { laneOf, type Rate, sourceTimeAt } from "../sound/automation.ts";
import { numberOf } from "./elements.ts";

export interface Clock {
  start: number;
  end: number;
  from?: number;
}

export const rateOf = (element: Element, source: string): Rate => laneOf(element.attribs["data-automation"], "rate") ?? numberOf(element, "data-playback-rate", source, 1);
export const startOf = (element: Element, source: string, clock: { start: number }): number => {
  const start = numberOf(element, "data-start", source, 0);
  return element.attribs["data-hf-media-start-basis"] === "global" ? start - clock.start : start;
};

export const addSound = (tracks: AudioTrack[], element: Element, file: string, source: string, clock: Clock, length: number, loop: boolean): void => {
  const planned = clock.start + startOf(element, source, clock);
  const start = Math.max(planned, clock.from ?? 0);
  const skipped = start - planned;
  const duration = Math.min(length - skipped, clock.end - start);
  const rate = rateOf(element, source);
  const { "data-automation": automation, "data-fx-chain": chain, "data-audio-group": group, "data-hidden": hidden } = element.attribs;
  if (duration <= 0 || hidden !== undefined) return;
  const level = numberOf(element, "data-volume", source, 1);
  tracks.push({
    file,
    start,
    duration,
    offset: numberOf(element, "data-media-start", source, 0) + sourceTimeAt(rate, skipped),
    volume: laneOf(automation, "volume")?.map((point) => ({ ...point, v: point.v * level })) ?? level,
    fadeIn: numberOf(element, "data-fade-in", source, 0),
    fadeOut: numberOf(element, "data-fade-out", source, 0),
    rate,
    loop,
    ...(chain && { chain }),
    ...(automation && { automation }),
    ...(group && { group }),
  });
};
