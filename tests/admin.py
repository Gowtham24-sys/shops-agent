# The new parts: customer login and list, per-shop app, feedback, usage meter, admin dashboard. Run after e2e.py and live.py.
from playwright.sync_api import sync_playwright, expect
U = "http://127.0.0.1:8787"
with sync_playwright() as p:
    b = p.chromium.launch(); errors = []
    def new(init=None):
        c = b.new_context(viewport={"width": 390, "height": 844}); init and c.add_init_script(init)
        g = c.new_page(); g.on("pageerror", lambda e: errors.append(str(e))); g.on("dialog", lambda d: d.accept()); return g
    # a logged-in customer lands on the shop's own address and is put on the list
    c = new(); c.goto(U + "/shop.html?s=demo"); c.wait_for_url("**/s/demo/")
    expect(c.locator("link[rel=manifest]")).to_have_attribute("href", "/s/demo/app.webmanifest")
    expect(c.get_by_role("link", name="All shops")).to_have_count(0)
    c.get_by_role("button", name="💬 Feedback").click()
    box = c.get_by_role("dialog", name="Feedback"); box.get_by_label("Your message").fill("The call is slow"); box.get_by_role("button", name="Send feedback").click()
    expect(box.get_by_text("Thank you")).to_be_visible(); c.screenshot(path="/tmp/feedback.png")
    # not logged in: chat works, installing asks for phone and email first
    v = new("localStorage.fakeOut = '1'"); v.goto(U + "/s/demo/")
    expect(v.get_by_placeholder("Ask price…")).to_be_visible()
    v.get_by_role("button", name="Install", exact=True).click()
    login = v.get_by_role("dialog", name="Log in"); expect(login.get_by_label("Your phone number")).to_be_visible()
    v.screenshot(path="/tmp/login.png")
    login.get_by_label("Your phone number").fill("9876543210"); login.get_by_label("Your email").fill("a@b.co"); login.get_by_role("button", name="Email me a login link").click()
    expect(login.get_by_text("Check your email")).to_be_visible()
    o = new(); o.goto(U)
    o.get_by_role("dialog", name="How to use").get_by_role("button", name="Start").click()
    # popups about earlier test questions are cleared first
    o.wait_for_timeout(1200)
    for _ in range(5):
        if not o.get_by_role("alertdialog").count(): break
        o.get_by_role("alertdialog").get_by_role("button").last.click(); o.wait_for_timeout(900)
    expect(o.get_by_text("AI use today")).to_be_visible(); expect(o.get_by_text("About 8 voice calls left")).to_be_visible()
    expect(o.get_by_text("1 customers")).to_be_visible()
    o.get_by_text("AI use today").scroll_into_view_if_needed(); o.wait_for_timeout(1300); o.screenshot(path="/tmp/usage.png")
    o.evaluate("document.querySelector('.popup')?.remove()"); o.get_by_role("button", name="How to use").dispatch_event("click"); expect(o.get_by_role("dialog", name="How to use")).to_be_visible()
    a = new(); a.goto(U + "/admin.html")
    expect(a.locator("[data-tile='Customer accounts'] b")).to_have_text("1")
    expect(a.get_by_text("The call is slow")).to_be_visible()
    a.wait_for_timeout(1300); a.screenshot(path="/tmp/admin.png", full_page=True)
    a.get_by_label("Limit for a shop without a key").fill("60"); a.get_by_role("button", name="Save limits").click()
    expect(a.get_by_label("Limit for a shop without a key")).to_have_value("60")
    a.get_by_role("button", name="Done").click(); expect(a.get_by_role("button", name="Open again")).to_be_visible()
    wide = b.new_page(viewport={"width": 1100, "height": 800}); wide.goto(U + "/admin.html"); wide.wait_for_timeout(1500); wide.screenshot(path="/tmp/admin_wide.png")
    assert not errors, errors
    print("PASS: new parts"); b.close()
