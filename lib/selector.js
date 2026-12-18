/**
 * Build stable CSS selectors for removed elements.
 * Prefers id → unique classes → attribute hints → structural path.
 */
(function (global) {
  const SKIP_CLASSES = new Set([
    "active",
    "open",
    "show",
    "hidden",
    "visible",
    "selected",
    "focus",
    "focused",
    "hover",
    "disabled",
    "checked",
    "expanded",
    "collapsed",
  ]);

  function cssEscape(value) {
    if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(value);
    return String(value).replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
  }

  function isUnique(selector, root = document) {
    try {
      return root.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }

  function stableClasses(el) {
    if (!el.classList || !el.classList.length) return [];
    return [...el.classList].filter((c) => {
      if (!c || c.length > 48) return false;
      if (SKIP_CLASSES.has(c.toLowerCase())) return false;
      if (/^(is|has|js)-/i.test(c) && /-(active|open|show|hide|hover|focus)/i.test(c))
        return false;
      if (/^[a-f0-9]{6,}$/i.test(c)) return false; // hashed / css-modules noise
      if (/^\d/.test(c)) return false;
      return true;
    });
  }

  function idSelector(el) {
    if (!el.id) return null;
    const id = el.id.trim();
    if (!id || id.length > 80) return null;
    if (/^(ember\d|react-|vue-|ng-|mui-)/i.test(id)) return null;
    if (/[:\s.]/.test(id) && !CSS?.escape) return null;
    if (/\d{4,}/.test(id) && /^(react|ember|jss)/i.test(id)) return null;
    const sel = `#${cssEscape(id)}`;
    return isUnique(sel) ? sel : null;
  }

  function classSelector(el) {
    const classes = stableClasses(el);
    if (!classes.length) return null;
    const tag = el.tagName.toLowerCase();

    // Try single strongest class first, then combinations
    for (let n = 1; n <= Math.min(classes.length, 3); n++) {
      const combo = classes.slice(0, n).map((c) => `.${cssEscape(c)}`).join("");
      const withTag = `${tag}${combo}`;
      if (isUnique(withTag)) return withTag;
      if (isUnique(combo)) return combo;
    }
    return null;
  }

  function attrSelector(el) {
    const attrs = ["aria-label", "role", "name", "data-testid", "data-test", "title"];
    const tag = el.tagName.toLowerCase();
    for (const name of attrs) {
      const val = el.getAttribute?.(name);
      if (!val || val.length > 60) continue;
      const sel = `${tag}[${name}="${cssEscape(val)}"]`;
      if (isUnique(sel)) return sel;
    }
    return null;
  }

  function nthPath(el) {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node.id) {
        const idSel = `#${cssEscape(node.id)}`;
        if (isUnique(idSel)) {
          parts.unshift(idSel);
          break;
        }
      }
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const siblings = [...parent.children].filter((c) => c.tagName === node.tagName);
      if (siblings.length === 1) {
        parts.unshift(tag);
      } else {
        const index = siblings.indexOf(node) + 1;
        parts.unshift(`${tag}:nth-of-type(${index})`);
      }
      node = parent;
      if (parts.length > 12) break;
    }
    return parts.join(" > ");
  }

  function labelFor(el) {
    const tag = el.tagName.toLowerCase();
    const text = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ");
    const short = text.slice(0, 40);
    const id = el.id ? `#${el.id}` : "";
    const cls = stableClasses(el)[0] ? `.${stableClasses(el)[0]}` : "";
    if (short) return `${tag}${id || cls} — “${short}${text.length > 40 ? "…" : ""}”`;
    return `${tag}${id || cls || ""}`.trim() || tag;
  }

  function ancestorId(el) {
    let node = el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const id = node.id && node.id.trim();
      if (id && id.length <= 80 && !/^\d/.test(id)) {
        const sel = `#${cssEscape(id)}`;
        if (isUnique(sel)) return sel;
      }
      node = node.parentElement;
    }
    return null;
  }

  function buildSelectors(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el === document.documentElement || el === document.body) return null;

    let primary =
      idSelector(el) || classSelector(el) || attrSelector(el) || nthPath(el);
    if (!primary) return null;

    // A class that is unique right now can show up again after a feed
    // rerenders. Tie it to the nearest id when that still points at this node.
    const scope = ancestorId(el);
    if (scope && !primary.startsWith("#") && !primary.includes(scope)) {
      const scoped = `${scope} ${primary}`;
      if (isUnique(scoped)) primary = scoped;
      else primary = nthPath(el) || primary;
    }

    const fallbacks = [];
    const path = nthPath(el);
    if (path && path !== primary) fallbacks.push(path);

    const cls = classSelector(el);
    if (cls && cls !== primary && !fallbacks.includes(cls)) fallbacks.push(cls);

    return {
      selector: primary,
      fallbacks: fallbacks.slice(0, 2),
      label: labelFor(el),
    };
  }

  function queryWithFallbacks(rule, root = document) {
    const candidates = [rule.selector, ...(rule.fallbacks || [])].filter(Boolean);
    for (const sel of candidates) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch {
        /* invalid selector */
      }
    }
    return null;
  }

  global.RemoveSelector = {
    buildSelectors,
    queryWithFallbacks,
    labelFor,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
