# Antigravity Quota Badge

独立的 AGY 插件。在模型选择器旁显示 28 px 额度圆标，支持按弧、中心图标和 Argon 三点分别悬停。剩余 25% 及以下使用警示色，0% 保留空轨道。Pro 的 Argon 使用独立周额度和三点标识；没有独立 Argon 额度时沿用 Gemini 组。

内置自包含后台设置页（`settings.html`），可在 AGY Plugin Manager 的「我的插件 → 管理 → 插件设置」中预览并配置（点击「保存并立即应用」后生效）：
- **低饱和色系（5 款原型方案）**：雾茶青（默认）、微醺暮蓝、燕麦素灰、薄藤灰紫、5h / 周双色微区分
- **高饱和色系（5 款高对比方案）**：翡翠极光、电光青蓝、星耀电紫、流金琥珀、霓虹双色（5h / 周）
- **自定义色板**：自由设置 5 小时上弧、周额度下弧与低额度警示色，自动适配浅色与深色背景
- **额度刷新频率**：支持 `实时优先`（生成中 8s / 空闲 20s / 冷却 3s）、`均衡实时（默认）`（生成中 12s / 空闲 30s / 冷却 5s）、`省流模式`（仅生成结束与前台切换，冷却 60s），冷却期内触发的生成结束事件会自动排队补刷

从 [Releases](https://github.com/haoan33/AGY-Plugin-Manager/releases) 下载 ZIP，拖入 AGY Plugin Manager 的「我的插件」，也可从插件市场安装。需要 Node.js 22+ 与通过管理器打开的 Antigravity CDP。

额度由正在运行的 AGY 原生客户端实时接口（`force = true`）提供，插件通过内存缓存显示。原生更新即刻同步；窗口在前台可见时按所选刷新频率进行自适应周期轮询与事件补刷，窗口隐藏时自动暂停，切回前台立即同步。健康接口不包含账号或额度数据。

本地验证使用 `npm test` 和 `python scripts/package.py`。已安装 Python Playwright 和 Chromium 时，可从插件目录执行 `python -B test/browser_smoke.py` 检查交互。
