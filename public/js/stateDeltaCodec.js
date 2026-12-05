/**
 * Lossless, bounded JSON delta codec. Transport negotiation, sequence numbers,
 * state ownership and recovery belong to the caller. No game fields are pruned.
 *
 * This file is the source of truth; build-cjs.mjs generates the CJS twin.
 */
const DEFAULT_LIMITS = Object.freeze({
  maxDepth: 64, maxNodes: 100000, maxOps: 4096,
  maxBytes: 4 * 1024 * 1024, maxArrayLength: 100000, minSavings: 0,
});
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const encoder = new TextEncoder();
const fail = reason => { throw new TypeError('Invalid state delta: ' + reason); };

function limitsFor(options) {
  const limits = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (options?.[key] === undefined) continue;
    const n = options[key];
    if (!Number.isSafeInteger(n) || n < (key === 'minSavings' ? 0 : 1) || n > DEFAULT_LIMITS[key] && key !== 'minSavings') fail('invalid limit ' + key);
    limits[key] = n;
  }
  return limits;
}

/** Validate ordinary JSON, without invoking toJSON/getters or walking prototypes. */
function inspect(value, limits) {
  let nodes = 0;
  const ancestors = new Set();
  function walk(current, depth) {
    if (++nodes > limits.maxNodes || depth > limits.maxDepth) fail('state size/depth limit');
    if (current === null || typeof current === 'string' || typeof current === 'boolean') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) fail('non-finite number');
      return;
    }
    if (typeof current !== 'object') fail('non-JSON value');
    if (ancestors.has(current)) fail('cyclic state');
    const array = Array.isArray(current);
    if (!array && Object.getPrototypeOf(current) !== Object.prototype && Object.getPrototypeOf(current) !== null) fail('non-plain object');
    if (Object.getOwnPropertySymbols(current).length) fail('symbol property');
    if (array && current.length > limits.maxArrayLength) fail('array length limit');
    const names = Object.getOwnPropertyNames(current);
    const keys = Object.keys(current);
    if (names.length !== keys.length + (array ? 1 : 0)) fail('non-enumerable property');
    if (array && keys.length !== current.length) fail('sparse or extended array');
    ancestors.add(current);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (array ? key !== String(i) : forbidden.has(key)) fail('unsafe state key');
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor || !own(descriptor, 'value')) fail('accessor property');
      walk(descriptor.value, depth + 1);
    }
    ancestors.delete(current);
  }
  walk(value, 0);
  const json = JSON.stringify(value);
  if (encoder.encode(json).length > limits.maxBytes) fail('serialized size limit');
  return { json, nodes };
}

const isObject = value => value !== null && typeof value === 'object';
const bytes = value => encoder.encode(JSON.stringify(value)).length;
const clone = value => JSON.parse(JSON.stringify(value));

/**
 * A null result means the full next state is smaller (or limits prevent a delta).
 * Both inputs and the returned patch are independent immutable snapshots.
 * Unsupported/non-JSON inputs throw, allowing the caller to retain full frames.
 */
function makePatch(previous, next, options) {
  const limits = limitsFor(options);
  inspect(previous, limits);
  const full = inspect(next, limits);
  let visits = 0;
  function diff(before, after, path) {
    if (++visits > limits.maxNodes) fail('diff work limit');
    if (before === after) return [];
    const replace = () => [['s', path, after]];
    if (!isObject(before) || !isObject(after) || Array.isArray(before) !== Array.isArray(after)) return replace();
    const ops = [];
    if (Array.isArray(after)) {
      for (let i = 0, common = Math.min(before.length, after.length); i < common; i++) {
        ops.push(...diff(before[i], after[i], [...path, i]));
        if (ops.length > limits.maxOps) return replace();
      }
      if (after.length < before.length) ops.push(['l', path, after.length]);
      if (ops.length + Math.max(0, after.length - before.length) > limits.maxOps) return replace();
      for (let i = before.length; i < after.length; i++) ops.push(['s', [...path, i], after[i]]);
    } else {
      for (const key of Object.keys(before)) if (!own(after, key)) ops.push(['d', [...path, key]]);
      for (const key of Object.keys(after)) {
        if (!own(before, key)) ops.push(['s', [...path, key], after[key]]);
        else ops.push(...diff(before[key], after[key], [...path, key]));
        if (ops.length > limits.maxOps) return replace();
      }
    }
    if (!ops.length) return ops;
    const replacement = replace();
    return ops.length <= limits.maxOps && bytes(ops) < bytes(replacement) ? ops : replacement;
  }
  const patch = { v: 1, ops: diff(previous, next, []) };
  if (patch.ops.length > limits.maxOps) return null;
  const json = JSON.stringify(patch);
  const patchSize = encoder.encode(json).length;
  if (patchSize > limits.maxBytes || patchSize + limits.minSavings >= encoder.encode(full.json).length) return null;
  return JSON.parse(json);
}

/**
 * Apply to a detached clone, rejecting unsafe paths, holes and malformed ops.
 * An exception never partially mutates either caller-owned input.
 */
function applyPatch(previous, patch, options) {
  const limits = limitsFor(options);
  const baseline = inspect(previous, limits);
  // The wire payload is bounded before looking at operation paths or values.
  inspect(patch, { ...limits, maxDepth: limits.maxDepth + 4, maxNodes: limits.maxNodes + limits.maxOps * 5, maxArrayLength: Math.max(limits.maxArrayLength, limits.maxOps) });
  if (!patch || Array.isArray(patch) || patch.v !== 1 || Object.keys(patch).length !== 2 || !own(patch, 'v') || !own(patch, 'ops') || !Array.isArray(patch.ops) || patch.ops.length > limits.maxOps) fail('patch envelope');
  let result = JSON.parse(baseline.json);
  let copiedNodes = baseline.nodes;
  function segment(container, key, final, operation) {
    if (!isObject(container)) fail('path traverses scalar');
    if (Array.isArray(container)) {
      if (!Number.isSafeInteger(key) || key < 0 || key > container.length || key >= limits.maxArrayLength || !final && key === container.length) fail('array index');
      if (final && operation !== 's' && key === container.length) fail('missing array index');
    } else {
      if (typeof key !== 'string' || forbidden.has(key)) fail('unsafe object path');
      if ((!final || operation !== 's') && !own(container, key)) fail('missing object key');
    }
    if (!final && !own(container, key)) fail('inherited path');
  }
  for (const op of patch.ops) {
    if (!Array.isArray(op) || !['s', 'd', 'l'].includes(op[0]) || op.length !== (op[0] === 'd' ? 2 : 3) || !Array.isArray(op[1])) fail('operation shape');
    const [kind, path, value] = op;
    if (path.length > limits.maxDepth) fail('path depth');
    let parent = null, target = result;
    for (let i = 0; i < path.length; i++) {
      parent = target;
      segment(parent, path[i], i === path.length - 1, kind);
      target = parent[path[i]];
    }
    if (kind === 's') {
      const inspected = inspect(value, { ...limits, maxDepth: limits.maxDepth - path.length });
      copiedNodes += inspected.nodes;
      if (copiedNodes > limits.maxNodes * 4) fail('copy work limit');
      const copy = JSON.parse(inspected.json);
      if (!path.length) result = copy;
      else if (Array.isArray(parent)) parent[path[path.length - 1]] = copy;
      else Object.defineProperty(parent, path[path.length - 1], { value: copy, writable: true, enumerable: true, configurable: true });
    } else if (kind === 'd') {
      if (!path.length || Array.isArray(parent)) fail('delete requires object property');
      delete parent[path[path.length - 1]];
    } else {
      if (!Array.isArray(target) || !Number.isSafeInteger(value) || value < 0 || value > target.length) fail('array truncation');
      target.length = value;
    }
  }
  inspect(result, limits);
  return result;
}

export { DEFAULT_LIMITS, makePatch, applyPatch };
