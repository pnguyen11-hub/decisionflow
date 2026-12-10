"""Exercise the final research button in Chromium with the actual private HTTP adapter and fake upstreams."""
import json
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from private_http import PrivateHTTP, Preview, ROOT


def run():
    case = PrivateHTTP()
    case.setUp()
    handler = partial(Preview, directory=ROOT / "public")
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    for key, val in vars(case.server).items():
        setattr(server, key, val)
    server.host_header = f"127.0.0.1:{server.server_port}"
    host = "http://" + server.host_header
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
            page = browser.new_page(viewport={"width": 1100, "height": 850})
            errors, requests = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            def intercept(route):
                if not route.request.url.startswith(host + "/"):
                    route.abort()
                    return
                if route.request.url.endswith("/api/research"):
                    requests.append(json.loads(route.request.post_data))
                route.continue_()
            page.route("**/*", intercept)
            page.goto(host + "/start/qa-start")
            page.goto(host + "/#new")
            def review():
                names = page.locator('#options input[name="name"]')
                names.nth(0).fill("iPhone 15")
                names.nth(1).fill("iPhone 16")
                names.nth(1).press("Enter")
                expect(page.locator("#estimate")).to_contain_text("4 Tavily")
            review()
            page.locator('summary').filter(has_text="Personal goals").click()
            page.locator('[name=context]').fill("Everyday personal use. Price-to-performance matters.")
            expect(page.locator('#estimate')).to_contain_text("8 Tavily")
            expect(page.locator('#estimate')).to_contain_text("readiness, per-option extraction, insights")
            page.locator('#run').press("Enter")
            page.evaluate("document.querySelector('form').requestSubmit()")
            page.evaluate("document.querySelector('#run').click()")
            page.locator('#back').click()
            review()
            page.reload()
            review()
            expect(page.locator('[name=context]')).to_have_value("")
            assert not requests, requests
            page.locator('summary').filter(has_text="Personal goals").click()
            page.locator('[name=context]').fill("Everyday personal use. Price-to-performance matters.")
            page.locator('#run').dblclick()
            expect(page.locator('.reporthead h1')).to_have_text("iPhone 15 vs iPhone 16")
            assert len(requests) == 1 and requests[0]["action"] == "research"
            assert 'Everyday' not in json.dumps(requests)
            expect(page.locator('.verdict')).to_contain_text("Compare prices to judge value")
            page.get_by_role("link", name="Comparison", exact=True).click()
            expect(page.locator("table")).to_contain_text("22 hours")
            expect(page.locator("table")).not_to_contain_text("Thunderbolt")
            page.locator("table [data-source]").first.click()
            expect(page.locator("details",has_text="Original evidence").first).to_be_visible()
            page.get_by_role("link", name="What-if analysis").click()
            page.locator('[data-group=assumedPrices][data-id=o1]').fill("500")
            page.locator('[data-group=assumedPrices][data-id=o2]').fill("590")
            page.locator('[data-match=price]').check()
            expect(page.locator('#costs')).to_contain_text("$90 more")
            expect(page.locator('#costs')).to_contain_text("assumed prices")
            page.locator('#reset').click()
            expect(page.locator('#costs')).to_contain_text("Unknown")
            page.set_viewport_size({"width":390,"height":844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.goto(host + "/#new")
            review()
            page.locator('[value=reuse]').check()
            expect(page.locator('#estimate')).to_contain_text("0 credits")
            page.locator('#run').focus()
            page.keyboard.press("Space")
            expect(page.locator('.reporthead h1')).to_have_text("iPhone 15 vs iPhone 16")
            assert len(requests) == 1 and not errors, (requests, errors)
            browser.close()
            print("Chromium passed authorization, duplicate click, recovery, citations, privacy, value and mobile checks.")
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
        case.doCleanups()


if __name__ == "__main__":
    run()
