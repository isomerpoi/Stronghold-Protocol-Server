// Deterministic range-reduced logarithms/exponentials for random-mode simulation.
// Only IEEE-754 arithmetic and the existing integer power are used; browser and server share this file.
import { powi } from './detmath.js';
const LN2 = 0.6931471805599453;
const bits = new DataView(new ArrayBuffer(8));
export function stableLog(value) {
  if (value === 0) return -Infinity;
  if (value < 0 || Number.isNaN(value)) return NaN;
  if (value === Infinity) return Infinity;
  let exponentAdjustment = 0;
  if (value < 2.2250738585072014e-308) { value *= 18014398509481984; exponentAdjustment = -54; }
  bits.setFloat64(0, value, false);
  const high = bits.getUint32(0, false);
  const exponent = ((high >>> 20) & 2047) - 1023 + exponentAdjustment;
  bits.setUint32(0, (high & 0xfffff) | 0x3ff00000, false);
  const mantissa = bits.getFloat64(0, false);
  const ratio = (mantissa - 1) / (mantissa + 1), squared = ratio * ratio;
  let term = ratio, sum = ratio;
  for (let denominator = 3; denominator <= 49; denominator += 2) { term *= squared; sum += term / denominator; }
  return exponent * LN2 + 2 * sum;
}
export const stableLog2 = value => stableLog(value) / LN2;
export function stablePow(value, power) {
  if (Number.isInteger(power)) return powi(value, power);
  if (value === 0 && power > 0) return 0;
  const scaled = power * stableLog(value);
  if (Number.isNaN(scaled)) return NaN;
  if (scaled > 709.782712893384) return Infinity;
  if (scaled < -745.133219101941) return 0;
  const exponent = Math.floor(scaled / LN2 + .5), remainder = scaled - exponent * LN2;
  let term = 1, sum = 1;
  for (let index = 1; index <= 24; index++) { term *= remainder / index; sum += term; }
  // Split the scale near the floating-point endpoints to avoid intermediate overflow/underflow.
  if (exponent > 1023) return (sum * 2) * powi(2, exponent - 1);
  if (exponent < -1022) return (sum * powi(2, -1022)) * powi(2, exponent + 1022);
  return sum * powi(2, exponent);
}
