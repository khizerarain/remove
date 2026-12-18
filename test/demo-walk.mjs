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

await send("Extensions.loadUnpacked", { path: "D:\\remove" }).catch(() => {});

const targets0 = await send("Target.getTargets");
const swInfo = targets0.targetInfos.find(
  (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
);
const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: swInfo.targetId,
  flatten: true,
});
const swSend = (m, p = {}) => send(m, p, swSession);
await swSend("Runtime.enable");

// Create + focus a single demo tab from the extension SW so IDs match
const created = await swSend("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const existing = await chrome.tabs.query({ url: 'http://127.0.0.1:8765/*' });
    await Promise.all(existing.map((t) => chrome.tabs.remove(t.id).catch(() => {})));
    const tab = await chrome.tabs.create({
      url: 'http://127.0.0.1:8765/demo.html',
      active: true
    });
    // wait for load
    await new Promise((resolve) => {
      function listener(tabId, info) {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      }
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(resolve, 2500);
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
    });
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
    return { ok: true, tabId: tab.id, resp };
  })()`,
});
console.log("created+picker", created.result?.value);
const tabId = created.result?.value?.tabId;
await sleep(600);

// Attach CDP to that tab
const targets = await send("Target.getTargets");
const page = targets.targetInfos.find(
  (t) =>
    t.type === "page" &&
    t.url &&
    t.url.includes("127.0.0.1:8765/demo.html")
);
if (!page) throw new Error("demo page target missing");
const { sessionId } = await send("Target.attachToTarget", {
  targetId: page.targetId,
  flatten: true,
});
const session = (m, p = {}) => send(m, p, sessionId);
await session("Page.enable");
await session("Runtime.enable");
await session("Page.bringToFront");

const ui = await session("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    banner: document.getElementById('__remove_banner__')?.textContent || null,
    cursor: document.documentElement.style.cursor,
    highlight: !!document.getElementById('__remove_highlight__')
  })`,
});
console.log("ui", ui.result.value);

const box = await session("Runtime.evaluate", {
  returnByValue: true,
  expression: `(() => {
    const el = document.getElementById('top-banner');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`,
});
const { x, y } = box.result.value;
console.log("click banner", { x, y, tabId });
await session("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
await sleep(200);
await session("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x,
  y,
  button: "left",
  clickCount: 1,
});
await session("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x,
  y,
  button: "left",
  clickCount: 1,
});
await sleep(900);

const after = await session("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    display: getComputedStyle(document.getElementById('top-banner')).display,
    attr: document.getElementById('top-banner').getAttribute('data-remove-hidden')
  })`,
});
console.log("after click", after.result.value);

await session("Page.reload", { ignoreCache: true });
await sleep(1500);
const persisted = await session("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    display: getComputedStyle(document.getElementById('top-banner')).display
  })`,
});
console.log("persisted", persisted.result.value);

// Popup-style restore via SW storage + message
const restored = await swSend("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const key = 'site::127.0.0.1';
    const data = await chrome.storage.sync.get(key);
    const site = data[key] || { rules: [] };
    const rules = site.rules || [];
    for (const rule of rules) {
      site.rules = site.rules.filter((r) => r.id !== rule.id);
    }
    if (!site.rules.length && site.enabled !== false) {
      await chrome.storage.sync.remove(key);
    } else {
      await chrome.storage.sync.set({ [key]: site });
    }
    const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1:8765/*' });
    for (const tab of tabs) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_APPLY' });
      } catch {}
    }
    return { cleared: rules.length };
  })()`,
});
console.log("cleared via storage", restored.result?.value);
await sleep(500);
await session("Page.reload", { ignoreCache: true });
await sleep(1200);
const visibleAgain = await session("Runtime.evaluate", {
  returnByValue: true,
  expression: `({
    display: getComputedStyle(document.getElementById('top-banner')).display
  })`,
});
console.log("after clear+reload", visibleAgain.result.value);

// Open example.com for real-site confirmation already done; open options
await send("Target.createTarget", {
  url: `chrome-extension://${EXT_ID}/options/options.html`,
});

const ok =
  ui.result.value.banner &&
  after.result.value.display === "none" &&
  persisted.result.value.display === "none" &&
  visibleAgain.result.value.display !== "none";

console.log(ok ? "DEMO WALK PASS" : "DEMO WALK FAIL");
process.exitCode = ok ? 0 : 1;
ws.close();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
