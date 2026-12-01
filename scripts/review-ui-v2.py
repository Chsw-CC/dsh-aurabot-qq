"""Run against a local, signed-in DSH review instance with sandbox, WebQQ and QQ Space installed."""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

SCHEMES = ["default", "latte", "frappe", "macchiato", "mocha", "rosepine", "rosepine-moon",
           "rosepine-dawn", "nord", "everforest-dark", "everforest-light"]
parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:8787/")
parser.add_argument("--output", type=Path, default=Path(".future/r34-ui"))
parser.add_argument("--section", choices=["themes", "interactions", "layout", "routes", "all"], default="all")
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
errors = []
console_errors = []
results = {}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1440, "height": 900}, color_scheme="light")
    page.set_default_timeout(8000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type in ("warning", "error") and "React" in msg.text else None)
    page.on("console", lambda msg: console_errors.append(msg.text.split("?")[0][:200]) if msg.type=="error" else None)
    def network_status(response):
        if response.status>=400:
            url=urlparse(response.url)
            console_errors.append(str(response.status)+" "+url.netloc+url.path)
    page.on("response",network_status)
    page.goto(os.getenv("AURABOT_REVIEW_LOGIN_URL") or args.url, wait_until="domcontentloaded")
    onboarding=page.get_by_role('dialog').filter(has_text="登录 DeepSeek 账号，或添加 API Key")
    page.add_locator_handler(onboarding,lambda:page.keyboard.press('Escape'))
    if not page.locator(".ab-root").count():
        page.get_by_text("Aurabot", exact=True).first.wait_for()
        page.wait_for_timeout(600)
        welcome = page.get_by_role("button", name="继续", exact=True)
        if welcome.is_visible():
            welcome.click()
            page.wait_for_timeout(600)
        page.keyboard.press("Escape")
        page.get_by_text("Aurabot", exact=True).first.click()
        close = page.get_by_role("button",name="收起侧边栏",exact=True)
        if close.is_visible():
            close.click()
    root = page.locator(".ab-root").first
    expect(root.locator(".ab-view")).to_be_visible()
    def go(label, tab):
        root.locator(".ab-topbar").click(position={"x":2,"y":2},force=True)
        shortcut=root.locator('.v2-nav header button[title="查找功能"]')
        if shortcut.is_visible():
            shortcut.click()
        else:
            page.keyboard.press("Control+k")
        palette = root.locator(".v2-palette[open]")
        palette.get_by_role("searchbox").fill(label)
        palette.get_by_role("button", name=label, exact=True).click()
        expect(root.locator('[data-page="'+tab+'"]')).to_be_visible()
        page.wait_for_timeout(580)
    def shot(name):
        # Published evidence comes from the isolated host. Mask local profile paths only.
        paths=root.locator(".ab-log .m,.ab-kv>span").filter(has_text=os.environ.get("USERPROFILE") or str(Path.home()))
        page.screenshot(path=args.output / (name + ".png"), timeout=15000, animations="allow",
                        mask=[paths],mask_color="#808080")
    def theme(index):
        go("外观","appearance")
        root.locator(".v2-themes button").nth(index).click()
        key="default-light" if index==0 else SCHEMES[index]
        expect(root).to_have_attribute("data-scheme",key)
        page.wait_for_timeout(500)
    def colors(locator):
        return locator.evaluate("""el=>{const s=getComputedStyle(el);return {bg:s.backgroundColor,fg:s.color,canvas:s.getPropertyValue('--canvas').trim(),accent:s.getPropertyValue('--acc').trim()}}""")
    def frame_colors(tab, label, scheme, canvas):
        go(label,tab)
        iframe = root.locator(".v2-frame")
        frame = iframe.content_frame
        html = frame.locator("html")
        want = ("default-light" if scheme=="default" else scheme) if tab=="page:/sandbox" else scheme
        expect(html).to_have_attribute("data-scheme",want,timeout=14000)
        body = frame.locator("body")
        token = "--canvas" if tab=="page:/sandbox" else "--color-bg"
        actual = body.evaluate("(e,t)=>getComputedStyle(e).getPropertyValue(t).trim()",token)
        assert actual.lower()==canvas.lower(),(tab,scheme,actual,canvas)
        expected="rgb("+", ".join(str(int(canvas[k:k+2],16)) for k in (1,3,5))+")"
        expect(body).to_have_css("background-color",expected,timeout=10000)
        bg=body.evaluate("e=>getComputedStyle(e).backgroundColor")
        return {"scheme":want,"token":actual,"body":bg}
    if args.section in ("routes", "all"):
        sidebar = root.locator(".v2-nav")
        webqq = sidebar.get_by_role("button", name="WebQQ", exact=True)
        if not webqq.is_visible():
            sidebar.get_by_role("button", name="更多应用").hover()
        webqq.click()
        web = root.locator('iframe[title="WebQQ"]').element_handle().content_frame()
        web.wait_for_function("!!navigator.serviceWorker?.controller", timeout=30000)
        scope = web.evaluate("async () => (await navigator.serviceWorker.getRegistration()).scope")
        assert urlparse(scope).path == "/webqq/", scope
        sidebar.get_by_role("button", name="聊天沙盒", exact=True).click()
        status = root.locator('iframe[title="聊天沙盒"]').content_frame.locator("#status")
        expect(status).to_have_text("已连接")
        page.reload(wait_until="domcontentloaded")
        expect(status).to_have_text("已连接", timeout=20000)
    if args.section in ("layout", "all"):
        go("聊天", "group")
        for width in (1912, 390):
            page.set_viewport_size({"width": width, "height": 900})
            hint = root.locator(".ab-label small").filter(has_text="没人叫它、也没在聊天时，偶尔加入话题。").first
            expect(hint).to_be_visible()
            lines = hint.evaluate("""el => {
                const range = document.createRange()
                range.selectNodeContents(el)
                return new Set([...range.getClientRects()].map(rect => rect.top)).size
            }""")
            assert lines == 1, (width, "短说明被提前折行", lines)
            if width == 1912:
                long_hint = root.locator(".ab-row").filter(has=page.get_by_text("每小时必回上限", exact=True)).locator(".ab-label small").first
                assert long_hint.evaluate("e => e.offsetWidth > e.closest('.ab-row').clientWidth * .6")
        page.set_viewport_size({"width": 1440, "height": 900})
    if args.section in ("themes","all"):

        for i,scheme in enumerate(SCHEMES):
            theme(i)
            if i==1: shot("23-appearance")
            go("概览","overview")
            palette_colors=colors(root)
            control=root.locator('.ab-switch.on').first
            primary=root.locator('.ab-btn.primary:visible').first
            assert control.is_visible() and primary.is_visible()
            nav_colors=colors(root.locator('.v2-nav'))
            controls={"switch":colors(control),"primary":colors(primary),"nav":nav_colors}
            shot("26-scheme-"+scheme)
            go("QQ 空间","ext:shangxueink/qzone")
            expect(root.locator(".ab-service-off")).to_be_visible()
            shot("27-scheme-"+scheme+"-qzone")
            row={"controls":controls,"panel":palette_colors,"disabled":colors(root.locator(".ab-service-off"))}
            for tab,label in [("page:/sandbox","聊天沙盒"),("page:/webqq","WebQQ")]:
                row[label]=frame_colors(tab,label,scheme,palette_colors["canvas"])
            # Replace only the remote document with a neutral third-party receiver.
            # This tests the parent contract without relying on the child applying styles.
            remote=root.locator('.v2-frame')
            url=remote.get_attribute("src")
            assert urlparse(url).netloc!=urlparse(page.url).netloc
            def receiver(route):
                route.fulfill(content_type="text/html",body="<html><script>onmessage=e=>{if(e.source===parent&&e.data.type==='aurabot:theme')document.body.dataset.received=e.data.scheme+'/'+e.data.mode}</script><body></body></html>")
            probe_url=urlparse(url)._replace(path="/aurabot-review-receiver",query="",fragment="").geturl()
            page.route(probe_url,receiver)
            remote.evaluate("(e,url)=>{e.src=url}",probe_url)
            frame=remote.content_frame
            expected_mode="light" if scheme in ("default","latte","rosepine-dawn","everforest-light") else "dark"
            expect(frame.locator("body")).to_have_attribute("data-received",scheme+"/"+expected_mode)
            first_load=frame.locator("body").evaluate("()=>performance.timeOrigin")
            # Appearance is now a dedicated page. A second same-origin tab can
            # update the shared preference while the first keeps the embed mounted.
            other_tab=page.context.new_page()
            other_tab.goto(page.url,wait_until="domcontentloaded")
            alternative="mocha" if scheme!="mocha" else "latte"
            other_tab.evaluate("(s)=>localStorage.setItem('aurabot.theme',s)",alternative)
            expect(frame.locator("body")).to_have_attribute("data-received",alternative+("/dark" if alternative=="mocha" else "/light"))
            assert first_load==frame.locator("body").evaluate("()=>performance.timeOrigin")
            other_tab.evaluate("(s)=>localStorage.setItem('aurabot.theme',s)",scheme)
            expect(frame.locator("body")).to_have_attribute("data-received",scheme+"/"+expected_mode)
            other_tab.close()
            page.unroute(probe_url,receiver)
            row["thirdParty"]={"scheme":scheme,"mode":expected_mode}
            # Open a real confirmation dialog, then cancel; QQ Space stays disabled.
            go("概览","overview")
            reset=root.get_by_role("button",name="重新开始会话",exact=True).first
            reset.click()
            row["dialog"]=colors(root.locator("dialog[open]"))
            page.keyboard.press("Escape")
            page.keyboard.press("Control+k")
            row["palette"]=colors(root.locator(".v2-palette[open]"))
            page.keyboard.press("Escape")
            results[scheme]=row
            (args.output/"theme-results.json").write_text(json.dumps(results, ensure_ascii=False,indent=2),encoding="utf-8")
            print("verified",scheme,flush=True)
    if args.section in ("interactions","all"):
        from playwright.sync_api import expect
        nav=root.locator(".v2-nav")
        def width(n):
            page.set_viewport_size({"width":n,"height":900})
            page.wait_for_timeout(320)
        def group(name):
            return nav.locator('[data-group="'+name+'"]')
        def grab(row, target, screenshot=None):
            row.scroll_into_view_if_needed()
            row.hover()
            grip=row.locator('.v2-grip').first
            g=grip.bounding_box()
            page.mouse.move(g['x']+g['width']/2,g['y']+g['height']/2)
            page.mouse.down()
            target.scroll_into_view_if_needed()
            t=target.bounding_box()
            page.mouse.move(t['x']+15,t['y']+t['height']/2,steps=6)
            page.wait_for_timeout(200)
            if screenshot: shot(screenshot)
            page.mouse.up()
            page.wait_for_timeout(300)
        theme(0)
        go("概览","overview")
        shot("01-overview-light")
        go("日志","logs")
        expect(nav).to_have_attribute('data-collapsed','true')
        shot("20-logs-collapsed")
        go("概览","overview")
        assert not nav.get_attribute("data-collapsed")
        go("聊天沙盒","page:/sandbox")
        chat=root.locator('.v2-frame').content_frame
        chat.locator('#text').fill('/ping')
        chat.locator('#text').press('Enter')
        expect(chat.locator('#log')).to_contain_text('/ping')
        shot("08-sandbox-collapsed")
        width(390)
        launch=root.get_by_role('button',name='打开导航')
        launch.click()
        drawer=root.locator('.v2-drawer[open]')
        expect(drawer).to_be_visible()
        sandbox_width=drawer.locator('[data-tab="overview"]').bounding_box()['width']
        assert sandbox_width>220
        shot("25-sandbox-drawer-390")
        page.keyboard.press("Shift+Tab")
        assert drawer.evaluate("d=>d.contains(document.activeElement)")
        page.keyboard.press("Escape")
        expect(launch).to_be_focused()
        for tab in ('about','appearance'):
            launch.click()
            drawer.locator('[data-tab="'+tab+'"]').click()
            expect(root.locator('[data-page="'+tab+'"]')).to_be_visible()
        go("概览","overview")
        launch.click()
        assert abs(drawer.locator('[data-tab="overview"]').bounding_box()['width']-sandbox_width)<1
        shot("14-nav-390")
        page.keyboard.press("Escape")
        shot("12-overview-390")
        go("QQ 空间","ext:shangxueink/qzone")
        shot("13-qzone-390")
        width(970)
        assert root.locator('.ab-content').evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert nav.bounding_box()["x"]+nav.bounding_box()["width"]<=root.locator('.ab-content').bounding_box()["x"]
        shot("16-qzone-970")
        go("概览","overview")
        shot("overview-970")
        width(1440)
        go("聊天沙盒","page:/sandbox")
        width(390);width(1440)
        expect(nav).to_have_attribute('data-collapsed','true')
        assert round(nav.bounding_box()["width"])==60
        nav.locator('[data-tab=appearance]').click()
        expect(root.locator('[data-page=appearance]')).to_be_visible()
        go("聊天沙盒","page:/sandbox")
        nav.locator('[data-tab=about]').click()
        expect(root.locator('[data-page=about]')).to_be_visible()
        go("聊天沙盒","page:/sandbox")
        nav.get_by_role('button',name='展开导航').click()
        go("日志","logs");assert not nav.get_attribute('data-collapsed')
        go("概览","overview")
        plugins=group("插件")
        plugins.locator('.v2-group-head>button').first.click()
        row=plugins.locator('[data-order-id="ext:aureth-labs/hello"]')
        grab(row,plugins.locator('.v2-item').first,'21-nav-dragging')
        first=plugins.locator('.v2-item').first
        expect(first).to_have_attribute('data-order-id','ext:aureth-labs/hello')
        page.reload(wait_until='domcontentloaded')
        page.wait_for_timeout(900)
        page.keyboard.press("Escape")
        if not nav.count():
            page.get_by_text("Aurabot",exact=True).first.click()
        expect(first).to_have_attribute('data-order-id','ext:aureth-labs/hello')
        shot("22-nav-reordered")
        qzone=plugins.locator('[data-order-id="ext:shangxueink/qzone"]')
        saved=page.evaluate("localStorage.getItem('aurabot.navOrder')")
        grab(qzone,group("服务").locator('.v2-group-head'))
        assert saved==page.evaluate("localStorage.getItem('aurabot.navOrder')")
        keys=plugins.locator('.v2-item').evaluate_all("es=>es.map(e=>e.dataset.orderId)")
        qzone.locator('button').focus()
        page.keyboard.press("Alt+ArrowUp");page.keyboard.press("Alt+ArrowUp")
        expect(plugins.locator('.v2-item').nth(keys.index('ext:shangxueink/qzone')-2)).to_have_attribute('data-order-id','ext:shangxueink/qzone')
        plugins.locator('.v2-group-head>button').first.click(button='right')
        plugins.get_by_text('恢复本组默认顺序').click()
        expect(first).to_have_attribute('data-order-id','market')
        grab(group('控制台'),group('人格与聊天').locator('.v2-group-head'))
        expect(nav.locator('.v2-group').first).to_have_attribute('data-group','控制台')
        go("关于 AuraBot","about");shot("24-about")
        logo=root.get_by_role('button',name='灵境以太头像')
        for _ in range(5):logo.click()
        expect(logo).to_have_attribute('data-stars','true')
        for query in ['关于','主题','配色']:
            page.keyboard.press("Control+k")
            palette=root.locator('.v2-palette[open]')
            palette.get_by_role('searchbox').fill(query)
            expect(palette.get_by_role('button').first).to_be_visible()
            page.keyboard.press("Escape")
        for query,name in [("白名单","06-palette"),("发布","07-palette-field")]:
            page.keyboard.press("Control+k")
            palette=root.locator('.v2-palette[open]')
            palette.get_by_role("searchbox").fill(query)
            expect(palette.get_by_role("button").first).to_be_visible()
            shot(name)
            page.keyboard.press("Escape")
        go("会话限制","access")
        link=root.get_by_role('button',name='群聊',exact=True)
        if link.is_visible(): link.click()
        root.get_by_role('button',name='打开群聊设置',exact=True).click()
        back=root.get_by_role('button',name='‹ 返回会话限制')
        expect(back).to_be_visible()
        shot("15-access-back")
        back.click()
        expect(root.locator('[data-page=access]')).to_be_visible()
        go("WebQQ","page:/webqq");shot("09-webqq")
        go("QQ 空间","ext:shangxueink/qzone");shot("03-qzone-light")
        expect(root.locator(".ab-service-off")).to_be_visible()
        field=root.locator('.ab-view input[type=number]').first
        field.fill(str(int(field.input_value())+1))
        expect(root.locator('.ab-savebar')).to_be_visible();shot("04-qzone-dirty")
        root.locator('.ab-plugin-controls .ab-switch').first.click()
        expect(root.locator('dialog[open]')).to_be_visible();shot("10-enable-confirm")
        page.keyboard.press("Escape")
        root.locator('.ab-savebar').get_by_role('button',name='撤销').click()
        # Persist a harmless numeric preference on the disabled plugin, then restore it.
        previous=field.input_value()
        try:
            field.fill(str(int(previous)+1))
            root.locator('.ab-savebar .primary').click()
            expect(root.locator('.v2-saved')).to_be_visible()
            expect(root.locator('.ab-service-off')).to_be_visible()
            shot("save-success")
        finally:
            field.fill(previous)
            root.locator('.ab-savebar .primary').click()
            expect(root.locator('.ab-savebar')).to_have_count(0)
        go("外观","appearance")
        root.get_by_role('button',name='暗色',exact=True).click();page.wait_for_timeout(550)
        go("概览","overview");shot("02-overview-dark")
        go("外观","appearance");root.get_by_role('button',name='樱粉',exact=True).click();page.wait_for_timeout(550)
        go("QQ 空间","ext:shangxueink/qzone");shot("05-qzone-dark-sakura")
        go("外观","appearance");root.get_by_role('button',name='黑白',exact=True).click();page.wait_for_timeout(550)
        go("概览","overview");shot("11-mono")
        page.emulate_media(reduced_motion='reduce')
        go("外观","appearance")
        assert root.evaluate("e=>e.getAnimations({subtree:true}).filter(a=>a.playState==='running').length")==0
        print("verified desktop, mobile, tablet, sorting, keyboard, confirmation and motion",flush=True)
    (args.output/"browser-errors.json").write_text(json.dumps(errors, ensure_ascii=False,indent=2),encoding="utf-8")
    (args.output/("console-"+args.section+".json")).write_text(json.dumps(sorted(set(console_errors)), ensure_ascii=False,indent=2),encoding="utf-8")
    browser.close()
