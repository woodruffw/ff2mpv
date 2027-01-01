const contexts = ["link", "image", "video", "audio", "selection", "frame", "page"];
const PROFILES = "profiles";
const OPEN_VIDEO = "openVideo";
const PLAY_TAB = "playTab";
const POPUP = "popup/popup.html";
const TITLE = "Play in MPV";

function onError(error) {
  console.log(`${error}`);
}

function ff2mpv(url, tabId, options) {
  if (tabId != null && tabId !== chrome.tabs.TAB_ID_NONE) {
    chrome.scripting.executeScript({
      target: { tabId: tabId, allFrames: true },
      func: () => {
        document.querySelectorAll("video").forEach((video) => video.pause());
      },
    }).catch(onError); // Some pages don't allow scripts, e.g. the addon store
  }
  options = options ? options : [];
  chrome.runtime.sendNativeMessage("ff2mpv", { url, options }).catch(onError);
}

async function getProfiles() {
  try {
    return (await chrome.storage.sync.get(PROFILES))[PROFILES] || [];
  } catch (error) {
    console.debug("Unable to get profiles:", error);
    return [];
  }
}

async function getOptions(id) {
  try {
    const profiles = await getProfiles();
    const profile = profiles.find((pf) => pf.id === id);

    // If profile, remove empty lines
    return profile ? profile.content.filter((line) => !!line) : [];
  } catch (error) {
    console.debug("Unable to get options for profile:", id, error);
    return [];
  }
}

async function submenuClicked(info, tab) {
  if (info.parentMenuItemId === "ff2mpv" || info.menuItemId === "ff2mpv") {
    /* These should be mutually exclusive, but,
       if they aren't, this is a reasonable priority.
    */
    const url =
      info.linkUrl ||
      info.srcUrl ||
      info.selectionText ||
      info.frameUrl ||
      info.pageUrl;
    if (url) {
      const tabId = tab ? tab.id : null;
      const options = await getOptions(info.menuItemId);
      ff2mpv(url, tabId, options);
    }
  }
}

/**
 * Small wrapper to promisify chrome.contextMenus.create
 * to match other chrome APIs that are promise based.
 * @see https://developer.chrome.com/docs/extensions/reference/api/contextMenus#method-create
 * @param {chrome.contextMenus.CreateProperties} properties
 */
function createContextMenuPromise(properties) {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(properties, () => {
      if (chrome.runtime.lastError) {
        return reject(chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

async function changeToMultiEntries() {
  // Remove single entry
  await chrome.contextMenus.removeAll();

  // Add sub context menu
  await createContextMenuPromise({
    id: "ff2mpv",
    title: TITLE,
    contexts,
  });

  await createContextMenuPromise({
    parentId: "ff2mpv",
    id: "22941114-4db3-4296-8fc2-49f178843f52",
    title: TITLE,
    contexts,
  });
}

async function changeToSingleEntry() {
  // Remove sub context menu
  await chrome.contextMenus.removeAll();

  await createContextMenuPromise({
    id: "ff2mpv",
    title: TITLE,
    contexts,
  });
}

async function createContextMenusFromProfiles(profiles) {
  for (const profile of profiles) {
    await createContextMenuPromise({
      parentId: "ff2mpv",
      id: profile.id,
      title: profile.name,
      contexts,
    });
  }
}

async function rebuildContextMenus() {
  const profiles = await getProfiles();

  if (profiles.length === 0) {
    await changeToSingleEntry();
  } else {
    await changeToMultiEntries();
    await createContextMenusFromProfiles(profiles);
  }
}

// Rebuilds run one at a time, as overlapping ones would create duplicate IDs
let lastRebuild = Promise.resolve();

function refreshContextMenus() {
  lastRebuild = lastRebuild.then(rebuildContextMenus).catch(onError);
  return lastRebuild;
}

/**
 * With profiles, the toolbar icon opens a popup to choose one.
 * Without profiles there is nothing to choose, so the popup is unset
 * and clicking the icon fires chrome.action.onClicked instead.
 */
async function refreshPopup() {
  const profiles = await getProfiles();
  await chrome.action.setPopup({ popup: profiles.length === 0 ? "" : POPUP });
}

// The popup setting doesn't survive a browser restart. The onStartup listener
// makes sure that this script is run then, and so that the popup is set again.
refreshPopup().catch(onError);
chrome.runtime.onStartup.addListener(() => refreshPopup().catch(onError));

// Also fired when profiles are synced from another device or after a re-install
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes[PROFILES]) {
    refreshPopup().catch(onError);
    refreshContextMenus();
  }
});

// Only fired when there is no popup
chrome.action.onClicked.addListener((tab) => {
  ff2mpv(tab.url, tab.id);
});

// Messages sent with chrome.runtime.sendMessage (https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/sendMessage) from external applications will be handle here.
// ref: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/onMessageExternal
chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  if (!request) {
    console.warn("No request in external message");
    return;
  }

  const { type, url } = request;
  console.debug("Request from:", sender);

  switch (type) {
    case OPEN_VIDEO:
      ff2mpv(url);
      return sendResponse("ok");
    default:
      console.warn("No handler for external type:", type);
      return sendResponse("failure");
  }
});

chrome.runtime.onInstalled.addListener(refreshContextMenus);

chrome.contextMenus.onClicked.addListener(submenuClicked);

chrome.runtime.onMessage.addListener(async (request, _sender, sendResponse) => {
  if (!request) {
    console.warn("No request in message");
    return;
  }

  const { type, tab, profileId } = request;

  switch (type) {
    case PLAY_TAB:
      ff2mpv(tab.url, tab.id, await getOptions(profileId));
      return sendResponse("ok");
    default:
      console.warn("No handler for type:", type);
      return sendResponse("failure");
  }
});
