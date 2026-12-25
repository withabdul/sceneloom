import { expect, test } from "bun:test";
import manifest from "../package.json" with { type: "json" };
import { NATIVE_VERSIONS } from "../src/native.ts";
import { serveLocal } from "../src/serve.ts";

test("packages loaded on demand have the tested version", () => {
  const { gl, webgpu } = manifest.devDependencies;
  expect({ gl, webgpu }).toEqual({ ...NATIVE_VERSIONS });
});

test("the local server passes requests and answers through", async () => {
  const server = await serveLocal(0, async (request) => new Response(new URL(request.url).pathname, { status: 201, headers: { "x-scene": "yes" } }));
  const answer = await fetch(`http://127.0.0.1:${server.port}/frame`);
  expect([answer.status, answer.headers.get("x-scene"), await answer.text()]).toEqual([201, "yes", "/frame"]);
  await server.stop();
});
