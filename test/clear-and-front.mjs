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
const session = (m, p = {}) => send(m, p, sessionId);
await session("Page.enable");
await session("Runtime.enable");
await new Promise((r) => setTimeout(r, 1200));

await session("Runtime.evaluate", {
  awaitPromise: true,
  expression: `
    (async () => {
      function ask(type, extra = {}) {
        const requestId = 'x_' + Math.random().toString(36).slice(2);
        return new Promise((resolve) => {
          function onMsg(e) {
            if (e.data?.source === 'remove-extension' && e.data.requestId === requestId) {
              window.removeEventListener('message', onMsg);
              resolve(e.data);
            }
          }
          window.addEventListener('message', onMsg);
          window.postMessage({ source: 'remove-test', requestId, type, ...extra }, '*');
          setTimeout(() => resolve({ ok: false }), 3000);
        });
      }
      const site = await ask('get-site');
      for (const rule of site.site?.rules || []) {
        await ask('restore-rule', { ruleId: rule.id });
      }
      await ask('set-enabled', { enabled: true });
      return (site.site?.rules || []).length;
    })()
  `,
});

await session("Page.reload", { ignoreCache: true });
await new Promise((r) => setTimeout(r, 1000));
await session("Page.bringToFront");
console.log("ready for visual picker");
ws.close();
