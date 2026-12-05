// A module Worker with its own response CSP. No fetch: checked content bytes/data arrive from the page.
import { createSimWorker } from '/js/battle/simWorkerRuntime.js';

const dispatch = createSimWorker(
  new URL(globalThis.location.href).searchParams.get('morphsDisplay') === 'v1'
    ? { loadSim: async (...args) => (await import('/js/battle/simLoader-v31uops-f63076510e15-morphs-ea28c85000544c49.js')).loadBrowserSim(...args) }
    : {}
);
// Serialize asynchronous boot/start/control calls; a second command never observes half-installed content.
let queue = Promise.resolve();
globalThis.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { globalThis.postMessage({ id: data.id, value: await dispatch(data.method, data.args) }); }
    catch (e) { globalThis.postMessage({ id: data.id, error: { code: e.code || 'PLUGIN_WORKER_FAILED', message: String(e.message || e).slice(0, 300) } }); }
  });
};
