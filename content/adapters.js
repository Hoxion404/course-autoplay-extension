(() => {
  function isElementVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isElementEnabled(el) {
    if (!el) return false;
    if (el.disabled) return false;
    const ariaDisabled = el.getAttribute("aria-disabled");
    if (ariaDisabled === "true") return false;
    if (el.classList.contains("disabled") || el.classList.contains("is-disabled")) return false;
    return true;
  }

  function safeClick(el) {
    if (!el || !isElementEnabled(el)) return false;
    try {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_) {}
    el.click();
    return true;
  }

  function clickFirstMatching(selectors, root = document) {
    for (const selector of selectors) {
      try {
        const nodes = root.querySelectorAll(selector);
        for (const node of nodes) {
          if (isElementVisible(node) && isElementEnabled(node)) {
            return safeClick(node);
          }
        }
      } catch (_) {}
    }
    return false;
  }

  function findNextByText(root = document) {
    const keywords = [
      "下一集",
      "下一节",
      "下一课",
      "下一章",
      "下一个",
      "下一视频",
      "继续学习",
      "next lesson",
      "next video",
      "next episode",
      "next"
    ];
    const candidates = root.querySelectorAll(
      "button, a, [role='button'], .next, [class*='next'], [id*='next']"
    );
    for (const el of candidates) {
      if (!isElementVisible(el) || !isElementEnabled(el)) continue;
      // Avoid clicking our own widget
      if (el.closest("#course-autoplay-widget-host")) continue;
      const text = (
        el.innerText ||
        el.textContent ||
        el.getAttribute("title") ||
        el.getAttribute("aria-label") ||
        ""
      )
        .trim()
        .toLowerCase();
      if (!text || text.length > 32) continue;
      for (const kw of keywords) {
        if (text === kw || text.includes(kw)) {
          return el;
        }
      }
    }
    return null;
  }

  const ADAPTERS = [
    {
      id: "chaoxing",
      name: "超星学习通",
      match: (host) => /(^|\.)chaoxing\.com$/i.test(host),
      playButtonSelectors: [".vjs-big-play-button", ".play-btn"],
      goNext() {
        // 1. Direct next section buttons in Chaoxing study page
        if (
          clickFirstMatching([
            "#prevNextFocusNext",
            ".orientationright",
            ".jb_btn.jb_btn_92.fs14.prev_next.next",
            "a.nextChapter",
            ".nextBtn"
          ])
        ) {
          return true;
        }

        // 2. Fallback: find current active catalog item and click the next one
        const activeSelectors = [
          ".posCatalog_select.posCatalog_active",
          ".ncells h4.currents",
          ".cells .currents"
        ];
        for (const sel of activeSelectors) {
          const current = document.querySelector(sel);
          if (!current) continue;
          const allItems = Array.from(
            document.querySelectorAll(".posCatalog_select, .ncells h4, .cells a")
          ).filter((el) => isElementVisible(el));
          const idx = allItems.indexOf(current);
          if (idx >= 0 && idx + 1 < allItems.length) {
            const nextItem = allItems[idx + 1];
            const clickable = nextItem.querySelector("a, span") || nextItem;
            if (safeClick(clickable)) return true;
          }
        }
        return false;
      }
    },
    {
      id: "zhihuishu",
      name: "智慧树 / 知到",
      match: (host) => /(^|\.)zhihuishu\.com$/i.test(host),
      playButtonSelectors: ["#playButton", ".playButton", ".vjs-big-play-button"],
      goNext() {
        if (clickFirstMatching(["#nextBtn", ".nextButton", ".next_lesson_bg"])) {
          return true;
        }
        // Fallback: next video item in catalog
        const current = document.querySelector(
          ".clearfix.video.current_play, li.current_play"
        );
        if (current) {
          const items = Array.from(document.querySelectorAll(".clearfix.video, li.video"));
          const idx = items.indexOf(current);
          if (idx >= 0 && idx + 1 < items.length) {
            return safeClick(items[idx + 1]);
          }
        }
        return false;
      }
    },
    {
      id: "yuketang",
      name: "雨课堂",
      match: (host) => /(^|\.)yuketang\.cn$/i.test(host),
      playButtonSelectors: [".xt_video_player_play_btn", ".vjs-big-play-button"],
      goNext() {
        if (
          clickFirstMatching([
            ".next-btn",
            ".btn-next",
            "button.next",
            ".icon-xiayige",
            "[class*='next-unit']"
          ])
        ) {
          return true;
        }
        const active = document.querySelector(
          ".el-tree-node.is-current, .chapter-item.active, .section-item.active"
        );
        if (active) {
          const items = Array.from(
            document.querySelectorAll(".el-tree-node, .chapter-item, .section-item")
          ).filter((el) => isElementVisible(el));
          const idx = items.indexOf(active);
          if (idx >= 0 && idx + 1 < items.length) {
            return safeClick(items[idx + 1]);
          }
        }
        return false;
      }
    },
    {
      id: "icourse163",
      name: "中国大学MOOC",
      match: (host) => /(^|\.)icourse163\.org$/i.test(host),
      playButtonSelectors: [".u-edu-h5player-playbtn", ".vjs-big-play-button"],
      goNext() {
        if (clickFirstMatching([".j-nextbtn", ".u-btn-next", "a.next"])) {
          return true;
        }
        const active = document.querySelector(".j-unitct.current, .j-lesson.current");
        if (active) {
          const items = Array.from(document.querySelectorAll(".j-unitct, .j-lesson")).filter(
            (el) => isElementVisible(el)
          );
          const idx = items.indexOf(active);
          if (idx >= 0 && idx + 1 < items.length) {
            return safeClick(items[idx + 1]);
          }
        }
        return false;
      }
    },
    {
      id: "generic",
      name: "通用 HTML5 模式",
      match: () => true,
      playButtonSelectors: [".vjs-big-play-button", ".ytp-play-button", ".bpx-player-ctrl-play"],
      goNext() {
        const nextEl = findNextByText(document);
        return nextEl ? safeClick(nextEl) : false;
      }
    }
  ];

  function getAdapter(hostname) {
    const host = (hostname || location.hostname || "").toLowerCase();
    return ADAPTERS.find((adapter) => adapter.match(host)) || ADAPTERS[ADAPTERS.length - 1];
  }

  function triggerNextEpisode(customSelector, hostname) {
    // 1. User-picked custom selector always takes highest priority
    if (customSelector) {
      try {
        const customEl = document.querySelector(customSelector);
        if (customEl && isElementVisible(customEl) && safeClick(customEl)) {
          return { ok: true, method: "custom-selector" };
        }
      } catch (_) {}
    }

    // 2. Site-specific adapter
    const adapter = getAdapter(hostname);
    if (adapter.goNext()) {
      return { ok: true, method: `adapter:${adapter.id}` };
    }

    // 3. Generic text-based fallback if a specific adapter didn't match current DOM
    if (adapter.id !== "generic") {
      const fallbackEl = findNextByText(document);
      if (fallbackEl && safeClick(fallbackEl)) {
        return { ok: true, method: "text-fallback" };
      }
    }

    return { ok: false, method: "none" };
  }

  function dismissChaoxingPopups() {
    let dismissed = false;
    // Encourage / unlock / reminder dialogs inside task.chaoxing.com
    const masks = document.querySelectorAll(".maskDiv.maskFadeOut");
    for (const mask of masks) {
      // Skip the main video/doc study modal (which has .iframeContent iframe)
      if (mask.querySelector(".iframeContent iframe")) continue;
      const btn = mask.querySelector(".bntWhite, .bntBlue, .popClose");
      if (btn && isElementVisible(btn)) {
        safeClick(btn);
        dismissed = true;
      }
    }
    // Points reward popup
    const rewardMasks = document.querySelectorAll(".y_mask");
    for (const rm of rewardMasks) {
      if (!isElementVisible(rm)) continue;
      const btn = rm.querySelector(".y_claim_btn, .y_close_btn, .y_dialog_close");
      if (btn && isElementVisible(btn)) {
        safeClick(btn);
        dismissed = true;
      }
    }
    return dismissed;
  }

  let selectedTaskId = "";
  document.addEventListener("click", event => {
    const row = event.target.closest?.(".xtask_body .xtask_item");
    if (row && !row.querySelector(".isLock")) selectedTaskId = row.id;
  }, true);

  function studyCloseButton() {
    for (const button of document.querySelectorAll(".popHead .popClose, .maskDiv .popClose")) {
      const panel = button.closest(".popDiv, .maskDiv");
      if (panel?.querySelector("iframe") && isElementVisible(button) && isElementVisible(panel)) return button;
    }
    return null;
  }

  function closeChaoxingTaskModal() {
    const button = studyCloseButton();
    if (!button) return { closed: false, currentTitle: "" };
    const currentTitle = button.closest(".popDiv, .maskDiv").querySelector(".popTitle")?.textContent.trim() || "";
    button.click();
    return { closed: true, currentTitle };
  }

  function hasChaoxingTaskList() {
    return document.querySelectorAll(".xtask_body .xtask_item").length > 0;
  }

  function findAndClickNextChaoxingTask({ currentTitle = "", reason = "ended" } = {}) {
    dismissChaoxingPopups();
    const items = Array.from(document.querySelectorAll(".xtask_body .xtask_item"));
    if (!items.length) {
      return { status: "no-list" };
    }

    const parsed = items.map((el) => {
      const title = (el.querySelector(".xname")?.textContent || "").trim();
      const isLocked = Boolean(el.querySelector(".isLock"));
      const tipTitle = (el.querySelector(".xtip_title")?.textContent || "").trim();
      const isCompleted =
        Boolean(el.querySelector(".xtip_title.green")) || tipTitle.includes("已完成");
      return { el, title, isLocked, isCompleted };
    });

    const normalize = value => value.replace(/\s+/g, "");
    let index = parsed.findIndex(item => selectedTaskId && item.el.id === selectedTaskId);
    if (index < 0 && currentTitle) {
      index = parsed.findIndex(item => normalize(item.title) === normalize(currentTitle));
    }
    const remaining = parsed.slice(index + 1);
    const next = remaining.find(item => !item.isCompleted);
    if (next) {
      if (next.isLocked) return { status: "locked", title: next.title };
      if (!safeClick(next.el)) return { status: "waiting-unlock" };
      selectedTaskId = next.el.id;
      return { status: "clicked", title: next.title };
    }
    const active = document.querySelector(".xtask_tabbar .xtask_tabbar_item.active");
    const tab = active?.nextElementSibling;
    if (tab?.matches(".xtask_tabbar_item:not(.lock)") && isElementVisible(tab) && safeClick(tab)) {
      selectedTaskId = "";
      return { status: "switched-tab" };
    }
    return { status: "all-done" };
  }

  globalThis.CourseAutoPlayAdapters = {
    ADAPTERS,
    getAdapter,
    triggerNextEpisode,
    clickFirstMatching,
    isElementVisible,
    dismissChaoxingPopups,
    studyCloseButton,
    closeChaoxingTaskModal,
    hasChaoxingTaskList,
    findAndClickNextChaoxingTask
  };
})();
