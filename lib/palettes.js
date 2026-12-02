const PALETTES = {
  // === 低饱和色系（来自 agy-quota-badge-prototype.html） ===
  sage: {
    id: "sage",
    name: "雾茶青",
    category: "low",
    desc: "温润鼠尾草青，柔和沉静",
    dots: ["#8eb2a6", "#cf9a7c"],
    light: { fill: "#588276", fillHover: "#466e62", wk: "#588276", wkHover: "#466e62", low: "#b87b59", lowHover: "#9f6342" },
    dark:  { fill: "#8eb2a6", fillHover: "#a6c9bd", wk: "#8eb2a6", wkHover: "#a6c9bd", low: "#cf9a7c", lowHover: "#e0ad90" }
  },
  slate: {
    id: "slate",
    name: "微醺暮蓝",
    category: "low",
    desc: "雾感灰蓝，清冷克制",
    dots: ["#8ba7c7", "#cfa27e"],
    light: { fill: "#587599", fillHover: "#466183", wk: "#587599", wkHover: "#466183", low: "#b57f58", lowHover: "#9c6742" },
    dark:  { fill: "#8ba7c7", fillHover: "#a5bfe0", wk: "#8ba7c7", wkHover: "#a5bfe0", low: "#cfa27e", lowHover: "#e2b693" }
  },
  stone: {
    id: "stone",
    name: "燕麦素灰",
    category: "low",
    desc: "中性暖灰石色，极简无感",
    dots: ["#aba79e", "#cc9378"],
    light: { fill: "#706c64", fillHover: "#57534c", wk: "#706c64", wkHover: "#57534c", low: "#ae6f54", lowHover: "#94583f" },
    dark:  { fill: "#aba79e", fillHover: "#c4c0b6", wk: "#aba79e", wkHover: "#c4c0b6", low: "#cc9378", lowHover: "#dfa68b" }
  },
  lavender: {
    id: "lavender",
    name: "薄藤灰紫",
    category: "low",
    desc: "经典淡雅灰紫，轻盈柔和",
    dots: ["#a89cc2", "#cf9782"],
    light: { fill: "#746894", fillHover: "#5d527d", wk: "#746894", wkHover: "#5d527d", low: "#b2745d", lowHover: "#985c46" },
    dark:  { fill: "#a89cc2", fillHover: "#bfb4d9", wk: "#a89cc2", wkHover: "#bfb4d9", low: "#cf9782", lowHover: "#e2ab96" }
  },
  duo: {
    id: "duo",
    name: "5h / 周双色微区分",
    category: "low",
    desc: "上弧雾青、下弧暮紫，双周期直觉分明",
    dots: ["#8bb3ac", "#98a1c4"],
    light: { fill: "#537f78", fillHover: "#416b64", wk: "#677099", wkHover: "#535c83", low: "#b87b59", lowHover: "#9f6342" },
    dark:  { fill: "#8bb3ac", fillHover: "#a4cbc4", wk: "#98a1c4", wkHover: "#b1bae0", low: "#cf9a7c", lowHover: "#e0ad90" }
  },

  // === 高饱和色系（鲜明高对比度方案） ===
  emerald: {
    id: "emerald",
    name: "翡翠极光",
    category: "high",
    desc: "高饱和翠绿配鲜明琥珀橙警示",
    dots: ["#10b981", "#f97316"],
    light: { fill: "#059669", fillHover: "#047857", wk: "#059669", wkHover: "#047857", low: "#ea580c", lowHover: "#c2410c" },
    dark:  { fill: "#10b981", fillHover: "#34d399", wk: "#10b981", wkHover: "#34d399", low: "#fb923c", lowHover: "#fdba74" }
  },
  ocean: {
    id: "ocean",
    name: "电光青蓝",
    category: "high",
    desc: "高亮科技蓝，清晰醒目",
    dots: ["#0ea5e9", "#f43f5e"],
    light: { fill: "#0284c7", fillHover: "#0369a1", wk: "#0284c7", wkHover: "#0369a1", low: "#e11d48", lowHover: "#be123c" },
    dark:  { fill: "#38bdf8", fillHover: "#7dd3fc", wk: "#38bdf8", wkHover: "#7dd3fc", low: "#fb7185", lowHover: "#fda4af" }
  },
  violet: {
    id: "violet",
    name: "星耀电紫",
    category: "high",
    desc: "高饱和霓虹紫，深浅背景对比凌厉",
    dots: ["#8b5cf6", "#f59e0b"],
    light: { fill: "#7c3aed", fillHover: "#6d28d9", wk: "#7c3aed", wkHover: "#6d28d9", low: "#d97706", lowHover: "#b45309" },
    dark:  { fill: "#a78bfa", fillHover: "#c4b5fd", wk: "#a78bfa", wkHover: "#c4b5fd", low: "#fbbf24", lowHover: "#fde68a" }
  },
  amber: {
    id: "amber",
    name: "流金琥珀",
    category: "high",
    desc: "暖調高饱和金橙配绯红低额警示",
    dots: ["#f59e0b", "#ef4444"],
    light: { fill: "#d97706", fillHover: "#b45309", wk: "#d97706", wkHover: "#b45309", low: "#dc2626", lowHover: "#991b1b" },
    dark:  { fill: "#fbbf24", fillHover: "#fde047", wk: "#fbbf24", wkHover: "#fde047", low: "#f87171", lowHover: "#fca5a5" }
  },
  "neon-duo": {
    id: "neon-duo",
    name: "霓虹双色（5h / 周）",
    category: "high",
    desc: "5h 电光青 + 周额度星耀紫，高对比双色区分",
    dots: ["#06b6d4", "#a855f7"],
    light: { fill: "#0891b2", fillHover: "#0e7490", wk: "#9333ea", wkHover: "#7e22ce", low: "#e11d48", lowHover: "#be123c" },
    dark:  { fill: "#22d3ee", fillHover: "#67e8f9", wk: "#c084fc", wkHover: "#d8b4fe", low: "#fb7185", lowHover: "#fda4af" }
  }
};

const DEFAULT_PALETTE_KEY = "sage";

function isValidHexColor(value) {
  return typeof value === "string" && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

function normalizeHexColor(value, fallback) {
  if (!isValidHexColor(value)) return fallback;
  const clean = value.trim().replace("#", "").toLowerCase();
  return "#" + (clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean);
}

function shiftHexBrightness(hex, amount) {
  const clean = normalizeHexColor(hex, "#888888").slice(1);
  const num = parseInt(clean, 16);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((num >> 16) & 255) + amount);
  const g = clamp(((num >> 8) & 255) + amount);
  const b = clamp((num & 255) + amount);
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function buildCustomPalette(custom = {}) {
  const fillDark = normalizeHexColor(custom.fillDark || custom.fill, "#38bdf8");
  const wkDark = normalizeHexColor(custom.wkDark || custom.wk || fillDark, fillDark);
  const lowDark = normalizeHexColor(custom.lowDark || custom.low, "#fb7185");

  const fillLight = normalizeHexColor(custom.fillLight, shiftHexBrightness(fillDark, -42));
  const wkLight = normalizeHexColor(custom.wkLight, shiftHexBrightness(wkDark, -42));
  const lowLight = normalizeHexColor(custom.lowLight, shiftHexBrightness(lowDark, -38));

  return {
    id: "custom",
    name: "自定义配色",
    category: "custom",
    desc: "自定义 5h、周额度与低额度警示色",
    dots: [fillDark, wkDark !== fillDark ? wkDark : lowDark],
    light: {
      fill: fillLight,
      fillHover: shiftHexBrightness(fillLight, -20),
      wk: wkLight,
      wkHover: shiftHexBrightness(wkLight, -20),
      low: lowLight,
      lowHover: shiftHexBrightness(lowLight, -22)
    },
    dark: {
      fill: fillDark,
      fillHover: shiftHexBrightness(fillDark, 24),
      wk: wkDark,
      wkHover: shiftHexBrightness(wkDark, 24),
      low: lowDark,
      lowHover: shiftHexBrightness(lowDark, 24)
    }
  };
}

function resolvePalette(settings) {
  const rawKey = typeof settings === "string"
    ? settings
    : (settings?.palette || settings?.colorScheme || DEFAULT_PALETTE_KEY);
  const key = String(rawKey || DEFAULT_PALETTE_KEY).trim();
  if (key === "custom" && settings && typeof settings === "object") {
    return buildCustomPalette(settings.customColors || settings.custom || {});
  }
  return PALETTES[key] || PALETTES[DEFAULT_PALETTE_KEY];
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    PALETTES,
    DEFAULT_PALETTE_KEY,
    isValidHexColor,
    normalizeHexColor,
    buildCustomPalette,
    resolvePalette
  };
}
