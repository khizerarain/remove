/**
 * Visual/functional picker test via CDP input events.
 */
const CDP_URL = "http://127.0.0.1:9222";
const EXT_PATH = "D:\\remove";

async function main() {
  const ver = await fetch(`${CDP_URL}/json/version`).then((r) => r.json());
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
  await session("DOM.enable");
  await session("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape" }).catch(
    () => {}
  );
  await sleep(1500);

  async function bridge(type, extra = {}) {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return evalValue(
      session,
      `new Promise((resolve) => {
        const requestId = ${JSON.stringify(requestId)};
        function onMsg(event) {
          const data = event.data;
          if (!data || data.source !== 'remove-extension' || data.requestId !== requestId) return;
          window.removeEventListener('message', onMsg);
          resolve(data);
        }
        window.addEventListener('message', onMsg);
        window.postMessage({ source: 'remove-test', requestId, type: ${JSON.stringify(
          type
        )}, ...${JSON.stringify(extra)} }, '*');
        setTimeout(() => resolve({ ok: false, reason: 'timeout' }), 4000);
      })`,
      true
    );
  }

  // Clear existing
  const site = await bridge("get-site");
  for (const rule of site.site?.rules || []) {
    await bridge("restore-rule", { ruleId: rule.id });
  }
  await session("Page.reload", { ignoreCache: true });
  await sleep(1200);

  // Inject picker scripts the same way background does
  await evalValue(
    session,
    `(async () => {
      // Content scripts already have selector/storage; request picker via custom event isn't available.
      return true;
    })()`,
    true
  );

  // Ask extension service worker to toggle picker by executing chrome.scripting from an extension page
  // Simpler: inject picker.js files into page isolated world via CDP Page.addScriptToEvaluateOnNewDocument won't help.
  // Use Extensions / Target for service worker:
  const targets = await send("Target.getTargets");
  const sw = targets.targetInfos.find(
    (t) => t.type === "service_worker" && t.url.includes("homkeodpgdmnlpfncfifaddllibjkhni")
  );
  console.log(
    "service worker",
    sw ? sw.url : "not found",
    "targets",
    targets.targetInfos.filter((t) => t.type === "service_worker").map((t) => t.url)
  );

  // Manually inject picker into isolated world by reusing file contents through chrome.scripting
  // from the already-loaded content script world via a new bridge command.
  // Fallback: simulate picker by calling remove after building selector — already tested.
  // For true picker UI: inject scripts with Page.createIsolatedWorld? Content script world already exists.

  // Add bridge command start-picker by evaluating in content script via postMessage extension:
  // We'll inject picker by having the page request it through chrome.runtime — not available in page.
  // Use CDP to run in extension service worker:
  if (sw) {
    const { sessionId: swSession } = await send("Target.attachToTarget", {
      targetId: sw.targetId,
      flatten: true,
    });
    const swSend = (m, p = {}) => send(m, p, swSession);
    await swSend("Runtime.enable");
    const tabs = await swSend("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:8765/*' });
        if (!tab?.id) return { ok:false, reason:'no tab' };
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['lib/selector.js', 'lib/storage.js', 'content/picker.js']
        });
        await chrome.tabs.sendMessage(tab.id, { type: 'REMOVE_START_PICKER' });
        return { ok:true, tabId: tab.id };
      })()`,
    });
    console.log("start picker via SW", tabs.result?.value);
  }

  await sleep(500);

  // Check banner UI present
  const ui = await evalValue(session, `({
    banner: !!document.getElementById('__remove_banner__'),
    bannerText: document.getElementById('__remove_banner__')?.textContent || null,
    highlight: !!document.getElementById('__remove_highlight__'),
    cursor: document.documentElement.style.cursor
  })`);
  console.log("picker ui", ui);

  // Get cookie bar box for click
  const box = await evalValue(session, `(() => {
    const el = document.getElementById('cookie-bar');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width/2, y: r.top + r.height/2, w: r.width, h: r.height };
  })()`);
  console.log("cookie box", box);

  // Move mouse and click
  await session("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: box.x,
    y: box.y,
  });
  await sleep(200);
  const highlightAfterMove = await evalValue(session, `(() => {
    const h = document.getElementById('__remove_highlight__');
    if (!h) return null;
    return { display: h.style.display, top: h.style.top, left: h.style.left, width: h.style.width };
  })()`);
  console.log("highlight", highlightAfterMove);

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
  await sleep(800);

  const afterClick = await evalValue(session, `({
    cookieDisplay: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display,
    cookieAttr: document.getElementById('cookie-bar')?.getAttribute('data-remove-hidden'),
    pickerActiveBanner: document.getElementById('__remove_banner__')?.style?.display
  })`);
  console.log("after click", afterClick);

  await session("Page.reload", { ignoreCache: true });
  await sleep(1500);
  const persisted = await evalValue(session, `({
    cookieDisplay: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display
  })`);
  console.log("persisted", persisted);

  // Options page load check
  const opt = await send("Target.createTarget", {
    url: `chrome-extension://homkeodpgdmnlpfncfifaddllibjkhni/options/options.html`,
  });
  const { sessionId: optSession } = await send("Target.attachToTarget", {
    targetId: opt.targetId,
    flatten: true,
  });
  await sleep(1000);
  const optCheck = await send(
    "Runtime.evaluate",
    {
      expression: `({
        title: document.title,
        hasExport: !!document.getElementById('exportBtn'),
        hasImport: !!document.getElementById('importFile'),
        siteCount: document.getElementById('siteCount')?.textContent
      })`,
      returnByValue: true,
    },
    optSession
  );
  console.log("options page", optCheck.result?.value);

  const failures = [];
  if (!ui.banner) failures.push("picker banner not shown");
  if (afterClick.cookieDisplay !== "none" && afterClick.cookieAttr !== "1") {
    failures.push("picker click did not hide cookie bar");
  }
  if (persisted.cookieDisplay !== "none") failures.push("picker removal did not persist");
  if (!optCheck.result?.value?.hasExport) failures.push("options page broken");

  if (failures.length) {
    console.error("FAIL", failures);
    process.exitCode = 1;
  } else {
    console.log("PASS picker + options checks");
  }
  ws.close();
}

async function evalValue(session, expression, awaitPromise = false) {
  const result = await session("Runtime.evaluate", {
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

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
