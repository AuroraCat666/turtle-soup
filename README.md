<p align="center">
  <img src="docs/images/seal.png" width="48" alt="海龟汤档案室标志">
</p>
<h1 align="center">Turtle Soup · 海龟汤推理档案室</h1>
<p align="center">一张从没写过字的白纸，为什么让人读懂了父亲的信？</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-38845c">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-33769d">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-3-405365">
  <a href="#theme"><img alt="终末地风格主题" src="https://img.shields.io/badge/UI-Endfield-fffa00"></a>
  <a href="LICENSE"><img alt="GPL 3.0" src="https://img.shields.io/badge/License-GPL--3.0-405365"></a>
</p>
<p align="center">
  <a href="https://turtle.firelight.asia/"><b>在线游玩</b></a> ·
  <a href="#theme">终末地主题</a> · <a href="#play">开始推理</a> ·
  <a href="#community">好友与投稿</a> · <a href="#install">自行部署</a> ·
  <a href="#config">配置</a> · <a href="https://github.com/AuroraCat666/turtle-soup/issues">反馈问题</a>
</p>

---

海龟汤是一款多人情境推理游戏。房主挑一段离奇的故事，玩家轮流提出能用“是”或“不是”回答的问题，最后把线索拼成完整的故事。内置 29 道带封面的汤面，支持房主裁判和 AI 裁判。

> **这是一个 Vibe Coding 项目。** 代码、界面和插画制作中使用了 AI 辅助，欢迎带着复现步骤、截图或改进建议一起迭代。

<a id="theme"></a>
## 终末地主题

![浅色大厅，左侧为实心与空心组合的标题，右侧为阅览室插画，下方是可搜索的编号档案](docs/images/lobby.png)

全站沿用 [Endfield UI Skill](https://github.com/hhikr/endfield-ui-skill) 的工业手册风格。大厅把插画放进切角画框，档案按真实题号排列。亮黄标出当前位置和选中的筛选条件，细线和斜纹区分操作区与阅读区。

首次访问跟随系统外观。点击导航栏的 **切换深浅** 即可切换主题，浏览器会记住选择。对局中也可以在汤面栏底部切换。系统开启“减少动态效果”后，滚动的题目条可手动横向浏览。

<p align="center">
  <img src="docs/images/preview-mobile.png" width="30%" alt="深色手机汤面预览">
  <img src="docs/images/room-mobile.png" width="30%" alt="浅色手机推理房间">
  <img src="docs/images/friends-mobile.png" width="30%" alt="深色手机好友私聊">
</p>

<a id="play"></a>
## 开始推理

1. 访客可以浏览汤面。注册或登录后，选中一题，在预览页点击 **用这道汤开房**。
2. 选择裁判方式，按需开启 4 位数字密码。把房间码或邀请链接发给朋友，也可以直接邀请好友。
3. 玩家在推理记录中提问，结合提示和已公布的关键点，在 **故事推理** 中提交完整猜想。
4. 裁判给出完成度并决定是否结束。结束后本局参与者可以查看汤底和问答记录。

![深色对局，左侧可查阅汤面、线索和关键点，右侧记录提问与判定](docs/images/room.png)

| 玩法 | 谁回答问题 | 房主可以做什么 |
| --- | --- | --- |
| 房主裁判 | 房主逐条判定，并评审玩家提交的故事 | 查看汤底和未公布的关键点，通过“给出提示”发布最多 20 字的提示 |
| AI 裁判 | AI 回答问题并评估故事完成度 | 和朋友一起推理，管理成员，决定何时公布关键点 |

两种模式都由房主公布关键点。玩过的题目仍可开房担任裁判。房主主动退出会关闭房间。

<a id="community"></a>
## 好友与投稿

在 **好友** 中用用户名添加朋友，通过申请后可以私聊。对局中展开 **邀请好友** 发出邀请，好友接受或拒绝后，邀请人会收到提示。

![好友列表与私聊](docs/images/friends.png)

登录后在大厅选择 **投稿汤面**，填写标题、汤面和汤底，可选填关键点和封面。管理员审核后，投稿人会在 **系统消息** 收到结果。通过的作品在大厅标注来源和上传人。

<details>
<summary>查看登录、个人主页、投稿和管理后台截图</summary>

### 登录与注册

![深色登录页](docs/images/login.png)

### 个人主页

![个人主页的头像、背景、局数和游玩历史](docs/images/profile.png)

### 投稿

![投稿历史与新汤面表单](docs/images/submit.png)

### 管理后台

![管理后台中的汤库和运行概况](docs/images/admin.png)

</details>

以上截图来自独立演示数据库，使用测试账号和房主裁判，不含线上玩家数据。

<a id="install"></a>
## 快速开始

使用 **Node.js 22** 和 npm。

```bash
git clone https://github.com/AuroraCat666/turtle-soup.git
cd turtle-soup
cp .env.example .env
npm ci
npm run build
npm start
```

Windows PowerShell 中用 `Copy-Item .env.example .env` 复制配置模板。打开 [http://localhost:3000](http://localhost:3000) 进入大厅。同一局域网的其他设备可以访问启动时打印的局域网地址。

房主裁判模式开箱可用。要开启 AI 裁判或使用后台，先在 `.env` 中填入相应配置。

### 使用 Docker

复制 `.env.example` 为 `.env` 后，在项目根目录运行以下命令。

```bash
docker compose up -d --build
```

默认对外端口为 `3000`。SQLite 数据和 AI 日志保存在 Compose 命名卷 `turtle-data` 中。

<a id="config"></a>
## 配置

| 环境变量 | 用途 |
| --- | --- |
| `HOST`、`PORT` | 监听地址和端口，默认 `0.0.0.0:3000`。仅本机使用时可将 `HOST` 设为 `127.0.0.1`。 |
| `DATA_DIR` | SQLite 数据和 AI 日志目录，默认 `./data`。 |
| `INITIAL_ADMIN_USERNAME`、`INITIAL_ADMIN_PASSWORD` | 首次启动时创建管理员账号，之后访问 `/admin` 登录。 |
| `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` | 启用 AI 裁判所需的 OpenAI 兼容接口地址、密钥和模型。接口地址填到 `/v1`。 |
| `TRUST_PROXY_HOPS` | 可信反向代理层数，直连时保持默认值 `0`。 |

只在部署环境的 `.env` 或环境变量中填写真实密钥和管理员密码。

## 开发与测试

前端使用 React、TypeScript 和 Vite，后端使用 Express 和 SQLite，对局通过 SSE 同步。

安装依赖后，分别在两个终端运行 `npm run dev:server` 和 `npm run dev:web`。开发页面默认在 [http://localhost:5173](http://localhost:5173)，Vite 将 `/api` 请求代理到本机 `3000` 端口。

```bash
npm run typecheck  # TypeScript 检查
npm test           # 后端测试
npm run test:browser  # 构建前端并运行 Playwright 流程测试
```

浏览器测试使用 Chromium 系浏览器。Windows 会尝试使用本机 Edge，也可通过环境变量 `BROWSER_EXECUTABLE` 指定浏览器可执行文件。

## 反馈与贡献

发现问题时，可以在 [GitHub Issues](https://github.com/AuroraCat666/turtle-soup/issues) 提供复现步骤、预期结果和实际结果。欢迎提交 Pull Request。

## 主题来源与许可证

项目采用 [GNU General Public License v3.0](LICENSE)（GPL-3.0）。

主题基于 [hhikr/endfield-ui-skill](https://github.com/hhikr/endfield-ui-skill/tree/09b4d981c99a7ed76344b60225416e7a99320fdf) 的网页套件、等高线和动效。Saira 字体随项目自托管，遵循 [SIL Open Font License 1.1](web/public/fonts/Saira-OFL.txt)。本项目与《明日方舟：终末地》官方无关联，界面没有使用游戏官方素材。
