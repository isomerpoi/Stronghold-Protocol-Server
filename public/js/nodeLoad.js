// hongkong is the 4-vCPU Guangzhou core; the other nodes have 2 vCPUs (the federation advertises capacity.cpus).
// Prefer free capacity for NEW rooms; never move a room.
export function creationLoad(node) {
  const advertised = Number(node.capacity?.cpus);
  const capacity = Number.isFinite(advertised) && advertised > 0
    ? advertised / 2 : node.id === 'hongkong' ? 2 : 1;
  // Shanghai primary preference applies only to new rooms while pressure is low.
  const preferred = ['server5','server6'].includes(node.id) && (node.pressure?.cpuPercent || 0) < 60 && (node.pressure?.loopLagMs || 0) < 40 ? 40 : 0;
  return -preferred + (node.pressure?.cpuPercent || 0) * 2
    + (node.online || 0) / capacity * 2
    + Math.max(0, (node.pressure?.memoryPercent || 0) - 80) * 3
    + (node.pressure?.loopLagMs || 0);
}

// Nodes admitted for new rooms / queues: available and not held back by the federation's pressure hysteresis
// (older federation replies carry no `eligible`: every available node counts). All busy: fall back to all available.
export function admittedNodes(nodes = []) {
  const live = nodes.filter(n => n.available);
  const admitted = live.filter(n => n.eligible !== false);
  return admitted.length ? admitted : live;
}

function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

// Quick match: identical criteria must meet on one node. Weighted rendezvous hashing over the admitted nodes:
// every client reading the same lobby snapshot picks the same node, keys spread by capacity, and when a node
// leaves or returns only the keys it owns move.
export function queueNode(key, nodes) {
  let best = null, bestScore = -Infinity;
  for (const n of admittedNodes(nodes)) {
    const weight = Math.max(1, Number(n.capacity?.cpus) || (n.id === 'hongkong' ? 4 : 2));
    const u = (hash32(key + '|' + n.id) + 0.5) / 4294967296;
    const score = -weight / Math.log(u);
    if (score > bestScore) { best = n.id; bestScore = score; }
  }
  return best;
}
