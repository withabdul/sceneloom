import type { ValueReader } from "./reader.ts";

export type PropertyRule = (read: ValueReader, property: string) => void;
