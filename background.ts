const OPEN_STANDALONE_STORAGE_KEY = "openStandaloneByDefault";

async function shouldOpenStandalone(): Promise<boolean> {
  const result = await chrome.storage.local.get(OPEN_STANDALONE_STORAGE_KEY);
  return Boolean(result[OPEN_STANDALONE_STORAGE_KEY]);
}

async function syncActionPopup(): Promise<void> {
  const openStandalone = await shouldOpenStandalone();
  await chrome.action.setPopup({ popup: openStandalone ? "" : "popup.html" });
}

chrome.runtime.onInstalled.addListener(() => {
  void syncActionPopup();
});

chrome.runtime.onStartup.addListener(() => {
  void syncActionPopup();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[OPEN_STANDALONE_STORAGE_KEY]) {
    void syncActionPopup();
  }
});

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?standalone=1") });
});

export {};
