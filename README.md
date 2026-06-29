# 雨课堂课程任务辅助脚本

这是一个 Playwright 脚本，用于减少重复点击：进入课程页后点击 `成绩单`，依次处理成绩单里的 `图文任务` 和 `视频任务`。

## 安装

```bash
npm install
```

## 使用

方式一：直接传入课程网址。

```bash
npm start -- --url "https://changjiang.yuketang.cn/v2/web/studentLog/..."
```

方式二：把网址填到 `course-helper.config.js` 的 `startUrl`，再运行：

```bash
npm start
```

脚本默认使用本机 Microsoft Edge 的无界面模式运行，不会主动把浏览器切到前台，并使用独立配置目录 `.browser-profile`。如果首次需要登录，请先运行 `npm start -- --headed` 打开可视化 Edge 登录一次，再关闭后重新运行 `npm start`。

## 行为

- 自动点击顶部 `成绩单`。
- 从成绩单页从上到下寻找包含 `图文任务`、`视频任务` 的任务。
- 如果同一行 `完成情况` 已显示 `完成`、`已完成`、`已读` 或 `100%`，自动跳过。
- 点击后如果出现 `该单元未发布`，自动跳过。
- 图文任务打开后视为完成，随机等待默认 20–40 秒后自动关闭标签页。
- 视频任务打开后，脚本会尝试正常 1.0x 播放并等待视频结束或页面显示 `完成度: 100%`，再随机等待默认 20–40 秒后自动关闭标签页。

## 可调整项

如果页面文字不同，修改 `course-helper.config.js`：

- `taskTypeWords`：要处理的任务类型关键词。
- `transcriptButtonText`：成绩单按钮文字。
- `taskCompleteWaitSecondsRange`：任务完成后关闭页面前的随机等待区间，默认 `[20, 40]` 秒。
- `videoPlaybackRate`：视频播放倍速，默认 `1`。
- `browserChannel`：浏览器通道，默认 `msedge`。
- `headless`：是否使用无界面后台模式，默认 `true`；需要登录/调试可运行 `npm start -- --headed`。
- `focusPages`：处理任务时是否强制把页面切到前台，默认 `false`。
- `maxVideoMinutes`：单个视频最长等待时间。

## License

MIT
