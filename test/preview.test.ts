import { afterEach, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadImage } from "@napi-rs/canvas";
import { openPreview, type Preview } from "../src/preview.ts";

let preview: Preview | null = null;
const get = (route: string, host = "localhost") => preview!.handle(new Request(`http://${host}${route}`));

afterEach(async () => {
  await preview?.close();
  preview = null;
});

test("serves the page, the timeline, and exact frames", async () => {
  preview = openPreview(path.join(import.meta.dir, "fixture"), 2);
  expect(await (await get("/")).text()).toContain("sceneloom");
  expect(await (await get("/project")).json()).toMatchObject({ width: 320, height: 180, duration: 2, fps: 30, clips: [{ id: "card", start: 1, duration: 1 }] });
  const responses = await Promise.all([0, 1, 1.5, 1.9].map((time) => get(`/frame?time=${time}&scale=0.5`)));
  for (const response of responses) {
    const image = await loadImage(Buffer.from(await response.arrayBuffer()));
    expect([image.width, image.height]).toEqual([160, 90]);
  }
});

test("rejects other hosts, bad times, and unknown files", async () => {
  preview = openPreview(path.join(import.meta.dir, "fixture"), 1);
  expect((await get("/project", "example.com")).status).toBe(403);
  expect((await get("/frame?time=x")).status).toBe(400);
  expect((await get("/audio/9")).status).toBe(404);
});

test("reports a broken scene and recovers after the file is fixed", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "sceneloom-"));
  cpSync(path.join(import.meta.dir, "fixture"), folder, { recursive: true });
  const index = path.join(folder, "index.html");
  const good = await Bun.file(index).text();
  writeFileSync(index, good.replace("</body>", "<script src=\"missing.js\"></script></body>"));
  preview = openPreview(folder, 1);
  const broken = await get("/project");
  expect(broken.status).toBe(422);
  expect((await broken.json()).error).toContain("missing.js");

  const events = (await get("/events")).body!.getReader();
  await events.read();
  await Bun.sleep(100);
  writeFileSync(index, good);
  await events.read();
  expect((await get("/project")).status).toBe(200);
  await events.cancel();
  await preview.close();
  preview = null;
  rmSync(folder, { recursive: true, force: true });
});
