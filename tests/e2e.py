# Browser check of the whole flow against tests/dev_server.mjs
from playwright.sync_api import sync_playwright, expect
U = "http://127.0.0.1:8787"
with sync_playwright() as p:
    b = p.chromium.launch(); errors = []
    def new(lat=False):
        c = b.new_context(viewport={"width": 390, "height": 844}, permissions=["geolocation"], geolocation={"latitude": 13.08, "longitude": 80.27})
        g = c.new_page(); g.on("pageerror", lambda e: errors.append(str(e))); g.on("dialog", lambda d: d.accept()); return g
    o = new(); o.goto(U)
    o.get_by_placeholder("Shop's full name").fill("Murugan Stores")
    o.get_by_role("button", name="Use my location").click()
    expect(o.get_by_text("Location taken")).to_be_visible()
    o.locator("#agree").check(); o.get_by_role("button", name="Create my shop").click()
    rows = o.locator(".row"); expect(rows).to_have_count(10)
    for i, price in [(0, "60"), (1, "45"), (2, "140")]: rows.nth(i).locator("input[type=number]").fill(price)
    o.get_by_role("button", name="Save").click()
    o.get_by_role("button", name="Skip for now").click()
    expect(o.get_by_text("No questions waiting.")).to_be_visible()

    c = new(); c.goto(U + "/shop.html?s=demo")
    box = c.get_by_placeholder("Ask price or stock…")
    def say(t): box.fill(t); box.press("Enter")
    say("sugar price"); expect(c.get_by_text("Sugar 1 kg: ₹45, In stock")).to_be_visible()
    c.screenshot(path="/tmp/customer.png")
    say("do you have honey?"); expect(c.get_by_text("asked the shop owner")).to_be_visible()
    expect(o.get_by_text("do you have honey?")).to_be_visible(timeout=5000)
    card = o.locator("[data-q]")
    card.get_by_placeholder("Your reply").fill("Yes, honey 250 g is 120")
    card.locator("input[type=checkbox]").first.check()
    card.get_by_placeholder("Item name").fill("Honey"); card.get_by_placeholder("Size").fill("250 g"); card.get_by_placeholder("₹ Price").fill("120")
    card.get_by_role("button", name="Send reply").click()
    expect(c.get_by_text("Shop owner: Yes, honey 250 g is 120")).to_be_visible(timeout=5000)
    say("honey price"); expect(c.get_by_text("Honey 250 g: ₹120")).to_be_visible()

    o.get_by_placeholder("sugar 45, oil 89, soap out").fill("sugar 48, oil 150")
    o.get_by_role("button", name="Check").click()
    o.get_by_role("button", name="Confirm and save").click()
    expect(o.get_by_text("No questions waiting.")).to_be_visible()
    o.screenshot(path="/tmp/owner.png", full_page=True)
    say("sugar rate"); expect(c.get_by_text("Sugar 1 kg: ₹48")).to_be_visible()
    c.get_by_role("button", name="தமிழ்").click()
    box = c.get_by_placeholder("விலை அல்லது இருப்பு கேளுங்கள்…")
    say("சர்க்கரை விலை என்ன"); expect(c.get_by_text("₹48, இருப்பு உள்ளது")).to_be_visible()
    c.locator("#end").click(); expect(c.locator(".full")).to_be_visible()
    c.locator(".full button").click(); c.locator("#end").click(); expect(c.locator(".full")).to_have_count(0)
    assert not errors, errors
    print("PASS: whole flow, no page errors"); b.close()
