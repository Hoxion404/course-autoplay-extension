// Top-frame collapsible, draggable floating widget rendered inside Shadow DOM.
(() => {
  if (window !== window.top) return;

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  class FloatingWidget {
    constructor({ onAction }) {
      this.onAction = onAction;
      this.host = null;
      this.shadow = null;
      this.mounted = false;
      this.collapsed = false;
      this.state = {
        settings: null,
        adapterName: "检测中",
        video: { hasVideo: false },
        notice: ""
      };
    }

    mount() {
      if (this.mounted) return;
      this.mounted = true;

      this.host = document.createElement("div");
      this.host.id = "course-autoplay-widget-host";
      Object.assign(this.host.style, {
        position: "fixed",
        right: "18px",
        bottom: "24px",
        zIndex: "2147483645",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
      });

      this.shadow = this.host.attachShadow({ mode: "open" });
      this.shadow.innerHTML = `
        <style>
          * { box-sizing: border-box; user-select: none; }
          .pill {
            display: none;
            align-items: center;
            gap: 8px;
            background: rgba(15, 23, 42, 0.92);
            color: #f8fafc;
            border: 1px solid rgba(148, 163, 184, 0.3);
            border-radius: 999px;
            padding: 8px 14px;
            font-size: 12px;
            cursor: pointer;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
            backdrop-filter: blur(8px);
          }
          .pill:hover { border-color: #60a5fa; }
          .dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #64748b;
          }
          .dot.playing { background: #22c55e; box-shadow: 0 0 8px #22c55e; }
          .dot.paused { background: #f59e0b; }

          .panel {
            width: 248px;
            background: rgba(15, 23, 42, 0.94);
            color: #f8fafc;
            border: 1px solid rgba(148, 163, 184, 0.28);
            border-radius: 12px;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
            backdrop-filter: blur(10px);
            overflow: hidden;
            font-size: 12px;
          }
          .header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 9px 12px;
            background: rgba(30, 41, 59, 0.9);
            cursor: move;
            border-bottom: 1px solid rgba(148, 163, 184, 0.16);
          }
          .title {
            display: flex;
            align-items: center;
            gap: 7px;
            font-weight: 600;
            font-size: 12px;
          }
          .icon-btn {
            background: transparent;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 13px;
            line-height: 1;
          }
          .icon-btn:hover { background: rgba(148, 163, 184, 0.16); color: #fff; }

          .body { padding: 10px 12px; display: flex; flex-direction: column; gap: 9px; }
          .meta {
            display: flex;
            justify-content: space-between;
            color: #94a3b8;
            font-size: 11px;
          }
          .badge {
            color: #93c5fd;
            background: rgba(37, 99, 235, 0.18);
            padding: 2px 6px;
            border-radius: 4px;
            max-width: 130px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .row { display: flex; gap: 6px; align-items: center; }
          .btn {
            flex: 1;
            background: rgba(51, 65, 85, 0.85);
            color: #f1f5f9;
            border: 1px solid rgba(148, 163, 184, 0.2);
            border-radius: 6px;
            padding: 6px 8px;
            font-size: 12px;
            cursor: pointer;
            transition: background 0.15s;
          }
          .btn:hover { background: rgba(71, 85, 105, 0.95); }
          .btn.primary {
            background: #2563eb;
            border-color: #3b82f6;
          }
          .btn.primary:hover { background: #1d4ed8; }
          .btn.active {
            background: rgba(34, 197, 94, 0.2);
            border-color: rgba(34, 197, 94, 0.6);
            color: #86efac;
          }

          .speeds { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
          .speed-btn {
            background: rgba(30, 41, 59, 0.9);
            color: #cbd5e1;
            border: 1px solid rgba(148, 163, 184, 0.2);
            border-radius: 5px;
            padding: 4px 0;
            font-size: 11px;
            cursor: pointer;
          }
          .speed-btn.active {
            background: #2563eb;
            color: #fff;
            border-color: #60a5fa;
          }
          .notice {
            font-size: 11px;
            color: #fde68a;
            background: rgba(245, 158, 11, 0.14);
            border-radius: 5px;
            padding: 5px 7px;
            display: none;
          }
          .notice.show { display: block; }
        </style>

        <div class="pill" id="pill">
          <span class="dot" id="pillDot"></span>
          <span id="pillText">网课助手</span>
        </div>

        <div class="panel" id="panel">
          <div class="header" id="dragHandle">
            <div class="title">
              <span class="dot" id="statusDot"></span>
              <span>网课自动播放 1.0.2</span>
            </div>
            <div>
              <button class="icon-btn" id="collapseBtn" title="折叠">—</button>
            </div>
          </div>
          <div class="body">
            <div class="meta">
              <span class="badge" id="adapterBadge">通用模式</span>
              <span id="timeText">未检测到视频</span>
            </div>

            <div class="row">
              <button class="btn primary" id="togglePlayBtn">播放 / 暂停</button>
              <button class="btn" id="muteBtn">静音</button>
            </div>

            <div class="speeds" id="speedGroup">
              <button class="speed-btn" data-speed="1">1.0x</button>
              <button class="speed-btn" data-speed="1.25">1.25x</button>
              <button class="speed-btn" data-speed="1.5">1.5x</button>
              <button class="speed-btn" data-speed="2">2.0x</button>
            </div>

            <div class="row">
              <button class="btn" id="autoNextBtn">自动下一集</button>
              <button class="btn" id="preventPauseBtn">防后台暂停</button>
            </div>

            <div class="row">
              <button class="btn" id="autoResumeStallBtn">3秒未播续播</button>
            </div>

            <div class="row">
              <button class="btn" id="nextNowBtn">立即下一集</button>
              <button class="btn" id="pickNextBtn">点选下一集</button>
            </div>

            <div class="notice" id="noticeBox"></div>
          </div>
        </div>
      `;

      document.documentElement.appendChild(this.host);
      this.bindEvents();
      this.bindDragging();
      this.render();
    }

    unmount() {
      if (this.host) {
        this.host.remove();
        this.host = null;
      }
      this.shadow = null;
      this.mounted = false;
    }

    bindEvents() {
      const $ = (id) => this.shadow.getElementById(id);

      $("collapseBtn").addEventListener("click", () => {
        this.collapsed = true;
        this.onAction({ type: "SET_COLLAPSED", value: true });
        this.render();
      });

      $("pill").addEventListener("click", () => {
        this.collapsed = false;
        this.onAction({ type: "SET_COLLAPSED", value: false });
        this.render();
      });

      $("togglePlayBtn").addEventListener("click", () => {
        this.onAction({ type: "TOGGLE_PLAY" });
      });

      $("muteBtn").addEventListener("click", () => {
        const nextMuted = !(this.state.video?.muted ?? this.state.settings?.autoMute);
        this.onAction({ type: "TOGGLE_MUTE", value: nextMuted });
      });

      $("speedGroup").addEventListener("click", (e) => {
        const btn = e.target.closest(".speed-btn");
        if (!btn) return;
        const speed = Number(btn.dataset.speed);
        this.onAction({ type: "SET_SPEED", value: speed });
      });

      $("autoNextBtn").addEventListener("click", () => {
        this.onAction({ type: "TOGGLE_SETTING", key: "autoNext" });
      });

      $("preventPauseBtn").addEventListener("click", () => {
        this.onAction({ type: "TOGGLE_SETTING", key: "preventPause" });
      });

      $("autoResumeStallBtn").addEventListener("click", () => {
        this.onAction({ type: "TOGGLE_SETTING", key: "autoResumeOnStall" });
      });

      $("nextNowBtn").addEventListener("click", () => {
        this.onAction({ type: "TRIGGER_NEXT" });
      });

      $("pickNextBtn").addEventListener("click", () => {
        this.onAction({ type: "START_PICKER" });
      });
    }

    bindDragging() {
      const handle = this.shadow.getElementById("dragHandle");
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startRight = 18;
      let startBottom = 24;

      handle.addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = this.host.getBoundingClientRect();
        startRight = window.innerWidth - rect.right;
        startBottom = window.innerHeight - rect.bottom;
        e.preventDefault();
      });

      window.addEventListener("mousemove", (e) => {
        if (!dragging || !this.host) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const nextRight = Math.max(8, Math.min(window.innerWidth - 80, startRight - dx));
        const nextBottom = Math.max(8, Math.min(window.innerHeight - 60, startBottom - dy));
        this.host.style.right = `${nextRight}px`;
        this.host.style.bottom = `${nextBottom}px`;
      });

      window.addEventListener("mouseup", () => {
        dragging = false;
      });
    }

    update(partialState) {
      this.state = { ...this.state, ...partialState };
      if (this.state.settings && typeof this.state.settings.widgetCollapsed === "boolean") {
        this.collapsed = this.state.settings.widgetCollapsed;
      }
      if (this.mounted) {
        this.render();
      }
    }

    showNotice(text, durationMs = 3500) {
      this.state.notice = text;
      if (this.mounted) this.render();
      clearTimeout(this._noticeTimer);
      if (text && durationMs > 0) {
        this._noticeTimer = setTimeout(() => {
          this.state.notice = "";
          if (this.mounted) this.render();
        }, durationMs);
      }
    }

    render() {
      if (!this.shadow) return;
      const $ = (id) => this.shadow.getElementById(id);
      const { settings, adapterName, video, notice } = this.state;

      $("panel").style.display = this.collapsed ? "none" : "block";
      $("pill").style.display = this.collapsed ? "flex" : "none";

      const dotClass = !video?.hasVideo
        ? "dot"
        : video.paused
        ? "dot paused"
        : "dot playing";
      $("statusDot").className = dotClass;
      $("pillDot").className = dotClass;

      const rate = settings?.playbackRate || 1;
      $("pillText").textContent = video?.hasVideo
        ? `${video.paused ? "已暂停" : "播放中"} ${rate}x`
        : "网课助手";

      $("adapterBadge").textContent = adapterName || "通用模式";

      if (video?.hasVideo) {
        const iframeTag = video.inIframe ? " (iframe)" : "";
        $("timeText").textContent = `${formatTime(video.currentTime)} / ${formatTime(
          video.duration
        )}${iframeTag}`;
        $("togglePlayBtn").textContent = video.paused ? "继续播放" : "暂停视频";
        $("muteBtn").textContent = video.muted ? "已静音" : "有声音";
        $("muteBtn").className = video.muted ? "btn active" : "btn";
      } else {
        $("timeText").textContent = "等待视频加载";
        $("togglePlayBtn").textContent = "播放 / 暂停";
        $("muteBtn").textContent = settings?.autoMute ? "默认静音" : "有声音";
        $("muteBtn").className = settings?.autoMute ? "btn active" : "btn";
      }

      const speedButtons = this.shadow.querySelectorAll(".speed-btn");
      for (const btn of speedButtons) {
        const val = Number(btn.dataset.speed);
        btn.classList.toggle("active", Math.abs(val - rate) < 0.05);
      }

      $("autoNextBtn").className = settings?.autoNext ? "btn active" : "btn";
      $("preventPauseBtn").className = settings?.preventPause ? "btn active" : "btn";
      $("autoResumeStallBtn").className = settings?.autoResumeOnStall ? "btn active" : "btn";

      const noticeBox = $("noticeBox");
      noticeBox.textContent = notice || "";
      noticeBox.classList.toggle("show", Boolean(notice));
    }
  }

  globalThis.CourseAutoPlayWidget = FloatingWidget;
})();
