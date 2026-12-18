/**
 * Element picker — injected on demand when the user starts picking.
 */
(function () {
  if (window.__REMOVE_PICKER__) return;
  window.__REMOVE_PICKER__ = true;

  const HIGHLIGHT_ID = "__remove_highlight__";
  const BANNER_ID = "__remove_banner__";

  let active = false;
  let lastTarget = null;
  let repickRuleId = null;

  function ensureHighlight() {
    let box = document.getElementById(HIGHLIGHT_ID);
    if (box) return box;
    box = document.createElement("div");
    box.id = HIGHLIGHT_ID;
    Object.assign(box.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: "2147483646",
      border: "2px solid #dc2626",
      background: "rgba(220, 38, 38, 0.12)",
      borderRadius: "4px",
      boxSizing: "border-box",
      display: "none",
      transition:
        "top 40ms linear, left 40ms linear, width 40ms linear, height 40ms linear",
    });
    (document.documentElement || document.body).appendChild(box);
    return box;
  }

  function ensureBanner() {
    let banner = document.getElementById(BANNER_ID);
    if (banner) return banner;
    banner = document.createElement("div");
    banner.id = BANNER_ID;
    banner.textContent = "Remove — click an element to delete it · Esc to cancel";
    Object.assign(banner.style, {
      position: "fixed",
      top: "12px",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: "2147483647",
      background: "#111827",
      color: "#f9fafb",
      font: "600 13px/1.4 system-ui, sans-serif",
      padding: "10px 16px",
      borderRadius: "999px",
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
      pointerEvents: "none",
      display: "none",
      letterSpacing: "0.01em",
    });
    (document.documentElement || document.body).appendChild(banner);
    return banner;
  }

  function moveHighlight(el) {
    const box = ensureHighlight();
    if (!el || el === document.documentElement || el === document.body) {
      box.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 && r.height < 2) {
      box.style.display = "none";
      return;
    }
    Object.assign(box.style, {
      display: "block",
      top: `${Math.max(0, r.top)}px`,
      left: `${Math.max(0, r.left)}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
  }

  function isUiChrome(el) {
    if (!el) return true;
    const id = el.id;
    if (id === HIGHLIGHT_ID || id === BANNER_ID) return true;
    return !!(el.closest && el.closest(`#${HIGHLIGHT_ID}, #${BANNER_ID}`));
  }

  function pickableTarget(raw) {
    let el = raw;
    if (!el || el.nodeType !== 1) return null;
    if (isUiChrome(el)) return null;
    while (el && el !== document.body) {
      if (isUiChrome(el)) return null;
      const tag = el.tagName;
      if (
        tag === "HTML" ||
        tag === "BODY" ||
        tag === "SCRIPT" ||
        tag === "STYLE" ||
        tag === "LINK" ||
        tag === "META"
      ) {
        return null;
      }
      return el;
    }
    return null;
  }

  function onMove(e) {
    if (!active) return;
    const target = pickableTarget(e.target);
    lastTarget = target;
    moveHighlight(target);
  }

  function onScroll() {
    if (!active || !lastTarget) return;
    moveHighlight(lastTarget);
  }

  function flashBanner(text, revert = true) {
    const banner = ensureBanner();
    banner.textContent = text;
    banner.style.display = "block";
    if (!revert) return;
    setTimeout(() => {
      if (!active) {
        banner.style.display = "none";
        return;
      }
      banner.textContent = "Remove — click an element to delete it · Esc to cancel";
    }, 1400);
  }

  async function commitRemove(el) {
    if (!el || !globalThis.RemoveSelector || !globalThis.RemoveStorage) return;

    const built = RemoveSelector.buildSelectors(el);
    if (!built) {
      flashBanner("Can't remove that element — try a different one");
      return;
    }

    const replaceId = repickRuleId;
    repickRuleId = null;

    if (replaceId) {
      document
        .querySelectorAll(`[data-remove-rule="${CSS.escape(replaceId)}"]`)
        .forEach((node) => {
          node.removeAttribute("data-remove-hidden");
          node.removeAttribute("data-remove-rule");
        });
    }

    const rule = {
      id: RemoveStorage.makeRuleId(),
      selector: built.selector,
      fallbacks: built.fallbacks,
      label: built.label,
      createdAt: Date.now(),
    };

    el.setAttribute("data-remove-hidden", "1");
    el.setAttribute("data-remove-rule", rule.id);

    const saved = await chrome.runtime.sendMessage({
      type: "REMOVE_ADD_RULE",
      hostname: location.hostname,
      replaceId,
      rule,
    });
    if (!saved?.ok) {
      if (replaceId) await RemoveStorage.removeRule(location.hostname, replaceId);
      await RemoveStorage.addRule(location.hostname, rule);
    }
    flashBanner(replaceId ? "Re-picked — rule updated" : "Removed — saved for this site");
  }

  function onClick(e) {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = pickableTarget(e.target) || lastTarget;
    if (!target) return;

    stopPicker();
    commitRemove(target);
  }

  function onKey(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      repickRuleId = null;
      stopPicker();
      flashBanner("Cancelled", false);
      setTimeout(() => {
        const banner = document.getElementById(BANNER_ID);
        if (banner) banner.style.display = "none";
      }, 800);
    }
  }

  function startPicker(options = {}) {
    if (options.ruleId) repickRuleId = options.ruleId;
    if (active) return;
    active = true;
    ensureHighlight();
    const banner = ensureBanner();
    banner.textContent = repickRuleId
      ? "Re-pick — click the element that should stay gone · Esc to cancel"
      : "Remove — click an element to delete it · Esc to cancel";
    banner.style.display = "block";
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("auxclick", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    document.documentElement.style.cursor = "crosshair";
  }

  function stopPicker() {
    if (!active) return;
    active = false;
    window.removeEventListener("mousemove", onMove, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("auxclick", onClick, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("scroll", onScroll, true);
    document.documentElement.style.cursor = "";
    const box = document.getElementById(HIGHLIGHT_ID);
    if (box) box.style.display = "none";
    const banner = document.getElementById(BANNER_ID);
    if (banner) banner.style.display = "none";
    lastTarget = null;
  }

  function togglePicker() {
    if (active) {
      repickRuleId = null;
      stopPicker();
      return false;
    }
    startPicker();
    return true;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "REMOVE_START_PICKER") {
      startPicker();
      sendResponse({ ok: true, active: true });
      return false;
    }
    if (msg?.type === "REMOVE_STOP_PICKER") {
      repickRuleId = null;
      stopPicker();
      sendResponse({ ok: true, active: false });
      return false;
    }
    if (msg?.type === "REMOVE_TOGGLE_PICKER") {
      const now = togglePicker();
      sendResponse({ ok: true, active: now });
      return false;
    }
    if (msg?.type === "REMOVE_REPICK") {
      startPicker({ ruleId: msg.ruleId });
      sendResponse({ ok: true });
      return false;
    }
  });

  // Public hooks for reinjection / debugging
  window.__REMOVE_PICKER_API__ = { start: startPicker, stop: stopPicker, toggle: togglePicker };
})();
