(() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    autoPlay: true,
    autoMute: true,
    autoNext: true,
    preventPause: true,
    autoResumeOnStall: true,
    playbackRate: 1.5,
    showWidget: true,
    widgetCollapsed: false,
    nextDelaySec: 2,
    // Per-host overrides: { "example.com": { enabled: true, nextSelector: "...", playbackRate: 1.5 } }
    siteConfigs: {}
  };

  const SPEED_PRESETS = [1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

  function getHostKey(hostname) {
    return (hostname || location.hostname || "").toLowerCase();
  }

  function mergeSettings(raw) {
    const base = { ...DEFAULT_SETTINGS, ...(raw || {}) };
    base.siteConfigs = { ...(raw && raw.siteConfigs ? raw.siteConfigs : {}) };
    return base;
  }

  function getEffectiveSettings(allSettings, hostname) {
    const merged = mergeSettings(allSettings);
    const host = getHostKey(hostname);
    const siteCfg = merged.siteConfigs[host] || {};
    return {
      ...merged,
      ...siteCfg,
      host,
      siteEnabled: siteCfg.enabled !== undefined ? siteCfg.enabled : true,
      customNextSelector: siteCfg.nextSelector || ""
    };
  }

  function loadSettings() {
    return new Promise((resolve) => {
      if (!chrome?.storage?.sync) {
        resolve(mergeSettings(null));
        return;
      }
      chrome.storage.sync.get("courseAutoPlaySettings", (result) => {
        resolve(mergeSettings(result.courseAutoPlaySettings));
      });
    });
  }

  function saveSettings(settings) {
    return new Promise((resolve) => {
      if (!chrome?.storage?.sync) {
        resolve();
        return;
      }
      chrome.storage.sync.set({ courseAutoPlaySettings: mergeSettings(settings) }, () => {
        resolve();
      });
    });
  }

  globalThis.CourseAutoPlayConfig = {
    DEFAULT_SETTINGS,
    SPEED_PRESETS,
    getHostKey,
    mergeSettings,
    getEffectiveSettings,
    loadSettings,
    saveSettings
  };
})();
