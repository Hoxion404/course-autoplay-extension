(() => {
  const Config = globalThis.CourseAutoPlayConfig;

  let activeTab = null;
  let activeHost = "";
  let rawSettings = Config.mergeSettings(null);

  const $ = (id) => document.getElementById(id);

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function showToast(msg) {
    $("toast").textContent = msg;
  }

  async function savePatch(patch, { perSite = false } = {}) {
    const next = Config.mergeSettings(rawSettings);
    if (perSite && activeHost) {
      next.siteConfigs[activeHost] = {
        ...(next.siteConfigs[activeHost] || {}),
        ...patch
      };
    } else {
      Object.assign(next, patch);
    }
    rawSettings = next;
    await Config.saveSettings(rawSettings);
    renderSettings();
  }

  function renderSettings() {
    const eff = Config.getEffectiveSettings(rawSettings, activeHost);
    $("enabledToggle").checked = Boolean(eff.enabled);
    $("siteEnabledToggle").checked = Boolean(eff.siteEnabled);
    $("autoPlayToggle").checked = Boolean(eff.autoPlay);
    $("autoMuteToggle").checked = Boolean(eff.autoMute);
    $("autoNextToggle").checked = Boolean(eff.autoNext);
    $("preventPauseToggle").checked = Boolean(eff.preventPause);
    $("autoResumeStallToggle").checked = Boolean(eff.autoResumeOnStall);
    $("showWidgetToggle").checked = Boolean(eff.showWidget);

    const rate = Number(eff.playbackRate) || 1.5;
    $("speedRange").value = String(rate);
    $("speedValue").textContent = `${rate}x`;

    const presetButtons = $("speedPresets").querySelectorAll("button");
    for (const btn of presetButtons) {
      const val = Number(btn.dataset.speed);
      btn.classList.toggle("active", Math.abs(val - rate) < 0.05);
    }

    if (eff.customNextSelector) {
      $("selectorBox").hidden = false;
      $("selectorText").textContent = eff.customNextSelector;
    } else {
      $("selectorBox").hidden = true;
    }
  }

  function renderTabStatus(status) {
    if (!status) {
      const isHttp = activeTab?.url && /^https?:\/\//i.test(activeTab.url);
      $("adapterBadge").textContent = "未连接页面";
      $("videoStatus").textContent = isHttp ? "请刷新当前页面后重试" : "请在普通网页中使用";
      $("statusDot").className = "dot";
      return;
    }

    $("adapterBadge").textContent = status.adapterName || "通用模式";
    const v = status.video;
    if (v && v.hasVideo) {
      const stateText = v.paused ? "已暂停" : "播放中";
      const iframeText = v.inIframe ? " · iframe" : "";
      $("videoStatus").textContent = `${stateText} (${formatTime(v.currentTime)}/${formatTime(
        v.duration
      )}${iframeText})`;
      $("statusDot").className = v.paused ? "dot paused" : "dot playing";
    } else {
      $("videoStatus").textContent = "等待视频加载";
      $("statusDot").className = "dot";
    }
  }

  function bindEvents() {
    $("enabledToggle").addEventListener("change", (e) => {
      savePatch({ enabled: e.target.checked });
    });

    $("siteEnabledToggle").addEventListener("change", (e) => {
      savePatch({ enabled: e.target.checked }, { perSite: true });
    });

    $("autoPlayToggle").addEventListener("change", (e) => {
      savePatch({ autoPlay: e.target.checked });
    });

    $("autoMuteToggle").addEventListener("change", (e) => {
      savePatch({ autoMute: e.target.checked });
    });

    $("autoNextToggle").addEventListener("change", (e) => {
      savePatch({ autoNext: e.target.checked });
    });

    $("preventPauseToggle").addEventListener("change", (e) => {
      savePatch({ preventPause: e.target.checked });
    });

    $("autoResumeStallToggle").addEventListener("change", (e) => {
      savePatch({ autoResumeOnStall: e.target.checked });
    });

    $("showWidgetToggle").addEventListener("change", (e) => {
      savePatch({ showWidget: e.target.checked });
    });

    $("speedRange").addEventListener("input", (e) => {
      const rate = Number(e.target.value);
      $("speedValue").textContent = `${rate}x`;
    });

    $("speedRange").addEventListener("change", (e) => {
      const rate = Number(e.target.value);
      savePatch({ playbackRate: rate });
    });

    $("speedPresets").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const rate = Number(btn.dataset.speed);
      savePatch({ playbackRate: rate });
    });

    $("pickNextBtn").addEventListener("click", () => {
      if (!activeTab?.id) return;
      chrome.tabs.sendMessage(activeTab.id, { type: "START_PICKER" }, { frameId: 0 }, () => {
        if (chrome.runtime.lastError) {
          showToast("当前页面不支持点选（请刷新页面后重试）");
          return;
        }
        window.close();
      });
    });

    $("triggerNextBtn").addEventListener("click", () => {
      if (!activeTab?.id) return;
      chrome.tabs.sendMessage(activeTab.id, { type: "TRIGGER_NEXT" }, { frameId: 0 }, (resp) => {
        if (chrome.runtime.lastError) {
          showToast("无法连接当前页面，请刷新后重试");
          return;
        }
        showToast(resp && resp.ok ? "已触发下一集切换" : "未找到下一集按钮，请使用点选功能");
      });
    });

    $("clearSelectorBtn").addEventListener("click", () => {
      savePatch({ nextSelector: "" }, { perSite: true });
      showToast("已清除自定义下一集选择器");
    });
  }

  async function init() {
    rawSettings = await Config.loadSettings();

    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs[0] || null;

    if (activeTab?.url) {
      try {
        const url = new URL(activeTab.url);
        activeHost = Config.getHostKey(url.hostname);
        $("siteInfo").textContent = activeHost || activeTab.url;
      } catch (_) {
        $("siteInfo").textContent = "系统页面";
      }
    }

    renderSettings();
    bindEvents();

    if (activeTab?.id) {
      chrome.runtime.sendMessage({ type: "GET_TAB_STATUS", tabId: activeTab.id }, (resp) => {
        if (resp && resp.ok) {
          renderTabStatus(resp.data);
        } else {
          renderTabStatus(null);
        }
      });
    }
  }

  init();
})();
