import { spawn, spawnSync, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { SceneError } from "../errors.ts";

export interface VideoInfo {
  file: string;
  width: number;
  height: number;
  rate: number;
  duration: number;
  hasAudio: boolean;
  matrix: string;
  decoder: string | null;
}

export interface VideoReader {
  readonly width: number;
  readonly height: number;
  frameAt(time: number): Promise<Uint8ClampedArray<ArrayBuffer> | null>;
  close(): void;
}

const LONGEST_SKIP = 90;
const SEEK_MARGIN = 0.002;

const fraction = (text: string | undefined): number => {
  const [top = 0, bottom = 1] = (text ?? "").split("/").map(Number);
  return bottom ? top / bottom : 0;
};

export const probeVideo = (file: string, source: string): VideoInfo => {
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { encoding: "utf8", windowsHide: true });
  if (probe.status !== 0) throw new SceneError(source, `cannot read video ${file}: ${(probe.stderr || probe.error?.message || "").trim()}`);
  const { streams, format } = JSON.parse(probe.stdout);
  const stream = streams.find((candidate: { codec_type: string }) => candidate.codec_type === "video");
  if (!stream) throw new SceneError(source, `${file} has no picture`);
  if (/smpte2084|arib-std-b67/.test(stream.color_transfer ?? "")) throw new SceneError(source, `${file} is HDR, which is not supported; convert it to SDR`);
  const turned = Math.abs(stream.side_data_list?.find((data: { rotation?: number }) => data.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  const real = fraction(stream.r_frame_rate);
  const alpha = stream.tags?.alpha_mode === "1" || stream.tags?.ALPHA_MODE === "1";
  const untagged = !stream.color_space || stream.color_space === "unknown";
  return {
    file,
    width: turned ? stream.height : stream.width,
    height: turned ? stream.width : stream.height,
    rate: real > 0 && real <= 120 ? real : fraction(stream.avg_frame_rate) || 30,
    duration: Number(stream.duration ?? format.duration ?? 0),
    hasAudio: streams.some((candidate: { codec_type: string }) => candidate.codec_type === "audio"),
    matrix: untagged ? (stream.height >= 720 ? "bt709" : "smpte170m") : "auto",
    decoder: alpha ? ({ vp9: "libvpx-vp9", vp8: "libvpx" }[stream.codec_name as string] ?? null) : null,
  };
};

export const mediaSeconds = (file: string): number =>
  Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8", windowsHide: true }).stdout) || Infinity;

export const openVideo = (info: VideoInfo, largest: { width: number; height: number }): VideoReader => {
  const shrink = Math.min(1, Math.max(largest.width / info.width, largest.height / info.height));
  const width = Math.max(2, Math.round(info.width * shrink));
  const height = Math.max(2, Math.round(info.height * shrink));
  const size = width * height * 4;
  const last = Math.max(0, Math.round(info.duration * info.rate) - 1);
  let process: ChildProcessByStdio<null, Readable, Readable> | null = null;
  let chunks: AsyncIterator<Buffer> | null = null;
  let rest: Buffer = Buffer.alloc(0);
  let next = 0;
  let current = -1;
  let picture: Uint8ClampedArray<ArrayBuffer> | null = null;
  let log = "";

  const close = () => {
    process?.stdout.destroy();
    process?.kill();
    process = null;
    chunks = null;
    rest = Buffer.alloc(0);
  };
  const open = (index: number) => {
    close();
    const start = Math.max(0, index / info.rate - SEEK_MARGIN);
    log = "";
    process = spawn("ffmpeg", [
      "-v", "error", ...(info.decoder ? ["-c:v", info.decoder] : []), "-ss", start.toFixed(6), "-i", info.file, "-an", "-sn",
      "-vf", `fps=${info.rate}:round=near:start_time=0,scale=${width}:${height}:in_color_matrix=${info.matrix}:flags=bicubic+accurate_rnd+full_chroma_int,format=rgba`,
      "-f", "rawvideo", "-",
    ], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    process.on("error", () => (log = "cannot start ffmpeg"));
    process.stderr.on("data", (chunk: Buffer) => (log += chunk));
    chunks = process.stdout[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
    next = index;
  };
  const read = async (): Promise<Uint8ClampedArray<ArrayBuffer> | null> => {
    const frame = new Uint8ClampedArray(size);
    let filled = 0;
    while (filled < size) {
      if (!rest.length) {
        const chunk = await chunks!.next();
        if (chunk.done) return null;
        rest = chunk.value;
      }
      const part = rest.subarray(0, size - filled);
      frame.set(part, filled);
      filled += part.length;
      rest = rest.subarray(part.length);
    }
    next++;
    return frame;
  };

  return {
    width,
    height,
    async frameAt(time) {
      const index = Math.max(0, Math.min(last, Math.floor(time * info.rate + 1e-4)));
      if (index === current) return picture;
      if (!process || index < next || index - next > LONGEST_SKIP) open(index);
      let ended = false;
      while (next <= index) {
        const frame = await read();
        if (!frame) {
          ended = true;
          break;
        }
        picture = frame;
      }
      if (ended && log.trim()) throw new SceneError(info.file, log.trim());
      if (ended && !picture && index > 0) {
        open(Math.max(0, index - Math.ceil(info.rate)));
        for (let frame = await read(); frame; frame = await read()) picture = frame;
      }
      current = index;
      return picture;
    },
    close,
  };
};
