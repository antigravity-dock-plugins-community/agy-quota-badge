const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const DEFAULT_HOST_GONE_GRACE_MS = 30000;
const DEFAULT_HTTP_PROBE_INTERVAL_MS = 15000;
const DEFAULT_INSPECT_BACKOFF_MS = 5000;
const MAX_INSPECT_BACKOFF_MS = 15000;

function getJson(port, route, timeout = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const req = http.get({ hostname: '127.0.0.1', port, path: route }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        done(null);
        return;
      }
      let body = '';
      res.on('error', () => done(null));
      res.on('data', (chunk) => {
        body += chunk;
        if (body.length > 1024 * 1024) {
          req.destroy();
          done(null);
        }
      });
      res.on('end', () => {
        try { done(JSON.parse(body)); } catch { done(null); }
      });
    });
    req.on('error', () => done(null));
    const timer = setTimeout(() => { req.destroy(); done(null); }, timeout);
    req.on('close', () => clearTimeout(timer));
  });
}

async function inspectAntigravity(run = execFileAsync) {
  if (process.platform !== 'win32' && run === execFileAsync) {
    return { running: false, ports: [] };
  }
  const command = `$ErrorActionPreference='Stop'; $env:PSModulePath=(Join-Path $PSHOME 'Modules')+[IO.Path]::PathSeparator+$env:PSModulePath; $apps=@(Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" -ErrorAction SilentlyContinue | Where-Object { $cmd=[string]$_.CommandLine; $cmd -notmatch '--type=|sidecar|register_loader|--import=|mcp_entry|--inspect-port=|--agy-node-runtime|(?:^|[\\s"''\\\\/])plugins[\\\\/]' }); $ids=@($apps | ForEach-Object { [int]$_.ProcessId }); $ports=@(); if($ids.Count -gt 0){ $activeFile = Join-Path $env:APPDATA 'Antigravity\\DevToolsActivePort'; if(Test-Path $activeFile){ $firstLine = (Get-Content $activeFile -TotalCount 1 -ErrorAction SilentlyContinue); if($firstLine -match '^\\d+$'){ $ports += [int]$firstLine } }; $netPorts = @(Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $ids -contains $_.OwningProcess -and $_.LocalAddress -eq '127.0.0.1' -and ($_.State -eq 'Listen' -or $_.RemoteAddress -eq '0.0.0.0' -or $_.RemotePort -eq 0 -or -not $_.State) } | Select-Object -ExpandProperty LocalPort -Unique); $ports = @($ports + $netPorts | Select-Object -Unique) }; @{running=($ids.Count -gt 0);ports=$ports} | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      timeout: 6000,
      maxBuffer: 1024 * 1024,
    });
    const result = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
    const rawPorts = Array.isArray(result.ports) ? result.ports : [result.ports];
    return {
      running: result.running === true,
      ports: rawPorts.map(Number).filter((p) => Number.isInteger(p) && p > 0 && p <= 65535),
    };
  } catch {
    return null;
  }
}

function validDebuggerUrl(value, port, expectedPrefix = '') {
  try {
    const url = new URL(value);
    if (url.protocol !== 'ws:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || Number(url.port) !== port) {
      return false;
    }
    return expectedPrefix ? url.pathname.startsWith(expectedPrefix) : true;
  } catch {
    return false;
  }
}

function waitForAntigravityPage({ timeoutMs = 4200 } = {}) {
  function status() {
    if (window !== window.top) return 'unsupported';
    const { protocol, hostname, pathname } = location;
    const host = hostname.toLowerCase();
    if ((protocol !== 'https:' && protocol !== 'http:') || (host !== '127.0.0.1' && host !== 'localhost')) {
      return 'unsupported';
    }
    if (
      pathname.startsWith('/c/') ||
      Boolean(
        document.querySelector(
          '[data-testid="model-selector-trigger"],[data-testid="model-selector-mode-pill"],[data-testid="input-box-bottom-toolbar"],[data-agent-composer-root],[data-main-content-header="true"],[data-testid="agent-input-box"],[data-testid="home-greeting"],[data-testid="conversation-view"]'
        )
      )
    ) {
      return 'ready';
    }
    return 'pending';
  }

  const initial = status();
  if (initial !== 'pending') return initial;

  return new Promise((resolve) => {
    let settled = false;
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => finish(status()), timeoutMs);
    function onReadyEvent() {
      check();
    }
    function finish(value) {
      if (settled) return;
      settled = true;
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener('DOMContentLoaded', onReadyEvent);
      window.removeEventListener('load', onReadyEvent);
      resolve(value);
    }
    function check() {
      const value = status();
      if (value !== 'pending') finish(value);
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', onReadyEvent, { once: true });
    }
    window.addEventListener('load', onReadyEvent, { once: true });
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-testid', 'data-main-content-header'],
    });
    check();
  });
}

const TARGET_CHECK_EXPRESSION = `(${waitForAntigravityPage.toString()})({ timeoutMs: 4200 })`;

class CdpController {
  constructor({
    script,
    inspect = inspectAntigravity,
    json = getJson,
    WebSocketImpl = globalThis.WebSocket,
    log = console.log,
    onHostGone = () => {},
    requestedPort = null,
    now = () => Date.now(),
    hostGoneGraceMs = DEFAULT_HOST_GONE_GRACE_MS,
    httpProbeIntervalMs = DEFAULT_HTTP_PROBE_INTERVAL_MS,
    inspectBackoffMs = DEFAULT_INSPECT_BACKOFF_MS,
  }) {
    Object.assign(this, {
      script,
      inspect,
      json,
      WebSocketImpl,
      log,
      onHostGone,
      requestedPort,
      now,
      hostGoneGraceMs,
      httpProbeIntervalMs,
      inspectBackoffMs,
    });
    this.connections = new Map();
    this.ignoredTargets = new Map(); // pageId -> lastIgnoredUrl
    this.pendingTargets = new Map(); // pageId -> { url, attempts, nextRetryAt }
    this.port = null;
    this.browserWsUrl = null;
    this.browserWs = null;
    this.browserWsReady = false;
    this.nextBrowserId = 1;
    this.syncTimer = null;
    this.syncDueAt = 0;
    this.stopped = false;
    this.inFlight = false;
    this.sawHost = false;
    this.lastHostSeen = this.now();
    this.lastInspectAt = 0;
    this.inspectFailures = 0;
    this.lastHttpProbeAt = 0;
    this.cdpFailCount = 0;
    this.lastError = '';
  }

  get attachedPages() {
    return [...this.connections.values()].filter((c) => c.attached).length;
  }

  closeBrowserWs() {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    this.syncDueAt = 0;
    this.browserWsReady = false;
    if (this.browserWs) {
      const ws = this.browserWs;
      this.browserWs = null;
      try { ws.close(); } catch {}
    }
  }

  scheduleSync(delayMs = 80) {
    if (this.stopped) return;
    const delay = Math.max(0, Number(delayMs) || 0);
    const dueAt = this.now() + delay;
    if (this.syncTimer) {
      if (this.syncDueAt <= dueAt) return;
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    this.syncDueAt = dueAt;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.syncDueAt = 0;
      if (!this.stopped && this.port) {
        this.poll({ forceHttpCheck: true });
      }
    }, delay);
    if (typeof this.syncTimer.unref === 'function') {
      this.syncTimer.unref();
    }
  }

  ensureBrowserWs() {
    if (
      this.stopped ||
      !this.port ||
      !this.browserWsUrl ||
      this.browserWs ||
      typeof this.WebSocketImpl !== 'function' ||
      !validDebuggerUrl(this.browserWsUrl, this.port, '/devtools/browser/')
    ) {
      return;
    }

    let ws;
    try {
      ws = new this.WebSocketImpl(this.browserWsUrl);
    } catch {
      return;
    }
    this.browserWs = ws;
    this.browserWsReady = false;

    ws.onopen = () => {
      if (this.browserWs !== ws || this.stopped) {
        try { ws.close(); } catch {}
        return;
      }
      this.browserWsReady = true;
      this.lastHostSeen = this.now();
      try {
        ws.send(JSON.stringify({ id: this.nextBrowserId++, method: 'Target.setDiscoverTargets', params: { discover: true } }));
      } catch {}
    };

    ws.onmessage = (event) => {
      if (this.browserWs !== ws || this.stopped) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (!msg.method) return;

      if (msg.method === 'Target.targetDestroyed') {
        const id = msg.params?.targetId;
        if (id) {
          this.ignoredTargets.delete(id);
          this.pendingTargets.delete(id);
          const conn = this.connections.get(id);
          if (conn) {
            try { conn.ws.close(); } catch {}
            this.connections.delete(id);
          }
        }
        return;
      }

      if (msg.method === 'Target.targetCreated' || msg.method === 'Target.targetInfoChanged') {
        const info = msg.params?.targetInfo;
        if (!info?.targetId || info.type !== 'page') return;
        const url = info.url || '';
        if (/^(?:devtools|data|plugin):/i.test(url)) return;
        const connection = this.connections.get(info.targetId);
        if (connection) {
          if (url !== connection.url) connection.urlChanged = true;
          return;
        }
        if (this.pendingTargets.get(info.targetId)?.url !== url) {
          this.pendingTargets.delete(info.targetId);
        }
        if (this.ignoredTargets.has(info.targetId)) {
          if (this.ignoredTargets.get(info.targetId) === url) return;
          this.ignoredTargets.delete(info.targetId);
        }
        this.scheduleSync(80);
      }
    };

    ws.onclose = () => {
      if (this.browserWs === ws) {
        this.browserWs = null;
        this.browserWsReady = false;
      }
    };

    ws.onerror = () => {
      try { if (ws.readyState === 0 || ws.readyState === 1) ws.close(); } catch {}
    };
  }

  async discoverPort() {
    const currentNow = this.now();

    let activePort = null;
    try {
      const file = path.join(process.env.APPDATA, 'Antigravity', 'DevToolsActivePort');
      activePort = Number(fs.readFileSync(file, 'utf8').split(/\r?\n/)[0]);
    } catch {}
    const candidates = new Set([this.requestedPort, activePort]);
    for (const candidate of candidates) {
      if (!Number.isInteger(candidate) || candidate < 1 || candidate > 65535) continue;
      const version = await this.json(candidate, '/json/version');
      if (this.stopped) return null;
      if (version && validDebuggerUrl(version.webSocketDebuggerUrl, candidate)) {
        this.port = candidate;
        this.browserWsUrl = version.webSocketDebuggerUrl;
        this.sawHost = true;
        this.lastHostSeen = this.now();
        this.cdpFailCount = 0;
        this.inspectFailures = 0;
        this.log(`[agy-quota-badge] Discovered CDP port: ${this.port}`);
        return this.port;
      }
    }

    const backoff = Math.min(MAX_INSPECT_BACKOFF_MS, this.inspectBackoffMs * Math.max(1, this.inspectFailures));
    if (this.lastInspectAt > 0 && currentNow - this.lastInspectAt < backoff) {
      return null;
    }
    this.lastInspectAt = currentNow;

    let host = null;
    try {
      host = await this.inspect();
    } catch {
      host = null;
    }
    if (this.stopped) return null;

    // PowerShell / process inspection timed out or failed: never treat as host exit.
    if (!host || typeof host !== 'object') {
      this.inspectFailures += 1;
      return null;
    }

    if (host.running) {
      this.sawHost = true;
      this.lastHostSeen = this.now();
      this.inspectFailures = 0;

      const ownedPorts = host.ports;
      for (const port of ownedPorts) {
        const version = await this.json(port, '/json/version');
        if (this.stopped) return null;
        if (version && validDebuggerUrl(version.webSocketDebuggerUrl, port)) {
          this.port = port;
          this.browserWsUrl = version.webSocketDebuggerUrl;
          this.cdpFailCount = 0;
          this.log(`[agy-quota-badge] Discovered CDP port: ${port}`);
          return port;
        }
      }
      return null;
    }

    this.inspectFailures = Math.min(this.inspectFailures + 1, 3);
    this.disconnect();
    if (this.sawHost && this.now() - this.lastHostSeen >= this.hostGoneGraceMs) {
      this.onHostGone();
    }
    return null;
  }

  async poll({ forceHttpCheck = false } = {}) {
    if (this.stopped || this.inFlight) return;
    this.inFlight = true;
    try {
      if (!this.port) {
        const discovered = await this.discoverPort();
        if (!discovered || this.stopped) return;
      }

      this.ensureBrowserWs();

      const currentNow = this.now();
      let hasDuePending = false;
      for (const entry of this.pendingTargets.values()) {
        if (entry.nextRetryAt <= currentNow) {
          hasDuePending = true;
          break;
        }
      }

      if (
        !forceHttpCheck &&
        !hasDuePending &&
        this.browserWsReady &&
        this.lastHttpProbeAt > 0 &&
        currentNow - this.lastHttpProbeAt < this.httpProbeIntervalMs
      ) {
        this.lastHostSeen = currentNow;
        this.lastError = '';
        return;
      }

      const pages = await this.json(this.port, '/json/list');
      if (this.stopped) return;
      if (!Array.isArray(pages)) {
        this.cdpFailCount += 1;
        if (this.cdpFailCount >= 2 || !this.browserWsReady) {
          this.disconnect();
          await this.discoverPort();
        }
        return;
      }

      this.lastHostSeen = this.now();
      this.lastHttpProbeAt = this.now();
      this.cdpFailCount = 0;
      this.sawHost = true;

      const targets = pages.filter(
        (p) =>
          p.type === 'page' &&
          !/^(?:devtools|data|plugin):/i.test(p.url || '') &&
          validDebuggerUrl(p.webSocketDebuggerUrl, this.port)
      );
      const ids = new Set(targets.map((p) => p.id));
      for (const [id, connection] of this.connections) {
        if (!ids.has(id)) {
          try { connection.ws.close(); } catch {}
          this.connections.delete(id);
        }
      }
      for (const id of [...this.ignoredTargets.keys()]) {
        if (!ids.has(id)) this.ignoredTargets.delete(id);
      }
      for (const id of [...this.pendingTargets.keys()]) {
        if (!ids.has(id)) this.pendingTargets.delete(id);
      }
      for (const page of targets) {
        const pageUrl = page.url || '';
        if (this.connections.has(page.id)) continue;
        if (this.ignoredTargets.has(page.id)) {
          if (this.ignoredTargets.get(page.id) === pageUrl) continue;
          this.ignoredTargets.delete(page.id);
        }
        const pendingEntry = this.pendingTargets.get(page.id);
        if (pendingEntry && pendingEntry.url === pageUrl && this.now() < pendingEntry.nextRetryAt) continue;
        this.connect(page);
      }
      this.lastError = '';
    } catch (error) {
      if (this.lastError !== error.message) {
        this.log(`[agy-quota-badge] CDP discovery failed: ${error.message}`);
      }
      this.lastError = error.message;
    } finally {
      this.inFlight = false;
    }
  }

  connect(page, { closeAfterInject = false } = {}) {
    const ws = new this.WebSocketImpl(page.webSocketDebuggerUrl);
    const connection = { ws, attached: false, url: page.url || '', urlChanged: false };
    this.connections.set(page.id, connection);
    let settled = false;
    let resolveDone;
    const donePromise = new Promise((resolve) => { resolveDone = resolve; });

    const finish = (attached) => {
      if (settled) return;
      settled = true;
      resolveDone(attached);
    };

    let forgotten = false;
    const forget = () => {
      if (forgotten) return;
      forgotten = true;
      clearTimeout(timer);
      if (this.connections.get(page.id) === connection) this.connections.delete(page.id);
      finish(connection.attached);
    };
    const closeHandshake = () => {
      try { ws.close(); } catch {}
      forget();
      if (!closeAfterInject && connection.urlChanged) this.scheduleSync(80);
    };
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      forget();
    }, 7000);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression: TARGET_CHECK_EXPRESSION,
            awaitPromise: true,
            returnByValue: true,
          },
        })
      );
    };

    ws.onmessage = (event) => {
      if (this.stopped || forgotten) return;
      let response;
      try { response = JSON.parse(event.data); } catch { return; }
      const failure = response.error || response.result?.exceptionDetails;
      if ([1, 2, 3, 4].includes(response.id) && failure) {
        const details = JSON.stringify(failure);
        if (!closeAfterInject && /context.*(?:destroyed|not found)|cannot find context|navigat/i.test(details)) {
          this.scheduleSync(180);
        } else {
          this.log(`[agy-quota-badge] Injection failed: ${details}`);
        }
        closeHandshake();
        return;
      }
      if (response.id === 1) {
        const status = response.result?.result?.value;
        if (status !== 'ready') {
          if (status === 'unsupported' && !connection.urlChanged) {
            this.ignoredTargets.set(page.id, connection.url);
            this.pendingTargets.delete(page.id);
          } else if (!closeAfterInject) {
            if (connection.urlChanged) {
              this.pendingTargets.delete(page.id);
              this.scheduleSync(80);
            } else {
              const prev = this.pendingTargets.get(page.id);
              const attempts = prev && prev.url === connection.url ? prev.attempts + 1 : 1;
              const delays = [1500, 3000, 5000, 10000, 15000];
              const delay = delays[Math.min(attempts - 1, delays.length - 1)];
              this.pendingTargets.set(page.id, {
                url: connection.url,
                attempts,
                nextRetryAt: this.now() + delay,
              });
              this.scheduleSync(delay);
            }
          }
          closeHandshake();
          return;
        }
        this.ignoredTargets.delete(page.id);
        this.pendingTargets.delete(page.id);
        ws.send(JSON.stringify({ id: 2, method: 'Page.enable' }));
        ws.send(JSON.stringify({ id: 3, method: 'Page.addScriptToEvaluateOnNewDocument', params: { source: this.script } }));
        ws.send(JSON.stringify({ id: 4, method: 'Runtime.evaluate', params: { expression: this.script } }));
        return;
      }
      if (response.id === 3) connection.registration = response.result?.identifier;
      if (response.id === 4) {
        connection.attached = true;
        clearTimeout(timer);
        this.log(`[agy-quota-badge] Attached to: ${page.title || page.id}`);
        finish(true);
        if (closeAfterInject) {
          try { ws.close(); } catch {}
        }
      }
    };

    ws.onclose = forget;
    ws.onerror = () => {
      try { if (ws.readyState === 0 || ws.readyState === 1) ws.close(); } catch {}
      forget();
    };

    return donePromise;
  }

  async injectOnce() {
    if (this.stopped) return { port: null, attachedPages: 0 };
    try {
      const port = this.port || (await this.discoverPort());
      if (!port || this.stopped) {
        return { port: null, attachedPages: 0 };
      }
      const pages = await this.json(port, '/json/list');
      if (!Array.isArray(pages) || this.stopped) {
        return { port, attachedPages: 0 };
      }
      const targets = pages.filter(
        (p) =>
          p.type === 'page' &&
          !/^(?:devtools|data|plugin):/i.test(p.url || '') &&
          validDebuggerUrl(p.webSocketDebuggerUrl, port)
      );
      const results = await Promise.all(targets.map((page) => this.connect(page, { closeAfterInject: true })));
      const attachedPages = results.filter(Boolean).length;
      return { port, attachedPages };
    } finally {
      this.stop();
    }
  }

  disconnect() {
    this.closeBrowserWs();
    for (const { ws } of this.connections.values()) {
      try { ws.close(); } catch {}
    }
    this.connections.clear();
    this.ignoredTargets.clear();
    this.pendingTargets.clear();
    this.port = null;
    this.browserWsUrl = null;
    this.cdpFailCount = 0;
    this.lastInspectAt = 0;
  }

  async shutdown() {
    this.stopped = true;
    this.closeBrowserWs();
    await Promise.all([...this.connections.values()].map(({ ws, registration }) => {
      if (ws.readyState !== 1) return;
      return new Promise(resolve => {
        const timeout = setTimeout(resolve, 1200);
        ws.addEventListener('message', ({ data }) => {
          try {
            if (JSON.parse(data).id !== 6) return;
            clearTimeout(timeout);
            resolve();
          } catch {}
        });
        try {
          if (registration) ws.send(JSON.stringify({
            id: 5, method: 'Page.removeScriptToEvaluateOnNewDocument', params: { identifier: registration },
          }));
          ws.send(JSON.stringify({
            id: 6, method: 'Runtime.evaluate', params: { expression: 'window.__agy_quota_badge_dispose?.()' },
          }));
        } catch {
          clearTimeout(timeout);
          resolve();
        }
      });
    }));
    this.disconnect();
  }

  stop() {
    this.stopped = true;
    this.disconnect();
  }
}

module.exports = {
  getJson,
  inspectAntigravity,
  validDebuggerUrl,
  waitForAntigravityPage,
  TARGET_CHECK_EXPRESSION,
  CdpController,
};
