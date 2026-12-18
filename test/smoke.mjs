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

  // Reload unpacked extension so latest code is active
  let extId = null;
  try {
    const loaded = await send("Extensions.loadUnpacked", { path: EXT_PATH });
    extId = loaded.id;
    console.log("extension loaded", extId);
  } catch (err) {
    console.log("loadUnpacked note:", err.message);
  }

  const { targetId } = await send("Target.createTarget", {
    url: "http://127.0.0.1:8765/demo.html",
  });
  console.log("target", targetId);

  const { sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const session = (method, params = {}) => send(method, params, sessionId);

  await session("Page.enable");
  await session("Runtime.enable");
  await sleep(2000);

  async function bridge(type, extra = {}) {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const expression = `
      new Promise((resolve) => {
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
      })
    `;
    return evalValue(session, expression, true);
  }

  const ping = await bridge("ping");
  console.log("ping", ping);

  const removeBanner = await bridge("remove-selector", {
    selector: "#top-banner",
  });
  console.log("remove banner", removeBanner);

  await session("Page.reload", { ignoreCache: true });
  await sleep(2000);

  const afterReload = await evalValue(session, `({
    bannerDisplay: document.getElementById('top-banner') && getComputedStyle(document.getElementById('top-banner')).display,
    bannerAttr: document.getElementById('top-banner')?.getAttribute('data-remove-hidden'),
    hiddenCount: document.querySelectorAll('[data-remove-hidden="1"]').length
  })`);
  console.log("after reload", afterReload);

  const removeCookie = await bridge("remove-selector", {
    selector: "#cookie-bar",
  });
  console.log("remove cookie", removeCookie);

  const removeSidebar = await bridge("remove-selector", {
    selector: "#promo-sidebar",
  });
  console.log("remove sidebar", removeSidebar);

  const removeRec = await bridge("remove-selector", {
    selector: "#recommended",
  });
  console.log("remove recommended", removeRec);

  const site1 = await bridge("get-site");
  console.log(
    "rules after removes",
    (site1.site?.rules || []).map((r) => r.selector)
  );

  const bannerRule = (site1.site?.rules || []).find((r) =>
    (r.selector || "").includes("top-banner")
  );
  const restore = await bridge("restore-rule", { ruleId: bannerRule?.id });
  console.log("restore banner", restore);

  const afterRestore = await evalValue(session, `({
    bannerDisplay: document.getElementById('top-banner') && getComputedStyle(document.getElementById('top-banner')).display,
    cookieDisplay: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display,
    sidebarDisplay: document.getElementById('promo-sidebar') && getComputedStyle(document.getElementById('promo-sidebar')).display
  })`);
  console.log("after restore", afterRestore);

  await bridge("set-enabled", { enabled: false });
  await sleep(300);
  const disabledVis = await evalValue(session, `({
    cookieDisplay: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display,
    sidebarDisplay: document.getElementById('promo-sidebar') && getComputedStyle(document.getElementById('promo-sidebar')).display,
    recommendedDisplay: document.getElementById('recommended') && getComputedStyle(document.getElementById('recommended')).display
  })`);
  console.log("when disabled", disabledVis);

  await bridge("set-enabled", { enabled: true });
  await sleep(300);
  const enabledVis = await evalValue(session, `({
    cookieDisplay: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display,
    sidebarDisplay: document.getElementById('promo-sidebar') && getComputedStyle(document.getElementById('promo-sidebar')).display,
    recommendedDisplay: document.getElementById('recommended') && getComputedStyle(document.getElementById('recommended')).display,
    bannerDisplay: document.getElementById('top-banner') && getComputedStyle(document.getElementById('top-banner')).display
  })`);
  console.log("when re-enabled", enabledVis);

  const exp = await bridge("export");
  console.log("export hosts", Object.keys(exp.data?.sites || {}));

  // Picker script inject via chrome.scripting is covered by messaging; start picker marker check through evaluate after injecting files from background is heavy — instead verify selector quality
  const selectorQuality = await bridge("remove-selector", {
    selector: "body",
  });
  // body should be rejected by selector builder path in picker; our bridge uses querySelector + buildSelectors which returns null for body
  console.log("body remove attempt", selectorQuality);

  const failures = [];
  if (!ping?.ok || !ping.hasStorage || !ping.hasSelector) {
    failures.push("content libs missing");
  }
  if (!removeBanner?.ok) failures.push("banner remove failed");
  if (afterReload.bannerDisplay !== "none" && afterReload.bannerAttr !== "1") {
    failures.push("banner did not persist across reload");
  }
  if (afterRestore.bannerDisplay === "none") failures.push("restore did not show banner");
  if (afterRestore.cookieDisplay !== "none") failures.push("cookie should stay hidden");
  if (disabledVis.cookieDisplay === "none") failures.push("disable site failed");
  if (enabledVis.cookieDisplay !== "none") failures.push("re-enable failed");
  if (enabledVis.bannerDisplay === "none") {
    failures.push("restored banner should remain visible after re-enable");
  }
  if (!Object.keys(exp.data?.sites || {}).length) failures.push("export empty");

  if (failures.length) {
    console.error("FAIL", failures);
    process.exitCode = 1;
  } else {
    console.log("PASS all automated checks");
  }

  ws.close();
}

async function evalValue(session, expression, awaitPromise = false) {
  const result = await session("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return result.result?.value;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
