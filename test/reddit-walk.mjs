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

const loaded = await send("Extensions.loadUnpacked", { path: "D:\\remove" }).catch((err) => {
  console.log("load note", err.message);
  return null;
});
console.log("loaded", loaded);
await sleep(500);
let swInfo = null;
for (let i = 0; i < 8 && !swInfo; i++) {
  const targets = await send("Target.getTargets");
  swInfo = targets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
  );
  await sleep(300);
}

const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: swInfo.targetId,
  flatten: true,
});
const sw = (m, p = {}) => send(m, p, swSession);
await sw("Runtime.enable");

const url = "https://www.reddit.com/r/popular/";
const opened = await sw("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    await chrome.storage.sync.remove('site::www.reddit.com');
    const old = await chrome.tabs.query({ url: '*://*.reddit.com/*' });
    await Promise.all(old.map((t) => chrome.tabs.remove(t.id).catch(() => {})));
    const tab = await chrome.tabs.create({ url: ${JSON.stringify(url)}, active: true });
    for (let i = 0; i < 40; i++) {
      const info = await chrome.tabs.get(tab.id);
      if (info.status === 'complete') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    await new Promise((r) => setTimeout(r, 4000));
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
    return { tabId: tab.id };
  })()`,
});
console.log("open", opened.result?.value);
await sleep(500);

const pages = (await send("Target.getTargets")).targetInfos.filter(
  (t) => t.type === "page" && /reddit\.com/.test(t.url || "")
);
const page = pages[pages.length - 1];
console.log("page", page && page.url);
const { sessionId } = await send("Target.attachToTarget", {
  targetId: page.targetId,
  flatten: true,
});
const pageSend = (m, p = {}) => send(m, p, sessionId);
await pageSend("Runtime.enable");
await pageSend("Page.bringToFront");

const scan = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `(() => {
    const nodes = [...document.body.querySelectorAll('body *')];
    const visible = [];
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 36 || r.width > 1400 || r.height > 700) continue;
      if (r.bottom < 0 || r.top > innerHeight) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      visible.push({
        tag: el.tagName,
        id: el.id || '',
        cls: String(el.className || '').slice(0, 60),
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: (el.innerText || '').trim().slice(0, 60)
      });
      if (visible.length > 25) break;
    }
    return { title: document.title, href: location.href, picker: !!document.getElementById('__remove_banner__'), visible };
  })()`,
});
console.log(JSON.stringify(scan.result.value, null, 2));

const box = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `(() => {
    const el = document.querySelector('#right-sidebar-contents') || document.querySelector('aside');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + 48, y: r.top + 28, w: Math.round(r.width), h: Math.round(r.height) };
  })()`,
});
console.log("sidebar box", box.result.value);
if (!box.result.value) {
  console.log("REDDIT FAIL no sidebar");
  process.exit(1);
}
const { x, y } = box.result.value;
await pageSend("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
await sleep(200);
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
const hidden = await pageSend("Runtime.evaluate", {
  returnByValue: true,
  expression: `document.querySelectorAll('[data-remove-hidden="1"]').length`,
});
console.log("hidden count", hidden.result.value);
await pageSend("Page.reload", { ignoreCache: true });
let stayed = 0;
for (let i = 0; i < 10; i++) {
  await sleep(700);
  const again = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `document.querySelectorAll('[data-remove-hidden="1"]').length`,
  });
  stayed = again.result.value;
  if (stayed) break;
}
const rule = await sw("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => (await chrome.storage.sync.get('site::www.reddit.com'))['site::www.reddit.com'] || null)()`,
});
console.log("stayed", stayed);
console.log("rule", JSON.stringify(rule.result.value, null, 2));
const ok = hidden.result.value > 0 && stayed > 0;
console.log(ok ? "REDDIT PASS" : "REDDIT FAIL");
process.exitCode = ok ? 0 : 1;
ws.close();
