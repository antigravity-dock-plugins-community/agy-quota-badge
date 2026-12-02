const BUCKET_TYPES = new Map([
  ['gemini-5h', ['gemini', 'hour']],
  ['gemini-weekly', ['gemini', 'week']],
  ['3p-5h', ['partners', 'hour']],
  ['3p-weekly', ['partners', 'week']],
  ['gemini-argon-wtu-weekly', ['argon', 'week']],
]);

const DEFAULT_REFRESH_MODE = 'balanced';

const REFRESH_MODES = {
  realtime: {
    id: 'realtime',
    name: '实时优先',
    desc: '生成中每 8 秒 · 空闲每 20 秒 · 冷却 3 秒',
    cooldownMs: 3000,
    generatingIntervalMs: 8000,
    idleIntervalMs: 20000,
  },
  balanced: {
    id: 'balanced',
    name: '均衡实时（默认）',
    desc: '生成中每 12 秒 · 空闲每 30 秒 · 冷却 5 秒',
    cooldownMs: 5000,
    generatingIntervalMs: 12000,
    idleIntervalMs: 30000,
  },
  eco: {
    id: 'eco',
    name: '省流模式',
    desc: '仅生成结束与切回前台刷新 · 冷却 60 秒',
    cooldownMs: 60000,
    generatingIntervalMs: 0,
    idleIntervalMs: 0,
  },
};

function resolveRefreshConfig(settings) {
  const rawKey = typeof settings === 'string'
    ? settings
    : (settings?.refreshMode || DEFAULT_REFRESH_MODE);
  const key = String(rawKey || DEFAULT_REFRESH_MODE).trim();
  return REFRESH_MODES[key] || REFRESH_MODES[DEFAULT_REFRESH_MODE];
}

function normalizeQuota(result) {
  const groups = result?.response?.groups;
  if (!Array.isArray(groups)) return null;
  const snapshot = { gemini: {}, partners: {}, argon: {} };
  for (const group of groups) {
    if (!Array.isArray(group?.buckets)) continue;
    for (const bucket of group.buckets) {
      const type = BUCKET_TYPES.get(bucket?.bucketId);
      if (!type || bucket.disabled === true) continue;
      const [pool, period] = type;
      const fraction = bucket.remaining?.case === 'remainingFraction'
        ? bucket.remaining.value : bucket.remainingFraction;
      // A recognized bucket still exists if its reading is temporarily unavailable.
      const percent = Number.isFinite(fraction) && fraction >= 0 && fraction <= 1
        ? Math.min(fraction < 1 ? 99 : 100, Math.max(fraction > 0 ? 1 : 0, Math.round(fraction * 100)))
        : null;
      const reset = bucket.resetTime;
      const timestamp = typeof reset === 'object' && reset
        ? Number(reset.seconds ?? 0) * 1000 + (reset.nanos ?? 0) / 1e6
        : (typeof reset === 'string' ? Date.parse(reset) : NaN);
      snapshot[pool][period] = { percent, resetAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null };
    }
  }
  return snapshot;
}

function modelGroup(label, snapshot) {
  if (/\bargon\b/i.test(label) && snapshot?.argon.week) return 'argon';
  if (/\b(?:claude|gpt)\b/i.test(label)) return 'partners';
  if (/\b(?:gemini|argon|carbon|hydrogen|orchestrator)\b/i.test(label)) return 'gemini';
  return null;
}

function resetLabel(period, now = Date.now()) {
  if (!period?.resetAt) return '';
  const remaining = period.resetAt - now;
  if (remaining <= 0) return '等待刷新';
  let minutes = Math.ceil(remaining / 60000);
  const days = Math.floor(minutes / 1440);
  minutes %= 1440;
  const hours = Math.floor(minutes / 60);
  minutes %= 60;
  const duration = days ? days + 'd' + (hours ? hours + 'h' : '')
    : hours ? hours + 'h' + (minutes ? minutes + 'm' : '') : minutes + 'm';
  return 'Resets in ' + duration;
}

function badgeSpec(label, snapshot) {
  const group = modelGroup(label, snapshot);
  if (!group) return null;
  const pool = snapshot?.[group] || {};
  const argon = group === 'argon';
  const top = argon ? pool.week : pool.hour;
  const bottom = argon ? null : pool.week;
  const waiting = !snapshot;
  return {
    groupType: group === 'partners' ? 'claude-gpt' : group,
    centerTipL1: argon ? 'Gemini Argon' : group === 'partners' ? 'Claude 和 GPT' : 'Gemini 共享额度',
    centerTipL2: waiting ? '等待 AGY 额度数据' : argon ? '独立周额度（Pro）'
      : group === 'partners' ? '第三方模型共享额度'
        : /\bargon\b/i.test(label) ? '含 Argon · 5h + 周共享池' : '5 小时与周额度共享池',
    hasTopArc: waiting || !!top,
    hasBottomArc: waiting || !!bottom,
    hasArgonEmblem: argon,
    topLabel: argon ? '周额度' : '5 小时额度',
    botLabel: '周额度',
    topPct: top?.percent ?? null,
    botPct: bottom?.percent ?? null,
    topReset: resetLabel(top),
    botReset: resetLabel(bottom),
    top,
    bottom,
  };
}

function quotaCache({ now = Date.now, changed, cooldownMs = 5000 }) {
  let snapshot = null;
  let lastGood = -Infinity;
  let lastRequest = -Infinity;
  let epoch = 0;
  let order = 0;
  let accepted = 0;
  let pending = null;
  let queuedReason = null;
  const resetChecks = new Set();

  function apply(result, requestEpoch, sequence) {
    if (requestEpoch !== epoch || sequence < accepted) return;
    const next = normalizeQuota(result);
    if (!next || !Object.values(next).some(pool => Object.keys(pool).length)) return;
    accepted = sequence;
    snapshot = next;
    lastGood = now();
    changed();
  }

  function observe(result) {
    const version = epoch;
    const sequence = ++order;
    Promise.resolve(result).then(value => apply(value, version, sequence)).catch(() => {});
  }

  function invalidate() {
    epoch++;
    snapshot = null;
    lastGood = lastRequest = -Infinity;
    pending = null;
    queuedReason = null;
    resetChecks.clear();
    changed();
  }

  function refresh(read, reason) {
    if (!read) return null;
    const elapsed = now() - lastRequest;
    const goodElapsed = now() - lastGood;
    const blockedByCooldown = elapsed < cooldownMs
      || (reason !== 'initial' && reason !== 'reset' && goodElapsed < cooldownMs);
    if (pending || blockedByCooldown) {
      if (reason === 'generation' || reason === 'focus' || reason === 'reset') {
        queuedReason = reason;
      }
      return null;
    }
    queuedReason = null;
    lastRequest = now();
    const version = epoch;
    const sequence = ++order;
    const job = Promise.resolve().then(() => read(true));
    pending = job;
    job.then(value => apply(value, version, sequence)).catch(() => {}).finally(() => {
      if (pending === job) pending = null;
    });
    return job;
  }

  function flush(read) {
    if (!queuedReason) return null;
    return refresh(read, queuedReason);
  }

  function elapsedSinceLastRequest() {
    return now() - lastRequest;
  }

  function checkReset(read) {
    const reached = [];
    for (const [group, pool] of Object.entries(snapshot || {})) {
      for (const [period, bucket] of Object.entries(pool)) {
        const key = group + ':' + period + ':' + bucket.resetAt;
        if (bucket.resetAt && bucket.resetAt <= now() && !resetChecks.has(key)) reached.push(key);
      }
    }
    if (reached.length && refresh(read, 'reset')) reached.forEach(key => resetChecks.add(key));
  }

  return {
    get snapshot() { return snapshot; },
    get hasQueuedRefresh() { return queuedReason !== null; },
    observe,
    invalidate,
    refresh,
    flush,
    elapsedSinceLastRequest,
    checkReset,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_REFRESH_MODE,
    REFRESH_MODES,
    resolveRefreshConfig,
    normalizeQuota,
    modelGroup,
    resetLabel,
    badgeSpec,
    quotaCache,
  };
}
