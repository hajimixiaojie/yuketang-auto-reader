const path = require("node:path");
const process = require("node:process");
const readline = require("node:readline/promises");
const { chromium } = require("playwright");
const config = require("./course-helper.config.js");

const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--url") result.url = argv[index + 1];
    if (item === "--headed") result.headless = false;
    if (item === "--headless") result.headless = true;
  }
  return result;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function ask(message) {
  return terminal.question(message);
}

async function waitForSettled(page, timeoutMs = 1500) {
  await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: timeoutMs }).catch(() => {});
  await page.waitForTimeout(500);
}

async function clickTranscript(page, buttonText) {
  const exactText = page.getByText(buttonText, { exact: true }).first();
  if (await exactText.count()) {
    await exactText.click({ timeout: 10000 });
    await waitForSettled(page, 3000);
    return true;
  }

  const fuzzyText = page.getByText(buttonText).first();
  if (await fuzzyText.count()) {
    await fuzzyText.click({ timeout: 10000 });
    await waitForSettled(page, 3000);
    return true;
  }

  return false;
}

async function waitForLoginIfNeeded(page, options) {
  const bodyText = await page.textContent("body").catch(() => "");
  if (/登录|验证码|账号|密码/.test(bodyText || "")) {
    if (options.headless) {
      throw new Error("检测到需要登录。请先运行 `npm start -- --headed` 打开可视化 Edge 登录一次，再关闭后重新运行后台模式。");
    }
    await ask("检测到可能需要登录。请在浏览器中登录完成后，回到这里按 Enter 继续...");
    await waitForSettled(page, 3000);
  }
}

async function waitForTranscriptReady(page, options) {
  const taskWords = options.taskTypeWords.join("|");
  const readyPattern = new RegExp(`完成情况|学习单元标题|考核模块|${taskWords}`);
  for (let attempt = 1; attempt <= 15; attempt += 1) {
    const bodyText = await page.textContent("body").catch(() => "");
    if (readyPattern.test(bodyText || "")) return true;
    console.log(`等待成绩单加载中... ${attempt}/15`);
    await page.waitForTimeout(2000);
  }
  return false;
}

async function getVisibleTaskCandidates(page, options, processedKeys) {
  return page.evaluate(({ taskTypeWords, processedKeysArray }) => {
    const taskPattern = new RegExp(taskTypeWords.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
    const processed = new Set(processedKeysArray);

    function compact(text) {
      return (text || "").replace(/\s+/g, " ").trim();
    }

    function isVisible(element) {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    }

    function isCompletedStatusText(text) {
      return ["完成", "已完成", "已读"].includes(text) || /^100(?:\.0+)?%$/.test(text);
    }

    function rowHasIncompleteStatus(row) {
      return /未完成|未开始|进行中|学习中|未读/.test(compact(row.innerText || row.textContent));
    }

    function rowHasCompletedStatus(row) {
      if (rowHasIncompleteStatus(row)) return false;
      const statusElements = Array.from(row.querySelectorAll("td,[class*='status'],[class*='progress'],[class*='complete'],span,a"));
      return statusElements.some((candidate) => {
        const text = compact(candidate.innerText || candidate.textContent);
        const rect = candidate.getBoundingClientRect();
        return isCompletedStatusText(text) && rect.width > 0 && rect.height > 0 && rect.height <= 80;
      });
    }

    function findRows() {
      const rows = Array.from(document.querySelectorAll("tr,[role='row']"));
      if (rows.length > 0) return rows;

      const elements = Array.from(document.querySelectorAll("body *"));
      return elements.filter((element) => {
        if (!isVisible(element)) return false;
        const rect = element.getBoundingClientRect();
        const text = compact(element.innerText || element.textContent);
        if (!taskPattern.test(text)) return false;
        if (rect.width < window.innerWidth * 0.35 || rect.height < 22 || rect.height > 120) return false;
        const childRows = Array.from(element.children).filter((child) => {
          const childRect = child.getBoundingClientRect();
          const childText = compact(child.innerText || child.textContent);
          return taskPattern.test(childText) && childRect.width >= window.innerWidth * 0.35 && childRect.height >= 22 && childRect.height <= 120;
        });
        return childRows.length === 0;
      });
    }

    function clickableTarget(row) {
      const clickableElements = Array.from(row.querySelectorAll("a,button,[role='button'],[onclick]"))
        .filter(isVisible);
      const matching = clickableElements.find((candidate) => taskPattern.test(compact(candidate.innerText || candidate.textContent)));
      if (matching) return matching;

      const textElements = Array.from(row.querySelectorAll("span,td,div"))
        .filter((candidate) => isVisible(candidate) && taskPattern.test(compact(candidate.innerText || candidate.textContent)));
      return textElements.find((candidate) => compact(candidate.innerText || candidate.textContent).length > 2) || row;
    }

    const candidates = [];
    const seen = new Set();
    const stats = { visibleTaskRows: 0, skippedCompletedRows: 0, skippedProcessedRows: 0 };

    for (const row of findRows()) {
      if (!isVisible(row)) continue;
      const rowText = compact(row.innerText || row.textContent);
      if (!taskPattern.test(rowText)) continue;

      stats.visibleTaskRows += 1;
      if (rowHasCompletedStatus(row)) {
        stats.skippedCompletedRows += 1;
        continue;
      }

      const target = clickableTarget(row);
      const rect = target.getBoundingClientRect();
      const key = `${target.href || ""}|${rowText.slice(0, 180)}`;
      const positionKey = `${Math.round(rect.left)}:${Math.round(rect.top)}:${rowText.slice(0, 80)}`;

      if (processed.has(key)) {
        stats.skippedProcessedRows += 1;
        continue;
      }
      if (seen.has(positionKey) || rect.width <= 0 || rect.height <= 0) continue;

      seen.add(positionKey);
      candidates.push({
        key,
        text: rowText.slice(0, 160),
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      });
    }

    return { candidates: candidates.sort((left, right) => left.y - right.y), stats };
  }, { taskTypeWords: options.taskTypeWords, processedKeysArray: Array.from(processedKeys) });
}

async function pageContains(page, text) {
  const bodyText = await page.textContent("body").catch(() => "");
  return (bodyText || "").includes(text);
}

async function openTask(transcriptPage, candidate, options) {
  const previousUrl = transcriptPage.url();
  const popupPromise = transcriptPage.waitForEvent("popup", { timeout: options.popupTimeoutMs }).catch(() => null);
  await transcriptPage.mouse.click(candidate.x, candidate.y);
  const popup = await popupPromise;
  await transcriptPage.waitForTimeout(1200);

  if (await pageContains(transcriptPage, options.unpublishedText)) {
    console.log(`跳过：${options.unpublishedText}`);
    return { opened: false, reason: "unpublished" };
  }

  if (popup) {
    await waitForSettled(popup, 3000);
    return { opened: true, page: popup, sameTab: false };
  }

  if (transcriptPage.url() !== previousUrl) {
    await waitForSettled(transcriptPage, 3000);
    return { opened: true, page: transcriptPage, sameTab: true, returnUrl: previousUrl };
  }

  console.log("未检测到新页面，可能是不可点击项或页面阻止跳转，已跳过。");
  return { opened: false, reason: "no-navigation" };
}

async function findVideoFrame(page) {
  for (const frame of page.frames()) {
    const count = await frame.locator("video").count().catch(() => 0);
    if (count > 0) return frame;
  }
  return null;
}

async function startVideo(page, frame, options) {
  const playResult = await frame.evaluate(async (playbackRate) => {
    const video = document.querySelector("video");
    if (!video) return { ok: false, reason: "no-video" };
    video.playbackRate = playbackRate;
    try {
      await video.play();
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error && error.message ? error.message : String(error) };
    }
  }, options.videoPlaybackRate);

  if (playResult.ok) return true;

  const videoBox = await frame.locator("video").first().boundingBox().catch(() => null);
  if (videoBox) {
    await page.mouse.click(videoBox.x + videoBox.width / 2, videoBox.y + videoBox.height / 2);
    await page.waitForTimeout(800);
    const retry = await frame.evaluate(async (playbackRate) => {
      const video = document.querySelector("video");
      if (!video) return false;
      video.playbackRate = playbackRate;
      try {
        await video.play();
        return true;
      } catch {
        return false;
      }
    }, options.videoPlaybackRate);
    if (retry) return true;
  }

  console.log("自动播放未成功，将继续重试点击播放并监控进度...");
  return false;
}

async function getVideoState(page, frame) {
  const videoState = await frame.evaluate(() => {
    const video = document.querySelector("video");
    if (!video) return null;
    return {
      currentTime: video.currentTime || 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      ended: video.ended,
      paused: video.paused,
      readyState: video.readyState
    };
  }).catch(() => null);

  const bodyText = await page.textContent("body").catch(() => "");
  const progressMatch = (bodyText || "").match(/完成度\s*[:：]\s*(\d+(?:\.\d+)?)\s*%/);
  const pageProgress = progressMatch ? Number(progressMatch[1]) : null;
  return { videoState, pageProgress };
}

function formatSeconds(value) {
  if (!Number.isFinite(value) || value <= 0) return "--:--";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

async function handleVideoTask(taskPage, options) {
  if (options.focusPages) await taskPage.bringToFront();
  const frame = await findVideoFrame(taskPage);
  if (!frame) return false;

  console.log("检测到视频任务，开始正常播放并等待完成...");
  await startVideo(taskPage, frame, options);

  const deadline = Date.now() + options.maxVideoMinutes * 60 * 1000;
  let lastLogTime = 0;

  while (Date.now() < deadline) {
    const { videoState, pageProgress } = await getVideoState(taskPage, frame);
    if (!videoState) break;

    if (videoState.ended || pageProgress >= 100 || (videoState.duration > 0 && videoState.duration - videoState.currentTime <= 1)) {
      console.log("视频已播放完成。");
      return true;
    }

    if (videoState.paused && videoState.readyState >= 2) {
      await startVideo(taskPage, frame, options);
    }

    if (Date.now() - lastLogTime > 30000) {
      const progressText = pageProgress === null ? "页面完成度未知" : `页面完成度 ${pageProgress}%`;
      console.log(`视频进度 ${formatSeconds(videoState.currentTime)} / ${formatSeconds(videoState.duration)}，${progressText}`);
      lastLogTime = Date.now();
    }

    await taskPage.waitForTimeout(options.videoPollSeconds * 1000);
  }

  console.log("视频等待超时，保留当前进度并继续下一个任务。");
  return true;
}

function getTaskCompleteWaitSeconds(options) {
  if (Array.isArray(options.taskCompleteWaitSecondsRange)) {
    const [minRaw, maxRaw] = options.taskCompleteWaitSecondsRange;
    const min = Math.max(0, Number(minRaw) || 0);
    const max = Math.max(min, Number(maxRaw) || min);
    return Math.round(min + Math.random() * (max - min));
  }

  return Math.max(0, Number(options.taskCompleteWaitSeconds) || 0);
}

async function closeOrReturn(taskInfo, transcriptPage, options) {
  const waitSeconds = getTaskCompleteWaitSeconds(options);
  if (waitSeconds > 0) {
    console.log(`任务完成，随机等待 ${waitSeconds} 秒后关闭页面...`);
    await taskInfo.page.waitForTimeout(waitSeconds * 1000);
  }
  if (taskInfo.sameTab) {
    await taskInfo.page.goBack({ waitUntil: "domcontentloaded", timeout: 15000 }).catch(async () => {
      if (taskInfo.returnUrl) await taskInfo.page.goto(taskInfo.returnUrl, { waitUntil: "domcontentloaded" });
    });
    await waitForSettled(transcriptPage, 3000);
  } else {
    await taskInfo.page.close().catch(() => {});
    if (options.focusPages) await transcriptPage.bringToFront();
  }
}

async function handleTask(taskInfo, options, transcriptPage) {
  const taskPage = taskInfo.page;
  await waitForSettled(taskPage, 3000);

  if (await pageContains(taskPage, options.unpublishedText)) {
    console.log(`跳过：${options.unpublishedText}`);
    await closeOrReturn(taskInfo, transcriptPage, options);
    return;
  }

  const handledVideo = await handleVideoTask(taskPage, options);
  if (handledVideo) {
    await closeOrReturn(taskInfo, transcriptPage, options);
    return;
  }

  const title = await taskPage.title().catch(() => "图文任务");
  console.log(`图文任务已打开：${title}。`);
  await closeOrReturn(taskInfo, transcriptPage, options);
}

function getScrollableContainerScript() {
  return `
    function isUsableScrollable(element) {
      if (!element) return false;
      const rect = element === document.scrollingElement
        ? { width: window.innerWidth, height: window.innerHeight, top: 0, bottom: window.innerHeight }
        : element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 120 || rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
      return element.scrollHeight - element.clientHeight > 20;
    }

    function scoreScrollable(element) {
      const rect = element === document.scrollingElement
        ? { width: window.innerWidth, height: window.innerHeight }
        : element.getBoundingClientRect();
      const scrollableDistance = element.scrollHeight - element.clientHeight;
      return scrollableDistance * Math.min(rect.height, window.innerHeight) * Math.min(rect.width, window.innerWidth);
    }

    const candidates = [document.scrollingElement, ...document.querySelectorAll('body *')]
      .filter(isUsableScrollable)
      .sort((left, right) => scoreScrollable(right) - scoreScrollable(left));
    return candidates[0] || document.scrollingElement;
  `;
}

async function resetScanScroll(page) {
  return page.evaluate((script) => {
    const target = new Function(script)();
    target.scrollTop = 0;
    if (target === document.scrollingElement) window.scrollTo(0, 0);
    return {
      top: target.scrollTop,
      maxScroll: Math.max(0, target.scrollHeight - target.clientHeight),
      tag: target === document.scrollingElement ? "document" : target.tagName.toLowerCase()
    };
  }, getScrollableContainerScript());
}

async function scrollToNextChunk(page) {
  return page.evaluate((script) => {
    const target = new Function(script)();
    const before = target.scrollTop;
    const maxScroll = Math.max(0, target.scrollHeight - target.clientHeight);
    const step = Math.max(120, Math.floor(Math.min(target.clientHeight || window.innerHeight, window.innerHeight) * 0.35));
    target.scrollTop = Math.min(maxScroll, before + step);
    if (target === document.scrollingElement) window.scrollTo(0, target.scrollTop);
    return {
      before,
      after: target.scrollTop,
      maxScroll,
      tag: target === document.scrollingElement ? "document" : target.tagName.toLowerCase()
    };
  }, getScrollableContainerScript());
}

async function processTasks(transcriptPage, options) {
  const processedKeys = new Set();
  await waitForTranscriptReady(transcriptPage, options);

  let initialScroll = await resetScanScroll(transcriptPage);
  for (let attempt = 1; attempt <= 15 && initialScroll.maxScroll <= 0; attempt += 1) {
    const scanResult = await getVisibleTaskCandidates(transcriptPage, options, processedKeys);
    if (scanResult.stats.visibleTaskRows > 0 || scanResult.candidates.length > 0) break;
    console.log(`成绩单内容尚未渲染，继续等待... ${attempt}/15`);
    await transcriptPage.waitForTimeout(2000);
    initialScroll = await resetScanScroll(transcriptPage);
  }

  console.log(`开始扫描成绩单，滚动区域：${initialScroll.tag}，最大滚动距离：${Math.round(initialScroll.maxScroll)}。`);
  await transcriptPage.waitForTimeout(800);

  while (true) {
    const scanResult = await getVisibleTaskCandidates(transcriptPage, options, processedKeys);
    const candidates = scanResult.candidates;
    const stats = scanResult.stats;
    console.log(`当前屏任务行 ${stats.visibleTaskRows}，已完成跳过 ${stats.skippedCompletedRows}，已处理跳过 ${stats.skippedProcessedRows}，待处理 ${candidates.length}。`);
    let processedInView = false;

    for (const candidate of candidates) {
      processedKeys.add(candidate.key);
      console.log(`处理任务：${candidate.text}`);
      const taskInfo = await openTask(transcriptPage, candidate, options);
      processedInView = true;

      if (taskInfo.opened) {
        await handleTask(taskInfo, options, transcriptPage);
        await transcriptPage.waitForTimeout(800);
      }
    }

    if (processedInView) continue;

    const scrollState = await scrollToNextChunk(transcriptPage);
    console.log(`继续向下扫描：${Math.round(scrollState.after)} / ${Math.round(scrollState.maxScroll)}`);
    await transcriptPage.waitForTimeout(900);
    if (scrollState.maxScroll <= 0 || Math.abs(scrollState.after - scrollState.before) < 5 || scrollState.after >= scrollState.maxScroll - 5) {
      const bottomScanResult = await getVisibleTaskCandidates(transcriptPage, options, processedKeys);
      if (bottomScanResult.candidates.length === 0) break;
    }
  }

  console.log("已扫描到页面底部，任务处理结束。");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const options = { ...config, ...args };
  const startUrl = args.url || process.env.COURSE_URL || options.startUrl;

  if (!startUrl) {
    console.error("请通过 --url 或 course-helper.config.js 的 startUrl 提供课程网址。");
    process.exitCode = 1;
    return;
  }

  const launchOptions = {
    headless: Boolean(options.headless),
    viewport: options.headless ? { width: 1920, height: 1080 } : null,
    args: options.headless ? [] : ["--start-maximized"]
  };
  if (options.browserChannel) launchOptions.channel = options.browserChannel;

  const context = await chromium.launchPersistentContext(path.resolve(options.userDataDir), launchOptions);
  const page = context.pages()[0] || await context.newPage();

  try {
    await page.goto(startUrl, { waitUntil: "domcontentloaded" });
    await waitForSettled(page, 3000);
    await waitForLoginIfNeeded(page, options);

    const clicked = await clickTranscript(page, options.transcriptButtonText);
    if (!clicked) {
      console.log(`没有找到“${options.transcriptButtonText}”按钮。如果已在成绩单页，将继续扫描。`);
    }
    await waitForTranscriptReady(page, options);

    await processTasks(page, options);
  } finally {
    await ask("脚本结束。按 Enter 关闭浏览器...");
    await context.close().catch(() => {});
    terminal.close();
  }
}

main().catch(async (error) => {
  console.error(error);
  await ask("脚本异常结束。按 Enter 退出...").catch(() => {});
  terminal.close();
  process.exitCode = 1;
});
