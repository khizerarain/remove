(async function () {
  const usageLabel = document.getElementById("usageLabel");
  const usageBar = document.getElementById("usageBar");
  const exportBtn = document.getElementById("exportBtn");
  const importFile = document.getElementById("importFile");
  const mergeImport = document.getElementById("mergeImport");
  const status = document.getElementById("status");
  const siteList = document.getElementById("siteList");
  const siteCount = document.getElementById("siteCount");
  const empty = document.getElementById("empty");

  function setStatus(text, isError = false) {
    status.textContent = text;
    status.classList.toggle("error", isError);
  }

  async function refreshUsage() {
    const usage = await RemoveStorage.getSyncUsage();
    usageLabel.textContent = `${usage.bytesInUse} / ${usage.quota} bytes (${usage.percent}%)`;
    usageBar.style.width = `${Math.min(100, usage.percent)}%`;
  }

  async function refreshSites() {
    const sites = await RemoveStorage.getAllSites();
    const hosts = Object.keys(sites).sort();
    siteCount.textContent = String(hosts.length);
    siteList.innerHTML = "";
    empty.classList.toggle("hidden", hosts.length > 0);

    for (const host of hosts) {
      const site = sites[host];
      const el = document.createElement("div");
      el.className = "site";
      const ruleCount = (site.rules || []).length;
      el.innerHTML = `
        <div class="site-top">
          <div>
            <div class="site-host"></div>
            <div class="site-meta"></div>
          </div>
          <div class="site-actions">
            <button type="button" class="toggle"></button>
            <button type="button" class="clear">Clear</button>
          </div>
        </div>
        <ul class="site-rules"></ul>
      `;
      el.querySelector(".site-host").textContent = host;
      el.querySelector(".site-meta").textContent = `${ruleCount} rule${
        ruleCount === 1 ? "" : "s"
      } · ${site.enabled !== false ? "enabled" : "disabled"}`;
      const toggleBtn = el.querySelector(".toggle");
      toggleBtn.textContent = site.enabled !== false ? "Disable" : "Enable";
      const ul = el.querySelector(".site-rules");
      for (const rule of site.rules || []) {
        const li = document.createElement("li");
        li.textContent = rule.label || rule.selector;
        ul.appendChild(li);
      }
      toggleBtn.addEventListener("click", async () => {
        await RemoveStorage.setSiteEnabled(host, !(site.enabled !== false));
        await refresh();
      });
      el.querySelector(".clear").addEventListener("click", async () => {
        if (!confirm(`Clear all Remove rules for ${host}?`)) return;
        await RemoveStorage.clearSite(host);
        await refresh();
      });
      siteList.appendChild(el);
    }
  }

  async function refresh() {
    await Promise.all([refreshUsage(), refreshSites()]);
  }

  exportBtn.addEventListener("click", async () => {
    const data = await RemoveStorage.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `remove-rules-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus("Exported rules JSON.");
  });

  importFile.addEventListener("change", async () => {
    const file = importFile.files?.[0];
    importFile.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      await RemoveStorage.importAll(payload, { merge: mergeImport.checked });
      setStatus(`Imported rules (${mergeImport.checked ? "merged" : "replaced"}).`);
      await refresh();
    } catch (err) {
      setStatus(String(err.message || err), true);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") refresh();
  });

  await refresh();
})();
