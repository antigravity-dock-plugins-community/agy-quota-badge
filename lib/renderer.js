function mountQuotaBadge(css, settings = {}) {
  const key = '__agy_quota_badge_dispose';
  if (typeof window[key] === 'function') window[key]();

  const abort = new AbortController();
  const signal = abort.signal;
  const pickSelector = '[data-testid="model-selector-trigger"], [data-testid="model-selector-mode-pill"]';
  const popupContainerSelector = '[role="menu"], [role="listbox"], [role="dialog"], [data-select-popup]';
  const cancelSelector = '[data-testid="input-cancel-button"]';
  const mounted = new Map();
  let currentCore = null;
  let attemptAt = 0;
  let queued = false;
  let activeTarget = null;
  let activePointer = null;
  let unsubscribe = null;
  let restoreNative = null;
  let read = null;
  let tooltipHost;
  let tooltipEl;
  let tipL1El;
  let tipL2El;
  let generating = false;

  const refreshCfg = resolveRefreshConfig(settings);
  const cache = quotaCache({ changed: queueDataSync, cooldownMs: refreshCfg.cooldownMs });

  function makeShadowHost(name) {
    const host = document.createElement('span');
    host.setAttribute(name, '');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = css;
    shadow.append(style);
    return { host, shadow };
  }

  function ensureTip() {
    if (tooltipHost?.isConnected) return;
    const { host, shadow } = makeShadowHost('data-agy-quota-tooltip');
    tooltipHost = host;
    host.style.display = 'contents';
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'quota-tooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    tooltipEl.setAttribute('aria-hidden', 'true');
    tipL1El = document.createElement('div');
    tipL2El = document.createElement('div');
    tipL1El.className = 'quota-tooltip-line1';
    tipL2El.className = 'quota-tooltip-line2';
    tooltipEl.append(tipL1El, tipL2El);
    shadow.append(tooltipEl);
    document.body.append(host);
  }

  function fiberModelHint(button) {
    const fiberKey = Object.keys(button).find(name => name.startsWith('__reactFiber'));
    if (!fiberKey) return '';
    const hints = [];
    for (let fiber = button[fiberKey], depth = 0; fiber && depth < 14; fiber = fiber.return, depth++) {
      const props = fiber.memoizedProps;
      if (!props || typeof props !== 'object') continue;
      for (const candidate of [
        props.boundModelLabel,
        props.displayName,
        props.modelLabel,
        props.selectedModel?.label,
        props.selectedModel?.modelId,
        props.effectiveModel?.label,
        props.effectiveModel?.modelId,
      ]) {
        if (typeof candidate === 'string' && candidate.trim()) hints.push(candidate.trim());
      }
      if (hints.length > 0) break;
    }
    return hints.join(' ');
  }

  function modelLabel(button) {
    const candidates = [
      button.getAttribute('data-model-label'),
      button.getAttribute('aria-label'),
      button.textContent,
    ]
      .map(value => String(value || '').trim())
      .filter(Boolean);
    for (const candidate of candidates) {
      if (modelGroup(candidate, cache.snapshot)) return candidate;
    }
    const hint = fiberModelHint(button);
    if (hint && modelGroup(hint, cache.snapshot)) return hint;
    return candidates[0] || hint || '';
  }

  function backgroundFor(node) {
    let rgb = [0, 0, 0];
    let coverage = 0;
    const dark = getComputedStyle(node).colorScheme.trim() === 'dark'
      || (getComputedStyle(node).colorScheme.includes('dark') &&
        matchMedia('(prefers-color-scheme: dark)').matches);
    for (let el = node; el && coverage < 0.999; el = el.parentElement) {
      const rgba = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (!rgba || rgba.length < 3) continue;
      const alpha = (rgba[3] ?? 1) * (1 - coverage);
      rgb = rgb.map((channel, index) => channel + alpha * rgba[index]);
      coverage += alpha;
    }
    const behind = dark ? 30 : 255;
    return '#' + rgb.map(channel => Math.round(channel + (1 - coverage) * behind).toString(16).padStart(2, '0')).join('');
  }

  function coreFrom(button) {
    const fiberKey = Object.keys(button).find(name => name.startsWith('__reactFiber'));
    if (!fiberKey) return null;
    for (let fiber = button[fiberKey], depth = 0; fiber && depth < 600; fiber = fiber.return, depth++) {
      const propCore = fiber.memoizedProps?.value?.core;
      if (typeof propCore?.cloudCodeService?.retrieveUserQuotaSummary === 'function') return propCore;
      for (let dependency = fiber.dependencies?.firstContext; dependency; dependency = dependency.next) {
        const core = dependency.memoizedValue?.core;
        if (typeof core?.cloudCodeService?.retrieveUserQuotaSummary === 'function') return core;
      }
    }
    return null;
  }

  function setCore(core) {
    unsubscribe?.();
    unsubscribe = null;
    restoreNative?.();
    restoreNative = null;
    read = null;
    currentCore = core;
    cache.invalidate();
    if (!core) return;
    const service = core.cloudCodeService;
    const native = service.retrieveUserQuotaSummary;
    read = force => native.call(service, force);
    const wrapped = function (...args) {
      const result = native.apply(this, args);
      if (!signal.aborted && currentCore === core) cache.observe(result);
      return result;
    };
    try {
      service.retrieveUserQuotaSummary = wrapped;
      if (service.retrieveUserQuotaSummary === wrapped) {
        restoreNative = () => {
          if (service.retrieveUserQuotaSummary === wrapped) service.retrieveUserQuotaSummary = native;
        };
      }
    } catch { /* Native service can be immutable. The independent refresh still works. */ }
    const auth = core.authService;
    try {
      const sub = auth?.onDidChangeLoginSession?.(() => {
        if (signal.aborted || currentCore !== core) return;
        cache.invalidate();
        cache.refresh(read, 'initial');
      });
      if (typeof sub === 'function') unsubscribe = sub;
      else if (typeof sub?.dispose === 'function') unsubscribe = () => sub.dispose();
      else if (typeof sub?.unsubscribe === 'function') unsubscribe = () => sub.unsubscribe();
    } catch { /* Account context changes are also detected on remount and during checks. */ }
    cache.refresh(read, 'initial');
  }

  function accountState(core) {
    // Compare only the native auth state and success counter. No tokens are inspected.
    const auth = core?.authService?._authState;
    return [auth?.state, auth?.context?.authSuccessCount, !!core?.authService?.isLoggingOut].join(':');
  }

  let lastAccount = '';
  function checkCore(buttons) {
    if (!buttons.length) return;
    const next = coreFrom(buttons[0]);
    if (next && next !== currentCore) {
      lastAccount = accountState(next);
      setCore(next);
    } else if (next) {
      const account = accountState(next);
      if (account !== lastAccount) {
        lastAccount = account;
        cache.invalidate();
        if (!next.authService?.isLoggingOut) cache.refresh(read, 'initial');
      }
    }
  }

  function positionTooltipAt(x, y) {
    const offset = 14;
    const rect = tooltipEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x + offset;
    let top = y - rect.height - 10;
    if (left + rect.width > vw - 10) left = Math.max(10, x - rect.width - offset);
    if (top < 10) top = Math.min(vh - rect.height - 10, y + offset);
    tooltipEl.style.transform = 'translate3d(' + Math.round(left) + 'px, ' + Math.round(top) + 'px, 0)';
  }

  function updateTip() {
    if (!activeTarget?.isConnected) return;
    tipL1El.textContent = activeTarget.dataset.tipL1;
    tipL2El.textContent = activeTarget.dataset.tipL2 || '';
    if (activePointer) positionTooltipAt(...activePointer);
  }

  function showTip(record, group, x, y, fromFocus = false) {
    ensureTip();
    if (activeTarget && activeTarget !== group) activeTarget.classList.remove('is-hovered');
    activeTarget = group;
    group.classList.add('is-hovered');
    applyBackgroundTokens(tooltipEl.style, record.background, settings);
    if (fromFocus) {
      const bounds = group.getBoundingClientRect();
      activePointer = [bounds.left + bounds.width / 2, bounds.top];
    } else activePointer = [x, y];
    tooltipEl.setAttribute('aria-hidden', 'false');
    tooltipEl.classList.add('is-visible');
    updateTip();
  }

  function hideTip() {
    activeTarget?.classList.remove('is-hovered');
    activeTarget = activePointer = null;
    tooltipEl?.classList.remove('is-visible');
    tooltipEl?.setAttribute('aria-hidden', 'true');
  }

  function bindBadgeInteractions(record) {
    const groups = record.container.querySelectorAll('.arc-group, .argon-group, .center-group');
    for (const group of groups) {
      const hit = group.querySelector('.arc-hit, .argon-hit, .center-hit');
      group.addEventListener('pointerenter', event => showTip(record, group, event.clientX, event.clientY));
      group.addEventListener('pointermove', event => {
        if (activeTarget !== group) return;
        activePointer = [event.clientX, event.clientY];
        positionTooltipAt(...activePointer);
      });
      group.addEventListener('pointerleave', () => {
        group.classList.remove('is-hovered');
        if (activeTarget === group) hideTip();
      });
      hit.addEventListener('focus', () => showTip(record, group, 0, 0, true));
      hit.addEventListener('blur', () => {
        group.classList.remove('is-hovered');
        if (activeTarget === group) hideTip();
      });
    }
  }

  function updateCountdown(record) {
    for (const group of record.container.querySelectorAll('[data-period]')) {
      const period = record.spec[group.dataset.period];
      const time = resetLabel(period);
      if (group.dataset.tipL2 === time) continue;
      group.dataset.tipL2 = time;
      group.querySelector('.arc-hit').setAttribute('aria-label', [group.dataset.tipL1, time].filter(Boolean).join('，'));
      if (group === activeTarget) updateTip();
    }
  }

  function resolveBadgeAnchor(button) {
    const noFocus = button.closest('.no-focus-agent-input');
    if (noFocus) return noFocus;
    const parent = button.parentElement;
    if (parent && parent.children.length === 1 && parent.parentElement) {
      const parentDisplay = getComputedStyle(parent).display;
      const grandDisplay = getComputedStyle(parent.parentElement).display;
      if (!parentDisplay.includes('flex') && grandDisplay.includes('flex')) {
        return parent;
      }
    }
    return button;
  }

  function updateBadge(button, spec) {
    let record = mounted.get(button);
    if (!record || !record.host.isConnected) {
      const { host, shadow } = makeShadowHost('data-agy-quota-badge');
      const container = document.createElement('span');
      container.className = 'quota-badge';
      shadow.append(container);
      const anchor = resolveBadgeAnchor(button);
      anchor.after(host);
      record = { host, container, background: '', fingerprint: null };
      mounted.set(button, record);
    }
    const now = Date.now();
    const background = !record.lastThemeCheck || now - record.lastThemeCheck >= 1000
      ? backgroundFor(button) : record.background;
    if (!record.lastThemeCheck || now - record.lastThemeCheck >= 1000) record.lastThemeCheck = now;
    if (background !== record.background) {
      record.background = background;
      applyBackgroundTokens(record.host.style, background, settings);
      if (activeTarget && record.container.contains(activeTarget)) {
        applyBackgroundTokens(tooltipEl.style, background, settings);
      }
    }
    record.spec = spec;
    const fingerprint = JSON.stringify([spec.groupType, spec.centerTipL2, spec.hasTopArc, spec.hasBottomArc,
      spec.topPct, spec.botPct]);
    if (fingerprint !== record.fingerprint) {
      // If the native reading changes while hovering, preserve the hovered region.
      const prior = activeTarget && record.container.contains(activeTarget) ? activeTarget : null;
      const pointer = activePointer;
      const role = prior?.dataset.period || (prior?.classList.contains('center-group') ? 'center' : 'argon');
      if (prior) hideTip();
      record.fingerprint = fingerprint;
      record.container.innerHTML = renderBadgeHTML(spec);
      bindBadgeInteractions(record);
      if (prior && pointer) {
        const selector = role === 'center' ? '.center-group' : role === 'argon' ? '.argon-group'
          : '[data-period="' + role + '"]';
        const replacement = record.container.querySelector(selector);
        if (replacement) showTip(record, replacement, ...pointer);
      }
    }
    updateCountdown(record);
  }

  function sync() {
    queued = false;
    if (signal.aborted || !document.body) return;
    const buttons = [...document.querySelectorAll(pickSelector)]
      .filter(button => !button.closest(popupContainerSelector));
    if (Date.now() >= attemptAt || !currentCore && buttons.some(button => !mounted.has(button))) {
      attemptAt = Date.now() + 1500;
      checkCore(buttons);
    }
    for (const button of buttons) {
      const spec = badgeSpec(modelLabel(button), cache.snapshot);
      if (spec) updateBadge(button, spec);
    }
    for (const [button, record] of mounted) {
      if (button.isConnected && modelGroup(modelLabel(button), cache.snapshot)) continue;
      if (activeTarget && record.container.contains(activeTarget)) hideTip();
      record.host.remove();
      mounted.delete(button);
    }
    const active = !!document.querySelector(cancelSelector);
    if (generating && !active) cache.refresh(read, 'generation');
    generating = active;
  }

  function queueSync() {
    if (queued || signal.aborted) return;
    queued = true;
    requestAnimationFrame(sync);
  }

  function queueDataSync() {
    if (signal.aborted) return;
    if (document.hidden) {
      // Hidden renderers suspend requestAnimationFrame, including during a hot attach.
      setTimeout(sync, 0);
    } else queueSync();
  }

  const observer = new MutationObserver(() => {
    if (!document.hidden) queueSync();
  });
  function start() {
    if (signal.aborted) return;
    observer.observe(document.documentElement, { subtree: true, childList: true,
      attributes: true, attributeFilter: ['aria-label'] });
    sync();
  }
  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true, signal });

  function foreground() {
    if (!document.hidden) cache.refresh(read, 'focus');
    queueSync();
  }
  window.addEventListener('focus', foreground, { signal });
  document.addEventListener('visibilitychange', foreground, { signal });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hideTip(); }, { signal });
  const timer = setInterval(() => {
    if (document.hidden) return;
    if (!cache.snapshot) {
      cache.refresh(read, 'initial');
    } else {
      cache.checkReset(read);
      if (cache.hasQueuedRefresh) {
        cache.flush(read);
      } else {
        const pollMs = generating ? refreshCfg.generatingIntervalMs : refreshCfg.idleIntervalMs;
        if (pollMs > 0 && cache.elapsedSinceLastRequest() >= pollMs) {
          cache.refresh(read, generating ? 'generating' : 'poll');
        }
      }
    }
    queueSync();
  }, 1000);

  window[key] = () => {
    abort.abort();
    clearInterval(timer);
    observer.disconnect();
    unsubscribe?.();
    restoreNative?.();
    cache.invalidate();
    for (const { host } of mounted.values()) host.remove();
    mounted.clear();
    tooltipHost?.remove();
    delete window[key];
  };
}
