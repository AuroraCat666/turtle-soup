# 海龟汤 · 推理档案室

可自行部署的多人海龟汤游戏。一个人主持，其他人根据汤面提问、整理线索，再尝试还原故事。适合朋友聚会，也可以在同一个局域网里开房游玩。

> **这是一个 Vibe Coding 项目。** 项目使用 AI 辅助编程与迭代，欢迎通过 Issue 和 Pull Request 反馈或改进。

## 玩法与功能

- **选题开房**：搜索、收藏或随机选择汤面，登录后创建房间。通过房间码或邀请链接加入，也可以设定 4 位数字的房间密码。
- **两种裁判**：房主裁判可查看汤底、回答问题、发布提示并公布关键点。配置 AI 后，也可以让 AI 回答问题和评审玩家提交的故事。
- **对局记录**：问答和线索实时同步，本局参与者可在结束后复盘。玩过的汤仍可开房担任房主裁判。
- **玩家与社区**：个人档案、好友申请、私聊、房间邀请、带封面的汤面投稿。管理员可审核投稿，并管理用户、房间与汤库。

## 快速开始

游戏源码位于 [Gitea 仓库](https://git.yuncishu.xyz/yuncishu/turtle-soup)。使用 **Node.js 22** 和 npm。

```bash
git clone https://git.yuncishu.xyz/yuncishu/turtle-soup.git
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

## 许可证

项目采用 [GNU General Public License v3.0](LICENSE)（GPL-3.0）。
