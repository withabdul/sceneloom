import { convolve } from "./convolution.ts";
import { getAudioFxDef, normalizeAudioFxParams, synthesizeReverbImpulse, WORKLET_PROCESSOR_FACTORIES, type SoundParams } from "../../vendor/hyperframes-effects/sound.js";

export const SOUND_RATE = 48_000;
export type Planes = Float32Array[];
export type Knob = (sample: number) => number;

interface Controls {
  params: SoundParams;
  knob(name: string): Knob;
}

type Unit = (input: Planes, controls: Controls) => Planes;

const BLOCK = 128;
const MODULATION_STEP = 16;
const PHASER_STAGES = 6;
const SMOOTHEST_Q = 0.7071;

export const linear = (decibels: number): number => 10 ** (decibels / 20);

const each = (input: Planes, work: (source: Float32Array, output: Float32Array) => void): Planes =>
  input.map((source) => {
    const output = new Float32Array(source.length);
    work(source, output);
    return output;
  });

export const scaled = (input: Planes, level: Knob): Planes =>
  each(input, (source, output) => {
    for (let sample = 0; sample < source.length; sample++) output[sample] = source[sample]! * level(sample);
  });

export const mixed = (wet: Planes, dry: Planes, wetLevel: Knob, dryLevel: Knob): Planes =>
  wet.map((plane, channel) => plane.map((value, sample) => value * wetLevel(sample) + dry[channel]![sample]! * dryLevel(sample)));

type Coefficients = [number, number, number, number, number];
type Shape = (cosine: number, sine: number, q: number, gain: number) => [number, number, number, number, number, number];

const shelf = (direction: 1 | -1): Shape => (cosine, sine, _, gain) => {
  const level = 10 ** (gain / 40);
  const bend = Math.sqrt(level) * sine * Math.SQRT2;
  const turn = direction * cosine;
  return [
    level * (level + 1 - (level - 1) * turn + bend), 2 * direction * level * (level - 1 - (level + 1) * turn), level * (level + 1 - (level - 1) * turn - bend),
    level + 1 + (level - 1) * turn + bend, -2 * direction * (level - 1 + (level + 1) * turn), level + 1 + (level - 1) * turn - bend,
  ];
};

const SHAPES: Record<string, Shape> = {
  highpass: (cosine, sine, q) => {
    const alpha = sine / (2 * linear(q));
    return [(1 + cosine) / 2, -(1 + cosine), (1 + cosine) / 2, 1 + alpha, -2 * cosine, 1 - alpha];
  },
  lowpass: (cosine, sine, q) => {
    const alpha = sine / (2 * linear(q));
    return [(1 - cosine) / 2, 1 - cosine, (1 - cosine) / 2, 1 + alpha, -2 * cosine, 1 - alpha];
  },
  peaking: (cosine, sine, q, gain) => {
    const [alpha, level] = [sine / (2 * q), 10 ** (gain / 40)];
    return [1 + alpha * level, -2 * cosine, 1 - alpha * level, 1 + alpha / level, -2 * cosine, 1 - alpha / level];
  },
  allpass: (cosine, sine, q) => {
    const alpha = sine / (2 * q);
    return [1 - alpha, -2 * cosine, 1 + alpha, 1 + alpha, -2 * cosine, 1 - alpha];
  },
  lowshelf: shelf(1),
  highshelf: shelf(-1),
};

const coefficients = (shape: Shape, frequency: number, q: number, gain: number): Coefficients => {
  const angle = Math.PI * Math.min(0.9999, Math.max(0, frequency / (SOUND_RATE / 2)));
  const [b0, b1, b2, a0, a1, a2] = shape(Math.cos(angle), Math.sin(angle), q, gain);
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
};

const biquad = (input: Planes, name: string, frequency: Knob, q: Knob, gain: Knob, step = BLOCK): Planes =>
  each(input, (source, output) => {
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    let held = [NaN, NaN, NaN];
    let [b0, b1, b2, a1, a2]: Coefficients = [1, 0, 0, 0, 0];
    for (let sample = 0; sample < source.length; sample++) {
      if (sample % step === 0) {
        const wanted = [frequency(sample), q(sample), gain(sample)];
        if (wanted.some((value, index) => value !== held[index])) [b0, b1, b2, a1, a2] = coefficients(SHAPES[name]!, wanted[0]!, wanted[1]!, wanted[2]!);
        held = wanted;
      }
      const x = source[sample]!;
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      output[sample] = y;
    }
  });

const onePole = (input: Planes, name: string, frequency: number): Planes => {
  const k = Math.tan((Math.PI * frequency) / SOUND_RATE);
  const [b0, b1] = name === "highpass" ? [1 / (1 + k), -1 / (1 + k)] : [k / (1 + k), k / (1 + k)];
  const a1 = (k - 1) / (k + 1);
  return each(input, (source, output) => {
    let [x1, y1] = [0, 0];
    for (let sample = 0; sample < source.length; sample++) {
      y1 = b0 * source[sample]! + b1 * x1 - a1 * y1;
      x1 = source[sample]!;
      output[sample] = y1;
    }
  });
};

const filter = (name: string): Unit => (input, { params, knob }) =>
  params.poles !== undefined && String(params.poles) === "1" ? onePole(input, name, Number(params.frequency)) : biquad(input, name, knob("frequency"), knob("q"), knob("gain"));

const processor = (name: string): Unit => {
  const create = WORKLET_PROCESSOR_FACTORIES.find(([known]) => known === name)![1];
  return (input, { params }) => {
    const unit = create(SOUND_RATE, params);
    const output = input.map((plane) => new Float32Array(plane.length));
    for (let start = 0; start < input[0]!.length; start += BLOCK) {
      const padded = input.map((plane) => {
        const block = new Float32Array(BLOCK);
        block.set(plane.subarray(start, start + BLOCK));
        return block;
      });
      const result = input.map(() => new Float32Array(BLOCK));
      unit.process(padded, result);
      output.forEach((plane, channel) => plane.set(result[channel]!.subarray(0, plane.length - start), start));
    }
    return output;
  };
};

const limited = (x: number, inside: number): number => (Math.abs(x) >= 1 ? Math.sign(x) : inside);

const CURVES: Record<string, (x: number) => number> = {
  tanh: Math.tanh,
  atan: (x) => (2 / Math.PI) * Math.atan((Math.PI / 2) * x),
  cubic: (x) => limited(x, x - x ** 3 / 3),
  exp: (x) => Math.sign(x) * (1 - Math.exp(-Math.abs(x))),
  alg: (x) => x / Math.sqrt(1 + x * x),
  quintic: (x) => limited(x, x - x ** 5 / 5),
  sin: (x) => limited(x, Math.sin((Math.PI / 2) * x)),
  erf: (x) => Math.tanh(1.20211 * x),
  hard: (x) => limited(x, x),
};

const saturate: Unit = (input, { params, knob }) => {
  const curve = CURVES[String(params.type)] ?? Math.tanh;
  const threshold = linear(Number(params.threshold));
  const output = knob("output");
  return each(input, (source, result) => {
    for (let sample = 0; sample < source.length; sample++) {
      result[sample] = curve(Math.max(-1, Math.min(1, source[sample]!)) / threshold) * threshold * linear(output(sample));
    }
  });
};

const delayed = (input: Planes, time: Knob, feedback: Knob, shortest: number): Planes =>
  each(input, (source, output) => {
    const line = new Float32Array(source.length);
    for (let sample = 0; sample < source.length; sample++) {
      const position = sample - Math.max(shortest, time(sample) * SOUND_RATE);
      const whole = Math.floor(position);
      const share = position - whole;
      const late = position < 0 ? 0 : line[whole]! * (1 - share) + (share ? (line[whole + 1] ?? 0) * share : 0);
      output[sample] = late;
      line[sample] = source[sample]! + late * feedback(sample);
    }
  });

const none: Knob = () => 0;
const full: Knob = () => 1;
const rest = (level: Knob): Knob => (sample) => 1 - level(sample);

const wobble = (speed: Knob, length: number, wave: (phase: number) => number): Float32Array => {
  let phase = 0;
  return Float32Array.from({ length }, (_, sample) => {
    const value = wave(phase);
    phase = (phase + speed(sample) / SOUND_RATE) % 1;
    return value;
  });
};

const sine = (phase: number): number => Math.sin(2 * Math.PI * phase);
const triangle = (phase: number): number => 4 * Math.abs(((phase + 0.75) % 1) - 0.5) - 1;

const delay: Unit = (input, { knob }) => {
  const [time, feedback, mix] = [knob("time"), knob("feedback"), knob("mix")];
  return mixed(delayed(input, (sample) => Math.min(5, time(sample) / 1000), feedback, BLOCK), input, mix, rest(mix));
};

const chorus: Unit = (input, { knob }) => {
  const [late, depth, mix] = [knob("delay"), knob("depth"), knob("mix")];
  const swing = wobble(knob("speed"), input[0]!.length, sine);
  return mixed(delayed(input, (sample) => Math.max(0, late(sample) + depth(sample) * swing[sample]!) / 1000, none, 0), input, mix, rest(mix));
};

const phaser: Unit = (input, { params, knob }) => {
  const centre = 1000 / Math.max(0.1, Number(params.delay));
  const swing = wobble(knob("speed"), input[0]!.length, String(params.type) === "1" ? sine : triangle);
  const frequency: Knob = (sample) => centre * (1 + Number(params.decay) * swing[sample]!);
  const dry = scaled(input, knob("in_gain"));
  let wet = dry;
  for (let stage = 0; stage < PHASER_STAGES; stage++) wet = biquad(wet, "allpass", frequency, () => SMOOTHEST_Q, none, MODULATION_STEP);
  return scaled(mixed(wet, dry, full, full), knob("out_gain"));
};

const reverb: Unit = (input, { params, knob }) => {
  const impulse = synthesizeReverbImpulse(SOUND_RATE, Number(params.size), Number(params.damping));
  return mixed(input.map((plane) => convolve(plane, impulse)), input, knob("wet"), knob("dry"));
};

const UNITS: Record<string, Unit> = {
  "gain-node": (input, { knob }) => {
    const gain = knob("gain");
    return scaled(input, (sample) => linear(gain(sample)));
  },
  ...Object.fromEntries(["peaking", "lowshelf", "highshelf", "highpass", "lowpass"].map((name) => [`biquad-${name}`, filter(name)])),
  ...Object.fromEntries(WORKLET_PROCESSOR_FACTORIES.map(([name]) => [name.replace("hf-", "worklet-"), processor(name)])),
  waveshaper: saturate,
  "delay-feedback": delay,
  "chorus-lfo": chorus,
  "allpass-phaser": phaser,
  convolver: reverb,
};

export const applyUnit = (input: Planes, type: string, given: SoundParams | undefined, laneFor: (name: string, scale: "linear" | "log") => Knob | null): Planes => {
  const definition = getAudioFxDef(type)!;
  const params = normalizeAudioFxParams(type, given);
  const knob = (name: string): Knob => {
    const scale = definition.params.find(({ key }) => key === name)?.scale ?? "linear";
    const value = Number(params[name] ?? 0);
    return laneFor(name, scale) ?? (() => value);
  };
  return UNITS[definition.web]!(input, { params, knob });
};
