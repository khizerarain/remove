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

await send("Extensions.loadUnpacked", { path: "D:\\remove" }).catch((err) => {
  console.log("load note", err.message);
});
await sleep(600);

let swInfo = null;
for (let i = 0; i < 10; i++) {
  const targets = await send("Target.getTargets");
  swInfo = targets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
  );
  if (swInfo) break;
  await send("Target.createTarget", {
    url: `chrome-extension://${EXT_ID}/options/options.html`,
  }).catch(() => {});
  await sleep(400);
}
if (!swInfo) throw new Error("extension worker not running");
const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: swInfo.targetId,
  flatten: true,
});
const sw = (m, p = {}) => send(m, p, swSession);
await sw("Runtime.enable");

const stored = await sw("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const data = await chrome.storage.sync.get(null);
    const out = {};
    for (const [k, v] of Object.entries(data)) {
      if (!k.startsWith('site::')) continue;
      out[k] = (v.rules || []).map((r) => ({ selector: r.selector, label: r.label, fallbacks: r.fallbacks }));
    }
    return out;
  })()`,
});
console.log("stored rules", JSON.stringify(stored.result.value, null, 2));

async function runSite(name, url, hostKey, pickExpr) {
  console.log(`\n=== ${name} ===`);
  const opened = await sw("Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      try {
        await chrome.storage.sync.remove(${JSON.stringify(hostKey)});
        const tab = await chrome.tabs.create({ url: ${JSON.stringify(url)}, active: true });
        for (let i = 0; i < 60; i++) {
          const info = await chrome.tabs.get(tab.id);
          if (info.status === 'complete') break;
          await new Promise((r) => setTimeout(r, 200));
        }
        await new Promise((r) => setTimeout(r, 2500));
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
        });
        await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
        return { ok: true, tabId: tab.id };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`,
  });
  console.log("open", opened.result?.value);
  await sleep(600);
  const host = new URL(url).hostname;
  const pages = (await send("Target.getTargets")).targetInfos.filter(
    (t) => t.type === "page" && t.url && t.url.includes(host)
  );
  const page = pages[pages.length - 1];
  const { sessionId } = await send("Target.attachToTarget", {
    targetId: page.targetId,
    flatten: true,
  });
  const pageSend = (m, p = {}) => send(m, p, sessionId);
  await pageSend("Runtime.enable");
  await pageSend("Page.bringToFront");

  const target = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: pickExpr,
  });
  console.log("target", target.result.value);
  if (!target.result.value?.x) {
    return { name, ok: false, reason: "no target", detail: target.result.value };
  }
  const { x, y } = target.result.value;
  await pageSend("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sleep(250);
  const hovered = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const el = document.elementFromPoint(${x}, ${y});
      return el ? { tag: el.tagName, id: el.id, cls: (el.className && String(el.className).slice(0,80)) || '' } : null;
    })()`,
  });
  console.log("hovered", hovered.result.value);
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
  await sleep(900);
  const after = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const hidden = [...document.querySelectorAll('[data-remove-hidden="1"]')].map((el) => ({
        tag: el.tagName,
        id: el.id,
        display: getComputedStyle(el).display
      }));
      return { hidden };
    })()`,
  });
  console.log("hidden now", after.result.value);

  await pageSend("Page.reload", { ignoreCache: true });
  let stayed = null;
  for (let i = 0; i < 12; i++) {
    await sleep(700);
    stayed = await pageSend("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => {
        const hidden = [...document.querySelectorAll('[data-remove-hidden="1"]')].map((el) => el.tagName + (el.id ? '#' + el.id : ''));
        return { ready: document.readyState, hidden, title: document.title };
      })()`,
    });
    if (stayed.result.value.hidden.length) break;
  }
  console.log("after reload", stayed.result.value);

  const rules = await sw("Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const data = await chrome.storage.sync.get(${JSON.stringify(hostKey)});
      return data[${JSON.stringify(hostKey)}] || null;
    })()`,
  });
  console.log("rule", JSON.stringify(rules.result.value, null, 2));

  const ok =
    (after.result.value.hidden || []).length > 0 &&
    (stayed.result.value.hidden || []).length > 0;
  return { name, ok, selector: rules.result.value?.rules?.[0]?.selector };
}

const yt = await runSite(
  "youtube",
  "https://www.youtube.com/",
  "site::www.youtube.com",
  `(() => {
    const el = document.querySelector('ytd-guide-renderer') || document.querySelector('#guide');
    if (!el) return { reason: 'guide missing', title: document.title };
    const r = el.getBoundingClientRect();
    // Click the panel, not a nav link near the top.
    return { x: r.left + 80, y: Math.min(r.bottom - 30, r.top + 280), w: r.width, h: r.height };
  })()`
);

const rd = await runSite(
  "reddit",
  "https://old.reddit.com/",
  "site::old.reddit.com",
  `(() => {
    const el = document.querySelector('.side') || document.querySelector('#header');
    if (!el) return { reason: 'sidebar missing', title: document.title, href: location.href };
    const r = el.getBoundingClientRect();
    return { x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(30, r.height / 2), w: r.width, h: r.height };
  })()`
);

console.log("\nSUMMARY", JSON.stringify({ yt, rd }, null, 2));
process.exitCode = yt.ok && rd.ok ? 0 : 1;
ws.close();
