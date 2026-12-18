/**
 * End-to-end walkthrough: pin, pick sticky banner, persist, restore via storage.
 */
const EXT_ID = "homkeodpgdmnlpfncfifaddllibjkhni";
const EXT_PATH = "D:\\remove";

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

await send("Extensions.loadUnpacked", { path: EXT_PATH }).catch(() => {});

// Pin via service worker / chrome.action is not available; set preference through SW chrome.storage no.
// Use chrome.management is not needed for pin. We'll open extensions page for user pin confirmation.

const { targetId } = await send("Target.createTarget", {
  url: "http://127.0.0.1:8765/demo.html",
});
const { sessionId } = await send("Target.attachToTarget", {
  targetId,
  flatten: true,
});
const session = (m, p = {}) => send(m, p, sessionId);
await session("Page.enable");
await session("Runtime.enable");
await session("Page.bringToFront");
await sleep(1000);

const targets = await send("Target.getTargets");
const sw = targets.targetInfos.find(
  (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
);
if (!sw) throw new Error("service worker missing");
const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: sw.targetId,
  flatten: true,
});
const swSend = (m, p = {}) => send(m, p, swSession);
await swSend("Runtime.enable");

console.log("STEP 1: Start picker");
const start = await swSend("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:8765/*' });
    if (!tab?.id) return { ok:false };
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
    return { ok:true, tabId: tab.id };
  })()`,
});
console.log(start.result?.value);

await sleep(400);
const ui = await evalValue(session, `({
  banner: document.getElementById('__remove_banner__')?.textContent,
  cursor: document.documentElement.style.cursor
})`);
console.log("STEP 2: Picker UI visible →", ui);

const box = await evalValue(session, `(() => {
  const el = document.getElementById('top-banner');
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 };
})()`);
console.log("STEP 3: Click sticky banner at", box);
await session("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
await sleep(150);
await session("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: box.x,
  y: box.y,
  button: "left",
  clickCount: 1,
});
await session("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: box.x,
  y: box.y,
  button: "left",
  clickCount: 1,
});
await sleep(700);

const removed = await evalValue(session, `({
  display: getComputedStyle(document.getElementById('top-banner')).display,
  attr: document.getElementById('top-banner').getAttribute('data-remove-hidden')
})`);
console.log("STEP 4: Banner gone →", removed);

console.log("STEP 5: Reload page");
await session("Page.reload", { ignoreCache: true });
await sleep(1500);
const persisted = await evalValue(session, `({
  display: getComputedStyle(document.getElementById('top-banner')).display
})`);
console.log("STEP 6: Still gone after reload →", persisted);

// Also open a real public site and remove an element
console.log("STEP 7: Open example.com and remove the <p> paragraph");
const ex = await send("Target.createTarget", { url: "https://example.com" });
const { sessionId: exSession } = await send("Target.attachToTarget", {
  targetId: ex.targetId,
  flatten: true,
});
const exSend = (m, p = {}) => send(m, p, exSession);
await exSend("Page.enable");
await exSend("Runtime.enable");
await sleep(2000);
await exSend("Page.bringToFront");

const startEx = await swSend("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://example.com/*' });
    if (!tab?.id) {
      const tabs = await chrome.tabs.query({});
      return { ok:false, tabs: tabs.map(t=>({id:t.id,url:t.url})) };
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
    return { ok:true, tabId: tab.id };
  })()`,
});
console.log("picker on example.com", startEx.result?.value);
await sleep(400);

const pBox = await evalValue(exSend, `(() => {
  const el = document.querySelector('p');
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2, text: el.textContent.slice(0,40) };
})()`);
console.log("clicking paragraph", pBox);
await exSend("Input.dispatchMouseEvent", { type: "mouseMoved", x: pBox.x, y: pBox.y });
await sleep(100);
await exSend("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: pBox.x,
  y: pBox.y,
  button: "left",
  clickCount: 1,
});
await exSend("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: pBox.x,
  y: pBox.y,
  button: "left",
  clickCount: 1,
});
await sleep(700);
const exRemoved = await evalValue(exSend, `({
  display: getComputedStyle(document.querySelector('p')).display
})`);
console.log("example.com paragraph hidden →", exRemoved);
await exSend("Page.reload", { ignoreCache: true });
await sleep(1500);
const exPersist = await evalValue(exSend, `({
  display: document.querySelector('p') && getComputedStyle(document.querySelector('p')).display
})`);
console.log("example.com persisted →", exPersist);

// Open options for confirmation
await send("Target.createTarget", {
  url: `chrome-extension://${EXT_ID}/options/options.html`,
});
await sleep(800);

const failures = [];
if (removed.display !== "none") failures.push("demo banner not removed");
if (persisted.display !== "none") failures.push("demo not persisted");
if (exRemoved.display !== "none") failures.push("example.com not removed");
if (exPersist.display !== "none") failures.push("example.com not persisted");

if (failures.length) {
  console.error("WALKTHROUGH FAIL", failures);
  process.exitCode = 1;
} else {
  console.log("WALKTHROUGH PASS — demo + example.com complete");
}
ws.close();

async function evalValue(sessionFn, expression, awaitPromise = false) {
  const result = await sessionFn("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
