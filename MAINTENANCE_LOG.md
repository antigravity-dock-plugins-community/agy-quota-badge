# Antigravity Quota Badge — Maintenance Log

## [v1.2.2] - 2026-12-13 02:47

### Summary
- 适配 Antigravity `44.9.1` 输入框底栏与模型选择器重构，修复更新后额度圆标消失的问题：
  - `lib/renderer.js`：将 `pickSelector` 扩展为同时匹配 `[data-testid="model-selector-trigger"]` 与新版模式预设胶囊 `[data-testid="model-selector-mode-pill"]`（排除弹出菜单内部选项）；新增 `resolveBadgeAnchor()` 自动识别按钮外层单子元素非 flex 包裹层（`<div class="min-w-0">`）并将圆标挂载到外层横向 `flex` 行容器中同排显示；重构 `modelLabel()` 按优先级依次读取 `data-model-label`、`aria-label`、`textContent` 及 React Fiber `boundModelLabel`/`selectedModel` 提示，解决模式预设下仅显示 `Fast`/`Planning` 导致无法匹配模型分组的问题；将 `coreFrom()` React Fiber 向上搜索深度由 `180` 提升至 `600` 并兼容 `memoizedProps?.value?.core`。
  - `lib/cdp.js`：在 `waitForAntigravityPage()` 中兼容本地 `http:`/`https:` 回环页面，并将 `[data-testid="model-selector-mode-pill"]`、`[data-testid="input-box-bottom-toolbar"]`、`[data-agent-composer-root]` 纳入冷启动就绪探测。
  - `agy-plugin.json`、`package.json` — 版本号由 `1.2.1` 升级至 `1.2.2`。

### Files Changed
- `lib/renderer.js` — 兼容 `model-selector-mode-pill`、新增 `resolveBadgeAnchor()` 同排锚点挂载、`data-model-label`/Fiber 模型标签解析及 `600` 层 Fiber 上下文查找。
- `lib/cdp.js` — 兼容本地 `http:`/`https:` 回环地址与 `44.9.1` 底栏/模式胶囊就绪锚点。
- `agy-plugin.json`、`package.json` — 版本号同步升级至 `1.2.2`。
- `test/quota.test.js`、`test/browser_smoke.py` — 新增 `44.9.1` 包裹层触发器、`model-selector-mode-pill`、`data-model-label` 及冷启动探测回归测试。
- `dist/agy-quota-badge-v1.2.2.zip` — 构建 `v1.2.2` 发行包。

### Verification
- `Get-ChildItem -Path index.js,lib\*.js,test\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; Write-Output "SYNTAX_OK"` -> `SYNTAX_OK`
- `npm test` -> 10/10 项全部通过（`fail: 0`, `skipped: 0`）。
- `python -B test/browser_smoke.py` -> `Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + 3 refresh modes + cold-start probe passed`。
- `python -B scripts/package.py` -> `[OK] agy-quota-badge-v1.2.2.zip | v1.2.2 | files=11 | size=37533 | sha256=90acb2f8ebe2a8680e16ef2ea30085ebf34d51dcdd4132185bf1f75230f73d28`。

## [v1.2.1] - 2026-11-25 11:03

### Summary
- 修复首次打开 Antigravity 停留在首页时额度圆标可能不显示、必须手动点进任意会话才会出现的问题：
  - 在 `lib/cdp.js` 新增自包含页面就绪探测 `waitForAntigravityPage`（`TARGET_CHECK_EXPRESSION`），区分 `'ready'`、`'pending'` 与 `'unsupported'` 三态；当处于 `https://127.0.0.1` / `localhost` 首页冷启动尚未渲染出模型选择器时，通过 `MutationObserver` 与加载事件最长等待 `4200ms`，就绪后立即挂载。
  - 若首轮探测仍返回 `'pending'`（或遇到页面导航/上下文重建的瞬态错误），不再将当前首页误加入 `ignoredTargets` 黑名单，而是写入 `pendingTargets` 按退避间隔（`1.5s -> 3s -> 5s -> 10s -> 15s`）自动重试直至成功挂载。
  - 当页面 URL 在探测握手期间发生跳转或变化时，及时清理旧 `ignoredTargets` / `pendingTargets` 记录并补排同步。

### Files Changed
- `lib/cdp.js` — 新增 `waitForAntigravityPage`、`TARGET_CHECK_EXPRESSION`、`pendingTargets` 重试退避与瞬态错误/URL 竞态保护，将连接握手超时由 `6000ms` 提升至 `7000ms`。
- `package.json`、`agy-plugin.json` — 版本号由 `1.2.0` 升级至 `1.2.1`。
- `test/quota.test.js`、`test/browser_smoke.py` — 新增首页冷启动 `'pending'` 重试、瞬态错误不拉黑、握手期 URL 变更及 Playwright 首页延迟挂载测试。
- `dist/agy-quota-badge-v1.2.1.zip` — 构建 `v1.2.1` 发行包。

### Verification
- `node --check index.js` 及 `lib/*.js`、`test/*.js` -> `SYNTAX_OK`。
- `npm test` -> 10/10 项全部通过，0 失败（耗时 `521.48ms`）。
- `python -B test/browser_smoke.py` -> `Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + 3 refresh modes + cold-start probe passed`。
- `python -B scripts/package.py` -> `[OK] agy-quota-badge-v1.2.1.zip | v1.2.1 | files=11 | size=37022 | sha256=b75cf2af5e182bca78d1c60784cf8a397e33657d0fb934f91147911cc0bd38d4`。
- 解包 `dist/agy-quota-badge-v1.2.1.zip` 并在隔离端口 `12419` 连接模拟冷启动首页 CDP（首轮返回 `pending`、次轮返回 `ready`） -> `GET /health` 16 ms 返回 `{"service":"agy-quota-badge","version":"1.2.1","cdpPort":1522,"attachedPages":1,"palette":"sage","refreshMode":"balanced"}`（`probeCount=2`）；重复 `--daemon` 输出 `Service already running`；`--stop` 返回退出码 `0` 且状态文件清理完毕。

### Publication
- 已上传 `dist/agy-quota-badge-v1.2.1.zip`（`37,022` 字节，SHA-256 `b75cf2af5e182bca78d1c60784cf8a397e33657d0fb934f91147911cc0bd38d4`）至 `haoan33/AGY-Dock` Release `v2.4.0`。
- 已更新远程仓库 `plugins-catalog.json` 中的 `agy-quota-badge` 条目至 `v1.2.1`（提交 `8a18f14d8a47a8f74136518fd148af0ac7ddf19d`）。

## [v1.2.0] - 2026-11-19 20:08

### Summary
- 优化原生额度刷新与同步机制，解决高频连续使用或长任务期间数值滞后及突然大幅跳变的问题：
  - 全部主动刷新请求改为传参 `read(true)` 绕过 Antigravity 本地旧缓存直连服务端拉取最新读数；
  - 新增冷却期内尾随排队补刷（`queuedReason` + `flush`），连续多轮快速对话结束时不再丢弃最新一轮的刷新；
  - 新增前景自适应周期轮询（仅窗口可见时运行）：`balanced` 默认模式下生成中每 `12s`、空闲每 `30s` 轮询且最小冷却降至 `5s`；
  - 在 `settings.html` 新增「额度刷新频率」配置项（支持 `实时优先`、`均衡实时（默认）`、`省流模式`），同样仅在点击「保存并立即应用」后持久化并热重载生效。

### Files Changed
- `lib/quota.js` — 新增 `REFRESH_MODES` / `resolveRefreshConfig`，将默认冷却降至 `5000ms`、强制实时拉取 `read(true)`，并实现 `queuedReason` 尾随补刷与 `flush()` / `elapsedSinceLastRequest()`。
- `lib/renderer.js` — 根据 `settings.refreshMode` 驱动前台 1s 定时器内的生成中/空闲周期轮询及队列补刷，后台自动暂停。
- `index.js` — 统一解析并归一化 `palette` 与 `refreshMode` 配置，`/health` 接口同步返回 `refreshMode`。
- `settings.html` — 新增「额度刷新频率」选择卡片并接入手动保存/恢复默认流程。
- `agy-plugin.json`、`package.json`、`README.md` — 版本号由 `1.1.1` 升级至 `1.2.0`。
- `test/quota.test.js`、`test/browser_smoke.py` — 补充短冷却、尾随补刷、刷新频率预设与设置页 3 种刷新模式验证。
- `dist/agy-quota-badge-v1.2.0.zip` — 构建 `v1.2.0` 发行包。

### Verification
- `npm test` -> 7 项全部通过，0 失败。
- `node --check`（检查 `index.js`、`lib/*.js`、`test/quota.test.js`） -> 全部语法检查通过。
- `python -B test/browser_smoke.py` -> `Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + 3 refresh modes + save-only passed`。
- `python -B scripts/package.py` -> `[OK] agy-quota-badge-v1.2.0.zip | v1.2.0 | files=11 | size=35931 | sha256=7aa684977d9ca1532d87fb5ce233a91f34eef370e0d557f79c33173f2b4d9918`。
- 解包 `dist/agy-quota-badge-v1.2.0.zip` 并在隔离端口 `12419` 写入 `{"palette":"violet","refreshMode":"realtime"}` 启动守护进程 -> `GET /health` 46 ms 返回 `{"service":"agy-quota-badge","version":"1.2.0","cdpPort":2904,"attachedPages":1,"palette":"violet","refreshMode":"realtime"}`；重复触发输出 `Service already running`；`--stop` 干净退出。

## [v1.1.1] - 2026-11-17 22:14

### Summary
- 调整 `settings.html` 配色切换交互：点击预设配色卡片、调整自定义取色器或点击恢复默认时仅更新设置页内实时预览并标记未保存状态，只有点击右下角「保存并立即应用」按钮后才写入 `settings.json` 并触发热重载生效。

### Files Changed
- `settings.html` — 移除切换配色卡片与取色器时的自动保存，改为仅点击 `#save-btn` 时调用 `window.AGYPluginSettings.save(...)`。
- `agy-plugin.json`、`package.json` — 版本号由 `1.1.0` 升级至 `1.1.1`。
- `test/browser_smoke.py` — 验证点击配色卡片不触发保存、点击「保存并立即应用」按钮才持久化。
- `dist/agy-quota-badge-v1.1.1.zip` — 构建 `v1.1.1` 发行包。

### Verification
- `npm test` -> 7 项全部通过，0 失败。
- `python -B test/browser_smoke.py` -> `Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + custom bridge passed`（已断言点击卡片时保存次数为 0，点击保存按钮后保存次数为 1）。
- `python -B scripts/package.py` -> `[OK] agy-quota-badge-v1.1.1.zip | v1.1.1 | files=11 | size=34539 | sha256=2732942fc86ea7021582dbbc07ea949a3b6ee48fa2ac040e3e772d5f3de871db`。

## [v1.1.0] - 2026-11-17 21:30

### Summary
- 按照 AGY 插件自包含设置页规范新增 `settings.html` 与 `lib/palettes.js`，通过 `window.AGYPluginSettings` 通信桥实现配色方案切换、实时交互预览与持久化（`settings.json`），支持运行中热重载立即生效。
- 完整集成交互原型（`agy-quota-badge-prototype.html`）中的 5 款低饱和色系方案（`雾茶青`、`微醺暮蓝`、`燕麦素灰`、`薄藤灰紫`、`5h / 周双色微区分`），新增 5 款高饱和色系方案（`翡翠极光`、`电光青蓝`、`星耀电紫`、`流金琥珀`、`霓虹双色`）以及自定义三色混色支持。
- 同步升级 `agy-plugin.json`、`package.json` 版本号至 `1.1.0` 并开启 `"hasSettings": true`，更新打包脚本与自动化验证用例。

### Files Changed
- `lib/palettes.js` — 新增 5 款低饱和原型配色、5 款高饱和配色及自定义色板解析与明暗自适应算法。
- `settings.html` — 新增零外部依赖的自包含后台设置页面，复用宿主 CSS 变量并接入 `window.AGYPluginSettings` 通信桥，提供 28 px 实景与放大几何实时预览。
- `index.js`、`lib/badge.js`、`lib/renderer.js` — 支持读取 `settings.json`（兼容 UTF-8 BOM）并将所选配色注入圆标与悬浮提示渲染，`/health` 接口返回当前生效的 `palette`。
- `agy-plugin.json`、`package.json` — 升级版本至 `1.1.0`，声明 `"hasSettings": true` 与 `"settingsEntry": "settings.html"`。
- `scripts/package.py`、`test/quota.test.js`、`test/browser_smoke.py`、`README.md` — 将 `settings.html` 纳入打包与清单校验，新增预设/自定义配色单测与设置页端到端测试。
- `dist/agy-quota-badge-v1.1.0.zip` — 构建 `v1.1.0` 发行包。

### Verification
- `npm test` -> 7 项测试全部通过，0 失败。
- `node --check`（检查 `index.js`、`lib/*.js`、`test/quota.test.js`） -> 全部语法检查通过。
- `python -B test/browser_smoke.py` -> `Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + custom bridge passed`。
- `python -B scripts/package.py` -> `[OK] agy-quota-badge-v1.1.0.zip | v1.1.0 | files=11 | size=34392 | sha256=26311745b06d2e29c5c16735ae7af58a070f3fadf437a33a40f720b1cf3a0317`。
- 解包 `dist/agy-quota-badge-v1.1.0.zip` 并写入 `settings.json`（`{"palette":"neon-duo"}`），启动后台守护进程 `node .verify-package/index.js --daemon` -> `GET /health` 在 41 ms 内返回 `{"service":"agy-quota-badge","version":"1.1.0","cdpPort":7321,"attachedPages":1,"palette":"neon-duo"}`；重复启动输出 `Service already running`；执行 `--stop` 干净退出并清理页面挂载。

## [v1.0.0] - 2026-11-17 01:49

### Summary
- 从用户提供的原型移植 28 px 薄藤灰紫圆标，保留逐弧、中心和 Argon 三点悬停、动效、追随鼠标的两行提示与低额度警示色。
- 接入 AGY 原生额度服务，以原生分组决定 Argon 周额度独立状态，采用事件刷新、60 秒限频与本地倒计时。

### Files Changed
- `index.js`、`lib/cdp.js`、`lib/service.js` — 单实例守护、CDP 挂载、健康检查和停止清理。
- `lib/badge.css`、`lib/badge.js`、`lib/quota.js`、`lib/renderer.js` — 紫色原型移植、原生额度模型、刷新和注入。
- `agy-plugin.json`、`package.json`、`scripts/package.py`、`test/`、`README.md` — 安装清单、打包脚本、自动化和浏览器验证。
- `dist/agy-quota-badge-v1.0.0.zip` — 本地发行包。

### Verification
- `npm test` -> 6 项通过，0 失败。
- `node --check`（对所有插件及测试 JS 文件） -> 全部通过。
- `python -B test/browser_smoke.py` -> 28 px、三类悬停、Pro/Ultra、0% 空轨、低额度警示和卸载清理通过；Pro/Ultra 切换在隔离夹具中验证。
- `python -B scripts/package.py` -> 9 文件，19144 字节；ZIP 与清单校验通过；SHA-256 `c1982e6a178e387d7378d3b8f52da69fa5b6410a785872f51aac8be6381ea2d6`。
- 从 ZIP 解包运行 `node .verify-package/index.js --daemon`，实际附着 1 个 AGY 页面；重复运行输出 `Service already running`。本地 `GET /health` 返回 HTTP 200，约 46 ms。
- CDP 读取实际 AGY 圆标 -> 28 px、两段已读到原生百分比、中心提示可见、动画 155 ms。
- `node .verify-package/index.js --stop` -> 退出成功，状态文件清除，实际 AGY 页面上圆标、提示和注入清理函数移除。
