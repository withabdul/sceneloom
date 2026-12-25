import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [checkout] = process.argv.slice(2);
if (!checkout) throw new Error("usage: bun tools/effects.ts <hyperframes checkout>");
const packages = path.resolve(checkout, "packages");
const runtime = path.join(packages, "core/src/runtime").replaceAll("\\", "/");
const work = mkdtempSync(path.join(tmpdir(), "effects-"));
const core = path.dirname(runtime);
const sources = {
  effects: `import { createColorGradingRuntime } from "${runtime}/colorGrading.ts";
import { initVfx, paintVfx } from "${runtime}/vfx.ts";
Object.assign(globalThis, { __hfEffects: { createColorGradingRuntime, initVfx, paintVfx } });
`,
  sound: `export { enabledAudioFxNodes, getAudioFxDef, normalizeAudioFxParams, parseAudioFxChain } from "${core}/audioFx.ts";
export { synthesizeReverbImpulse } from "${core}/audio/audioFxGraph.ts";
export { chainLatencySamples, chainTailSeconds } from "${core}/audio/audioFxTail.ts";
export { WORKLET_PROCESSOR_FACTORIES } from "${core}/audio/audioFxWorkletDsp.ts";
`,
};
for (const [name, text] of Object.entries(sources)) writeFileSync(path.join(work, `${name}.ts`), text);
const bundle = (name: keyof typeof sources, format: "iife" | "esm") => Bun.build({
  entrypoints: [path.join(work, `${name}.ts`)],
  target: "browser",
  format,
  outdir: path.resolve("vendor/hyperframes-effects"),
  naming: `${name}.js`,
  minify: { syntax: true, whitespace: true, identifiers: false },
  plugins: [{
    name: "workspace",
    setup(build) {
      build.onResolve({ filter: /^@hyperframes\// }, ({ path: name }) => {
        const [, owner = "", ...rest] = name.split("/");
        const { exports } = JSON.parse(readFileSync(path.join(packages, owner, "package.json"), "utf8"));
        const target = exports[rest.length ? `./${rest.join("/")}` : "."];
        return { path: path.join(packages, owner, target.bun ?? target.import ?? target) };
      });
    },
  }],
});
const results = [await bundle("effects", "iife"), await bundle("sound", "esm")];
rmSync(work, { recursive: true });
for (const { success, logs } of results) if (!success) throw new Error(logs.join("\n"));
console.log("ok");
