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

const { targetId } = await send("Target.createTarget", {
  url: "http://127.0.0.1:8765/demo.html",
});
const { sessionId } = await send("Target.attachToTarget", {
  targetId,
  flatten: true,
});
await send("Page.bringToFront", {}, sessionId);
await new Promise((r) => setTimeout(r, 800));
const state = await send(
  "Runtime.evaluate",
  {
    expression: `({
      cookie: document.getElementById('cookie-bar') && getComputedStyle(document.getElementById('cookie-bar')).display,
      banner: document.getElementById('top-banner') && getComputedStyle(document.getElementById('top-banner')).display,
      recommended: document.getElementById('recommended') && getComputedStyle(document.getElementById('recommended')).display,
      sidebar: document.getElementById('promo-sidebar') && getComputedStyle(document.getElementById('promo-sidebar')).display
    })`,
    returnByValue: true,
  },
  sessionId
);
console.log("demo state", state.result.value);

const pop = await send("Target.createTarget", {
  url: "chrome-extension://homkeodpgdmnlpfncfifaddllibjkhni/popup/popup.html",
});
const popS = (
  await send("Target.attachToTarget", { targetId: pop.targetId, flatten: true })
).sessionId;
await new Promise((r) => setTimeout(r, 700));
const popCheck = await send(
  "Runtime.evaluate",
  {
    expression: `({
      title: document.title,
      pick: !!document.getElementById('pickBtn'),
      list: !!document.getElementById('ruleList'),
      options: !!document.getElementById('optionsLink')
    })`,
    returnByValue: true,
  },
  popS
);
console.log("popup", popCheck.result.value);
ws.close();
