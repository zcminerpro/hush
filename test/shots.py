import sys
from playwright.sync_api import sync_playwright
B="http://127.0.0.1:8787"
with sync_playwright() as pw:
    br=pw.chromium.launch(); errs=[]
    bad=[]
    def pg(w,h,scheme="light"):
        p=br.new_page(viewport={"width":w,"height":h},color_scheme=scheme); p.on("response",lambda r: r.status>=400 and bad.append(r.url)); p.on("pageerror",lambda e:errs.append(str(e))); p.on("console",lambda m: m.type=="error" and errs.append(m.text)); return p
    p=pg(1280,800); p.goto(B+"/"); p.wait_for_timeout(1200); p.screenshot(path="s-home.png",full_page=True)
    p.goto(B+"/app"); p.wait_for_timeout(600); p.screenshot(path="s-signin.png")
    p.fill("#nameIn","night_shift"); p.click("#useName"); p.wait_for_timeout(1200)
    p.click("#tryQuiet"); p.wait_for_timeout(800); p.fill("#txt","can you read me?"); p.click("#sendBtn"); p.wait_for_timeout(3500)
    p.screenshot(path="s-app.png")
    p.click("#tabDrop"); p.wait_for_timeout(500); p.screenshot(path="s-drop.png")
    p.goto(B+"/"); p.wait_for_timeout(1500); p.locator("#relay").screenshot(path="s-relay.png")
    p.goto(B+"/agents"); p.wait_for_timeout(1000); p.screenshot(path="s-agents.png",full_page=True)
    m=pg(390,844); m.goto(B+"/"); m.wait_for_timeout(1000); m.screenshot(path="m-home.png",full_page=True)
    print("overflow home", m.evaluate("document.documentElement.scrollWidth-innerWidth"))
    m.goto(B+"/app"); m.wait_for_timeout(800); m.fill("#nameIn","phone_one"); m.click("#useName"); m.wait_for_timeout(1000); m.click("#tryQuiet"); m.wait_for_timeout(800); m.fill("#txt","hi"); m.click("#sendBtn"); m.wait_for_timeout(3000)
    m.screenshot(path="m-app.png",full_page=True); print("overflow app", m.evaluate("document.documentElement.scrollWidth-innerWidth"))
    d=pg(1280,800,"dark"); d.goto(B+"/"); d.wait_for_timeout(1000); d.screenshot(path="d-home.png")
    print("errors",errs,bad)
    br.close()
