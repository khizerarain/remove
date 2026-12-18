/**
 * Reliable live walkthrough: one tab, picker click, persist, options UI.
 */
const EXT_ID = "homkeodpgdmnlpfncfifaddllibjkhni";

const ver = await fetch("http://127.0.0.1:9222/json/version").then((r) => r.json());
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener("open", res);
  ws.addEventListener("error", rej);
});

let id = 0;
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const onMsg = (ev) => {
      const msg = JSON.parse(
        typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString()
      );
      if (sessionId && msg.sessionId !== sessionId) return;
      if (msg.id === mid) {
        ws.removeEventListener("message", onMsg);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.addEventListener("message", onMsg);
    const payload = { id: mid, method, params };
    if (sessionId) payload.sessionId = sessionId;
    ws.send(JSON.stringify(payload));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const loaded = await send("Extensions.loadUnpacked", { path: "D:\\remove" }).catch(
  (err) => {
    console.log("loadUnpacked:", err.message);
    return { id: EXT_ID };
  }
);
console.log("extension", loaded);
await sleep(1000);

let swInfo = null;
for (let i = 0; i < 10; i++) {
  const targets0 = await send("Target.getTargets");
  swInfo = targets0.targetInfos.find(
    (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
  );
  if (swInfo) break;
  // Nudge the worker awake
  await send("Target.createTarget", {
    url: `chrome-extension://${EXT_ID}/options/options.html`,
  }).catch(() => {});
  await sleep(500);
}
if (!swInfo) throw new Error("No Remove service worker");
const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: swInfo.targetId,
  flatten: true,
});
const sw = (m, p = {}) => send(m, p, swSession);
await sw("Runtime.enable");

console.log("1) Creating a single demo tab and starting picker…");
const boot = await sw("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    try {
      const tab = await chrome.tabs.create({
        url: 'http://127.0.0.1:8765/demo.html',
        active: true
      });
      for (let i = 0; i < 40; i++) {
        const info = await chrome.tabs.get(tab.id);
        if (info.status === 'complete') break;
        await new Promise((r) => setTimeout(r, 100));
      }
      // Clear prior rules for a clean demo click
      await chrome.storage.sync.remove('site::127.0.0.1');
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
      });
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
      return { ok: true, tabId: tab.id, resp };
    } catch (e) {
      return { ok: false, error: String(e), stack: e && e.stack };
    }
  })()`,
});
console.log(boot.result?.value);
if (boot.exceptionDetails) console.log("boot exception", boot.exceptionDetails);
await sleep(500);

const pages = (await send("Target.getTargets")).targetInfos.filter(
  (t) => t.type === "page" && t.url?.includes("127.0.0.1:8765/demo.html")
);
const page = pages[pages.length - 1];
const { sessionId } = await send("Target.attachToTarget", {
  targetId: page.targetId,
  flatten: true,
});
const pageSend = (m, p = {}) => send(m, p, sessionId);
await pageSend("Page.enable");
await pageSend("Runtime.enable");
await pageSend("Page.bringToFront");

const ui = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    banner: document.getElementById('__remove_banner__')?.textContent || null,
    cursor: document.documentElement.style.cursor
  })`,
});
console.log("2) Picker UI:", ui.result.value);

const box = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `(() => {
    const el = document.getElementById('cookie-bar');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width/2, y: r.top + r.height/2 };
  })()`,
});
console.log("3) Clicking cookie bar…", box.result.value);
const { x, y } = box.result.value;
await pageSend("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
await sleep(150);
await pageSend("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x,
  y,
  button: "left",
  clickCount: 1,
});
await pageSend("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x,
  y,
  button: "left",
  clickCount: 1,
});
await sleep(800);

const gone = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    display: getComputedStyle(document.getElementById('cookie-bar')).display
  })`,
});
console.log("4) Cookie bar removed:", gone.result.value);

await pageSend("Page.reload", { ignoreCache: true });
await sleep(1500);
const stay = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    display: getComputedStyle(document.getElementById('cookie-bar')).display
  })`,
});
console.log("5) Still gone after reload:", stay.result.value);

console.log("6) Opening example.com and removing the paragraph…");
const exBoot = await sw("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const old = await chrome.tabs.query({ url: 'https://example.com/*' });
    await Promise.all(old.map((t) => chrome.tabs.remove(t.id).catch(() => {})));
    const tab = await chrome.tabs.create({ url: 'https://example.com/', active: true });
    for (let i = 0; i < 30; i++) {
      const info = await chrome.tabs.get(tab.id);
      if (info.status === 'complete') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
    return { tabId: tab.id };
  })()`,
});
console.log(exBoot.result?.value);
await sleep(600);

const exPages = (await send("Target.getTargets")).targetInfos.filter(
  (t) => t.type === "page" && t.url?.includes("example.com")
);
const exPage = exPages[exPages.length - 1];
const { sessionId: exSession } = await send("Target.attachToTarget", {
  targetId: exPage.targetId,
  flatten: true,
});
const ex = (m, p = {}) => send(m, p, exSession);
await ex("Page.enable");
await ex("Runtime.enable");
await ex("Page.bringToFront");

const pBox = await ex("Runtime.evaluate", {
  returnByValue: true,
  expression: `(() => {
    const el = document.querySelector('p');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width/2, y: r.top + r.height/2 };
  })()`,
});
const px = pBox.result.value;
await ex("Input.dispatchMouseEvent", { type: "mouseMoved", x: px.x, y: px.y });
await sleep(100);
await ex("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: px.x,
  y: px.y,
  button: "left",
  clickCount: 1,
});
await ex("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: px.x,
  y: px.y,
  button: "left",
  clickCount: 1,
});
await sleep(700);
const exGone = await ex("Runtime.evaluate", {
  returnByValue: true,
  expression: `({ display: getComputedStyle(document.querySelector('p')).display })`,
});
console.log("7) example.com paragraph gone:", exGone.result.value);
await ex("Page.reload", { ignoreCache: true });
await sleep(1500);
const exStay = await ex("Runtime.evaluate", {
  returnByValue: true,
  expression: `({ display: getComputedStyle(document.querySelector('p')).display })`,
});
console.log("8) example.com persisted:", exStay.result.value);

console.log("9) Checking Options page…");
const opt = await send("Target.createTarget", {
  url: `chrome-extension://${EXT_ID}/options/options.html`,
});
const { sessionId: optSession } = await send("Target.attachToTarget", {
  targetId: opt.targetId,
  flatten: true,
});
await sleep(1200);
const optUi = await send(
  "Runtime.evaluate",
  {
    returnByValue: true,
    expression: `({
      title: document.title,
      h1: document.querySelector('h1')?.textContent || null,
      exportBtn: !!document.getElementById('exportBtn'),
      importFile: !!document.getElementById('importFile'),
      siteCount: document.getElementById('siteCount')?.textContent || null,
      usage: document.getElementById('usageLabel')?.textContent || null
    })`,
  },
  optSession
);
console.log("Options UI:", optUi.result?.value);

await send("Page.bringToFront", {}, optSession).catch(() => {});

const failures = [];
if (!ui.result.value.banner) failures.push("picker UI missing");
if (gone.result.value.display !== "none") failures.push("cookie not removed");
if (stay.result.value.display !== "none") failures.push("cookie not persisted");
if (exGone.result.value.display !== "none") failures.push("example.com not removed");
if (exStay.result.value.display !== "none") failures.push("example.com not persisted");
if (!optUi.result?.value?.exportBtn) failures.push("options page broken");

if (failures.length) {
  console.error("LIVE WALK FAIL", failures);
  process.exitCode = 1;
} else {
  console.log("LIVE WALK PASS — demo + example.com + options complete");
}
ws.close();
