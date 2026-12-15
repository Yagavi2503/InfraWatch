"""Exercise the local dashboard and its demo with Playwright Chromium."""
from playwright.sync_api import expect, sync_playwright


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto("http://127.0.0.1:8765/?source=demo")
    expect(page.locator(".tool")).to_have_count(6)
    page.locator('a[href="#memory"]').click()
    expect(page.locator("#title")).to_have_text("Memory monitor")
    expect(page.locator(".event")).to_have_count(1)
    expect(page.locator("#events")).to_contain_text("Memory · resolved")
    with page.expect_download() as info:
        page.locator("#download").click()
    assert info.value.path().read_text().splitlines()[0] == "ts,memory"
    page.locator("nav a[href='#replay']").click()
    page.get_by_role("button", name="03:51 · Memory opens").click()
    expect(page.locator("#events")).to_contain_text("Memory · open")
    page.get_by_role("button", name="05:30 · Memory recovers").click()
    expect(page.locator("#events")).to_contain_text("Memory · resolved")
    page.get_by_role("button", name="08:15 · Brief spike").click()
    expect(page.locator("#events")).to_contain_text("No sustained pressure")
    page.get_by_role("button", name="13:48 · CPU opens").click()
    expect(page.locator("#events")).to_contain_text("CPU · open")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("nav a[href='#home']").click()
    page.locator("#source").select_option("live")
    page.locator('a[href="#cpu"]').click()
    expect(page.locator("#status")).to_contain_text("Live host", timeout=10000)
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch()
        for viewport in (390, 1440):
            check(chromium, viewport)
        chromium.close()
