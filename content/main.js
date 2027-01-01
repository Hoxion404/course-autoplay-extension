// Entry coordinator running in every frame.
(() => {
  if (window.__courseAutoPlayMainInitialized) return;
  window.__courseAutoPlayMainInitialized = true;

  const isTopFrame = window === window.top;
  const Config = globalThis.CourseAutoPlayConfig;
  const Adapters = globalThis.CourseAutoPlayAdapters;
  const ControllerClass = globalThis.CourseAutoPlayController;
  const WidgetClass = globalThis.CourseAutoPlayWidget;
  const Picker = globalThis.CourseAutoPlayPicker;

  let rawSettings = Config.mergeSettings(null);
  let effectiveSettings = Config.getEffectiveSettings(rawSettings, location.hostname);
  let latestVideoStatus = { hasVideo: false };
  let widget = null;
  let nextTimer = null;
  const coursePage = location.hostname === "mooc2-ans.chaoxing.com" && location.pathname.includes("/mycourse/");
  let endHandled = false;
  let pendingClose = null;
  let closing = false;

  function closeCoursePlayer(reason) {
    if (pendingClose) return;
    const request = pendingClose = { attempts: 0 };
    const attempt = () => {
      if (request !== pendingClose) return;
      if (++request.attempts > 4) {
        pendingClose = null;
        widget?.showNotice("未确认播放器关闭，请检查扩展对 task.chaoxing.com 的访问权限", 60000);
        return;
      }
      chrome.runtime.sendMessage({type: "BROADCAST_TO_TAB", payload: {
        type: "COURSE_CLOSE", reason
      }}).catch(() => {});
      setTimeout(attempt, 1800);
    };
    attempt();
  }
  let chaoxingPollTimer = null;
  let lastModalCloseBroadcastAt = 0;
  let topLastProgressTime = -1;
  let topLastProgressAt = Date.now();
  let topLastResumeAt = 0;
  let topWatchdogTimer = null;

  function syncKeepaliveToMainWorld() {
    const active = Boolean(
      effectiveSettings.enabled &&
        effectiveSettings.siteEnabled &&
        effectiveSettings.preventPause
    );
    window.dispatchEvent(
      new CustomEvent("__COURSE_AUTOPLAY_KEEPALIVE__", {
        detail: { enabled: active }
      })
    );
  }

  function sendToTop(payload) {
    if (isTopFrame) {
      handleTopMessage(payload);
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: "FRAME_TO_TOP", payload });
    } catch (_) {}
  }

  function broadcastCommand(command) {
    // Handle locally in this frame
    controller.handleCommand(command);
    // Also broadcast to other frames in the same tab
    try {
      chrome.runtime.sendMessage({
        type: "BROADCAST_TO_TAB",
        payload: { type: "VIDEO_COMMAND", command }
      });
    } catch (_) {}
  }

  function ensureWidgetVisibility() {
    if (!isTopFrame || !WidgetClass) return;
    const adapter = Adapters.getAdapter(location.hostname);
    const shouldShow =
      effectiveSettings.showWidget &&
      (adapter.id !== "generic" || latestVideoStatus.hasVideo || Boolean(effectiveSettings.customNextSelector));

    if (shouldShow) {
      if (!widget) {
        widget = new WidgetClass({ onAction: handleWidgetAction });
      }
      widget.mount();
      widget.update({
        settings: effectiveSettings,
        adapterName: adapter.name,
        video: latestVideoStatus
      });
    } else if (widget) {
      widget.unmount();
    }
  }

  async function updateSettingsPatch(patch, { perSite = false } = {}) {
    const nextRaw = Config.mergeSettings(rawSettings);
    if (perSite) {
      const host = Config.getHostKey(location.hostname);
      nextRaw.siteConfigs[host] = {
        ...(nextRaw.siteConfigs[host] || {}),
        ...patch
      };
    } else {
      Object.assign(nextRaw, patch);
    }
    rawSettings = nextRaw;
    effectiveSettings = Config.getEffectiveSettings(rawSettings, location.hostname);
    await Config.saveSettings(rawSettings);
    syncKeepaliveToMainWorld();
    broadcastCommand({ action: "APPLY_SETTINGS" });
    ensureWidgetVisibility();
  }

  function triggerNextWithFeedback(reason = "manual") {
    if (!isTopFrame) return { ok: false, method: "not-top" };
    if (coursePage && latestVideoStatus.inIframe && (latestVideoStatus.atEnd || !effectiveSettings.customNextSelector)) {
      closeCoursePlayer(reason);
      return {ok:true, method:"course-modal"};
    }
    const result = Adapters.triggerNextEpisode(
      effectiveSettings.customNextSelector,
      location.hostname
    );
    if (result.ok) {
      if (widget) widget.showNotice("已触发下一集切换");
      return result;
    }

    // Fallback for multi-iframe course plans (e.g., Chaoxing task.chaoxing.com modal + task list)
    try {
      chrome.runtime.sendMessage({
        type: "BROADCAST_TO_TAB",
        payload: { type: "ADAPTER_NEXT_STEP", phase: "CLOSE_AND_NEXT", reason }
      });
      if (widget) {
        widget.showNotice("正在退出当前窗口并查找下一课...", 4000);
      }
      return { ok: true, method: "iframe-next-step" };
    } catch (_) {}

    if (widget) {
      widget.showNotice("未找到下一集按钮，可点击【点选下一集】手动指定", 5000);
    }
    return result;
  }

  function pollAndClickChaoxingTask({ currentTitle = "", reason = "ended" }) {
    clearInterval(chaoxingPollTimer);
    let attempts = 0;
    const maxAttempts = reason === "ended" ? 45 : 4;

    const runOnce = () => {
      attempts++;
      const res = Adapters.findAndClickNextChaoxingTask({ currentTitle, reason });
      if (res.status === "clicked") {
        clearInterval(chaoxingPollTimer);
        sendToTop({
          type: "NEXT_STEP_RESULT",
          ok: true,
          message: `已自动进入下一课：${res.title || ""}`
        });
        return;
      }
      if (res.status === "switched-tab" && attempts < maxAttempts) {
        // Keep polling after switching tab so its first uncompleted item gets clicked
        return;
      }
      if (res.status === "all-done") {
        clearInterval(chaoxingPollTimer);
        sendToTop({
          type: "NEXT_STEP_RESULT",
          ok: true,
          message: "当前分组任务点已全部完成"
        });
        return;
      }
      if (attempts >= maxAttempts) {
        clearInterval(chaoxingPollTimer);
        const msg =
          res.status === "locked"
            ? `下一课尚未解锁（需完成当前视频）：${res.title || ""}`
            : "暂未找到可进入的下一课";
        sendToTop({ type: "NEXT_STEP_RESULT", ok: false, message: msg });
      }
    };

    chaoxingPollTimer = setInterval(runOnce, 700);
    runOnce();
  }

  function scheduleNextEpisode() {
    if (!isTopFrame || !effectiveSettings.enabled || !effectiveSettings.siteEnabled || !effectiveSettings.autoNext) return;
    if (coursePage && endHandled) return;
    if (coursePage) endHandled = true;
    clearTimeout(nextTimer);
    const delaySec = Math.max(0, Number(effectiveSettings.nextDelaySec) || 2);
    if (widget) {
      widget.showNotice(`本节播放结束，${delaySec} 秒后自动下一集...`, delaySec * 1000 + 500);
    }
    nextTimer = setTimeout(() => {
      if (effectiveSettings.enabled && effectiveSettings.siteEnabled && effectiveSettings.autoNext) {
        triggerNextWithFeedback("ended");
      }
    }, delaySec * 1000);
  }

  function startNextButtonPicker() {
    if (!isTopFrame || !Picker) return;
    if (widget) widget.showNotice("请点击页面上的【下一集】按钮", 0);
    Picker.start(async (selector) => {
      if (selector) {
        await updateSettingsPatch({ nextSelector: selector }, { perSite: true });
        if (widget) widget.showNotice(`已记住下一集按钮：${selector}`, 4000);
      } else if (widget) {
        widget.showNotice("已取消点选", 2000);
      }
    });
  }

  async function handleWidgetAction(action) {
    if (action.type === "TOGGLE_PLAY") {
      broadcastCommand({ action: "TOGGLE_PLAY" });
    } else if (action.type === "TOGGLE_MUTE") {
      await updateSettingsPatch({ autoMute: action.value });
      broadcastCommand({ action: "SET_MUTE", value: action.value });
    } else if (action.type === "SET_SPEED") {
      await updateSettingsPatch({ playbackRate: action.value });
      broadcastCommand({ action: "SET_SPEED", value: action.value });
    } else if (action.type === "TOGGLE_SETTING") {
      await updateSettingsPatch({ [action.key]: !effectiveSettings[action.key] });
    } else if (action.type === "SET_COLLAPSED") {
      await updateSettingsPatch({ widgetCollapsed: action.value });
    } else if (action.type === "TRIGGER_NEXT") {
      triggerNextWithFeedback();
    } else if (action.type === "START_PICKER") {
      startNextButtonPicker();
    }
  }

  function handleTopMessage(message) {
    if (!isTopFrame || !message) return;
    if (message.type === "VIDEO_STATUS") {
      const prev = latestVideoStatus;
      latestVideoStatus = message.status;
      if (coursePage && latestVideoStatus.inIframe) {
        if (latestVideoStatus.atEnd) scheduleNextEpisode();
        else if (!latestVideoStatus.paused && latestVideoStatus.currentTime < latestVideoStatus.duration - 1 && !pendingClose && endHandled) {
          clearTimeout(nextTimer);
          endHandled = false;
        }
      }
      if (
        latestVideoStatus?.hasVideo &&
        !latestVideoStatus.paused &&
        !latestVideoStatus.ended &&
        latestVideoStatus.currentTime !== topLastProgressTime
      ) {
        topLastProgressTime = latestVideoStatus.currentTime;
        topLastProgressAt = Date.now();
      } else if (!prev?.hasVideo && latestVideoStatus?.hasVideo) {
        topLastProgressTime = latestVideoStatus.currentTime ?? -1;
        topLastProgressAt = Date.now();
      }
      ensureWidgetVisibility();
    } else if (message.type === "VIDEO_ENDED") {
      scheduleNextEpisode();
    } else if (message.type === "NEXT_STEP_RESULT") {
      if (widget && message.message) {
        widget.showNotice(message.message, 5000);
      }
    }
  }

  function startTopStallWatchdog() {
    if (!isTopFrame) return;
    clearInterval(topWatchdogTimer);
    topWatchdogTimer = setInterval(() => {
      if (
        !effectiveSettings.enabled ||
        !effectiveSettings.siteEnabled ||
        !effectiveSettings.autoResumeOnStall
      ) {
        return;
      }
      const v = latestVideoStatus;
      if (!v || !v.hasVideo || v.ended) return;
      if (v.duration > 5 && v.currentTime >= v.duration - 1) return;

      const now = Date.now();
      if ((v.paused || now - topLastProgressAt >= 3000) && now - topLastProgressAt >= 3000 && now - topLastResumeAt >= 3000) {
        topLastResumeAt = now;
        if (widget) {
          widget.showNotice("检测到超过3秒未播放，已自动续播", 3000);
        }
        broadcastCommand({ action: "FORCE_PLAY" });
      }
    }, 1000);
  }

  const controller = new ControllerClass({
    getSettings: () => effectiveSettings,
    onVideoStatus: (status) => {
      sendToTop({ type: "VIDEO_STATUS", status });
    },
    onVideoEnded: (info) => {
      sendToTop({ type: "VIDEO_ENDED", info });
    },
    onNotice: (message) => {
      sendToTop({ type: "NEXT_STEP_RESULT", ok: true, message });
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === "VIDEO_COMMAND") {
      controller.handleCommand(message.command);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "COURSE_CLOSE" && /(^|\.)chaoxing\.com$/.test(location.hostname)) {
      if (closing || !Adapters.studyCloseButton()) return false;
      closing = true;
      const result = Adapters.closeChaoxingTaskModal();
      setTimeout(() => {
        closing = false;
        if (!result.closed || Adapters.studyCloseButton()) return;
        sendToTop({type:"COURSE_CLOSED"});
        chrome.runtime.sendMessage({type:"BROADCAST_TO_TAB", payload:{
          type:"ADAPTER_NEXT_STEP", phase:"OPEN_NEXT_TASK",
          currentTitle:result.currentTitle, reason:message.reason
        }}).catch(() => {});
      }, 900);
      sendResponse({ok:true});
      return false;
    }
    if (message.type === "COURSE_CLOSED" && isTopFrame) {
      pendingClose = null;
      widget?.showNotice("播放器已关闭，正在等待下一课解锁", 10000);
      sendResponse({ok:true});
      return false;
    }
    if (message.type === "ADAPTER_NEXT_STEP") {
      if (message.phase === "CLOSE_AND_NEXT") {
        const closeRes = Adapters.closeChaoxingTaskModal();
        if (closeRes.closed) {
          // Wait briefly for modal close & backend task refresh, then ask task list frame to click next
          setTimeout(() => {
            Adapters.dismissChaoxingPopups();
            try {
              chrome.runtime.sendMessage({
                type: "BROADCAST_TO_TAB",
                payload: {
                  type: "ADAPTER_NEXT_STEP",
                  phase: "OPEN_NEXT_TASK",
                  currentTitle: closeRes.currentTitle,
                  reason: message.reason || "ended"
                }
              });
            } catch (_) {}
          }, 900);
        } else if (Adapters.hasChaoxingTaskList()) {
          // If user is directly on the task list (no modal open), wait briefly to make sure no parent modal just closed
          const startedAt = Date.now();
          setTimeout(() => {
            if (lastModalCloseBroadcastAt < startedAt && !document.querySelector(".maskDiv .iframeContent iframe")?.getBoundingClientRect().width) {
              pollAndClickChaoxingTask({ currentTitle: "", reason: message.reason || "manual" });
            }
          }, 1100);
        }
      } else if (message.phase === "OPEN_NEXT_TASK") {
        lastModalCloseBroadcastAt = Date.now();
        if (Adapters.hasChaoxingTaskList() || document.querySelector(".xtask_frame")) {
          pollAndClickChaoxingTask({
            currentTitle: message.currentTitle || "",
            reason: message.reason || "ended"
          });
        } else {
          Adapters.dismissChaoxingPopups();
        }
      }
      sendResponse({ ok: true });
      return false;
    }

    if (isTopFrame) {
      if (
        message.type === "VIDEO_STATUS" ||
        message.type === "VIDEO_ENDED" ||
        message.type === "NEXT_STEP_RESULT"
      ) {
        handleTopMessage(message);
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === "QUERY_STATUS") {
        const adapter = Adapters.getAdapter(location.hostname);
        sendResponse({
          host: Config.getHostKey(location.hostname),
          adapterId: adapter.id,
          adapterName: adapter.name,
          video: latestVideoStatus,
          customNextSelector: effectiveSettings.customNextSelector
        });
        return false;
      }

      if (message.type === "START_PICKER") {
        startNextButtonPicker();
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === "TRIGGER_NEXT") {
        sendResponse(triggerNextWithFeedback());
        return false;
      }
    }

    return false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.courseAutoPlaySettings) return;
    rawSettings = Config.mergeSettings(changes.courseAutoPlaySettings.newValue);
    effectiveSettings = Config.getEffectiveSettings(rawSettings, location.hostname);
    syncKeepaliveToMainWorld();
    controller.handleCommand({ action: "APPLY_SETTINGS" });
    ensureWidgetVisibility();
  });

  async function init() {
    rawSettings = await Config.loadSettings();
    effectiveSettings = Config.getEffectiveSettings(rawSettings, location.hostname);
    syncKeepaliveToMainWorld();
    controller.start();
    startTopStallWatchdog();
    ensureWidgetVisibility();
  }

  init();
})();
