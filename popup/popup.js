(async function () {
  const hostnameEl = document.getElementById("hostname");
  const siteEnabledEl = document.getElementById("siteEnabled");
  const pickBtn = document.getElementById("pickBtn");
  const refreshBtn = document.getElementById("refreshBtn");
  const ruleList = document.getElementById("ruleList");
  const emptyEl = document.getElementById("empty");
  const countEl = document.getElementById("count");

  let tab = null;
  let hostname = null;

  function isInjectable(url) {
    return !!url && (/^https?:/i.test(url) || /^file:/i.test(url));
  }

  async function getTab() {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    return t;
  }

  function renderUnsupported(message) {
    document.body.innerHTML = `<div class="unsupported">${message}</div>`;
  }

  function renderRules(site) {
    const rules = site?.rules || [];
    countEl.textContent = String(rules.length);
    ruleList.innerHTML = "";
    emptyEl.classList.toggle("hidden", rules.length > 0);

    for (const rule of rules.slice().reverse()) {
      const li = document.createElement("li");
      li.className = "rule";
      li.innerHTML = `
        <div>
          <p class="rule-label"></p>
          <p class="rule-sel"></p>
        </div>
        <div class="rule-actions">
          <button type="button" class="restore">Restore</button>
          <button type="button" class="repick">Re-pick</button>
        </div>
      `;
      li.querySelector(".rule-label").textContent = rule.label || rule.selector;
      li.querySelector(".rule-sel").textContent = rule.selector;

      li.querySelector(".restore").addEventListener("click", async () => {
        await RemoveStorage.removeRule(hostname, rule.id);
        try {
          await chrome.tabs.sendMessage(tab.id, {
            type: "REMOVE_RESTORE",
            ruleId: rule.id,
          });
          await chrome.tabs.sendMessage(tab.id, { type: "REMOVE_APPLY" });
        } catch {
          /* page may not have content script yet */
        }
        await load();
      });

      li.querySelector(".repick").addEventListener("click", async () => {
        await startPicker(rule.id);
        window.close();
      });

      ruleList.appendChild(li);
    }
  }

  async function ensureScripts() {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["lib/selector.js", "lib/storage.js", "content/picker.js"],
    });
  }

  async function startPicker(repickRuleId) {
    await ensureScripts();
    if (repickRuleId) {
      await chrome.tabs.sendMessage(tab.id, {
        type: "REMOVE_REPICK",
        ruleId: repickRuleId,
      });
    } else {
      await chrome.tabs.sendMessage(tab.id, { type: "REMOVE_START_PICKER" });
    }
  }

  async function load() {
    const site = await RemoveStorage.getSite(hostname);
    siteEnabledEl.checked = site.enabled !== false;
    renderRules(site);
  }

  tab = await getTab();
  if (!tab?.id || !isInjectable(tab.url)) {
    renderUnsupported(
      "Open a normal web page (http/https) to use Remove. Chrome pages and the Web Store are blocked."
    );
    return;
  }

  hostname = RemoveStorage.hostnameFromUrl(tab.url) || "unknown";
  hostnameEl.textContent = hostname;
  hostnameEl.title = tab.url;

  siteEnabledEl.addEventListener("change", async () => {
    await RemoveStorage.setSiteEnabled(hostname, siteEnabledEl.checked);
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "REMOVE_APPLY" });
    } catch {
      /* ignore */
    }
  });

  pickBtn.addEventListener("click", async () => {
    pickBtn.disabled = true;
    try {
      await startPicker();
      window.close();
    } catch (err) {
      pickBtn.disabled = false;
      pickBtn.textContent = "Can't pick here";
      console.warn(err);
    }
  });

  refreshBtn.addEventListener("click", () => load());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    const key = `${RemoveStorage.PREFIX}${hostname}`;
    if (changes[key]) load();
  });

  await load();
})();
