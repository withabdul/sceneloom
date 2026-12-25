import { spawn } from "node:child_process";
import { once } from "node:events";
import { laneSteps, laneValue, sourceTimeAt, type LanePoint, type Rate } from "../sound/automation.ts";
import type { AudioTrack, Project } from "../project.ts";

export type Preset = "draft" | "quality" | "publish";

const PUBLISH_BITRATE = 14_000_000;
const PUBLISH_PIXEL_RATE = 1920 * 1080 * 30;
const AUDIO_PEAK = 0.891;

export const videoArguments = (preset: Preset, width: number, height: number, fps: number): string[] => {
  if (preset === "draft") return ["-preset", "ultrafast", "-crf", "24"];
  if (preset === "quality") return ["-preset", "veryfast", "-crf", "13.5"];
  const bitrate = Math.round((PUBLISH_BITRATE * width * height * fps) / PUBLISH_PIXEL_RATE);
  return [
    "-preset", "fast", "-crf", "18", "-profile:v", "high",
    "-maxrate", String(bitrate), "-bufsize", String(bitrate * 2),
    "-g", String(Math.round(fps * 2)), "-flags", "+cgop",
  ];
};

interface Encoder {
  write(frame: Uint8Array): Promise<void>;
  finish(): Promise<void>;
  abort(): void;
}

const tempo = (rate: number): string[] => (rate === 1 ? [] : rate < 0.5 ? ["atempo=0.5", ...tempo(rate / 0.5)] : [`atempo=${rate}`]);

const ramp = (points: LanePoint[], label: string): string[] => {
  const slowest = Math.min(...points.map(({ v }) => v));
  const stages = Math.max(1, Math.ceil(Math.log(slowest) / Math.log(0.5)));
  const names = Array.from({ length: stages }, (_, index) => `tempo${label}x${index}`);
  const share = (time: number) => (laneValue(points, time, "log") ** (1 / stages)).toFixed(5);
  const orders = laneSteps(points).map((time) => `${sourceTimeAt(points, time).toFixed(4)} ${names.map((name) => `atempo@${name} tempo ${share(time)}`).join(", ")}`);
  return [`asendcmd=c='${orders.join("; ")}'`, ...names.map((name) => `atempo@${name}=${share(0)}`)];
};

export const pacedFilters = (rate: Rate, label: string): string[] => (typeof rate === "number" ? tempo(rate) : ramp(rate, label));

const loudness = (volume: number | LanePoint[]): string => {
  if (typeof volume === "number") return `volume=${volume}`;
  const times = volume.some(({ curve, viaX }) => curve || viaX !== undefined) ? laneSteps(volume) : volume.map(({ t }) => t);
  const levels = times.map((time) => laneValue(volume, time));
  const expression = times.slice(1).reduceRight((after, time, index) => {
    const slope = (levels[index + 1]! - levels[index]!) / (time - times[index]! || 1);
    return `if(lt(t,${time}),${levels[index]}+${slope}*(t-${times[index]}),${after})`;
  }, String(levels.at(-1)));
  return `volume='if(lt(t,${times[0]}),${levels[0]},${expression})':eval=frame`;
};

const trackFilter = (track: AudioTrack, input: number): string => {
  const steps = [`atrim=${track.offset}:${track.offset + sourceTimeAt(track.rate, track.duration)}`, "asetpts=PTS-STARTPTS", ...pacedFilters(track.rate, String(input)), "aresample=48000", "aformat=channel_layouts=stereo"];
  if (track.fadeIn) steps.push(`afade=t=in:d=${track.fadeIn}`);
  if (track.fadeOut) steps.push(`afade=t=out:st=${track.duration - track.fadeOut}:d=${track.fadeOut}`);
  if (track.volume !== 1) steps.push(loudness(track.volume));
  if (track.start) steps.push(`adelay=${Math.round(track.start * 1000)}:all=1`);
  return `[${input}:a]${steps.join(",")}[a${input}]`;
};

export const audioArguments = (tracks: AudioTrack[], from: number, to: number, preset: Preset): string[] => {
  const audible = tracks.filter((track) => track.start < to && track.start + track.duration > from);
  if (!audible.length) return ["-an"];
  const labels = audible.map((_, index) => `[a${index + 1}]`).join("");
  const filters = audible.map((track, index) => trackFilter(track, index + 1));
  const limiter = preset === "draft" ? "" : `,alimiter=limit=${AUDIO_PEAK}:level=false`;
  filters.push(`${labels}amix=inputs=${audible.length}:normalize=0:duration=longest,apad,atrim=${from}:${to},asetpts=PTS-STARTPTS${limiter}[audio]`);
  return [...audible.flatMap((track) => [...(track.loop ? ["-stream_loop", "-1"] : []), "-i", track.file]), "-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[audio]", "-c:a", "aac", "-b:a", "192k"];
};

export const startEncoder = (project: Pick<Project, "width" | "height" | "audio">, options: { output: string; fps: number; from: number; to: number; preset: Preset }): Encoder => {
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-y", "-v", "error",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${project.width}x${project.height}`, "-r", String(options.fps), "-i", "-",
      ...audioArguments(project.audio, options.from, options.to, options.preset),
      "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-c:v", "libx264", ...videoArguments(options.preset, project.width, project.height, options.fps),
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-movflags", "+faststart",
      options.output,
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let log = "";
  ffmpeg.stderr.on("data", (chunk) => (log += chunk));
  ffmpeg.stdin.on("error", () => {});
  const closed = Promise.race([
    once(ffmpeg, "close").then(([code]) => code as number),
    once(ffmpeg, "error").then(([error]) => {
      throw new Error(`cannot start ffmpeg: ${error.message}`);
    }),
  ]);
  closed.catch(() => {});
  const failure = async () => new Error(`ffmpeg failed (${await closed}): ${log.trim()}`);
  return {
    write: (frame) =>
      new Promise((resolve, reject) => {
        ffmpeg.stdin.write(frame, (error) => (error ? failure().then(reject, reject) : resolve()));
      }),
    async finish() {
      ffmpeg.stdin.end();
      if ((await closed) !== 0) throw await failure();
    },
    abort: () => void ffmpeg.kill(),
  };
};
