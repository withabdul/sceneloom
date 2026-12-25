import type { StageHost } from "./types.ts";

export let host: StageHost;

export const useHost = (next: StageHost): void => {
  host = next;
};
