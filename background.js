// Background Service Worker: coordinates messages between nested iframes, top frame, and popup.

const CONTENT_SCRIPT_FILES = [
  "shared/config.js",
  "content/adapters.js",
  "content/picker.js",
  "content/player-controller.js",
  "content/widget.js",
  "content/main.js"
];

function isInjectableUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

async function injectIntoTab(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ["content/keepalive-main.js"],
    world: "MAIN"
  });
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: CONTENT_SCRIPT_FILES,
    world: "ISOLATED"
  });
}

function sendTabMessage(tabId, payload, options) {
  return new Promise((resolve) => {
    const cb = (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve({ ok: true, data: resp });
      }
    };
    if (options) {
      chrome.tabs.sendMessage(tabId, payload, options, cb);
    } else {
      chrome.tabs.sendMessage(tabId, payload, cb);
    }
  });
}

const resumeTimers = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  const tabId = message.tabId || sender?.tab?.id;

  // Unthrottled 3-second resume timer for background tabs (immune to Chrome's 60s background timer throttling)
  if (message.type === "SCHEDULE_RESUME" && tabId) {
    const frameId = sender?.frameId;
    const key = `${tabId}:${frameId ?? "all"}`;
    const delayMs = Math.max(500, Number(message.delayMs) || 3000);
    if (resumeTimers.has(key)) {
      clearTimeout(resumeTimers.get(key));
    }
    const timer = setTimeout(() => {
      resumeTimers.delete(key);
      const opts = typeof frameId === "number" && frameId >= 0 ? { frameId } : undefined;
      sendTabMessage(
        tabId,
        { type: "VIDEO_COMMAND", command: { action: "FORCE_PLAY" } },
        opts
      );
    }, delayMs);
    resumeTimers.set(key, timer);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "CANCEL_RESUME" && tabId) {
    const frameId = sender?.frameId;
    const key = `${tabId}:${frameId ?? "all"}`;
    if (resumeTimers.has(key)) {
      clearTimeout(resumeTimers.get(key));
      resumeTimers.delete(key);
    }
    sendResponse({ ok: true });
    return false;
  }

  // Forward iframe video events/status to the top frame (frameId: 0) of the same tab
  if (message.type === "FRAME_TO_TOP" && tabId) {
    sendTabMessage(
      tabId,
      {
        ...message.payload,
        fromFrameId: sender?.frameId ?? -1
      },
      { frameId: 0 }
    ).then(sendResponse);
    return true;
  }

  // Broadcast control commands from top frame or popup to ALL frames in the tab
  if (message.type === "BROADCAST_TO_TAB" && tabId) {
    sendTabMessage(tabId, message.payload).then(sendResponse);
    return true;
  }

  // Query active tab status from popup; auto-inject content scripts if the tab was opened before extension install/reload
  if (message.type === "GET_TAB_STATUS" && tabId) {
    (async () => {
      let result = await sendTabMessage(tabId, { type: "QUERY_STATUS" }, { frameId: 0 });
      if (!result.ok) {
        try {
          const tab = await chrome.tabs.get(tabId);
          if (isInjectableUrl(tab?.url)) {
            await injectIntoTab(tabId);
            await new Promise((r) => setTimeout(r, 250));
            result = await sendTabMessage(tabId, { type: "QUERY_STATUS" }, { frameId: 0 });
          }
        } catch (err) {
          result = { ok: false, error: String(err?.message || err) };
        }
      }
      sendResponse(result);
    })();
    return true;
  }

  return false;
});
