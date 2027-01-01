# Course AutoPlay

English · [简体中文](README_CN.md)

Course AutoPlay is a Chrome extension that starts course videos, remembers your playback speed, and opens the next lesson when a video ends. The controls are in Simplified Chinese.

It includes site rules for Chaoxing (学习通), Zhihuishu (智慧树 / 知到), Rain Classroom (雨课堂), and China University MOOC (中国大学 MOOC). On other sites it looks for HTML5 video players, including players embedded in frames.

## Install in Chrome

1. [Download the source ZIP](https://github.com/Hoxion404/course-autoplay-extension/archive/refs/heads/main.zip) and extract it to a folder you plan to keep.
2. Open `chrome://extensions/`, turn on **Developer mode**, and click **Load unpacked**.
3. Select the folder that directly contains `manifest.json`. Refresh any course tabs you already had open.

## Set up playback

Open a lesson and click the extension icon to check the detected platform and video status. By default, videos start **muted at 1.5×**. Use the floating panel or the toolbar popup to adjust playback.

| Control | What it does |
| --- | --- |
| 当前网站启用 | Turn the extension on or off for the current site. |
| 默认静音（防拦截） | Start muted. If you turn this off, Chrome may require a click before playback starts. |
| 播放倍速 | Choose 0.5× to 4× in 0.25× steps. Some players limit the available speed. |
| 后台切屏防暂停 | Try to keep playback running when you switch tabs. |
| 3秒未播自动续播 | Retry playback after about three seconds without progress. |
| 播完自动下一集 | Try to open the next lesson two seconds after the video ends. |

## Teach the extension where to click

If a lesson ends and the next one never opens, bind the site's own navigation button.

1. In the popup, click **点选“下一集”按钮**.
2. Click the page's **Next lesson** button, or press **Esc** to cancel.
3. When you're ready to leave the current lesson, click **立即下一集** to test the binding. If the site changes its layout, click **清除** and pick the button again.

## Permissions and privacy

The extension requests access to all sites so it can find videos in embedded frames and on sites without built-in rules. **Tabs** and **scripting** let the popup communicate with the current page and inject playback controls. Chrome's **storage.sync** stores preferences and site-specific button selectors, which may sync across browsers signed in to the same account.

To limit access, open the extension's **Details** page in Chrome and change **Site access**. Embedded players may need access to a separate domain. If a page behaves unexpectedly, turn off background playback protection and reload it. Follow your course provider's rules. Playback alone does not guarantee course credit.
