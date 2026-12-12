import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

source = subprocess.check_output(
    ["node", "-e", "process.stdout.write(require('./index').injectionScript({ palette: 'emerald' }))"],
    encoding="utf-8",
)
probe_expr = subprocess.check_output(
    ["node", "-e", "process.stdout.write(require('./lib/cdp').TARGET_CHECK_EXPRESSION)"],
    encoding="utf-8",
)
settings_html = (Path(__file__).resolve().parent.parent / "settings.html").read_text(encoding="utf-8")

fixture = """<meta charset="utf-8"><body style="background:#ffffff"><div class="agy-composer-footer" style="display:flex;align-items:center"><button data-testid="model-selector-trigger" aria-label="Gemini 4 Argon">Gemini 4 Argon</button></div></body>"""
setup = """(() => {
const button=document.querySelector('button');
const ends=new Date(Date.now()+9000000).toISOString();
const quota=(bucketId,value)=>({bucketId,remaining:{case:'remainingFraction',value},resetTime:ends});
let argon=true;
const service={async retrieveUserQuotaSummary(){return {response:{groups:[{buckets:[
quota('gemini-5h',0),quota('gemini-weekly',.68),quota('3p-5h',.14),quota('3p-weekly',.51),
...(argon?[quota('gemini-argon-wtu-weekly',.2)]:[])]}]}};}};
button.__reactFiber$quota={dependencies:{firstContext:{memoizedValue:{core:{cloudCodeService:service}}}}};
window.selectTest=(label,pro)=>{argon=pro;button.setAttribute('aria-label',label);return service.retrieveUserQuotaSummary(false)};
})()"""

with sync_playwright() as runtime:
    browser = runtime.chromium.launch()
    page = browser.new_page(viewport={"width": 840, "height": 640})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_content(fixture)
    page.evaluate(setup)
    page.evaluate(source)
    badge = page.locator("[data-agy-quota-badge]")
    tip = page.locator("[data-agy-quota-tooltip] .quota-tooltip")
    assert badge.bounding_box()["width"] == 28
    badge.locator(".argon-group .argon-dot").nth(2).wait_for(state="attached", timeout=3000)
    assert badge.locator(".argon-dot").count() == 3
    assert badge.locator(".arc-fill--low").count() == 1
    assert badge.locator(".arc-group--bottom").count() == 0
    for selector, expected in ((".center-hit", "Gemini Argon"), (".argon-hit", "Gemini Argon"), (".arc-hit", "20%")):
        badge.locator(selector).focus()
        assert tip.get_attribute("aria-hidden") == "false"
        assert expected in tip.inner_text()
    page.keyboard.press("Escape")
    assert tip.get_attribute("aria-hidden") == "true"
    page.evaluate("selectTest('Gemini 4 Argon',false)")
    badge.locator(".arc-group--bottom").wait_for(state="attached", timeout=3000)
    assert badge.locator(".argon-dot").count() == 0
    assert badge.locator(".arc-group--top .arc-track--zero").count() == 1
    assert badge.locator(".arc-group--top .arc-fill").count() == 0
    page.evaluate("selectTest('Claude Sonnet',true)")
    badge.locator(".center-icon line").first.wait_for(state="attached", timeout=3000)
    assert badge.locator(".center-icon line").count() == 6
    assert badge.locator(".arc-group--top .arc-fill--low").count() == 1
    actual = badge.locator(".arc-group--top .arc-fill--low").evaluate(
        "(e)=>[getComputedStyle(e).stroke,getComputedStyle(e).getPropertyValue('--badge-low'),getComputedStyle(e).getPropertyValue('--badge-low-hover')]"
    )
    assert actual[0] in actual[1:], actual
    page.evaluate("window.__agy_quota_badge_dispose()")
    assert badge.count() == 0 and tip.count() == 0 and not errors, errors

    # Verify self-contained settings.html page & AGYPluginSettings bridge
    settings_page = browser.new_page(viewport={"width": 860, "height": 720})
    settings_page.on("pageerror", lambda error: errors.append(str(error)))
    bridge_mock = """
    <script>
      window.__savedPayloads = [];
      window.AGYPluginSettings = {
        onReady(cb) { setTimeout(() => cb({ settings: { palette: 'sage' }, theme: 'dark', running: true }), 0); },
        onThemeChange() {},
        onChange() {},
        resize() {},
        toast() {},
        async save(payload, opts) { window.__savedPayloads.push({ payload, opts }); return payload; }
      };
    </script>
    """
    injected_settings = settings_html.replace("<head>", "<head>" + bridge_mock, 1)
    settings_page.set_content(injected_settings)
    settings_page.locator("[data-palette-id='sage']").wait_for(state="visible", timeout=3000)
    assert settings_page.locator("#low-palette-grid [data-palette-id]").count() == 5
    assert settings_page.locator("#high-palette-grid [data-palette-id]").count() == 5
    assert settings_page.locator("#refresh-mode-grid [data-refresh-mode]").count() == 3
    settings_page.locator("[data-palette-id='neon-duo']").click()
    settings_page.locator("[data-refresh-mode='realtime']").click()
    assert len(settings_page.evaluate("window.__savedPayloads")) == 0
    settings_page.locator("#save-btn").click()
    saved = settings_page.evaluate("window.__savedPayloads")
    assert len(saved) == 1
    assert saved[-1]["payload"]["palette"] == "neon-duo", saved
    assert saved[-1]["payload"]["refreshMode"] == "realtime", saved

    # Verify Antigravity 44.9.1 input-box-bottom-toolbar wrapped trigger + mode-pill + data-model-label
    v44_page = browser.new_page(viewport={"width": 840, "height": 640})
    v44_page.on("pageerror", lambda error: errors.append(str(error)))
    v44_page.set_content("""<meta charset="utf-8"><body style="background:#181c24">
      <div data-testid="input-box-bottom-toolbar" style="display:flex;align-items:center;justify-content:space-between">
        <div id="left-row" style="display:flex;align-items:center;gap:4px">
          <div id="trigger-wrap" class="min-w-0">
            <button id="t1" data-testid="model-selector-trigger" data-model-label="Fast · Gemini 4 Argon" aria-label="Select model, current: Fast">Fast</button>
          </div>
          <button id="t2" data-testid="model-selector-mode-pill" data-mode-id="planning" aria-label="Change Planning model, currently Claude Opus 5.5 (Medium)">Claude Opus 5.5 · Medium</button>
        </div>
      </div>
    </body>""")
    v44_page.evaluate("""(() => {
      const ends = new Date(Date.now() + 9000000).toISOString();
      const quota = (bucketId, value) => ({ bucketId, remaining: { case: 'remainingFraction', value }, resetTime: ends });
      const service = { async retrieveUserQuotaSummary() {
        return { response: { groups: [{ buckets: [
          quota('gemini-5h', 0.72), quota('gemini-weekly', 0.64),
          quota('3p-5h', 0.45), quota('3p-weekly', 0.80),
          quota('gemini-argon-wtu-weekly', 0.35),
        ] }] } };
      } };
      for (const id of ['t1', 't2']) {
        document.getElementById(id).__reactFiber$quota = {
          dependencies: { firstContext: { memoizedValue: { core: { cloudCodeService: service } } } }
        };
      }
    })()""")
    v44_page.evaluate(source)
    v44_badges = v44_page.locator("[data-agy-quota-badge]")
    v44_badges.nth(1).wait_for(state="attached", timeout=3000)
    assert v44_badges.count() == 2, v44_badges.count()
    # First badge must sit outside #trigger-wrap as a sibling in #left-row
    assert v44_page.locator("#left-row > [data-agy-quota-badge]").count() == 2
    assert v44_page.locator("#trigger-wrap > [data-agy-quota-badge]").count() == 0
    v44_page.close()

    # Verify cold-start homepage probe waits for delayed model-selector-mode-pill mount
    ctx = browser.new_context(ignore_https_errors=True)
    cold_page = ctx.new_page()
    cold_page.on("pageerror", lambda error: errors.append(str(error)))
    cold_page.route(
        "https://127.0.0.1:4444/*",
        lambda route: route.fulfill(
            status=200,
            content_type="text/html; charset=utf-8",
            body="<!doctype html><html><body><div id='root'></div></body></html>",
        ),
    )
    cold_page.goto("https://127.0.0.1:4444/?project=cold-start")
    cold_page.evaluate(
        "setTimeout(() => { const b = document.createElement('button'); b.setAttribute('data-testid', 'model-selector-mode-pill'); document.getElementById('root').appendChild(b); }, 180);"
    )
    probe_status = cold_page.evaluate(f"() => {probe_expr}")
    assert probe_status == "ready", probe_status
    ctx.close()

    assert not errors, errors
    print("Browser UI: 28px badge, tooltips, Pro/Ultra, settings.html 10 palettes + 3 refresh modes + cold-start probe passed")
    browser.close()
