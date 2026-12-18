/**
 * Pick-and-persist checks on YouTube and Reddit.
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

await send("Extensions.loadUnpacked", { path: "D:\\remove" }).catch((err) => {
  console.log("load note", err.message);
});
await sleep(800);

let swInfo = null;
for (let i = 0; i < 8; i++) {
  const targets = await send("Target.getTargets");
  swInfo = targets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url.includes(EXT_ID)
  );
  if (swInfo) break;
  await sleep(400);
}
if (!swInfo) throw new Error("extension worker not running");

const { sessionId: swSession } = await send("Target.attachToTarget", {
  targetId: swInfo.targetId,
  flatten: true,
});
const sw = (m, p = {}) => send(m, p, swSession);
await sw("Runtime.enable");

const sites = [
  {
    name: "youtube",
    url: "https://www.youtube.com/",
    hostKey: "site::www.youtube.com",
    // Prefer a visible chrome piece that is not the whole page.
    candidates: [
      "ytd-consent-bump-v2-lightbox",
      "tp-yt-iron-overlay-backdrop",
      "#guide",
      "ytd-mini-guide-renderer",
      "ytd-guide-renderer",
      "#chips",
      "ytd-rich-shelf-renderer",
    ],
  },
  {
    name: "reddit",
    url: "https://www.reddit.com/",
    hostKey: "site::www.reddit.com",
    candidates: [
      "#onetrust-banner-sdk",
      "shreddit-experience-tree",
      "faceplate-banner",
      "#left-sidebar",
      "shreddit-sidebar",
      "[data-testid='frontpage-sidebar']",
      "aside",
    ],
  },
];

const results = [];

for (const site of sites) {
  console.log(`\n=== ${site.name} ===`);
  const opened = await sw("Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      try {
        await chrome.storage.sync.remove(${JSON.stringify(site.hostKey)});
        const tab = await chrome.tabs.create({ url: ${JSON.stringify(site.url)}, active: true });
        for (let i = 0; i < 50; i++) {
          const info = await chrome.tabs.get(tab.id);
          if (info.status === 'complete') break;
          await new Promise((r) => setTimeout(r, 200));
        }
        await new Promise((r) => setTimeout(r, 1500));
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
        });
        const resp = await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
        return { ok: true, tabId: tab.id, resp };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`,
  });
  console.log("open", opened.result?.value);
  if (!opened.result?.value?.ok) {
    results.push({ name: site.name, ok: false, reason: "open failed" });
    continue;
  }
  await sleep(800);

  const pages = (await send("Target.getTargets")).targetInfos.filter(
    (t) => t.type === "page" && t.url && t.url.includes(new URL(site.url).hostname)
  );
  const page = pages[pages.length - 1];
  if (!page) {
    results.push({ name: site.name, ok: false, reason: "no page target" });
    continue;
  }
  const { sessionId } = await send("Target.attachToTarget", {
    targetId: page.targetId,
    flatten: true,
  });
  const pageSend = (m, p = {}) => send(m, p, sessionId);
  await pageSend("Page.enable");
  await pageSend("Runtime.enable");
  await pageSend("Page.bringToFront");

  const found = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const list = ${JSON.stringify(site.candidates)};
      const out = [];
      for (const sel of list) {
        let el;
        try { el = document.querySelector(sel); } catch { continue; }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out.push({
          sel,
          w: Math.round(r.width),
          h: Math.round(r.height),
          tag: el.tagName
        });
      }
      return {
        title: document.title,
        href: location.href,
        picker: document.getElementById('__remove_banner__')?.textContent || null,
        matches: out
      };
    })()`,
  });
  console.log("scan", JSON.stringify(found.result.value, null, 2));

  const match = (found.result.value.matches || []).find(
    (m) => m.w > 40 && m.h > 24 && m.h < 900
  );
  if (!match) {
    results.push({
      name: site.name,
      ok: false,
      reason: "no clickable target",
      scan: found.result.value,
    });
    continue;
  }

  const box = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const el = document.querySelector(${JSON.stringify(match.sel)});
      const r = el.getBoundingClientRect();
      return { x: r.left + Math.min(r.width / 2, 180), y: r.top + Math.min(r.height / 2, 40) };
    })()`,
  });
  const { x, y } = box.result.value;
  console.log("click", match.sel, x, y);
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
  await sleep(1000);

  const after = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const el = document.querySelector(${JSON.stringify(match.sel)});
      return {
        display: el ? getComputedStyle(el).display : 'missing',
        attr: el ? el.getAttribute('data-remove-hidden') : null,
        hiddenCount: document.querySelectorAll('[data-remove-hidden="1"]').length
      };
    })()`,
  });
  console.log("after click", after.result.value);

  await pageSend("Page.reload", { ignoreCache: true });
  await sleep(2500);
  const stayed = await pageSend("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const el = document.querySelector(${JSON.stringify(match.sel)});
      return {
        display: el ? getComputedStyle(el).display : 'missing',
        attr: el ? el.getAttribute('data-remove-hidden') : null
      };
    })()`,
  });
  console.log("after reload", stayed.result.value);

  const removedNow = after.result.value.attr === "1" || after.result.value.display === "none";
  const stayedGone =
    stayed.result.value.attr === "1" || stayed.result.value.display === "none";
  results.push({
    name: site.name,
    selector: match.sel,
    removedNow,
    stayedGone,
    ok: removedNow && stayedGone,
  });
}

console.log("\nSUMMARY", JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
if (failed.length) {
  process.exitCode = 1;
} else {
  console.log("SITES PASS");
}
ws.close();
