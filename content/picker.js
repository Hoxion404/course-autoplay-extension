// Top-frame interactive element picker for selecting a custom "Next Episode" button.
(() => {
  if (window !== window.top) return;

  let picking = false;
  let hoveredEl = null;
  let overlay = null;
  let banner = null;
  let onPickedCallback = null;

  function escapeCssIdent(str) {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(str);
    }
    return str.replace(/([ #;?%&,.+*~':"!^$[\]()=>|/@])/g, "\\$1");
  }

  function buildUniqueSelector(el) {
    if (!el || !(el instanceof Element)) return "";
    if (el.id) {
      const idSel = `#${escapeCssIdent(el.id)}`;
      if (document.querySelectorAll(idSel).length === 1) return idSel;
    }

    const parts = [];
    let current = el;
    let depth = 0;
    while (current && current.nodeType === 1 && current !== document.body && depth < 5) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        part = `#${escapeCssIdent(current.id)}`;
        parts.unshift(part);
        break;
      }

      const classes = Array.from(current.classList)
        .filter((c) => c && !c.startsWith("hover") && !c.startsWith("active") && c.length < 36)
        .slice(0, 2);
      if (classes.length > 0) {
        part += "." + classes.map(escapeCssIdent).join(".");
      }

      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (child) => child.tagName === current.tagName
        );
        if (siblings.length > 1) {
          const index = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${index})`;
        }
      }

      parts.unshift(part);
      const candidate = parts.join(" > ");
      try {
        if (document.querySelectorAll(candidate).length === 1) {
          return candidate;
        }
      } catch (_) {}

      current = parent;
      depth++;
    }

    return parts.join(" > ");
  }

  function createUI() {
    overlay = document.createElement("div");
    overlay.id = "course-autoplay-picker-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      pointerEvents: "none",
      border: "2px solid #2563eb",
      background: "rgba(37, 99, 235, 0.16)",
      borderRadius: "4px",
      zIndex: "2147483646",
      display: "none",
      transition: "all 60ms ease"
    });

    banner = document.createElement("div");
    banner.id = "course-autoplay-picker-banner";
    banner.textContent = "点选模式：请点击页面中的【下一集 / 下一节】按钮（按 Esc 取消）";
    Object.assign(banner.style, {
      position: "fixed",
      top: "14px",
      left: "50%",
      transform: "translateX(-50%)",
      background: "#0f172a",
      color: "#f8fafc",
      padding: "10px 18px",
      borderRadius: "999px",
      fontSize: "13px",
      fontFamily: "system-ui, -apple-system, sans-serif",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
      border: "1px solid rgba(96, 165, 250, 0.6)",
      zIndex: "2147483647",
      pointerEvents: "none"
    });

    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(banner);
  }

  function destroyUI() {
    if (overlay) overlay.remove();
    if (banner) banner.remove();
    overlay = null;
    banner = null;
    hoveredEl = null;
  }

  function handleMouseMove(e) {
    if (!picking) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target.closest("#course-autoplay-widget-host")) {
      if (overlay) overlay.style.display = "none";
      hoveredEl = null;
      return;
    }
    hoveredEl = target;
    const rect = target.getBoundingClientRect();
    if (overlay) {
      overlay.style.display = "block";
      overlay.style.left = `${rect.left}px`;
      overlay.style.top = `${rect.top}px`;
      overlay.style.width = `${rect.width}px`;
      overlay.style.height = `${rect.height}px`;
    }
  }

  function handleClick(e) {
    if (!picking) return;
    if (e.target && e.target.closest && e.target.closest("#course-autoplay-widget-host")) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const selected = hoveredEl || e.target;
    const selector = buildUniqueSelector(selected);
    const cb = onPickedCallback;
    stop();
    if (cb) cb(selector);
  }

  function handleKeyDown(e) {
    if (!picking) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      const cb = onPickedCallback;
      stop();
      if (cb) cb(null);
    }
  }

  function start(callback) {
    if (picking) stop();
    picking = true;
    onPickedCallback = callback;
    createUI();
    document.addEventListener("mousemove", handleMouseMove, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown, true);
  }

  function stop() {
    if (!picking) return;
    picking = false;
    onPickedCallback = null;
    document.removeEventListener("mousemove", handleMouseMove, true);
    document.removeEventListener("click", handleClick, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    destroyUI();
  }

  globalThis.CourseAutoPlayPicker = {
    start,
    stop,
    isPicking: () => picking
  };
})();
