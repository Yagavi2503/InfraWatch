"""Run against a local InfraWatch process with Playwright Chromium installed."""
from playwright.sync_api import expect, sync_playwright


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto("http://127.0.0.1:8765/?source=demo")
    expect(page.locator(".event")).to_have_count(2)
    page.locator(".event").filter(has_text="Memory").click()
    expect(page.locator("#title")).to_have_text("Memory usage")
    expect(page.locator("#pause")).to_have_text("Resume")
    page.locator("#elapsed").press("Home")
    expect(page.locator("#sampleCount")).to_have_text("1 reading")
    page.locator("#play").click()
    expect(page.locator("#position")).to_contain_text("0:15")
    page.locator("#play").click()
    with page.expect_download() as info:
        page.locator("#download").click()
    assert info.value.suggested_filename.startswith("infrawatch-demo")
    page.locator("#source").select_option("live")
    expect(page.locator("#status")).to_contain_text("Collecting", timeout=10000)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch()
        for viewport in (390, 1440):
            check(chromium, viewport)
        chromium.close()
