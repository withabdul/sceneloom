import { createInterface } from "node:readline";
import { useGl, useGpu } from "./dom/surface.ts";
import { onNotice, reportRejections } from "./notices.ts";
import { readProject } from "./project.ts";
import { openStage } from "./stage.ts";

const send = (kind: number, body: Uint8Array): Promise<void> => {
  const header = Buffer.alloc(5);
  header.writeUInt8(kind, 0);
  header.writeUInt32LE(body.length, 1);
  process.stdout.write(header);
  return new Promise((resolve) => process.stdout.write(body, () => resolve()));
};
const report = (error: unknown) => send(0, Buffer.from(error instanceof Error ? error.message : String(error)));

console.log = console.info = console.debug = (...parts: unknown[]) => console.error(...parts);

const messages: string[] = [];
let wake: (() => void) | null = null;
createInterface({ input: process.stdin })
  .on("line", (line) => {
    messages.push(line);
    wake?.();
  })
  .on("close", () => process.exit(0));

reportRejections();
onNotice((message) => void send(3, Buffer.from(message)));

try {
  const project = readProject(process.argv[2]!, JSON.parse(process.argv[3] ?? "{}"));
  const { createGlSurface } = await import("./media/webgl.ts");
  useGl(createGlSurface);
  if (project.needsGpu) {
    const { createGpuSurface, installGpu } = await import("./media/webgpu.ts");
    installGpu();
    useGpu(createGpuSurface);
  }
  const stage = await openStage(project, async () => (await import("./page/modules.ts")).createScriptRunner(project));
  await send(1, Buffer.from(String(stage.length)));
  for (;;) {
    const line = messages.shift();
    if (line === undefined) {
      await new Promise<void>((resolve) => (wake = resolve));
      continue;
    }
    await stage.draw(Number(line));
    await send(2, stage.canvas.data());
  }
} catch (error) {
  await report(error);
  process.exit(1);
}
