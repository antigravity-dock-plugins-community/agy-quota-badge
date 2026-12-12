const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
  DEFAULT_REFRESH_MODE,
  REFRESH_MODES,
  resolveRefreshConfig,
  badgeSpec,
  normalizeQuota,
  quotaCache,
  resetLabel,
} = require('../lib/quota');
const { PALETTES, DEFAULT_PALETTE_KEY, resolvePalette } = require('../lib/palettes');
const { CdpController, TARGET_CHECK_EXPRESSION } = require('../lib/cdp');
const { injectionScript, loadSettings } = require('../index');
const { Script } = require('node:vm');

function bucket(bucketId, percent, resetAt) {
  return {
    bucketId, remaining: { case: 'remainingFraction', value: percent / 100 },
    resetTime: { seconds: BigInt(Math.floor(resetAt / 1000)), nanos: 0 },
  };
}
function payload(buckets) {
  return { response: { groups: [{ buckets }] } };
}
function tick() { return new Promise(resolve => setImmediate(resolve)); }

test('native bucket IDs and protobuf timestamps, zero and disabled buckets', () => {
  const resetAt = 1742770800000;
  const q = normalizeQuota(payload([
    bucket('gemini-5h', 0, resetAt),
    bucket('gemini-weekly', 78, resetAt),
    { ...bucket('3p-weekly', 55, resetAt), disabled: true },
    { bucketId: '3p-5h', remainingFraction: 0.01, resetTime: new Date(resetAt).toISOString() },
    bucket('gemini-argon-wtu-weekly', 28, resetAt),
  ]));
  assert.deepEqual(q.gemini.hour, { percent: 0, resetAt });
  assert.equal(q.gemini.week.percent, 78);
  assert.equal(q.partners.week, undefined);
  assert.equal(q.partners.hour.percent, 1);
  assert.equal(q.argon.week.percent, 28);
  assert.equal(normalizeQuota({ response: {} }), null);
});

test('Argon long weekly arc and identity dots only with an independent native bucket', () => {
  const date = Date.now() + 9000000;
  const native = [bucket('gemini-5h', 88, date), bucket('gemini-weekly', 70, date)];
  const ultra = badgeSpec('Gemini 4 Argon', normalizeQuota(payload(native)));
  assert.equal(ultra.topLabel, '5 小时额度');
  assert.equal(ultra.hasArgonEmblem, false);
  const pro = badgeSpec('Gemini 4 Argon', normalizeQuota(payload([...native, bucket('gemini-argon-wtu-weekly', 20, date)])));
  assert.equal(pro.topLabel, '周额度');
  assert.equal(pro.hasBottomArc, false);
  assert.equal(pro.hasArgonEmblem, true);
});

test('time display and reset pending preserve prior reading', () => {
  assert.equal(resetLabel({ resetAt: 4200000 }, 0), 'Resets in 1h10m');
  assert.equal(resetLabel({ resetAt: 1062000000 }, 0), 'Resets in 12d7h');
  assert.equal(resetLabel({ resetAt: 2000 }, 2000), '等待刷新');
  assert.equal(resetLabel({ resetAt: null }, 0), '');
});

test('refresh forces live fetch, respects short cooldown, queues trailing generation updates, and follows native updates', async () => {
  let now = 100000;
  let calls = [];
  let complete;
  const cache = quotaCache({ now: () => now, changed() {}, cooldownMs: 5000 });
  const read = force => {
    calls.push(force);
    return new Promise(resolve => { complete = resolve; });
  };
  const initial = cache.refresh(read, 'initial');
  assert.equal(cache.refresh(read, 'generation'), null);
  assert.equal(cache.hasQueuedRefresh, true);
  await tick();
  assert.deepEqual(calls, [true]);
  const resetAt = now + 50000;
  complete(payload([bucket('gemini-5h', 66, resetAt)]));
  await initial;
  await tick();
  assert.equal(cache.snapshot.gemini.hour.percent, 66);

  // Within 5s cooldown: flush does not fire prematurely
  now += 4000;
  assert.equal(cache.flush(read), null);
  assert.deepEqual(calls, [true]);

  // After 5s cooldown: queued trailing generation refresh flushes
  now += 1000;
  const flushed = cache.flush(read);
  assert.ok(flushed);
  await tick();
  assert.deepEqual(calls, [true, true]);
  assert.equal(cache.hasQueuedRefresh, false);
  complete(payload([bucket('gemini-5h', 64, resetAt)]));
  await flushed;
  await tick();
  assert.equal(cache.snapshot.gemini.hour.percent, 64);

  // Reset check waits until resetAt is reached and cooldown has elapsed
  now += 4000;
  cache.checkReset(read);
  assert.deepEqual(calls, [true, true]);
  now += 50000;
  cache.checkReset(read);
  await tick();
  assert.deepEqual(calls, [true, true, true]);
  cache.observe(Promise.resolve(payload([bucket('gemini-5h', 99, now + 500000)])));
  await tick();
  complete(payload([bucket('gemini-5h', 66, resetAt)]));
  await tick();
  assert.equal(cache.snapshot.gemini.hour.percent, 99);
});

test('account invalidation discards an already in-flight native response', async () => {
  let finish;
  const cache = quotaCache({ changed() {} });
  cache.observe(new Promise(resolve => { finish = resolve; }));
  cache.invalidate();
  finish(payload([bucket('gemini-5h', 20, Date.now() + 900000)]));
  await tick();
  assert.equal(cache.snapshot, null);
});

test('low-saturation prototype palettes, high-saturation palettes, refresh modes, and custom palette resolve cleanly', () => {
  const lowKeys = ['sage', 'slate', 'stone', 'lavender', 'duo'];
  const highKeys = ['emerald', 'ocean', 'violet', 'amber', 'neon-duo'];
  for (const key of lowKeys) {
    assert.equal(PALETTES[key]?.category, 'low');
    assert.equal(resolvePalette({ palette: key }).id, key);
  }
  for (const key of highKeys) {
    assert.equal(PALETTES[key]?.category, 'high');
    assert.equal(resolvePalette({ palette: key }).id, key);
  }
  assert.equal(resolvePalette({ palette: 'unknown' }).id, DEFAULT_PALETTE_KEY);

  for (const modeKey of ['realtime', 'balanced', 'eco']) {
    assert.equal(REFRESH_MODES[modeKey]?.id, modeKey);
    assert.equal(resolveRefreshConfig({ refreshMode: modeKey }).id, modeKey);
  }
  assert.equal(resolveRefreshConfig({ refreshMode: 'invalid' }).id, DEFAULT_REFRESH_MODE);

  const custom = resolvePalette({
    palette: 'custom',
    customColors: { fill: '#112233', wk: '#445566', low: '#ee3344' },
  });
  assert.equal(custom.id, 'custom');
  assert.equal(custom.dark.fill, '#112233');
  assert.equal(custom.dark.wk, '#445566');
  assert.equal(custom.dark.low, '#ee3344');

  const tmpFile = path.join(os.tmpdir(), `agy-quota-badge-settings-${process.pid}.json`);
  try {
    fs.writeFileSync(tmpFile, JSON.stringify({ palette: 'emerald', refreshMode: 'realtime' }), 'utf8');
    const loaded = loadSettings(tmpFile);
    assert.equal(loaded.palette, 'emerald');
    assert.equal(loaded.refreshMode, 'realtime');
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('injection is a self-contained script with palette and refreshMode embedded and supports 44.9.1 DOM', () => {
  const script = injectionScript({ palette: 'neon-duo', refreshMode: 'realtime' });
  assert.doesNotThrow(() => new Script(script));
  assert.match(script, /"palette":"neon-duo"/);
  assert.match(script, /"refreshMode":"realtime"/);
  assert.match(script, /model-selector-mode-pill/);
  assert.match(script, /data-model-label/);
  assert.match(script, /depth < 600/);
  assert.match(TARGET_CHECK_EXPRESSION, /model-selector-mode-pill/);
  assert.match(TARGET_CHECK_EXPRESSION, /input-box-bottom-toolbar/);
});

function createMockCdpHarness({ pages, evaluateProbe, browserSocketRef }) {
  let fakeNow = 10000;
  const controller = new CdpController({
    script: 'window.__injected = true;',
    requestedPort: 9999,
    inspect: async () => ({ running: true, ports: [9999] }),
    json: async (_port, route) => {
      if (route === '/json/version') {
        return { webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/browser/root' };
      }
      if (route === '/json/list') return pages();
      return null;
    },
    now: () => fakeNow,
    log() {},
    WebSocketImpl: class MockWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        queueMicrotask(() => {
          this.readyState = 1;
          if (url.endsWith('/devtools/browser/root')) browserSocketRef.current = this;
          this.onopen?.();
        });
      }
      send(raw) {
        const msg = JSON.parse(raw);
        if (this.url.endsWith('/devtools/browser/root')) return;
        queueMicrotask(() => {
          if (this.readyState !== 1) return;
          if (msg.method === 'Runtime.evaluate' && msg.id === 1) {
            assert.equal(msg.params.expression, TARGET_CHECK_EXPRESSION);
            assert.equal(msg.params.awaitPromise, true);
            const outcome = evaluateProbe(this.url, msg);
            if (outcome?.error) {
              this.onmessage?.({ data: JSON.stringify({ id: 1, error: outcome.error }) });
            } else {
              this.onmessage?.({
                data: JSON.stringify({ id: 1, result: { result: { value: outcome?.status ?? 'pending' } } }),
              });
            }
            return;
          }
          if (msg.id === 2) {
            this.onmessage?.({ data: JSON.stringify({ id: 2, result: {} }) });
          } else if (msg.id === 3) {
            this.onmessage?.({ data: JSON.stringify({ id: 3, result: { identifier: 'reg-1' } }) });
          } else if (msg.id === 4) {
            this.onmessage?.({ data: JSON.stringify({ id: 4, result: { result: { type: 'undefined' } } }) });
          }
        });
      }
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.onclose?.();
      }
    },
  });
  return {
    controller,
    advance(ms) { fakeNow += ms; },
  };
}

test('CdpController retries pending homepage on same URL instead of blacklisting it', async () => {
  const browserSocketRef = { current: null };
  let probeStatus = 'pending';
  const homepage = {
    id: 'home-1',
    type: 'page',
    title: 'Antigravity',
    url: 'https://127.0.0.1:3657/?project=abc',
    webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/home-1',
  };
  const harness = createMockCdpHarness({
    pages: () => [homepage],
    evaluateProbe: () => ({ status: probeStatus }),
    browserSocketRef,
  });

  try {
    await harness.controller.poll();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.controller.attachedPages, 0);
    assert.equal(harness.controller.ignoredTargets.has('home-1'), false);
    assert.equal(harness.controller.pendingTargets.get('home-1')?.attempts, 1);

    // Before backoff expires, poll should not hammer the page; once due and ready, it attaches.
    probeStatus = 'ready';
    await harness.controller.poll();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(harness.controller.attachedPages, 0);

    harness.advance(1600);
    await harness.controller.poll();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.controller.attachedPages, 1);
    assert.equal(harness.controller.pendingTargets.has('home-1'), false);
  } finally {
    harness.controller.stop();
  }
});

test('CdpController ignores unsupported targets until URL changes and ignores transient context errors', async () => {
  const browserSocketRef = { current: null };
  let pageUrl = 'https://example.com/login';
  let mode = 'unsupported';
  const harness = createMockCdpHarness({
    pages: () => [{
      id: 'tab-1',
      type: 'page',
      title: 'Auth',
      url: pageUrl,
      webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/tab-1',
    }],
    evaluateProbe: () => {
      if (mode === 'transient-error') return { error: { code: -32000, message: 'Execution context was destroyed' } };
      return { status: mode };
    },
    browserSocketRef,
  });

  try {
    await harness.controller.poll();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.controller.ignoredTargets.get('tab-1'), 'https://example.com/login');

    // URL changes to Antigravity homepage while transient context error happens during navigation
    pageUrl = 'https://127.0.0.1:3657/?project=xyz';
    mode = 'transient-error';
    browserSocketRef.current.onmessage({
      data: JSON.stringify({
        method: 'Target.targetInfoChanged',
        params: { targetInfo: { targetId: 'tab-1', type: 'page', url: pageUrl } },
      }),
    });
    await harness.controller.poll({ forceHttpCheck: true });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.controller.ignoredTargets.has('tab-1'), false);
    assert.equal(harness.controller.attachedPages, 0);

    mode = 'ready';
    await harness.controller.poll({ forceHttpCheck: true });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.controller.attachedPages, 1);
  } finally {
    harness.controller.stop();
  }
});

test('CdpController does not ignore target if URL changes during in-flight handshake', async () => {
  const browserSocketRef = { current: null };
  let pageUrl = 'https://example.com/auth';
  let probeStatus = 'unsupported';
  let fakeNow = 10000;
  let pendingResolve = null;

  const controller = new CdpController({
    script: 'window.__injected = true;',
    requestedPort: 9999,
    inspect: async () => ({ running: true, ports: [9999] }),
    json: async (_port, route) => {
      if (route === '/json/version') return { webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/browser/root' };
      if (route === '/json/list') {
        return [{
          id: 'tab-race',
          type: 'page',
          title: 'App',
          url: pageUrl,
          webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/tab-race',
        }];
      }
      return null;
    },
    now: () => fakeNow,
    log() {},
    WebSocketImpl: class RaceWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0;
        queueMicrotask(() => {
          this.readyState = 1;
          if (url.endsWith('/devtools/browser/root')) browserSocketRef.current = this;
          this.onopen?.();
        });
      }
      send(raw) {
        const msg = JSON.parse(raw);
        if (this.url.endsWith('/devtools/browser/root')) return;
        if (msg.id === 1) {
          if (probeStatus === 'unsupported') {
            pendingResolve = () => {
              if (this.readyState === 1) {
                this.onmessage?.({ data: JSON.stringify({ id: 1, result: { result: { value: 'unsupported' } } }) });
              }
            };
          } else {
            queueMicrotask(() => {
              this.onmessage?.({ data: JSON.stringify({ id: 1, result: { result: { value: 'ready' } } }) });
            });
          }
        } else if (msg.id === 2 || msg.id === 3 || msg.id === 4) {
          queueMicrotask(() => {
            const result = msg.id === 3 ? { identifier: 'reg-race' } : { result: { type: 'undefined' } };
            this.onmessage?.({ data: JSON.stringify({ id: msg.id, result }) });
          });
        }
      }
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.onclose?.();
      }
    },
  });

  try {
    await controller.poll();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(pendingResolve);

    // URL changes mid-handshake before probe result arrives
    pageUrl = 'https://127.0.0.1:3657/?project=new';
    browserSocketRef.current.onmessage({
      data: JSON.stringify({
        method: 'Target.targetInfoChanged',
        params: { targetInfo: { targetId: 'tab-race', type: 'page', url: pageUrl } },
      }),
    });

    pendingResolve();
    probeStatus = 'ready';
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(controller.ignoredTargets.has('tab-race'), false);
    assert.equal(controller.attachedPages, 1);
  } finally {
    controller.stop();
  }
});
