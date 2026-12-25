const transform = (real: Float64Array, imaginary: Float64Array, inverse: boolean): void => {
  const size = real.length;
  for (let index = 1, mirror = 0; index < size; index++) {
    let bit = size >> 1;
    for (; mirror & bit; bit >>= 1) mirror ^= bit;
    mirror ^= bit;
    if (index < mirror) {
      [real[index], real[mirror]] = [real[mirror]!, real[index]!];
      [imaginary[index], imaginary[mirror]] = [imaginary[mirror]!, imaginary[index]!];
    }
  }
  for (let span = 2; span <= size; span <<= 1) {
    const half = span >> 1;
    const angle = ((inverse ? 2 : -2) * Math.PI) / span;
    const cosines = Float64Array.from({ length: half }, (_, index) => Math.cos(angle * index));
    const sines = Float64Array.from({ length: half }, (_, index) => Math.sin(angle * index));
    for (let start = 0; start < size; start += span) {
      for (let offset = 0; offset < half; offset++) {
        const [low, high] = [start + offset, start + offset + half];
        const turnedReal = real[high]! * cosines[offset]! - imaginary[high]! * sines[offset]!;
        const turnedImaginary = real[high]! * sines[offset]! + imaginary[high]! * cosines[offset]!;
        real[high] = real[low]! - turnedReal;
        imaginary[high] = imaginary[low]! - turnedImaginary;
        real[low]! += turnedReal;
        imaginary[low]! += turnedImaginary;
      }
    }
  }
};

export const convolve = (signal: Float32Array, impulse: Float32Array): Float32Array => {
  const size = 2 ** Math.ceil(Math.log2(impulse.length * 2));
  const step = size - impulse.length + 1;
  const [responseReal, responseImaginary] = [new Float64Array(size), new Float64Array(size)];
  responseReal.set(impulse);
  transform(responseReal, responseImaginary, false);
  const output = new Float32Array(signal.length);
  for (let start = 0; start < signal.length; start += step) {
    const [real, imaginary] = [new Float64Array(size), new Float64Array(size)];
    real.set(signal.subarray(start, start + step));
    transform(real, imaginary, false);
    for (let index = 0; index < size; index++) {
      const value = real[index]! * responseReal[index]! - imaginary[index]! * responseImaginary[index]!;
      imaginary[index] = real[index]! * responseImaginary[index]! + imaginary[index]! * responseReal[index]!;
      real[index] = value;
    }
    transform(real, imaginary, true);
    const end = Math.min(size, signal.length - start);
    for (let index = 0; index < end; index++) output[start + index]! += real[index]! / size;
  }
  return output;
};
