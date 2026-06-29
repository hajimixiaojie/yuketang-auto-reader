# 雨课堂课程任务辅助脚本

一个基于 Playwright 的雨课堂成绩单任务辅助脚本。脚本会进入课程页面，点击 `成绩单`，从成绩单列表中依次处理未完成的 `图文` 和 `视频` 学习单元。

> 本项目仅用于个人学习辅助和减少重复点击。请遵守学校、课程平台和任课教师的要求，不要将其用于违反课程规则的用途。

## 功能

- 自动进入课程页并点击顶部 `成绩单`。
- 自动扫描成绩单中的 `图文`、`视频` 学习单元。
- 自动跳过同一行 `完成情况` 已显示 `完成`、`已完成`、`已读` 或 `100%` 的任务。
- 自动跳过点击后提示 `该单元未发布` 的任务。
- 图文任务打开后视为完成，随机等待一段时间后自动关闭标签页。
- 视频任务会尝试正常播放，等待视频结束或页面显示 `完成度: 100%` 后自动关闭标签页。
- 默认使用 Microsoft Edge 的无界面模式运行，避免执行时频繁抢前台。

## 环境要求

- Node.js 18 或更高版本。
- npm。
- Microsoft Edge。
- 一个可以正常登录雨课堂的账号。

查看 Node.js 版本：

```bash
node -v
npm -v
```

## 安装

克隆或下载本项目后，在项目目录执行：

```bash
npm install
```

## 首次登录

脚本默认使用独立浏览器配置目录 `.browser-profile`。首次使用或登录失效时，需要先打开可视化 Edge 登录一次：

```bash
npm start -- --headed
```

浏览器打开后手动完成登录。登录成功后，可以关闭脚本，再使用默认后台模式运行：

```bash
npm start
```

## 使用方法

### 方式一：命令行传入课程网址

```bash
npm start -- --url "https://changjiang.yuketang.cn/v2/web/studentLog/..."
```

### 方式二：写入配置文件

编辑 `course-helper.config.js`：

```js
module.exports = {
  startUrl: "https://changjiang.yuketang.cn/v2/web/studentLog/..."
};
```

然后运行：

```bash
npm start
```

### 调试模式

如果需要看到浏览器行为，使用：

```bash
npm start -- --headed
```

如果要明确使用后台模式，使用：

```bash
npm start -- --headless
```

## 配置说明

主要配置位于 `course-helper.config.js`：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `startUrl` | `""` | 课程页或成绩单页 URL。也可以通过 `--url` 传入。 |
| `transcriptButtonText` | `"成绩单"` | 顶部成绩单按钮文字。 |
| `taskTypeWords` | `["图文", "视频"]` | 需要处理的任务类型关键词。 |
| `unpublishedText` | `"该单元未发布"` | 未发布提示文本，出现后自动跳过。 |
| `userDataDir` | `".browser-profile"` | 独立浏览器用户数据目录，用于保存登录态。 |
| `browserChannel` | `"msedge"` | Playwright 使用的浏览器通道。 |
| `headless` | `true` | 是否使用无界面后台模式。 |
| `focusPages` | `false` | 是否在任务处理时强制切换页面到前台。 |
| `popupTimeoutMs` | `5000` | 点击任务后等待新标签页的时间。 |
| `taskCompleteWaitSecondsRange` | `[20, 40]` | 任务完成后关闭页面前的随机等待秒数区间。 |
| `videoPlaybackRate` | `1` | 视频播放倍速。 |
| `maxVideoMinutes` | `180` | 单个视频最多等待分钟数。 |
| `videoPollSeconds` | `5` | 视频进度轮询间隔秒数。 |

## 工作流程

1. 打开 `startUrl` 或 `--url` 指定的课程页面。
2. 如果页面中存在 `成绩单` 按钮，则自动点击。
3. 等待成绩单表格加载完成。
4. 从上到下扫描可见任务行。
5. 已完成任务直接跳过。
6. 未完成任务点击进入。
7. 图文任务打开后等待随机秒数并关闭。
8. 视频任务播放完成后等待随机秒数并关闭。
9. 自动滚动成绩单，继续处理后续任务。

## 常见问题

### 运行后提示需要登录怎么办？

先执行：

```bash
npm start -- --headed
```

在打开的 Edge 中完成登录。登录状态会保存到 `.browser-profile`，之后再运行：

```bash
npm start
```

### 为什么没有浏览器窗口？

默认 `headless: true`，脚本会在后台运行，不显示浏览器窗口。如果想看到浏览器界面，运行：

```bash
npm start -- --headed
```

### 为什么仍然没有识别到任务？

脚本依赖页面中的文字和行结构。如果平台页面更新，可能需要调整：

- `taskTypeWords`
- `transcriptButtonText`
- `unpublishedText`

运行时终端会输出类似：

```text
当前屏任务行 10，已完成跳过 8，已处理跳过 0，待处理 2。
```

可以根据这个输出判断是没有识别到任务行，还是被完成状态过滤掉。

### 视频无法自动播放怎么办？

脚本会尝试调用播放器播放，并在暂停时继续重试。如果浏览器或平台限制自动播放，可以用调试模式观察：

```bash
npm start -- --headed
```

### 会抢前台吗？

默认不会。配置中 `headless: true` 且 `focusPages: false`。如果使用 `--headed`，系统打开可视化 Edge 时仍可能短暂切到前台，这是浏览器/系统行为。

### 会提交我的登录信息吗？

不会。`.browser-profile/` 已在 `.gitignore` 中忽略。不要把 `.browser-profile` 上传到 GitHub。

## 隐私与发布注意事项

发布到公开仓库前请确认：

- 不要提交真实课程 URL。
- 不要提交 `.browser-profile/`。
- 不要提交截图中包含姓名、学号、课程信息的图片。
- 不要提交浏览器缓存、Cookie 或账号信息。

本项目的 `.gitignore` 已默认忽略：

- `node_modules/`
- `.browser-profile/`
- 常见图片文件
- 日志文件

## License

MIT
