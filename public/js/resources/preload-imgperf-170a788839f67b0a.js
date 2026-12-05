import { preloadGuichengMaps, preloadGuichengProfile, preloadRequiredGuicheng, preloadGeneralPacks, hasGuichengReceipt } from '/js/resources/guichengMaps.js';
import { cacheOnlineResources } from '/js/resources/onlineCache.js';
import { loadCdnConfig, cdnResource, waitCdnWorker } from '/js/resources/cdn.js';
import { resourceContext, resetResourceContext, DOWNLOAD_LOCK } from '/js/resources/index.js';
import { activateResourceWorker } from '/js/resources/worker.js';
import { importedReceipt, importResourcePack, sha256 } from '/js/resources/bundle.js';
import { CACHE_NAME, absoluteUrl, indexUrl, isQuotaError, checkAbort } from '/js/resources/common.js';

export class PreloadEngine {
  constructor({ context = resourceContext, worker = activateResourceWorker, timers = globalThis, now = Date.now } = {}) {
    Object.assign(this, { context, worker, timers, now });
    this.proofSerial = 0;this.proofAttempts = 0;this.proofStatus = 'idle';this.proofTimer = null;
    this.selectedProfile = this.profile = 'full';this.status = 'idle';this.stage = '';
    this.totalCount = this.doneCount = this.checkedCount = this.doneBytes = this.totalBytes = 0;
    this.speedBps = 0;this.currentFile = '';this.lastError = null;
    this.cachedProfiles = { core: false, full: false };this.workerReady = false;
    this.required = true;this.bundled = false;this.listeners = new Set();this.finished = Promise.resolve();
    this.controller = null;this.net = null;this.manifest = null;this.admitted = false;this.onlineMode = false;
  }
  get fullReady() { return (this.onlineMode || this.cachedProfiles.full) && this.workerReady && this.admitted; }
  get entryReady() { return this.fullReady; }
  subscribe(fn) { this.listeners.add(fn);return () => this.listeners.delete(fn); }
  notify() { for (const fn of [...this.listeners]) fn(this); }
  require() { this.required = true; }
  useBundledAssets() { this.lastError = '必须导入 QQ 群提供的完整资源包';this.notify(); }
  bindNetwork(net) {
    if (this.net) return;
    this.net = net;
    net.on('resource.challenge', msg => {
      this.cancelProof();this.challenge = msg;this.challengeReceivedAt = this.now();this.admitted = false;
      this.prove();this.notify();
    });
    net.on('resource.accepted', msg => {
      if (this.controller || msg.version !== this.manifest?.version) return;
      this.cancelProof();this.admitted = true;this.lastError = null;this.proofStatus = 'accepted';
      this.proofAttempts = 0;this.proofForceCdn = false;
      if (this.cachedProfiles.full) this.stage = '资源已缓存，服务器验证完成';
      this.notify();
    });
    net.on('resource.rejected', msg => {
      if (this.controller) return; // Ignore acknowledgements from before the current cache task.
      this.cancelProof();this.admitted = false;this.challenge = null;
      if (msg.version !== this.manifest?.version) this.failProof('资源版本已更新，请刷新页面后重试');
      else {
        // A matching header cannot prove the cached body is intact. Repair only the next three samples.
        this.proofForceCdn = true;this.proofStatus = 'waiting';
        this.stage = '正在重新校验资源样本…';this.scheduleProof();this.notify();
      }
    });
    net.on('status', s => {
      // Sending hello changes connected -> handshaking on the SAME socket; admission is still valid there.
      if (!['connected','online','handshaking'].includes(s.status)) {
        this.cancelProof();this.admitted = false;this.challenge = null;this.proofAttempts = 0;this.proofStatus = 'idle';this.notify();
      } else if (!this.admitted && (this.onlineMode || this.cachedProfiles.full)) this.prove();
    });
  }

  canProve() {
    // A challenge may arrive as resource.reset starts a local import. Keep it for after all writes finish.
    return !this.controller && !this.admitted && !!(this.onlineMode || this.cachedProfiles.full) && this.workerReady &&
      this.net && ['connected','online','handshaking'].includes(this.net.status);
  }

  cancelProof() {
    this.proofSerial++;
    this.proofController?.abort();this.proofController = null;this.proving = false;
    if (this.proofTimer != null) this.timers.clearTimeout(this.proofTimer);
    this.proofTimer = null;
  }

  failProof(message) {
    this.cancelProof();this.proofStatus = 'error';this.lastError = message;this.notify();
  }

  scheduleProof(delay = 10000) {
    if (!this.canProve() || this.proofTimer != null || this.proofStatus === 'error') return;
    this.proofTimer = this.timers.setTimeout(() => {
      this.proofTimer = null;
      if (!this.canProve()) return;
      if (this.proving) { this.scheduleProof();return; }
      // A request can be lost/rate-limited; a proof acknowledgement can also be missing. Obtain a fresh challenge.
      this.proofStatus = 'waiting';this.challenge = null;this.prove();
    }, delay);
  }

  retryAdmission() {
    // Repeated Start clicks must not cancel a healthy proof already in flight.
    if (this.proving || (this.proofTimer != null && this.proofStatus !== 'error')) return this.prove();
    this.cancelProof();this.proofAttempts = 0;this.proofStatus = 'idle';this.lastError = null;
    this.challenge = null;this.prove();this.notify();
  }

  async prove() {
    if (!this.canProve() || this.proofStatus === 'error') return;
    this.scheduleProof();
    if (this.proving || this.proofStatus === 'submitted') return;
    if (this.proofAttempts >= 6) {
      this.failProof('资源缓存已保留，但服务器验证未完成，请点击“重新验证”重试');return;
    }
    const challenge = this.challenge;
    const expired = this.net.clockSynced && typeof this.net.serverNow === 'function'
      ? challenge?.expiresAt < this.net.serverNow() + 1000
      : this.now() - (this.challengeReceivedAt || 0) > 240000;
    if (!challenge || expired) {
      this.proofAttempts++;this.proofStatus = 'waiting';
      if (this.cachedProfiles.full) this.stage = '资源已缓存，正在等待服务器验证…';
      this.net.sendResourceMessage({ t:'resource.challenge.request' });this.notify();return;
    }
    if (challenge.version !== this.manifest?.version) {
      this.failProof('资源版本已更新，请刷新页面后重试');return;
    }
    if (!Array.isArray(challenge.files) || challenge.files.length !== 3) {
      this.failProof('服务器资源验证请求异常，请点击“重新验证”重试');return;
    }
    this.proofAttempts++;this.proving = true;this.proofStatus = 'verifying';
    if (this.cachedProfiles.full) this.stage = '资源已缓存，正在校验服务器抽查样本…';
    this.notify();
    const serial = ++this.proofSerial, controller = new AbortController();
    this.proofController = controller;
    const signal = controller.signal;
    let timeout;
    try {
      const collect = async () => {
        const cache = await caches.open(CACHE_NAME), proofs = [];
        checkAbort(signal);
        for (const path of challenge.files) {
          const file = this.manifest.files.find(f => f.url === path);
          if (!file) throw new Error('资源验证清单不匹配，请刷新页面后重试');
          let response = this.proofForceCdn ? null : await cache.match(absoluteUrl(path));
          checkAbort(signal);
          if (response?.headers.get('X-SP-Resource-Hash') !== file.hash) response = null;
          if (!response) {
            await loadCdnConfig();checkAbort(signal);await waitCdnWorker(signal);checkAbort(signal);
            this.onlineMode = true;response = await cdnResource(path, { signal });checkAbort(signal);
            try { await cache.put(absoluteUrl(path), response.clone()); } catch {}
          }
          const digest = await sha256(await response.arrayBuffer());checkAbort(signal);
          proofs.push(await sha256(new TextEncoder().encode(`${challenge.nonce}\n${path}\n${digest}`)));
          checkAbort(signal);
        }
        return proofs;
      };
      const deadline = new Promise((resolve,reject) => {
        timeout = this.timers.setTimeout(() => {
          const error = new DOMException('资源样本验证超时，请点击“重新验证”重试', 'TimeoutError');
          controller.abort(error);reject(error);
        }, 90000);
        signal.addEventListener('abort', () => reject(signal.reason), { once:true });
      });
      const proofs = await Promise.race([collect(), deadline]);
      if (this.proofSerial !== serial || this.challenge !== challenge || !this.canProve()) return;
      if (this.net.sendResourceMessage({ t:'resource.proof', nonce:challenge.nonce, version:challenge.version, proofs })) {
        this.proofStatus = 'submitted';
        if (this.cachedProfiles.full) this.stage = '资源已缓存，正在等待服务器确认…';
      }
    } catch (err) {
      if (this.proofSerial === serial && this.proofStatus !== 'accepted') {
        if (this.warming && this.proofAttempts < 6) {
          this.proofStatus = 'waiting';
          this.challenge = null;
        } else {
          this.failProof(err.message || '资源验证暂未完成，请重试');
        }
      }
    } finally {
      this.timers.clearTimeout(timeout);
      if (this.proofSerial === serial) {
        this.proving = false;this.proofController = null;this.notify();this.scheduleProof();
      }
    }
  }

  selectProfile() { return this.finished; }
  async preloadGuicheng() {
    if (this.mapWarming) return;
    this.mapWarming = true;
    this.mapError = null;
    this.notify();
    try {
      await preloadGuichengMaps((done, total) => {
        this.mapDone = done;
        this.mapTotal = total;
        this.notify();
      });
      this.mapsReady = true;
    } catch (error) {
      this.mapError = error.message || '规程地图预载失败，请重试';
    } finally {
      this.mapWarming = false;
      this.notify();
    }
  }

  loadRequiredGuicheng() {
    if (this.requiredGuichengReady) return Promise.resolve(true);
    if (this.requiredGuichengPromise) return this.requiredGuichengPromise;
    const signal = new AbortController().signal;
    let lastNotice = 0;
    this.requiredGuichengWarming = true;
    this.requiredGuichengError = null;
    this.notify();
    this.requiredGuichengPromise = preloadRequiredGuicheng({
      fetchPart: (url, onBytes, size) => this.fetchPart(url, signal, 20000, onBytes, size),
      onProgress: progress => {
        this.requiredGuichengProgress = progress;
        const now = this.now();
        if (now - lastNotice >= 200) { lastNotice = now; this.notify(); }
      },
    }).then(() => {
      this.requiredGuichengReady = this.artReady = this.mapsReady = true;
      return true;
    }).catch(error => {
      this.requiredGuichengError = isQuotaError(error) ? '浏览器缓存空间不足，请腾出空间后继续预载' :
        `${error.message || '规程预载失败'}，已完成的文件会保留`;
      return false;
    }).finally(() => {
      this.requiredGuichengPromise = null;
      this.requiredGuichengWarming = false;
      this.notify();
    });
    return this.requiredGuichengPromise;
  }

  async preloadGuichengArt() {
    if (this.artWarming) return;
    this.artWarming = true;
    this.artError = null;
    this.notify();
    try {
      await preloadGuichengProfile('art', (done, total) => {
        this.artDone = done;
        this.artTotal = total;
        this.notify();
      });
      this.artReady = true;
    } catch (error) {
      this.artError = error.message || '规程素材预载失败，请重试';
    } finally {
      this.artWarming = false;
      this.notify();
    }
  }

  preloadOnline() {
    if (this.warmPromise) {
      if (this.requiredGuichengError && !this.requiredGuichengWarming) void this.loadRequiredGuicheng();
      return this.warmPromise;
    }
    const controller = new AbortController();
    const signal = controller.signal;
    try { globalThis.navigator?.storage?.persist?.().catch(() => {}); } catch {}
    this.warming = true;
    this.warmError = null;
    this.warmFailures = [];
    this.notify();
    const runGeneral = async () => {
      if (!(this.workerReady && this.manifest && !this.lastError) && !await this.checkEntry()) {
        throw new Error(this.lastError || '在线资源连接失败');
      }
      const ctx = await this.context();
      if (this.warmComplete || this.cachedProfiles.full) { this.warmComplete = true; return; }
      let lastNotice = 0;
      const onProgress = progress => {
        this.generalProgress = progress;
        const now = this.now();
        if (now - lastNotice >= 200) { lastNotice = now; this.notify(); }
      };
      const job = async () => {
        if (await importedReceipt(ctx.manifest)) return;
        if (typeof DecompressionStream === 'function') {
          await preloadGeneralPacks(ctx.manifest, {
            fetchPart: (url, report, size) => this.fetchPart(url, signal, 20000, report, size, 'low', true), onProgress,
          });
        } else {
          const result = await cacheOnlineResources(ctx.manifest, { signal, onProgress: p => onProgress({
            count: p.count, totalFiles: ctx.manifest.files.length, cached: 0, total: 0, inFlight: 0,
          }) });
          if (!result.complete) throw new Error('部分通用资源未下载');
        }
      };
      if (navigator.locks?.request) await navigator.locks.request(DOWNLOAD_LOCK, { signal }, job);
      else await job();
      this.warmComplete = true;
    };
    this.warmPromise = Promise.resolve().then(async () => {
      // Finish required Guicheng + entry admission FIRST so the Start button unlocks at full speed,
      // then stream optional 459 MB general packs politely in the background without starving <img> loads.
      const entryInit = (this.workerReady && this.manifest && !this.lastError)
        ? Promise.resolve(true)
        : this.checkEntry();
      await Promise.allSettled([entryInit, this.loadRequiredGuicheng()]);
      try {
        await runGeneral();
      } catch (reason) {
        this.warmError = reason?.message || '通用资源预载失败';
      }
      return this.warmComplete && this.requiredGuichengReady === true;
    }).finally(() => {
      this.warming = false;
      this.warmPromise = null;
      this.notify();
    });
    return this.warmPromise;
  }

  /** Fetch bounded byte ranges and keep verified download offsets across reconnects. */
  async fetchPart(url, signal, idleMs, onBytes, expected, priority = 'auto', polite = false) {
    if (!Number.isSafeInteger(expected) || expected < 1) throw new Error('资源包分片大小未知');
    this.partTransfers ??= new Map();
    let transfer = this.partTransfers.get(url);
    if (!transfer || transfer.expected !== expected) transfer = { expected, chunks: [], have: 0 };
    this.partTransfers.set(url, transfer);
    const chunks = transfer.chunks;
    const idleTimeout = Math.max(1000, Math.min(idleMs, 10000));
    const stepBytes = polite ? 256 * 1024 : 1024 * 1024;
    let have = transfer.have, idleRetries = 0;
    if (have) onBytes(have, false);
    while (have < expected) {
      checkAbort(signal);
      if (polite) {
        const hasPendingImages = () => {
          try {
            const imgs = globalThis.document?.images;
            if (!imgs) return false;
            for (let i = 0; i < imgs.length; i++) {
              const im = imgs[i];
              if (!im.complete && (im.src || im.currentSrc) && im.loading !== 'lazy') return true;
            }
          } catch {}
          return false;
        };
        let yields = 0;
        while (yields < 4 && hasPendingImages()) {
          yields++;
          await new Promise(resolve => this.timers.setTimeout(resolve, 200));
          checkAbort(signal);
        }
        if (!yields && have > 0) {
          await new Promise(resolve => this.timers.setTimeout(resolve, 35));
          checkAbort(signal);
        }
      }
      this.partTransfers.set(url, transfer);
      const before = have;
      let end = Math.min(expected, have + stepBytes);
      const ctrl = new AbortController();
      let failRead;
      const deadline = new Promise((_, reject) => { failRead = reject; });
      deadline.catch(() => {});
      const relay = () => {
        const error = signal.reason || new DOMException('预载已暂停', 'AbortError');
        ctrl.abort(error); failRead(error);
      };
      const expire = () => {
        const error = new Error('分包连接超时');
        ctrl.abort(error); failRead(error);
      };
      signal.addEventListener('abort', relay, { once: true });
      let timer = this.timers.setTimeout(expire, idleTimeout);
      // A trickling connection must also reconnect, even if it never becomes completely idle.
      const lease = this.timers.setTimeout(expire, 45000);
      let reader, retryError;
      try {
        const response = await Promise.race([fetch(url, {
          signal: ctrl.signal, headers: { Range: `bytes=${have}-${end - 1}` },
          cache: 'no-store', priority,
        }), deadline]);
        if (response.status === 200) {
          // A server without Range support can still supply a complete, hash-checked pack.
          if (have) { chunks.length = 0; have = 0; onBytes(0, true); }
          end = expected;
        } else if (response.status === 416 && have) {
          chunks.length = 0; have = 0; onBytes(0, true);
          throw new Error('分包断点失效，正在重新连接');
        } else if (response.status !== 206) throw new Error('HTTP ' + response.status);
        if (response.status === 206 && response.headers.get('Content-Range') !== `bytes ${have}-${end - 1}/${expected}`) {
          throw new Error('分包断点响应不符');
        }
        const length = response.headers.get('Content-Length');
        if (length !== null && Number(length) !== end - have) throw new Error('分包大小不符');
        reader = response.body.getReader();
        while (have < end) {
          const { done, value } = await Promise.race([reader.read(), deadline]);
          if (done) throw new Error('分包传输提前结束');
          if (!value.length) continue;
          if (have + value.length > end) throw new Error('分包大小不符');
          chunks.push(value);
          have += value.length;
          onBytes(value.length, false);
          this.timers.clearTimeout(timer);
          timer = this.timers.setTimeout(expire, idleTimeout);
        }
        idleRetries = 0;
      } catch (error) {
        if (signal.aborted) throw signal.reason || error;
        if (/大小不符|断点响应不符|^HTTP 4/.test(error.message) && !/^HTTP (408|429)$/.test(error.message)) {
          this.partTransfers.delete(url);
          throw error;
        }
        idleRetries = have > before ? 0 : idleRetries + 1;
        if (idleRetries >= 2) {
          error.retryable = true;
          throw error;
        }
        retryError = error;
      } finally {
        ctrl.abort();
        void reader?.cancel().catch(() => {});
        if (this.partTransfers.get(url) === transfer) {
          transfer.have = have;
          if (!have) this.partTransfers.delete(url);
        }
        this.timers.clearTimeout(timer);
        this.timers.clearTimeout(lease);
        signal.removeEventListener('abort', relay);
      }
      if (retryError) {
        await new Promise((resolve, reject) => {
          const abort = () => {
            this.timers.clearTimeout(wait);
            signal.removeEventListener('abort', abort);
            reject(signal.reason || new DOMException('预载已暂停', 'AbortError'));
          };
          const wait = this.timers.setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
          }, 500 * 2 ** idleRetries);
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        });
      }
    }
    this.partTransfers.delete(url);
    return new Blob(chunks);
  }

  /** Start the offline cache; retry once, and never block play when it refuses to take over. */
  async ensureWorker(signal) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        this.stage = '正在准备离线缓存（首次约 10~30 秒）…';
        this.notify();
        await this.worker(signal);
        await waitCdnWorker(signal);
        this.workerReady = true;
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        this.workerReady = false;
        try {
          const regs = globalThis.navigator && navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
          for (const r of regs) await r.unregister();
        } catch {}
      }
    }
    // Still usable: everything is already in the cache, the page just fetches from the CDN instead.
    this.stage = '离线缓存未就绪，已改用在线加载（不影响游戏）';
    this.notify();
    return false;
  }

  start() { return this.checkEntry(); }
  resume() { return this.checkEntry(); }
  checkFull() { return this.checkEntry({ full: true }); }
  async checkEntry({ full = false } = {}) {
    await this.finished;
    if (this.controller) return this.finished;
    return this.task(async signal => {
      const ctx = await this.context();if (!ctx.store) throw new Error(ctx.error || ctx.unsupported || '资源清单不可用');
      this.manifest = ctx.manifest;this.totalCount = ctx.manifest.files.length;this.totalBytes = ctx.manifest.totalBytes;
      try { globalThis.navigator?.storage?.persist?.().catch(() => {}); } catch {}
      this.cachedProfiles = { core: false, full: false };this.admitted = false;
      this.onlineMode = false;
      const gcSummary = await hasGuichengReceipt();
      if (gcSummary) {
        this.requiredGuichengProgress = gcSummary;
        this.requiredGuichengReady = this.artReady = this.mapsReady = true;
      }
      if (!await importedReceipt(ctx.manifest)) {
        this.stage = '正在连接在线资源 CDN…';this.notify();
        await loadCdnConfig();checkAbort(signal);
        this.stage='正在准备离线缓存（首次约 10~30 秒）…';this.notify();await this.ensureWorker(signal);checkAbort(signal);
        this.workerReady = true;this.onlineMode = true;this.status = 'online';
        this.stage = '在线资源已连接，进入游戏后按需加载';this.prove();return true;
      }
      // The receipt is written only after every imported file passed hashing and saving.
      // Reuse its matching index without reading thousands of resource bodies again.
      const cache = await caches.open(CACHE_NAME);
      let index;try { index = await (await cache.match(indexUrl()))?.json(); } catch {}
      const indexReady = index?.version === 1 && index.manifest === ctx.manifest.version &&
        ctx.manifest.files.every(f => index.files?.[absoluteUrl(f.url)] === f.hash);
      if (!full && indexReady) {
        checkAbort(signal);this.stage = '正在复用已校验资源记录…';
        await this.ensureWorker(signal);checkAbort(signal);this.workerReady = true;
        this.doneCount = this.totalCount;this.doneBytes = this.totalBytes;
        this.cachedProfiles = { core: true, full: true };this.status = 'completed';this.prove();return true;
      }
      const state = await ctx.store.status({ signal, sample: 400, onProgress: p => {
        this.checkedCount = p.checked;this.doneCount = p.count;this.doneBytes = p.bytes;
        this.stage = `正在检查已导入资源 ${p.checked}/${this.totalCount}…`;this.notify();
      }});
      this.cachedProfiles.full = state.complete && state.count === this.totalCount;
      this.cachedProfiles.core = this.cachedProfiles.full;
      if (!this.cachedProfiles.full) { await loadCdnConfig();this.stage='正在准备离线缓存（首次约 10~30 秒）…';this.notify();await this.ensureWorker(signal);this.workerReady = true;this.onlineMode = true;this.status = 'online';this.prove();return true; }
      await this.ensureWorker(signal);this.workerReady = true;this.status = 'completed';this.prove();return true;
    });
  }
  importFile(file) {
    this.importFileName = file?.name || '';
    this.warmComplete = false;this.warmError = null;this.warmFailures = [];this.warmDone = this.warmTotal = 0;
    this.pause();const previous = this.finished;
    this.finished = previous.then(() => this.task(async signal => {
      const ctx = await this.context();if (!ctx.store) throw new Error(ctx.error || ctx.unsupported || '资源清单不可用');
      this.manifest = ctx.manifest;this.totalCount = ctx.manifest.files.length;this.totalBytes = ctx.manifest.totalBytes;
      this.cachedProfiles = { core: false, full: false };this.admitted = false;
      this.doneCount = this.doneBytes = this.checkedCount = this.speedBps = 0;
      this.net?.sendResourceMessage({ t: 'resource.reset' });
      const job = () => importResourcePack(file, ctx.manifest, { signal, onProgress: p => {
        this.status = 'importing';if (Number.isSafeInteger(p.total)) this.totalCount = p.total;this.doneCount = p.count;this.doneBytes = p.bytes;this.speedBps = p.speedBps || 0;this.currentFile = p.current.split('/').pop();this.notify();
      }});
      try { navigator.storage?.persist?.().catch(() => {}); } catch {}
      const result = navigator.locks?.request ? await navigator.locks.request(DOWNLOAD_LOCK, { signal }, job) : await job();
      checkAbort(signal);await this.ensureWorker(signal);this.workerReady = true;
      this.doneCount = result.count;this.doneBytes = result.bytes;
      this.cachedProfiles = { core: true, full: true };this.status = 'completed';this.prove();return true;
    }));
    return this.finished;
  }
  task(job) {
    this.cancelProof();this.proofAttempts = 0;this.proofStatus = 'idle';
    this.onlineMode = false;this.admitted = false;
    const controller = new AbortController();this.controller = controller;
    this.status = 'scanning';this.stage = '正在读取资源清单…';this.lastError = null;this.notify();
    const running = Promise.resolve().then(() => job(controller.signal)).catch(err => {
      this.cachedProfiles = { core: false, full: false };this.admitted = false;
      this.status = err.name === 'AbortError' ? 'paused' : 'error';
      this.lastError = err.name === 'AbortError' ? '导入已暂停，重新选择同一资源包可继续' : isQuotaError(err)
        ? '浏览器存储空间不足，请腾出至少 2 GB 空间后重新导入' : err.message;
      if (err.name !== 'AbortError') resetResourceContext();return false;
    }).finally(() => {
      if (this.controller === controller) {
        this.controller = null;
        // Only a completed cache/worker task can start admission; local packs need no CDN samples.
        this.prove();
      }
      this.notify();
    });
    this.finished = running;return running;
  }
  pause() { this.cancelProof();this.controller?.abort(); }
  async clearCache() {
    this.pause();await this.finished;
    this.cachedProfiles = { core: false, full: false };this.admitted = false;
    this.net?.sendResourceMessage({ t: 'resource.reset' });
    await caches.delete(CACHE_NAME);this.onlineMode = false;this.status = 'missing';this.doneCount = this.doneBytes = 0;this.notify();
  }
}
export const preloadEngine = new PreloadEngine();
