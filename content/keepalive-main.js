// Runs in the page's MAIN world at document_start.
// Keeps visibilityState as "visible", suppresses background/mouseout pause triggers,
// and exposes a MAIN-world play trigger for players like Video.js.
(() => {
  if (window.__courseAutoPlayKeepaliveInstalled) return;
  window.__courseAutoPlayKeepaliveInstalled = true;

  let active = true;

  const origHiddenDesc =
    Object.getOwnPropertyDescriptor(Document.prototype, "hidden") ||
    Object.getOwnPropertyDescriptor(document, "hidden");
  const origVisibilityDesc =
    Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState") ||
    Object.getOwnPropertyDescriptor(document, "visibilityState");

  try {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get() {
        if (active) return false;
        return origHiddenDesc && origHiddenDesc.get ? origHiddenDesc.get.call(this) : false;
      }
    });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get() {
        if (active) return "visible";
        return origVisibilityDesc && origVisibilityDesc.get
          ? origVisibilityDesc.get.call(this)
          : "visible";
      }
    });
  } catch (_) {}

  const origHasFocus = Document.prototype.hasFocus;
  try {
    Document.prototype.hasFocus = function () {
      if (active) return true;
      return origHasFocus ? origHasFocus.call(this) : true;
    };
  } catch (_) {}

  const blockEventIfActive = (event) => {
    if (!active) return;
    event.stopImmediatePropagation();
  };

  document.addEventListener("visibilitychange", blockEventIfActive, true);
  document.addEventListener("webkitvisibilitychange", blockEventIfActive, true);
  window.addEventListener("blur", blockEventIfActive, true);

  // Chaoxing and some LMS players pause when mouse leaves the window/document
  const blockMouseLeaveIfActive = (event) => {
    if (!active) return;
    if (!event.relatedTarget) {
      event.stopImmediatePropagation();
    }
  };
  document.addEventListener("mouseout", blockMouseLeaveIfActive, true);
  document.addEventListener("mouseleave", blockMouseLeaveIfActive, true);
  window.addEventListener("mouseout", blockMouseLeaveIfActive, true);

  window.addEventListener("__COURSE_AUTOPLAY_KEEPALIVE__", (event) => {
    active = Boolean(event?.detail?.enabled);
  });

  // MAIN-world force play: invokes Video.js / player APIs and native video.play() in page context
  window.addEventListener("__COURSE_AUTOPLAY_FORCE_PLAY__", (event) => {
    const forceMute = Boolean(event?.detail?.mute);
    try {
      if (window.videojs && typeof window.videojs.getAllPlayers === "function") {
        const players = window.videojs.getAllPlayers() || [];
        for (const p of players) {
          try {
            if (forceMute && typeof p.muted === "function") p.muted(true);
            if (typeof p.paused === "function" && p.paused() && typeof p.play === "function") {
              p.play();
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    try {
      const videos = document.querySelectorAll("video");
      for (const v of videos) {
        if (v.paused && !v.ended) {
          if (forceMute) v.muted = true;
          const p = v.play();
          if (p && typeof p.catch === "function") {
            p.catch(() => {
              v.muted = true;
              try {
                v.play();
              } catch (_) {}
            });
          }
        }
      }
    } catch (_) {}
  });
})();
