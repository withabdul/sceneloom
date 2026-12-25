import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { laneOf, laneValue, sourceTimeAt } from "./automation.ts";
import { pacedFilters } from "../media/encoder.ts";
import { SceneError } from "../errors.ts";
import type { AudioTrack, Project } from "../project.ts";
import { applyUnit, mixed, scaled, SOUND_RATE, type Knob, type Planes } from "./units.ts";
import { chainLatencySamples, chainTailSeconds, enabledAudioFxNodes, getAudioFxDef, parseAudioFxChain, type SoundNode } from "../../vendor/hyperframes-effects/sound.js";

export interface Sound {
  tracks: AudioTrack[];
  close(): void;
}

const CHANNELS = 2;
const LANE_STEP = 32;

const decode = async (track: AudioTrack): Promise<Planes> => {
  const filters = [`atrim=${track.offset}:${track.offset + sourceTimeAt(track.rate, track.duration)}`, "asetpts=PTS-STARTPTS", ...pacedFilters(track.rate, "0"), `aresample=${SOUND_RATE}`, "aformat=channel_layouts=stereo"];
  const ffmpeg = spawn("ffmpeg", ["-v", "error", ...(track.loop ? ["-stream_loop", "-1"] : []), "-i", track.file, "-vn", "-af", filters.join(","), "-f", "f32le", "-"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const chunks: Buffer[] = [];
  let log = "";
  ffmpeg.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  ffmpeg.stderr.on("data", (chunk: Buffer) => (log += chunk));
  const code = await new Promise((resolve, reject) => ffmpeg.on("close", resolve).on("error", reject));
  if (code !== 0) throw new SceneError(track.file, `cannot read this sound: ${log.trim()}`);
  const bytes = new Uint8Array(Buffer.concat(chunks));
  const samples = new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 4));
  return Array.from({ length: CHANNELS }, (_, channel) => Float32Array.from({ length: Math.floor(samples.length / CHANNELS) }, (_, index) => samples[index * CHANNELS + channel]!));
};

const laneKnob = (automation: string | undefined, target: string, scale: "linear" | "log" = "linear"): Knob | null => {
  const points = laneOf(automation, target);
  if (!points) return null;
  let [step, value] = [-1, 0];
  return (sample) => {
    const wanted = Math.floor(sample / LANE_STEP);
    if (wanted !== step) [step, value] = [wanted, laneValue(points, (wanted * LANE_STEP) / SOUND_RATE, scale)];
    return value;
  };
};

const presetRuns = (nodes: SoundNode[]): SoundNode[][] =>
  nodes.reduce<SoundNode[][]>((runs, node) => {
    const last = runs.at(-1);
    if (last && last[0]!.fromPreset === node.fromPreset) last.push(node);
    else runs.push([node]);
    return runs;
  }, []);

export const applyChain = (input: Planes, text: string | undefined, automation: string | undefined, owner: string): Planes => {
  if (!text) return input;
  let chain;
  try {
    chain = parseAudioFxChain(text);
  } catch (error) {
    throw new SceneError(owner, `cannot read data-fx-chain: ${(error as Error).message}`);
  }
  const nodes = enabledAudioFxNodes(chain);
  for (const { type } of nodes) if (!getAudioFxDef(type)) throw new SceneError(owner, `unknown sound effect "${type}"`);
  const latency = chainLatencySamples(chain, SOUND_RATE);
  const length = input[0]!.length + Math.ceil(chainTailSeconds(chain, automation ? JSON.parse(automation) : undefined) * SOUND_RATE) + latency;
  let planes: Planes = input.map((plane) => {
    const longer = new Float32Array(length);
    longer.set(plane);
    return longer;
  });
  for (const run of presetRuns(nodes)) {
    const dry = planes;
    for (const { type, id, params } of run) planes = applyUnit(planes, type, params, (name, scale) => laneKnob(automation, `fx.${id}.${name}`, scale));
    const { fromPreset, presetAmount = 1 } = run[0]!;
    if (!fromPreset) continue;
    const amount = laneKnob(automation, `fx.preset.${fromPreset}`) ?? (() => Math.min(1, Math.max(0, presetAmount)));
    planes = mixed(planes, dry, amount, (sample) => 1 - amount(sample));
  }
  return planes.map((plane) => plane.subarray(latency));
};

const faded = ({ volume, fadeIn, fadeOut, duration }: AudioTrack): Knob => {
  const levels = typeof volume === "number" ? null : volume;
  return (sample) => {
    const time = sample / SOUND_RATE;
    const opening = fadeIn ? Math.min(1, time / fadeIn) : 1;
    const closing = fadeOut ? Math.min(1, Math.max(0, (duration - time) / fadeOut)) : 1;
    return (levels ? laneValue(levels, time) : (volume as number)) * opening * closing;
  };
};

const place = (bus: Planes, sound: Planes, start: number): void => {
  const first = Math.round(start * SOUND_RATE);
  bus.forEach((plane, channel) => {
    const source = sound[channel]!;
    const end = Math.min(source.length, plane.length - first);
    for (let sample = 0; sample < end; sample++) plane[first + sample]! += source[sample]!;
  });
};

const needsMix = ({ audio, soundChain, soundGroups }: Project): boolean =>
  audio.length > 0 && (soundChain !== undefined || audio.some(({ chain, group }) => chain || (group && soundGroups.has(group))));

export const mixSound = async (project: Project): Promise<Sound> => {
  if (!needsMix(project)) return { tracks: project.audio, close() {} };
  const silence = (): Planes => Array.from({ length: CHANNELS }, () => new Float32Array(Math.ceil(project.duration * SOUND_RATE)));
  const master = silence();
  const buses = new Map<string, Planes>();
  for (const track of project.audio) {
    const group = project.soundGroups.get(track.group ?? "");
    if (group?.hidden) continue;
    const sound = scaled(applyChain(await decode(track), track.chain, track.automation, track.file), faded(track));
    if (group && !buses.has(track.group!)) buses.set(track.group!, silence());
    place(group ? buses.get(track.group!)! : master, sound, track.start);
  }
  for (const [name, bus] of buses) {
    const { chain, automation, volume } = project.soundGroups.get(name)!;
    const lane = laneKnob(automation, "volume");
    place(master, scaled(applyChain(bus, chain, automation, name), (sample) => volume * (lane?.(sample) ?? 1)), 0);
  }
  const finished = applyChain(master, project.soundChain, undefined, "index.html");
  const frames = master[0]!.length;
  const samples = Float32Array.from({ length: frames * CHANNELS }, (_, index) => finished[index % CHANNELS]![Math.floor(index / CHANNELS)]!);
  const folder = mkdtempSync(path.join(tmpdir(), "sceneloom-sound-"));
  const file = path.join(folder, "mix.wav");
  writeFileSync(file, Buffer.concat([wavHeader(samples.byteLength), Buffer.from(samples.buffer)]));
  return {
    tracks: [{ file, start: 0, duration: project.duration, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, rate: 1, loop: false }],
    close: () => rmSync(folder, { recursive: true, force: true }),
  };
};

const wavHeader = (size: number): Buffer => {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + size, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(3, 20);
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SOUND_RATE, 24);
  header.writeUInt32LE(SOUND_RATE * CHANNELS * 4, 28);
  header.writeUInt16LE(CHANNELS * 4, 32);
  header.writeUInt16LE(32, 34);
  header.write("data", 36);
  header.writeUInt32LE(size, 40);
  return header;
};
