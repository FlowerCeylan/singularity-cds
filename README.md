# Singularity Turntable (`vinyl-player`) — Phase 1 MVP

一款面向个人发烧友的**超写实无损黑胶唱片机**桌面应用（基于 [AGENTS.md](./AGENTS.md) 与 `docs/` 架构方案实现 Phase 1 MVP，原生适配 macOS Apple Silicon / Intel）。

## 已实现的核心能力（Phase 1 MVP）

- **零原生 C++ 依赖（macOS 开箱即用）**：基于 **Node.js 22.13+** 内置 `node:sqlite`（WAL 模式），无需编译 `better-sqlite3` / `sqlite3` / `sharp`。
- **本地无损扫描与监听**：
  - 使用 `music-metadata` 提取真实采样率、位深、码率、编码与内嵌封面（SHA-1 去重原图缓存）。
  - 支持 **FLAC / WAV / ALAC (.m4a) / AIFF / MP3 / AAC / OGG / OPUS**。
  - **无标签 DAW 导出 WAV 兼容**：按父目录自动聚合为单张黑胶，自动识别 `cover.jpg` / `folder.png` / `front.jpg`，自动忽略 macOS `._*` AppleDouble 隐藏文件。
  - **自动分 A/B 面**：专辑总时长超过 22 分钟时自动按中点切分 Side A / Side B。
  - 跨平台可迁移路径：数据库仅存 `(root_id, relative_path)` POSIX 相对路径；数据默认保存在 macOS `~/Library/Application Support/vinyl-player`。
  - `chokidar` 增量监听目录变化。
- **全链路 HTTP `206 Partial Content` + CORS 音频流**：
  - `/api/stream/local/:id` 严格支持 `Range` 字节区间请求、`416` 越界处理与 `Access-Control-Allow-Origin: *`。
  - **ALAC / AIFF 自动无损转码**：检测到 Chromium 不原生支持的 ALAC 时，自动调用本机 `ffmpeg`（自动识别 Apple Silicon `/opt/homebrew/bin/ffmpeg`）实时转为无损 FLAC 流。
- **高保真黑胶唱机台面与物理交互**：
  - 双材质机身切换：**拉丝银铝（Technics SL-1200G / Braun Atelier）** 与 **缎面胡桃木（Thorens / Linn Sondek）**。
  - **零 React 重渲染 60/120fps 物理引擎**：`requestAnimationFrame` 直驱转盘角速度惯性（启动扭矩爬坡 + 停止惯性滑行）、石英频闪点漂移与唱臂实时同步。
  - **唱片架拖拽上盘（`@dnd-kit/core`）** + **按住唱头手动落针 Scrubbing**（自动 80ms 淡出 / 120ms 淡入）+ 轨道等比例可视沟槽分割环。
  - **Pure Direct 纯直通 Web Audio 信号链** + **双声道 IEC 60268-17 模拟 VU 表** + 实时音质监视器。
  - **macOS 原生 Finder 选目录**：在曲库弹窗中一键唤起系统原生文件夹选择器。

---

## macOS 快速启动指南

### 1. 环境准备

需要 **Node.js >= 22.13.0** 与 **pnpm**（如需播放本地 ALAC `.m4a` 文件，建议同时安装 `ffmpeg`）：

```bash
# 使用 Homebrew 安装 Node 22、pnpm 与可选的 ffmpeg
brew install node@22 pnpm ffmpeg

# 若 `node -v` 仍不是 22.x，将 Homebrew 的 node@22 加入 PATH（Apple Silicon）
echo 'export PATH="/opt/homebrew/opt/node@22/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

### 2. 开发模式运行（前后端热更新）

```bash
pnpm install
pnpm dev
```

浏览器打开：`http://127.0.0.1:5173`（Vite 会自动将 `/api` 代理至本地 Fastify 服务 `http://127.0.0.1:3001`）。

### 3. 一键双击启动（生产单端口模式）

编译后由 Fastify 直接托管前后端在 `http://127.0.0.1:3001`，也可直接在 Finder 中双击：

```bash
./scripts/start-macos.command
```

> 首次在 Finder 中双击 `.command` 文件如遇权限提示，可先执行 `chmod +x scripts/start-macos.command`。

---

## 快捷键

- `Space`：Start / Stop 转盘启停
- `L`：抬起 / 放下唱臂液压杆（Cue Lever）
- **按住唱头拖动**：手动落针定位任意曲目与时间点

---

## 目录结构

```text
├── AGENTS.md                       # Antigravity 全局规则与不变量
├── .agents/rules/                  # 3D/物理与后端/音频作用域规则
├── docs/                           # 架构、物理数学、插件清单与 5 阶段路线图
├── packages/shared/                # 共享 TypeScript 契约与 Zod Schema
├── apps/server/                    # Node.js 22 + Fastify + node:sqlite 后端
├── apps/web/                       # React 19 + Vite + @dnd-kit + Web Audio 前端
└── scripts/start-macos.command     # macOS 一键启动脚本
```

## 验证命令

```bash
# 类型检查与代码规范
pnpm typecheck
pnpm lint

# 后端与物理数学核心单测（Node 22 原生 node:test，无需外部依赖）
node --test tests/core.test.ts

# 验证 HTTP 206 Range 流式传输与 CORS
curl -i -H "Range: bytes=0-1023" http://127.0.0.1:3001/api/stream/local/<trackId>
```