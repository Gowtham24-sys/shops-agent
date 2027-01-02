# Every screen in Kannada, Tamil and Telugu, against tests/dev_server.mjs (run after e2e.py has made the demo shop).
import re
from playwright.sync_api import sync_playwright, expect
U = "http://127.0.0.1:8787"
with sync_playwright() as p:
    b = p.chromium.launch(); errors = []; left = set(); sent = []
    def words(page):
        return page.evaluate("""() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (w.nextNode()) { const n = w.currentNode; if (!n.parentElement.closest('script,style,.lang,.msg.me')) out.push(n.nodeValue.trim()); }
          document.querySelectorAll('[placeholder]').forEach(e => out.push(e.placeholder)); return out; }""")
    for code, home, ask in [("kn", "ಮುಖಪುಟ", "ಬೆಲೆ ಕೇಳಿ…"), ("ta", "முகப்பு", "விலை கேளுங்கள்…"), ("te", "హోమ్", "ధర అడగండి…")]:
        c = b.new_context(viewport={"width": 390, "height": 844}); g = c.new_page()
        g.on("pageerror", lambda e: errors.append(str(e)))
        g.on("request", lambda r: sent.append(r.post_data or ""))
        g.goto(U + "/shop.html?s=demo"); g.get_by_label("Language").select_option(code)
        expect(g.get_by_placeholder(ask)).to_be_visible()
        g.screenshot(path=f"/tmp/chat_{code}.png"); left.update(words(g))
        box = g.get_by_placeholder(ask); box.fill("sugar price?"); box.press("Enter")
        expect(g.locator(".msg:not(.me)").last).to_be_visible(); g.wait_for_timeout(500)
        assert any(f'"lang":"{code}"' in s for s in sent), "language not sent"
        g.goto(U); expect(g.locator("nav").get_by_role("button", name=home)).to_be_visible()
        g.wait_for_timeout(600)
        sheet = g.locator(".sheet")
        if sheet.count(): g.screenshot(path=f"/tmp/guide_{code}.png"); left.update(words(g)); sheet.locator("button.wide").click()
        for i in range(5):
            g.evaluate("document.querySelector('.popup')?.remove()"); g.locator("nav button").nth(i).click(); g.wait_for_timeout(700)
            g.screenshot(path=f"/tmp/owner_{code}_{i}.png"); left.update(words(g))
        g.goto(U + "/shops.html"); g.wait_for_timeout(1200); g.screenshot(path=f"/tmp/shops_{code}.png"); left.update(words(g))
        c.close()
    b.close()
    print("ERRORS", errors)
    print("STILL ENGLISH", sorted(x for x in left if re.search(r"[A-Za-z]{3}", x) and not re.search(r"[\u0B80-\u0CFF]", x)))
