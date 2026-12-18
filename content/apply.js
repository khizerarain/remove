/**
 * Applies saved Remove rules on every page load / DOM change.
 */
(function () {
  const ATTR = "data-remove-hidden";
  const RULE_ATTR = "data-remove-rule";
  let observer = null;
  let applyTimer = null;
  let hostname = location.hostname;

  function hideElement(el, ruleId) {
    if (!el || el.nodeType !== 1) return;
    el.setAttribute(ATTR, "1");
    if (ruleId) el.setAttribute(RULE_ATTR, ruleId);
  }

  function showElement(el) {
    if (!el || el.nodeType !== 1) return;
    el.removeAttribute(ATTR);
    el.removeAttribute(RULE_ATTR);
  }

  function showByRuleId(ruleId) {
    document.querySelectorAll(`[${RULE_ATTR}="${CSS.escape(ruleId)}"]`).forEach(showElement);
  }

  async function applyRules() {
    if (!hostname || !globalThis.RemoveStorage || !globalThis.RemoveSelector) return;

    const site = await RemoveStorage.getSite(hostname);
    if (!site.enabled) {
      document.querySelectorAll(`[${ATTR}="1"]`).forEach(showElement);
      return;
    }

    const activeIds = new Set((site.rules || []).map((r) => r.id));

    // Restore elements whose rules were deleted
    document.querySelectorAll(`[${ATTR}="1"][${RULE_ATTR}]`).forEach((el) => {
      const id = el.getAttribute(RULE_ATTR);
      if (!activeIds.has(id)) showElement(el);
    });

    for (const rule of site.rules || []) {
      const el = RemoveSelector.queryWithFallbacks(rule);
      if (el) hideElement(el, rule.id);
    }
  }

  function scheduleApply() {
    if (applyTimer) clearTimeout(applyTimer);
    applyTimer = setTimeout(() => {
      applyTimer = null;
      applyRules();
    }, 50);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList" && m.addedNodes.length) {
          scheduleApply();
          return;
        }
      }
    });
    const root = document.documentElement || document.body;
    if (root) {
      observer.observe(root, { childList: true, subtree: true });
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    const prefix = (globalThis.RemoveStorage && RemoveStorage.PREFIX) || "site::";
    const touched = Object.keys(changes).some(
      (k) => k === `${prefix}${hostname}` || k.startsWith(prefix)
    );
    if (touched) scheduleApply();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "REMOVE_APPLY") {
      applyRules().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg?.type === "REMOVE_RESTORE") {
      showByRuleId(msg.ruleId);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === "REMOVE_GET_HOSTNAME") {
      sendResponse({ hostname });
      return false;
    }
  });

  function boot() {
    hostname = location.hostname;
    applyRules();
    startObserver();
  }

  // Localhost-only bridge so automated tests can drive the isolated world.
  if (
    location.hostname === "127.0.0.1" ||
    location.hostname === "localhost"
  ) {
    window.addEventListener("message", async (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== "remove-test") return;
      const respond = (payload) =>
        window.postMessage(
          { source: "remove-extension", requestId: data.requestId, ...payload },
          "*"
        );
      try {
        if (data.type === "ping") {
          respond({
            ok: true,
            hasStorage: !!globalThis.RemoveStorage,
            hasSelector: !!globalThis.RemoveSelector,
          });
          return;
        }
        if (data.type === "remove-selector") {
          const el = document.querySelector(data.selector);
          if (!el) {
            respond({ ok: false, reason: "not found" });
            return;
          }
          const built = RemoveSelector.buildSelectors(el);
          if (!built) {
            respond({ ok: false, reason: "unsupported element" });
            return;
          }
          const rule = {
            id: RemoveStorage.makeRuleId(),
            selector: built.selector,
            fallbacks: built.fallbacks,
            label: built.label,
            createdAt: Date.now(),
          };
          hideElement(el, rule.id);
          await RemoveStorage.addRule(hostname, rule);
          respond({ ok: true, rule });
          return;
        }
        if (data.type === "get-site") {
          respond({ ok: true, site: await RemoveStorage.getSite(hostname) });
          return;
        }
        if (data.type === "restore-rule") {
          await RemoveStorage.removeRule(hostname, data.ruleId);
          showByRuleId(data.ruleId);
          respond({ ok: true });
          return;
        }
        if (data.type === "set-enabled") {
          await RemoveStorage.setSiteEnabled(hostname, !!data.enabled);
          await applyRules();
          respond({ ok: true });
          return;
        }
        if (data.type === "export") {
          respond({ ok: true, data: await RemoveStorage.exportAll() });
          return;
        }
        if (data.type === "apply") {
          await applyRules();
          respond({ ok: true });
          return;
        }
        respond({ ok: false, reason: "unknown type" });
      } catch (err) {
        respond({ ok: false, reason: String(err) });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  // Early apply as soon as possible for sticky banners
  applyRules();
})();

