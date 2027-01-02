# Owner joins a customer's chat, both screens. Run after e2e.py against the same tests/dev_server.mjs.
from playwright.sync_api import sync_playwright, expect
U = "http://127.0.0.1:8787"
with sync_playwright() as p:
    b = p.chromium.launch(); errors = []
    def new():
        g = b.new_context(viewport={"width": 390, "height": 844}).new_page(); g.on("pageerror", lambda e: errors.append(str(e))); return g
    o = new(); o.goto(U); expect(o.get_by_text("Live chats")).to_be_visible()
    o.get_by_role("dialog", name="How to use").get_by_role("button", name="Start").click()
    # the popup comes on any tab; "Ignore" closes it for good and the AI carries on
    o.get_by_role("button", name="Shop", exact=True).click()
    expect(o.get_by_role("link", name="Share on WhatsApp")).to_have_attribute("href", __import__("re").compile(r"^https://wa\.me/\?text=.*shop\.html"))
    for _ in range(20):
        o.wait_for_timeout(1500)
        if not o.get_by_role("alertdialog").count(): break
        o.get_by_role("alertdialog").get_by_role("button").last.click()
    v = new(); v.goto(U + "/shop.html?s=demo"); v.get_by_placeholder("Ask price…").fill("hello"); v.get_by_placeholder("Ask price…").press("Enter")
    pop = o.get_by_role("alertdialog", name="A customer is chatting"); expect(pop).to_be_visible(timeout=5000)
    o.screenshot(path="/tmp/popup.png")
    pop.get_by_role("button", name="Ignore").click(); o.wait_for_timeout(1500); expect(o.get_by_role("alertdialog")).to_have_count(0)
    expect(v.get_by_text("Hello! I am the AI assistant")).to_be_visible(); v.close()
    o.get_by_role("button", name="Home", exact=True).click()
    c = new(); c.goto(U + "/shop.html?s=demo")
    expect(c.get_by_text("The shop owner can see this chat")).to_be_visible()
    box = c.get_by_placeholder("Ask price…"); box.fill("is delivery there for tomorrow"); box.press("Enter")
    o.get_by_role("button", name="Open chat").last.wait_for()
    o.locator(".entry", has_text="is delivery there").get_by_role("button", name="Open chat").click()
    sheet = o.get_by_role("dialog", name="Customer chat"); expect(sheet.get_by_text("is delivery there for tomorrow")).to_be_visible()
    o.screenshot(path="/tmp/live_before.png")
    sheet.get_by_role("button", name="Join this chat").click()
    msg = sheet.get_by_placeholder("Your message"); msg.fill("Yes, we deliver at 10"); msg.press("Enter")
    expect(c.get_by_text("Shop owner: Yes, we deliver at 10")).to_be_visible(timeout=15000)
    expect(c.get_by_text("The shop owner has joined the chat.")).to_be_visible()
    n = c.locator("#log .msg").count()
    box.fill("ok thank you"); box.press("Enter"); c.wait_for_timeout(2000)
    assert c.locator("#log .msg").count() == n + 1, "the AI answered while the owner was in"
    expect(sheet.get_by_text("ok thank you")).to_be_visible()
    o.screenshot(path="/tmp/live_owner.png"); c.screenshot(path="/tmp/live_customer.png")
    msg.fill("new sugar price is 48"); msg.press("Enter"); expect(sheet.get_by_text("new sugar price is 48")).to_be_visible()
    sheet.get_by_role("button", name="Leave, let AI answer").click()
    expect(sheet.get_by_text("Update your price list?")).to_be_visible()
    o.screenshot(path="/tmp/live_ask.png")
    assert "₹45 → ₹48" in sheet.inner_text() or "→ ₹48" in sheet.inner_text(), sheet.inner_text()
    sheet.get_by_role("button", name="Yes, change").first.click(); expect(sheet.get_by_text("Saved")).to_be_visible()
    sheet.get_by_role("button", name="Done").click(); expect(sheet).to_have_count(0)
    expect(c.get_by_text("The shop owner has left")).to_be_visible(timeout=15000)
    box.fill("hi"); box.press("Enter"); expect(c.get_by_text("Hello! I am the AI assistant").last).to_be_visible()
    assert not errors, errors
    print("PASS: live chat"); b.close()
