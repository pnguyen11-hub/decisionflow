"""Offline Chromium checks. Run after the asset build with Python and PySide6."""

import argparse
import json
import mimetypes
import os
from pathlib import Path
import time

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
os.environ.setdefault("QT_QUICK_BACKEND", "software")
os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--single-process --disable-gpu")
from PySide6.QtCore import QBuffer, QByteArray, QIODevice, QUrl, Qt
from PySide6.QtWidgets import QApplication
from PySide6.QtWebEngineCore import (
    QWebEngineUrlScheme,
    QWebEngineUrlSchemeHandler,
    QWebEngineProfile,
    QWebEnginePage,
    QWebEngineUrlRequestJob,
)
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtTest import QTest

parser = argparse.ArgumentParser()
parser.add_argument("--screens", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1] / "public"
scheme = QWebEngineUrlScheme(b"dfapp")
scheme.setSyntax(QWebEngineUrlScheme.Syntax.HostAndPort)
scheme.setDefaultPort(443)
flags = QWebEngineUrlScheme.Flag
scheme.setFlags(
    flags.SecureScheme
    | flags.CorsEnabled
    | flags.FetchApiAllowed
    | flags.ServiceWorkersAllowed
)
QWebEngineUrlScheme.registerScheme(scheme)
app = QApplication([])


from private_http import PrivateHTTP

class Assets(QWebEngineUrlSchemeHandler):
    private_mode = False

    def requestStarted(self, job):
        path = (root / (job.requestUrl().path().lstrip("/") or "index.html")).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            job.fail(QWebEngineUrlRequestJob.Error.UrlNotFound)
            return
        buf = QBuffer(job)
        data=path.read_bytes()
        if self.private_mode and path.name=="index.html":
            data=data.replace(b"<head>",b'<head><meta name="df-private" content="connected">',1)
        buf.setData(QByteArray(data))
        buf.open(QIODevice.OpenModeFlag.ReadOnly)
        mime = {
            ".js": "text/javascript",
            ".mjs": "text/javascript",
            ".wasm": "application/wasm",
        }.get(
            path.suffix,
            mimetypes.guess_type(str(path))[0] or "application/octet-stream",
        )
        if path.suffix == ".html":
            policy = next(
                l.strip().split(": ", 1)[1]
                for l in (root / "_headers").read_text().splitlines()
                if "Content-Security-Policy" in l
            )
            job.setAdditionalResponseHeaders(
                {
                    QByteArray(b"Content-Security-Policy"): [
                        QByteArray(policy.replace("'self'", "dfapp:").encode())
                    ]
                }
            )
        job.reply(mime.encode(), buf)


errors = []


class Page(QWebEnginePage):
    def javaScriptConsoleMessage(self, level, msg, line, url):
        if level == QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel:
            errors.append(msg[:300])

    def javaScriptPrompt(self, origin, msg, default):
        return True, "My housing decision"

    def javaScriptConfirm(self, origin, msg):
        return True


profile = QWebEngineProfile()
handler = Assets()
profile.installUrlSchemeHandler(b"dfapp", handler)
v = QWebEngineView()
page = Page(profile, v)
v.setPage(page)
v.resize(1280, 860)
v.show()


def spin(seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        app.processEvents()
        time.sleep(0.003)


def js(code):
    results = []
    page.runJavaScript(code, 0, lambda r: results.append(r))
    end = time.monotonic() + 5
    while not results and time.monotonic() < end:
        spin(0.005)
    if not results:
        raise RuntimeError("JavaScript timed out")
    return results[0]


def wait(expr, timeout=4):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if js(expr):
            return True
        spin(0.03)
    return False


checks = []


def check(name, expr, timeout=3):
    if not wait(expr, timeout):
        raise AssertionError(
            name
            + " | "
            + str(js("document.body.innerText.slice(-400)"))
            + " | "
            + str(js("JSON.stringify([window.pdfResult,window.ocrResult])"))
            + " | "
            + str(errors[-4:])
        )
    checks.append(name)
    print("PASS", name, flush=True)


def click(selector):
    if selector == "#run":
        js("document.querySelector('#run').focus()")
        QTest.keyClick(v.focusProxy() or v, Qt.Key.Key_Space)
        spin(0.08)
        return
    assert js(
        "(()=>{const e=document.querySelector("
        + json.dumps(selector)
        + ");if(!e)return false;e.click();return true})()"
    ), selector
    spin(0.04)


def route(hash):
    js("location.hash=" + json.dumps(hash))
    spin(0.07)


def screenshot(name):
    if args.screens:
        args.screens.mkdir(parents=True, exist_ok=True)
        spin(0.15)
        v.grab().save(str(args.screens / (name + ".png")))


page.setUrl(QUrl("dfapp://workspace/"))
check(
    "Home entry point",
    "!!document.querySelector('.hero') && getComputedStyle(document.querySelector('.hero')).display==='grid' && !!document.querySelector('#theme')?.title.includes('Appearance')",
)
screenshot("desktop")
check(
    "All six student placeholders",
    "document.querySelectorAll('.lines span').length===6",
)
QTest.keyClick(v.focusProxy() or v, Qt.Key.Key_Tab)
spin(0.06)
check("Keyboard reaches skip link", "document.activeElement.className==='skip'")
QTest.keyClick(v.focusProxy() or v, Qt.Key.Key_Return)
spin(0.05)
check("Skip moves focus to content", "document.activeElement.id==='main'")
click("#theme")
check("Explicit light theme", "document.documentElement.dataset.theme==='light'")
contrast = """(()=>{const e=getComputedStyle(document.documentElement),rgb=k=>e.getPropertyValue('--'+k).trim().replace('#',''),l=k=>{let h=rgb(k);if(h.length===3)h=h.split('').map(c=>c+c).join('');const a=h.match(/../g).map(c=>parseInt(c,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722};return [['ink','bg'],['ink','paper'],['ink','tint'],['ink','art'],['ink','soft'],['muted','bg'],['muted','tint'],['muted','paper'],['muted','soft'],['blue','bg'],['blue','soft'],['hero-blue','bg'],['on-primary','primary']].every(([a,b])=>(Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05)>=4.5)})()"""
check("Light text contrast across 13 color pairs", contrast)
click("#theme")
check("Explicit dark theme", "document.documentElement.dataset.theme==='dark'")
check("Dark text contrast across 13 color pairs", contrast)
screenshot("dark")
page.triggerAction(QWebEnginePage.WebAction.Reload)
spin(0.2)
check("Theme survives reload", "document.documentElement.dataset.theme==='dark'")
click("#theme")
click("#theme")
click("a[href='#demo']")
check(
    "Demo opens without research",
    "document.querySelector('.reporthead')?.textContent.includes('Alder Studio')",
)
check(
    "Fictional report marked",
    "document.querySelector('main .eyebrow').textContent.includes('fictional')",
)
route("demo/comparison")
check(
    "Comparison units and evidence links",
    "document.querySelector('table')?.textContent.includes('$1,050/mo') && !!document.querySelector('table [data-source]')",
)
click("table [data-source]")
check("Citation opens and focuses evidence", "document.activeElement.id==='source-s1'")
route("demo/experiences")
check(
    "Fictional accounts remain separate",
    "document.querySelector('#reportbody').textContent.includes('fictional resident note') && document.querySelector('#reportbody').textContent.includes('No matching sources')",
)
route("demo/priorities")
js(
    "document.querySelectorAll('[data-weight]').forEach(e=>{e.value=e.dataset.weight==='area'?5:0;e.dispatchEvent(new Event('input',{bubbles:true}))})"
)
check(
    "Changing priorities updates fit",
    "document.querySelector('#results h2')?.textContent==='Juniper Loft'",
)
route("demo/whatif")
js(
    "const months=document.querySelector('[data-setting=months]');months.value=24;months.dispatchEvent(new Event('input',{bubbles:true}))"
)
check(
    "What-if recalculates total",
    "document.querySelector('#costs').textContent.includes('$25,200')",
)
click("#save")
check(
    "Report saved",
    "document.querySelector('#save-status').textContent.includes('Saved')",
)
route("library")
check("Library lists saved report", "!!document.querySelector('.historyrow')")
js(
    "const find=document.querySelector('#find');find.value='zzzz';find.dispatchEvent(new Event('input'))"
)
check(
    "Library search",
    "document.querySelector('#list').textContent.includes('No matches')",
)
js("find.value='';find.dispatchEvent(new Event('input'))")
click("[data-rename]")
check(
    "Library rename",
    "document.querySelector('.historyrow a').textContent==='My housing decision'",
)
click(".historyrow a")
check(
    "Reopen keeps priorities",
    "document.querySelector('.verdict h2').textContent==='Juniper Loft'",
)
page.triggerAction(QWebEnginePage.WebAction.Reload)
spin(0.2)
check(
    "Saved report opens after reload",
    "document.querySelector('.reporthead h1')?.textContent==='My housing decision'",
)
route(js("location.hash") + "/whatif")
check(
    "Saved scenario persists",
    "document.querySelector('[data-setting=months]')?.value==='24'",
)
v.resize(390, 844)
spin(0.15)
route("home")
screenshot("mobile")
check("Mobile home fits viewport", "document.documentElement.scrollWidth<=innerWidth")
route("demo/comparison")
check(
    "Mobile table is internally scrollable",
    "document.documentElement.scrollWidth<=innerWidth && document.querySelector('.tablewrap').scrollWidth>=document.querySelector('.tablewrap').clientWidth",
)
v.resize(768, 1024)
spin(0.15)
route("demo")
check("Tablet report fits viewport", "document.documentElement.scrollWidth<=innerWidth")
screenshot("report")
route("new")
click("#add")
check(
    "Add third option", "document.querySelectorAll('fieldset[data-index]').length===3"
)
click("[data-remove]")
check(
    "Remove extra option",
    "document.querySelectorAll('fieldset[data-index]').length===2",
)
js(
    """document.querySelectorAll('fieldset[data-index]').forEach((f,i)=>{f.elements.name.value=['Elm Apartment','Oak Apartment'][i];f.elements.notes.value='Monthly rent: USD '+[1050,1400][i]+'; Floor area: '+[500,700][i]+' sq ft.';f.elements.published.value=new Date().toISOString().slice(0,10);});document.querySelector('form').requestSubmit()"""
)
check(
    "Personalization recognizes housing",
    "document.querySelector('select[name=profile]')?.value==='housing'",
)
click("#run")
check(
    "No live call without code",
    "document.querySelector('.error').textContent.includes('access code')",
)
click("[value=documents]")
click("#run")
check(
    "Reviewed notes create a real local report",
    "document.querySelector('.reporthead h1')?.textContent==='Elm Apartment vs Oak Apartment'",
)
route(js("location.hash.split('/').slice(0,2).join('/')") + "/comparison")
check(
    "Document values carry citations",
    "document.querySelector('table')?.textContent.includes('$1,400/mo') && !!document.querySelector('[data-source=u2]')",
)
route("library")
click("[data-delete]")
check(
    "Delete saved report",
    "document.querySelector('#list').textContent.includes('Your library is empty')",
)
# Native module import uses the same reader as the file chooser. Build a small text PDF fixture.
js(
    """window.pdfResult='pending';(async()=>{const content='BT /F1 14 Tf 10 50 Td (Monthly rent: USD 1200) Tj ET'; const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+content.length+' >>\\nstream\\n'+content+'\\nendstream'];let txt='%PDF-1.4\\n',offsets=[0];objects.forEach((o,i)=>{offsets.push(txt.length);txt+=(i+1)+' 0 obj\\n'+o+'\\nendobj\\n'});let pos=txt.length;txt+='xref\\n0 6\\n0000000000 65535 f \\n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \\n').join('')+'trailer\\n<< /Size 6 /Root 1 0 R >>\\nstartxref\\n'+pos+'\\n%%EOF';const {extract}=await import(new URL('/lib/files.js',location.href).href);pdfResult=(await extract(new File([txt],'details.pdf',{type:'application/pdf'}))).text;})().catch(e=>pdfResult=e.message)"""
)
check(
    "Client-side PDF text extraction",
    "window.pdfResult?.includes('Monthly rent: USD 1200')",
    12,
)
js(
    """window.ocrResult='pending';(async()=>{let c=document.createElement('canvas');c.width=800;c.height=140;let x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,800,140);x.font='44px Arial';x.fillStyle='black';x.fillText('Monthly rent USD 1200',25,85);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'));const {extract}=await import(new URL('/lib/files.js',location.href).href);ocrResult=(await extract(new File([blob],'listing.png',{type:'image/png'}))).text;})().catch(e=>ocrResult=e.message)"""
)
check("Client-side English image recognition", "window.ocrResult?.includes('1200')", 30)
route("new")
js("""document.querySelectorAll('fieldset[data-index]').forEach((f,i)=>{f.elements.name.value=['Elm Apartment','Oak Apartment'][i];f.elements.notes.value='Floor area: 400 sq ft; <img src=x onerror=window.unsafeRendered=1>';});document.querySelector('form').requestSubmit()""")
click("[value=documents]")
click("#run")
route(js("location.hash")+"/evidence")
check("Source markup is displayed as text", "document.querySelector('.source blockquote')?.textContent.includes('<img') && !document.querySelector('.source img') && !window.unsafeRendered")
handler.private_mode=True
page.setUrl(QUrl("dfapp://workspace/?preview=local#new"))
check("Connected private preview opens", "!!document.querySelector('meta[name=df-private]') && !!document.querySelector('#options')")
js("""document.querySelectorAll('fieldset[data-index]').forEach((f,i)=>f.elements.name.value=['iPhone 15','iPhone 16'][i]);""")
click("#options button[type=submit]")
check("Web research defaults with no source fields or per-run access code required", "document.querySelector('[name=method]:checked').value==='live' && document.querySelector('#codebox').hidden && !document.querySelector('[value=documents]')")
check("Phone criteria omit Thunderbolt and SSD", "document.querySelector('#criteria').textContent.includes('Main camera') && !/Thunderbolt|SSD/.test(document.querySelector('#criteria').textContent)")
# Replay the response from the actual private HTTP handler and Worker, with mocked upstreams.
private_case=PrivateHTTP()
private_case.setUp()
try:
    status,_,payload=private_case.post()
    assert status==200
    _,_,balance=private_case.post(body=b'{"action":"allowance"}')
    import uuid
    def new_options(i):
        return private_case.post(body=json.dumps({"action":"research","requestId":str(uuid.uuid4()),
            "options":[{"name":f"Elm Apartment {i}"},{"name":f"Oak Apartment {i}"}]}).encode())
    for i in range(5): new_options(i)
    blocked_status,_,blocked=new_options(6)
    assert blocked_status==429
finally: private_case.doCleanups()
js("window.privateRequests=[]; const originalFetch=window.fetch; window.fetch=(url,opts)=>{if(url!='/api/research')return originalFetch(url,opts);window.privateRequests.push(JSON.parse(opts.body));return Promise.resolve(new Response("+json.dumps(payload.decode())+",{headers:{'Content-Type':'application/x-ndjson'}}))}")
js("window.testFetch=window.fetch; window.fetch=(url,opts)=>JSON.parse(opts.body).action==='allowance'?Promise.resolve(new Response("+json.dumps(balance.decode())+")):testFetch(url,opts)")
click("#back")
click("details.preferences summary")
click("[data-check-allowance]")
check("Checking allowance shows the account balance and local resets", "document.querySelector('[data-allowance]').textContent.includes('1000 of 1000') && document.querySelector('[data-allowance]').textContent.includes('118 of 120') && document.querySelector('[data-allowance]').textContent.includes('Resets')")
click("#options button[type=submit]")
click("#run")
check("Names alone produce an interactive private report", "document.querySelector('.reporthead h1')?.textContent==='iPhone 15 vs iPhone 16'",10)
check("Finished report carries its dated testing allowance", "Array.from(document.querySelectorAll('summary')).some(el=>el.textContent.includes('allowance at the time'))")
route(js("location.hash")+"/comparison")
check("Private report displays cited provider measurements", "document.querySelector('table')?.textContent.includes('22 hours') && !!document.querySelector('table [data-source]')")
assert js("privateRequests.length===1 && JSON.stringify(privateRequests[0].options.map(o=>o.name))===JSON.stringify(['iPhone 15','iPhone 16']) && privateRequests[0].options.every(o=>!o.url)")
route("new")
js("window.fetch=()=>Promise.resolve(new Response("+json.dumps(blocked.decode())+",{status:429}));document.querySelectorAll('fieldset[data-index]').forEach((f,i)=>f.elements.name.value=['iPhone 15','iPhone 16'][i])")
click("#options button[type=submit]")
click("#run")
check("Blocked requests show the precise limit, balance and reset", "document.querySelector('[role=alert]').textContent.includes('0 of 6 left') && document.querySelector('[data-allowance]').closest('details').open && document.querySelector('[data-allowance]').textContent.includes('Resets')")
check("No page errors", "true" if not errors else "false")
print(f"{len(checks)} browser checks passed.", flush=True)
