import { globals } from "../page/globals.ts";
import type { Composition } from "../project.ts";
import { seekThroughOverlaps } from "./overlaps.ts";

export interface LooseTimeline {
  duration?(): number;
  totalTime?(time: number, suppressEvents: boolean): unknown;
  seek?(time: number): unknown;
  renderAt?(time: number): unknown;
}

export const timelineOf = ({ id, innerId }: Composition): LooseTimeline | undefined => globals.__timelines[id] ?? globals.__timelines[innerId ?? id];

export const seekTimeline = (timeline: LooseTimeline | undefined, time: number): void => {
  if (typeof timeline?.totalTime === "function") seekThroughOverlaps(timeline as never, time);
  else if (typeof timeline?.renderAt === "function") timeline.renderAt(time);
  else if (typeof timeline?.seek === "function") timeline.seek(time);
};
