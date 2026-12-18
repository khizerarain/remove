/**
 * Shared storage helpers for Remove.
 * Each hostname is its own chrome.storage.sync key (site::hostname)
 * so we stay under the 8KB-per-item sync quota.
 *
 * Value shape:
 * { enabled: true, rules: [{ id, selector, fallbacks, label, createdAt }] }
 */
(function (global) {
  const PREFIX = "site::";

  function keyFor(hostname) {
    return `${PREFIX}${hostname}`;
  }

  function hostnameFromKey(key) {
    if (!key || !key.startsWith(PREFIX)) return null;
    return key.slice(PREFIX.length);
  }

  function hostnameFromUrl(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return null;
    }
  }

  async function getAllSites() {
    const all = await chrome.storage.sync.get(null);
    const sites = {};
    for (const [key, value] of Object.entries(all || {})) {
      const host = hostnameFromKey(key);
      if (host && value && typeof value === "object") {
        sites[host] = {
          enabled: value.enabled !== false,
          rules: Array.isArray(value.rules) ? value.rules : [],
        };
      }
    }
    return sites;
  }

  async function getSite(hostname) {
    const key = keyFor(hostname);
    const data = await chrome.storage.sync.get(key);
    return (
      data[key] || {
        enabled: true,
        rules: [],
      }
    );
  }

  async function saveSite(hostname, site) {
    const payload = {
      enabled: site.enabled !== false,
      rules: Array.isArray(site.rules) ? site.rules : [],
    };
    // Drop empty disabled-default sites to save quota
    if (
      payload.enabled &&
      (!payload.rules || payload.rules.length === 0)
    ) {
      await chrome.storage.sync.remove(keyFor(hostname));
      return;
    }
    await chrome.storage.sync.set({ [keyFor(hostname)]: payload });
  }

  async function addRule(hostname, rule) {
    const site = await getSite(hostname);
    site.rules = site.rules || [];
    site.rules.push(rule);
    await saveSite(hostname, site);
    return site;
  }

  async function removeRule(hostname, ruleId) {
    const site = await getSite(hostname);
    site.rules = (site.rules || []).filter((r) => r.id !== ruleId);
    await saveSite(hostname, site);
    return site;
  }

  async function updateRule(hostname, ruleId, patch) {
    const site = await getSite(hostname);
    site.rules = (site.rules || []).map((r) =>
      r.id === ruleId ? { ...r, ...patch } : r
    );
    await saveSite(hostname, site);
    return site;
  }

  async function setSiteEnabled(hostname, enabled) {
    const site = await getSite(hostname);
    site.enabled = enabled;
    await saveSite(hostname, site);
    return site;
  }

  async function clearSite(hostname) {
    await chrome.storage.sync.remove(keyFor(hostname));
  }

  async function exportAll() {
    const sites = await getAllSites();
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      sites,
    };
  }

  async function importAll(payload, { merge = true } = {}) {
    if (!payload || typeof payload !== "object" || !payload.sites) {
      throw new Error("Invalid Remove export file");
    }
    if (!merge) {
      const existing = await getAllSites();
      const keys = Object.keys(existing).map(keyFor);
      if (keys.length) await chrome.storage.sync.remove(keys);
    }
    for (const [hostname, site] of Object.entries(payload.sites)) {
      if (!hostname || !site) continue;
      if (merge) {
        const current = await getSite(hostname);
        const seen = new Set((current.rules || []).map((r) => r.selector));
        const incoming = Array.isArray(site.rules) ? site.rules : [];
        const merged = [...(current.rules || [])];
        for (const rule of incoming) {
          if (!rule?.selector || seen.has(rule.selector)) continue;
          merged.push({
            id: rule.id || makeRuleId(),
            selector: rule.selector,
            fallbacks: rule.fallbacks || [],
            label: rule.label || rule.selector,
            createdAt: rule.createdAt || Date.now(),
          });
          seen.add(rule.selector);
        }
        await saveSite(hostname, {
          enabled: site.enabled !== false && current.enabled !== false,
          rules: merged,
        });
      } else {
        await saveSite(hostname, {
          enabled: site.enabled !== false,
          rules: Array.isArray(site.rules) ? site.rules : [],
        });
      }
    }
    return getAllSites();
  }

  async function getSyncUsage() {
    const bytesInUse = await chrome.storage.sync.getBytesInUse(null);
    const QUOTA = chrome.storage.sync.QUOTA_BYTES || 102400;
    return { bytesInUse, quota: QUOTA, percent: Math.round((bytesInUse / QUOTA) * 100) };
  }

  function makeRuleId() {
    return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  global.RemoveStorage = {
    PREFIX,
    hostnameFromUrl,
    hostnameFromKey,
    getAllSites,
    getSite,
    saveSite,
    addRule,
    removeRule,
    updateRule,
    setSiteEnabled,
    clearSite,
    exportAll,
    importAll,
    getSyncUsage,
    makeRuleId,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
