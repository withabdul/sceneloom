export type SoundParams = Record<string, number | string>;
export interface SoundNode {
  type: string;
  id?: string;
  params?: SoundParams;
  fromPreset?: string;
  presetAmount?: number;
}
export interface SoundChain { nodes: SoundNode[] }
export interface SoundProcessor { process(inputs: readonly Float32Array[], outputs: readonly Float32Array[]): void }
export interface SoundLanes { lanes: { target: string; points: { t: number; v: number }[] }[] }
export function parseAudioFxChain(json: string): SoundChain;
export function enabledAudioFxNodes(chain: SoundChain): SoundNode[];
export function normalizeAudioFxParams(type: string, params?: SoundParams): SoundParams;
export function getAudioFxDef(type: string): { web: string; params: { key: string; scale?: "linear" | "log" }[] } | undefined;
export function synthesizeReverbImpulse(rate: number, size: number, damping: number): Float32Array;
export function chainTailSeconds(chain: SoundChain, lanes?: SoundLanes): number;
export function chainLatencySamples(chain: SoundChain, rate: number): number;
export const WORKLET_PROCESSOR_FACTORIES: readonly (readonly [string, (rate: number, params: SoundParams) => SoundProcessor])[];
