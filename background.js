/**
 * Service worker — keyboard shortcut, picker injection, and rule saves.
 * Saves go through here so a click that also navigates still keeps the rule.
 */
importScripts("lib/storage.js");

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isInjectable(url) {
  if (!url) return false;
  return /^https?:/i.test(url) || /^file:/i.test(url);
}

async function ensurePicker(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["lib/selector.js", "lib/storage.js", "content/picker.js"],
  });
}

async function togglePickerOnActiveTab() {
  const tab = await getActiveTab();
  if (!tab?.id || !isInjectable(tab.url)) return;

  try {
    await ensurePicker(tab.id);
    await chrome.tabs.sendMessage(tab.id, { type: "REMOVE_TOGGLE_PICKER" });
  } catch (err) {
    console.warn("Remove: could not toggle picker", err);
  }
}

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-picker") {
    togglePickerOnActiveTab();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "REMOVE_ADD_RULE") {
    (async () => {
      const host = msg.hostname || (sender.tab?.url ? new URL(sender.tab.url).hostname : null);
      if (!host || !msg.rule?.selector) throw new Error("Missing rule");
      if (msg.replaceId) await RemoveStorage.removeRule(host, msg.replaceId);
      const site = await RemoveStorage.addRule(host, msg.rule);
      sendResponse({ ok: true, count: site.rules.length });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "REMOVE_ENSURE_PICKER") {
    (async () => {
      const tabId = msg.tabId || sender.tab?.id;
      if (!tabId) {
        const tab = await getActiveTab();
        if (!tab?.id) throw new Error("No active tab");
        await ensurePicker(tab.id);
        sendResponse({ ok: true, tabId: tab.id });
        return;
      }
      await ensurePicker(tabId);
      sendResponse({ ok: true, tabId });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
