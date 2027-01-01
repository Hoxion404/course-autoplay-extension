// Runs in ALL frames (including nested iframes) to detect and control HTML5 <video> elements.
(() => {
  const isTopFrame = window === window.top;

  class PlayerController {
    constructor({ getSettings, onVideoStatus, onVideoEnded, onNotice }) {
      this.getSettings = getSettings;
      this.onVideoStatus = onVideoStatus;
      this.onVideoEnded = onVideoEnded;
      this.onNotice = onNotice || (() => {});

      this.boundVideos = new WeakSet();
      this.activeVideo = null;
      this.lastUserInteractionAt = 0;
      this.userPausedManually = false;
      this.explicitWidgetPause = false;
      this.lastProgressTime = -1;
      this.lastProgressAt = Date.now();
      this.lastAutoResumeAt = 0;
      this.endedNotifiedForSrc = "";
      
      this.observer = null;
      this.heartbeatTimer = null;
    }

    start() {
      this.bindUserInteractionTracker();
      this.scanAndBindVideos();

      this.observer = new MutationObserver(() => {
        this.scanAndBindVideos();
      });
      this.observer.observe(document.documentElement || document, {
        childList: true,
        subtree: true
      });

      this.heartbeatTimer = setInterval(() => {
        this.tick();
      }, 1000);
    }

    stop() {
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    }

    bindUserInteractionTracker() {
      const markInteraction = (e) => {
        // Ignore clicks on our own floating widget
        if (e.target && e.target.closest && e.target.closest("#course-autoplay-widget-host")) {
          return;
        }
        this.lastUserInteractionAt = Date.now();
      };
      document.addEventListener("pointerdown", markInteraction, true);
      document.addEventListener("keydown", (e) => {
        if (e.code === "Space" || e.key === "k" || e.key === "K") {
          this.lastUserInteractionAt = Date.now();
        }
      }, true);
    }

    findAllVideos(root = document, list = []) {
      try {
        const videos = root.querySelectorAll("video");
        for (const v of videos) list.push(v);

        // Also traverse open Shadow DOMs (used by some modern players)
        const allNodes = root.querySelectorAll("*");
        for (const node of allNodes) {
          if (node.shadowRoot) {
            this.findAllVideos(node.shadowRoot, list);
          }
        }
      } catch (_) {}
      return list;
    }

    pickPrimaryVideo(videos) {
      if (!videos.length) return null;
      // Prefer a playing video, otherwise largest visible video with duration or src
      const playing = videos.find((v) => !v.paused && !v.ended && v.readyState >= 2);
      if (playing) return playing;

      let best = videos[0];
      let bestScore = -1;
      for (const v of videos) {
        const rect = v.getBoundingClientRect();
        const area = rect.width * rect.height;
        const hasMedia = v.currentSrc || v.src || v.readyState > 0 ? 100000 : 0;
        const score = area + hasMedia;
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      }
      return best;
    }

    scanAndBindVideos() {
      const videos = this.findAllVideos();
      for (const video of videos) {
        if (this.boundVideos.has(video)) continue;
        this.boundVideos.add(video);
        this.attachVideoListeners(video);
      }

      const primary = this.pickPrimaryVideo(videos);
      if (primary && primary !== this.activeVideo) {
        this.activeVideo = primary;
        this.userPausedManually = false;
        this.applySettingsToVideo(primary, { tryPlay: true });
        this.reportStatus();
      }
    }

    attachVideoListeners(video) {
      video.addEventListener("loadedmetadata", () => {
        this.activeVideo = video;
        this.userPausedManually = false;
        this.endedNotifiedForSrc = "";
        this.applySettingsToVideo(video, { tryPlay: true });
        this.reportStatus();
      });

      video.addEventListener("play", () => {
        if (video.currentTime < video.duration - 0.5) this.endedNotifiedForSrc = "";
        this.activeVideo = video;
        this.userPausedManually = false;
        this.explicitWidgetPause = false;
        try {
          chrome.runtime.sendMessage({ type: "CANCEL_RESUME" });
        } catch (_) {}
        this.applySettingsToVideo(video, { tryPlay: false });
        this.reportStatus();
      });

      video.addEventListener("pause", () => {
        const settings = this.getSettings();
        const recentlyInteracted = Date.now() - this.lastUserInteractionAt < 500;
        const nearEnd =
          video.duration > 3 && video.currentTime >= video.duration - 0.5;

        if (nearEnd) {
          this.handleVideoEnded(video);
          return;
        }

        // Schedule an unthrottled 3-second resume via background service worker whenever autoResumeOnStall is ON
        if (
          settings.enabled &&
          settings.siteEnabled &&
          settings.autoResumeOnStall &&
          !video.ended
        ) {
          try {
            chrome.runtime.sendMessage({ type: "SCHEDULE_RESUME", delayMs: 3000 });
          } catch (_) {}
        }

        if (recentlyInteracted && !document.hidden) {
          this.userPausedManually = true;
        } else if (
          settings.enabled &&
          settings.siteEnabled &&
          settings.preventPause &&
          !this.userPausedManually &&
          !video.ended
        ) {
          // Unexpected pause (tab switch / blur / idle popup), resume gently
          setTimeout(() => {
            if (video.paused && !video.ended && !this.userPausedManually) {
              this.tryPlayVideo(video);
            }
          }, 800);
        }
        this.reportStatus();
      });

      video.addEventListener("ratechange", () => {
        const settings = this.getSettings();
        if (!settings.enabled || !settings.siteEnabled) return;
        const targetRate = Number(settings.playbackRate) || 1;
        if (Math.abs(video.playbackRate - targetRate) > 0.05) {
          try {
            video.playbackRate = targetRate;
          } catch (_) {}
        }
      });

      video.addEventListener("ended", () => {
        this.handleVideoEnded(video);
      });
    }

    applySettingsToVideo(video, { tryPlay = false } = {}) {
      if (!video) return;
      const settings = this.getSettings();
      if (!settings.enabled || !settings.siteEnabled) return;

      if (settings.autoMute && !video.muted) {
        video.muted = true;
      }

      const targetRate = Math.min(Math.max(Number(settings.playbackRate) || 1, 0.5), 4);
      if (Math.abs(video.playbackRate - targetRate) > 0.05) {
        try {
          video.playbackRate = targetRate;
        } catch (_) {}
      }

      if (tryPlay && settings.autoPlay && video.paused && !video.ended && !this.userPausedManually) {
        this.tryPlayVideo(video);
      }
    }

    clickPlayerPlayButton(video) {
      const adapter = globalThis.CourseAutoPlayAdapters?.getAdapter(location.hostname);
      const selectors = [
        ...(adapter?.playButtonSelectors || []),
        ".vjs-play-control.vjs-paused",
        ".vjs-big-play-button",
        ".xgplayer-play",
        ".dplayer-play-icon",
        ".art-control-playAndPause",
        "button[title='播放']",
        "button[title='Play']",
        "[aria-label='播放']",
        "[aria-label='Play']",
        "[class*='play-btn']",
        "[class*='playBtn']",
        "[class*='play-icon']",
        ".xt_video_player_play_btn",
        ".playButton",
        "#playButton"
      ];
      if (globalThis.CourseAutoPlayAdapters?.clickFirstMatching(selectors)) {
        return true;
      }
      // Last-resort fallback: click the video element itself to toggle play
      if (video && video.paused) {
        try {
          video.click();
          return true;
        } catch (_) {}
      }
      return false;
    }

    async tryPlayVideo(video) {
      if (!video) return;
      const settings = this.getSettings();
      if (settings.autoMute) {
        video.muted = true;
      }

      // 1. Try MAIN-world Video.js / player API first so player internal state stays synced
      window.dispatchEvent(
        new CustomEvent("__COURSE_AUTOPLAY_FORCE_PLAY__", {
          detail: { mute: Boolean(settings.autoMute) }
        })
      );

      // 2. Try native HTML5 video.play()
      try {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.then === "function") {
          await playPromise;
        }
      } catch (_) {
        // Autoplay with sound blocked -> force mute and retry once
        try {
          video.muted = true;
          await video.play();
        } catch (_) {
          this.clickPlayerPlayButton();
        }
      }

      // 3. Verify after 250ms: if still paused (e.g. player wrapper ignored native play), click UI play button
      setTimeout(() => {
        if (video.paused && !video.ended) {
          this.clickPlayerPlayButton(video);
        }
      }, 250);
    }

    handleVideoEnded(video) {
      const settings = this.getSettings();
      const key = `${video.currentSrc || video.src || "video"}|${Math.round(video.duration || 0)}`;
      if (this.endedNotifiedForSrc === key) {
        return;
      }
      this.endedNotifiedForSrc = key;
      

      this.reportStatus();
      if (settings.enabled && settings.siteEnabled && settings.autoNext) {
        this.onVideoEnded({
          src: video.currentSrc || video.src || "",
          duration: video.duration || 0,
          inIframe: !isTopFrame
        });
      }
    }

    tick() {
      const settings = this.getSettings();
      this.scanAndBindVideos();
      if (!this.activeVideo || !document.contains(this.activeVideo)) {
        const videos = this.findAllVideos();
        this.activeVideo = this.pickPrimaryVideo(videos);
      }
      if (!this.activeVideo) return;

      if (settings.enabled && settings.siteEnabled) {
        const video = this.activeVideo;
        const now = Date.now();
        const curTime = Number(video.currentTime) || 0;

        if (!video.paused && !video.ended && Math.abs(curTime - this.lastProgressTime) > 0.05) {
          this.lastProgressTime = curTime;
          this.lastProgressAt = now;
        }

        if (video.ended || (video.paused && video.duration > 5 && curTime >= video.duration - 0.5)) {
          this.handleVideoEnded(video);
          this.reportStatus();
          return;
        }
        this.applySettingsToVideo(video, {
          tryPlay: settings.autoPlay && !this.userPausedManually && !this.explicitWidgetPause
        });

        // 3-second unconditional auto-resume whenever toggle is ON (even if manually paused)
        if (
          settings.autoResumeOnStall &&
          !video.ended &&
          (video.paused || now - this.lastProgressAt >= 3000) &&
          now - this.lastProgressAt >= 3000 &&
          now - this.lastAutoResumeAt >= 3000
        ) {
          this.userPausedManually = false;
          this.explicitWidgetPause = false;
          this.lastAutoResumeAt = now;
          this.onNotice("检测到超过3秒未播放，已自动续播");
          this.tryPlayVideo(video);
        }
      }

      this.reportStatus();
    }

    handleCommand(command) {
      if (!this.activeVideo) {
        this.scanAndBindVideos();
      }
      const video = this.activeVideo;
      if (!video) return;

      if (command.action === "TOGGLE_PLAY") {
        if (video.paused) {
          this.userPausedManually = false;
          this.explicitWidgetPause = false;
          this.lastProgressAt = Date.now();
          this.tryPlayVideo(video);
        } else {
          this.userPausedManually = true;
          this.explicitWidgetPause = true;
          video.pause();
        }
      } else if (command.action === "SET_SPEED") {
        const rate = Math.min(Math.max(Number(command.value) || 1, 0.5), 4);
        try {
          video.playbackRate = rate;
        } catch (_) {}
      } else if (command.action === "SET_MUTE") {
        video.muted = Boolean(command.value);
      } else if (command.action === "FORCE_PLAY") {
        if (!video.ended) {
          this.userPausedManually = false;
          this.explicitWidgetPause = false;
          this.lastAutoResumeAt = Date.now();
          this.tryPlayVideo(video);
        }
      } else if (command.action === "FORCE_RESUME_IF_PAUSED") {
        if (video.paused && !video.ended) {
          this.userPausedManually = false;
          this.explicitWidgetPause = false;
          this.lastAutoResumeAt = Date.now();
          this.onNotice("检测到3秒未播放，已自动续播");
          this.tryPlayVideo(video);
          try {
            chrome.runtime.sendMessage({ type: "SCHEDULE_RESUME", delayMs: 3000 });
          } catch (_) {}
        }
      } else if (command.action === "APPLY_SETTINGS") {
        this.applySettingsToVideo(video, { tryPlay: false });
      }
      this.reportStatus();
    }

    getStatus() {
      const v = this.activeVideo;
      if (!v) {
        return { hasVideo: false, inIframe: !isTopFrame };
      }
      return {
        hasVideo: true,
        inIframe: !isTopFrame,
        paused: v.paused,
        ended: v.ended,
        atEnd: v.ended || (v.paused && v.duration > 5 && v.duration - v.currentTime <= 0.5),
        muted: v.muted,
        playbackRate: v.playbackRate,
        currentTime: Math.floor(v.currentTime || 0),
        duration: Math.floor(v.duration || 0),
        userPausedManually: this.userPausedManually
      };
    }

    reportStatus() {
      const status = this.getStatus();
      if (status.hasVideo) {
        this.onVideoStatus(status);
      }
    }
  }

  globalThis.CourseAutoPlayController = PlayerController;
})();
