import { expect, test } from "bun:test";
import { convolve } from "../src/sound/convolution.ts";
import { applyChain } from "../src/sound/mix.ts";
import { SOUND_RATE, type Planes } from "../src/sound/units.ts";

const tone = (frequency: number, seconds = 1): Planes => [0, 1].map(() => Float32Array.from({ length: seconds * SOUND_RATE }, (_, index) => 0.5 * Math.sin((2 * Math.PI * frequency * index) / SOUND_RATE)));
const level = (plane: Float32Array, from = 0.2, to = 0.9): number => {
  const part = plane.subarray(from * SOUND_RATE, to * SOUND_RATE);
  return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length);
};
const change = (frequency: number, type: string, params: object): number => {
  const input = tone(frequency);
  const output = applyChain(input, JSON.stringify({ version: 1, nodes: [{ type, id: "a", params }] }), undefined, "test");
  return level(output[0]!) - level(input[0]!);
};

test("filters change the level like Web Audio", () => {
  for (const [frequency, type, params, wanted] of [
    [440, "gain", { gain: -6 }, -6],
    [1000, "peaking", { frequency: 1000, gain: 6 }, 6],
    [1000, "highpass", { frequency: 1000, poles: "1" }, -3.01],
    [4000, "lowpass", { frequency: 1000 }, -24.17],
    [50, "lowshelf", { frequency: 1000, gain: 6 }, 6],
    [50, "highshelf", { frequency: 1000, gain: 6 }, 0],
  ] as const) expect(change(frequency, type, params)).toBeCloseTo(wanted, 1);
});

test("a lane moves an effect over time", () => {
  const chain = JSON.stringify({ version: 1, nodes: [{ type: "gain", id: "a", params: { gain: 0 } }] });
  const lanes = JSON.stringify({ version: 1, lanes: [{ target: "fx.a.gain", points: [{ t: 0, v: 0 }, { t: 1, v: -20 }] }] });
  const [plane] = applyChain(tone(440), chain, lanes, "test");
  expect(level(plane!, 0, 0.1) - level(plane!, 0.9, 1)).toBeCloseTo(18, 0);
});

test("a reverb rings after the clip ends", () => {
  const [plane] = applyChain(tone(440), JSON.stringify({ version: 1, nodes: [{ type: "reverb", id: "a", params: {} }] }), undefined, "test");
  expect(plane!.length).toBeGreaterThan(SOUND_RATE * 3);
  expect(level(plane!, 1.1, 1.3)).toBeGreaterThan(-60);
});

test("the fast convolution equals the direct one", () => {
  const signal = Float32Array.from({ length: 700 }, (_, index) => Math.sin(index * 0.7) * (index % 5));
  const impulse = Float32Array.from({ length: 90 }, (_, index) => Math.cos(index) / (index + 1));
  const fast = convolve(signal, impulse);
  for (const at of [0, 40, 300, 699]) expect(fast[at]!).toBeCloseTo(impulse.reduce((sum, value, index) => sum + value * (signal[at - index] ?? 0), 0), 4);
});

test("an unknown effect is an error", () => expect(() => change(440, "echoplex", {})).toThrow());
