const R = 11.0;
const CX = 14;
const CY = 14;
const TOP_START = -197;
const TOP_END = 17;     // span 214deg
const BOT_START = 39;
const BOT_END = 141;    // span 102deg

function polar(deg, r = R) {
  const rad = (deg * Math.PI) / 180;
  return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
}

function describeArc(startDeg, endDeg, r = R) {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.01) return "";
  const [x1, y1] = polar(startDeg, r);
  const [x2, y2] = polar(endDeg, r);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${x1.toFixed(3)} ${y1.toFixed(3)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`;
}

// Compute relative luminance and blend solid colors cleanly against any solid bg
function parseHex(hex) {
  const clean = hex.replace("#", "");
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(bgHex, fgHex, ratio) {
  const [br, bg, bb] = parseHex(bgHex);
  const [fr, fg, fb] = parseHex(fgHex);
  const r = Math.round(br + (fr - br) * ratio);
  const g = Math.round(bg + (fg - bg) * ratio);
  const b = Math.round(bb + (fb - bb) * ratio);
  return `rgb(${r}, ${g}, ${b})`;
}

function hexLuminance(hex) {
  const [r8, g8, b8] = parseHex(hex);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
}

function applyBackgroundTokens(root, hex, paletteConfig) {
  const activePalette = resolvePalette(paletteConfig);
  const Y = hexLuminance(hex);
  const isLight = Y > 0.28;
  const isMid = Y > 0.11 && Y <= 0.45;

  if (isLight) {
    const pal = activePalette.light;
    // Solid blended badge colors prevent stroke-crossing/edge alpha doubling
    root.setProperty("--badge-icon", mixHex(hex, "#1a212c", isMid ? 0.72 : 0.58));
    root.setProperty("--badge-icon-hover", mixHex(hex, "#161c24", 0.88));
    root.setProperty("--badge-track", mixHex(hex, "#1a212c", isMid ? 0.20 : 0.13));
    root.setProperty("--badge-track-hover", mixHex(hex, "#1a212c", 0.24));
    root.setProperty("--badge-zero-track", mixHex(hex, "#9e664e", isMid ? 0.28 : 0.21));
    root.setProperty("--badge-fill", mixHex(hex, pal.fill, 0.80));
    root.setProperty("--badge-fill-hover", mixHex(hex, pal.fillHover, 0.90));
    root.setProperty("--badge-fill-wk", mixHex(hex, pal.wk, 0.80));
    root.setProperty("--badge-fill-wk-hover", mixHex(hex, pal.wkHover, 0.90));
    root.setProperty("--badge-low", mixHex(hex, pal.low, 0.82));
    root.setProperty("--badge-low-hover", mixHex(hex, pal.lowHover, 0.92));

    root.setProperty("--tip-bg", "rgba(255, 255, 255, 0.96)");
    root.setProperty("--tip-border", "rgba(26, 32, 41, 0.12)");
    root.setProperty("--tip-text", "#1a2029");
    root.setProperty("--tip-sub", "rgba(26, 32, 41, 0.62)");
    root.setProperty("--tip-shadow", "0 8px 24px rgba(15, 23, 42, 0.12)");
  } else {
    const pal = activePalette.dark;
    root.setProperty("--badge-icon", mixHex(hex, "#e8eef6", isMid ? 0.78 : 0.68));
    root.setProperty("--badge-icon-hover", mixHex(hex, "#f5f8fc", 0.94));
    root.setProperty("--badge-track", mixHex(hex, "#e8eef6", isMid ? 0.21 : 0.14));
    root.setProperty("--badge-track-hover", mixHex(hex, "#e8eef6", 0.25));
    root.setProperty("--badge-zero-track", mixHex(hex, "#d69e80", isMid ? 0.30 : 0.22));
    root.setProperty("--badge-fill", mixHex(hex, pal.fill, 0.86));
    root.setProperty("--badge-fill-hover", mixHex(hex, pal.fillHover, 0.96));
    root.setProperty("--badge-fill-wk", mixHex(hex, pal.wk, 0.86));
    root.setProperty("--badge-fill-wk-hover", mixHex(hex, pal.wkHover, 0.96));
    root.setProperty("--badge-low", mixHex(hex, pal.low, 0.88));
    root.setProperty("--badge-low-hover", mixHex(hex, pal.lowHover, 0.96));

    root.setProperty("--tip-bg", "rgba(22, 25, 31, 0.95)");
    root.setProperty("--tip-border", "rgba(255, 255, 255, 0.13)");
    root.setProperty("--tip-text", "#f1f4f8");
    root.setProperty("--tip-sub", "rgba(241, 244, 248, 0.64)");
    root.setProperty("--tip-shadow", "0 10px 26px rgba(0, 0, 0, 0.34)");
  }
}

function buildClaudeGptPath() {
  // Hybrid GPT tangential open-hexagon core + Claude alternating tilted radiant rays
  // Each stroke runs cleanly along a hexagon edge from v_{k-1} through v_k and extends outward,
  // yielding an immaculate open hexagonal core with zero inward nubs.
  const lines = [];
  const tilt = 15;
  const rHex = 1.92;
  for (let k = 0; k < 6; k++) {
    const aCurr = ((tilt + k * 60) * Math.PI) / 180;
    const aPrev = ((tilt + (k - 1) * 60) * Math.PI) / 180;

    const x0 = CX + rHex * Math.cos(aPrev);
    const y0 = CY + rHex * Math.sin(aPrev);
    const xv = CX + rHex * Math.cos(aCurr);
    const yv = CY + rHex * Math.sin(aCurr);

    const dx = (xv - x0) / rHex;
    const dy = (yv - y0) / rHex;
    const ext = k % 2 === 0 ? 3.55 : 2.55;

    const x1 = xv + dx * ext;
    const y1 = yv + dy * ext;

    lines.push(
      `<line x1="${x0.toFixed(2)}" y1="${y0.toFixed(2)}" x2="${x1.toFixed(2)}" y2="${y1.toFixed(2)}" stroke="currentColor" stroke-width="1.08" stroke-linecap="round" />`
    );
  }
  return lines.join("");
}

const CLAUDE_GPT_SVG = buildClaudeGptPath();

function renderCenterIcon(spec) {
  let iconInner = "";
  if (spec.groupType === "claude-gpt") {
    iconInner = CLAUDE_GPT_SVG;
  } else {
    // Classic Gemini 4-pointed star
    iconInner = `
      <path
        d="M 14 8.7 Q 14.55 13.45 19.3 14 Q 14.55 14.55 14 19.3 Q 13.45 14.55 8.7 14 Q 13.45 13.45 14 8.7 Z"
        fill="currentColor"
      />
    `;
  }

  return `
    <g class="center-group" data-tip-l1="${spec.centerTipL1}" data-tip-l2="${spec.centerTipL2}">
      <g class="center-icon" aria-hidden="true">
        ${iconInner}
      </g>
      <circle
        class="center-hit"
        cx="14"
        cy="14"
        r="6.1"
        tabindex="0"
        role="button"
        aria-label="${spec.centerTipL1}，${spec.centerTipL2}"
      />
    </g>
  `;
}

// Argon bottom emblem (Pro Gemini 4 Argon only):
// 3 dots spaced uniformly along r = 11.0 at 52° · 90° · 128° (optically equal ~26° gaps to center dot and top arc)
function renderArgonEmblem() {
  const [rx, ry] = polar(52);
  const [cx, cy] = polar(90);
  const [lx, ly] = polar(128);
  const hitD = describeArc(44, 136);
  return `
    <g class="argon-group" data-tip-l1="Gemini Argon" data-tip-l2="独立周额度标识">
      <circle class="argon-dot" cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="0.95" />
      <circle class="argon-dot" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.28" />
      <circle class="argon-dot" cx="${rx.toFixed(2)}" cy="${ry.toFixed(2)}" r="0.95" />
      <path
        class="argon-hit"
        tabindex="0"
        role="button"
        aria-label="Gemini Argon 独立周额度标识"
        d="${hitD}"
      />
    </g>
  `;
}

function buildArcSegment({ kind, startDeg, endDeg, pct, label, reset }) {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null;
  const isZero = clamped === 0;
  const isLow = clamped > 0 && clamped <= 25;

  const trackD = describeArc(startDeg, endDeg);
  // CRITICAL: when pct === 0, omit the fill path completely so NO start-point dot ever renders.
  const fillEnd = startDeg + ((endDeg - startDeg) * clamped) / 100;
  const fillD = isZero || clamped === null ? "" : describeArc(startDeg, fillEnd);
  const hitD = describeArc(startDeg + 1.5, endDeg - 1.5);

  const tipL1 = clamped === null ? `${label}暂不可用` : `${label}剩余 ${clamped}%`;
  const tipL2 = reset || "";

  const fillCls = ["arc-fill", kind === "bottom" ? "arc-fill--wk" : "", isLow ? "arc-fill--low" : ""]
    .filter(Boolean)
    .join(" ");

  return `
    <g class="arc-group arc-group--${kind}" data-period="${kind}" data-tip-l1="${tipL1}" data-tip-l2="${tipL2}">
      <path class="arc-track ${isZero ? "arc-track--zero" : ""}" d="${trackD}" />
      ${fillD ? `<path class="${fillCls}" d="${fillD}" />` : ""}
      <path
        class="arc-hit"
        tabindex="0"
        role="button"
        aria-label="${tipL1}，${tipL2}"
        d="${hitD}"
      />
    </g>
  `;
}

function renderBadgeHTML(spec) {
  const topArc = spec.hasTopArc ? buildArcSegment({
    kind: "top",
    startDeg: TOP_START,
    endDeg: TOP_END,
    pct: spec.topPct,
    label: spec.topLabel,
    reset: spec.topReset
  }) : "";

  const botArc = spec.hasBottomArc
    ? buildArcSegment({
        kind: "bottom",
        startDeg: BOT_START,
        endDeg: BOT_END,
        pct: spec.botPct,
        label: spec.botLabel,
        reset: spec.botReset
      })
    : "";

  const argonEmblem = spec.hasArgonEmblem ? renderArgonEmblem() : "";
  const centerIcon = renderCenterIcon(spec);

  return `
    <svg viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
      ${topArc}
      ${botArc}
      ${argonEmblem}
      ${centerIcon}
    </svg>
  `;
}
