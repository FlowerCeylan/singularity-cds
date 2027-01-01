# Singularity Turntable (`vinyl-player`) — macOS Desktop App

一款面向个人发烧友的**超写实 3D 拟物高保真黑胶唱片机**桌面应用（原生独立 macOS Electron 窗口，无浏览器地址栏）。

## 核心能力

- **超写实 3D 拟物实机（Three.js + R3F + Drei）**：
  - 按 **Technics SL-1200G / Thorens** 真实比例建模：可切换**拉丝银铝 / 缎面胡桃木**底座、4 排频闪测速点铝转盘、红橙色频闪灯、各向异性 GGX“蝴蝶结”反光 180g 唱片沟槽、纸质中心标（支持 3D A/B 面翻转）、S 型镀铬唱臂与移动磁铁唱头、可开合透明亚克力防尘盖，以及 3 组摄影机机位（3/4 实机视角 / 俯视落针 / 唱针微距）。
  - **McIntosh / Luxman 风格拟物前级面板**：金属推键、滚花铝制旋转电位器（Output / Warmth / Crackle）、双声道暖色背光 IEC 60268-17 模拟 VU 表、机械开关与落针 Foley 拟音、可选模拟暖声/黑胶底噪与尾槽循环（默认保持 Pure Direct 纯直通无染色）。
- **网易云音乐 VIP 登录与云端压片同步**：
  - 基于严格隔离在后端 `apps/server/src/adapters/netease/` 的 `@mf-creations/neteasecloudmusicapi`，支持 **App 扫码登录**与 **MUSIC_U Cookie 导入兜底**（本机 `chmod 600` 安全保存）。
  - 一键同步「我喜欢的音乐」、歌单（超 12 首自动压制为 Disc 1/2 并分 A/B 面）与收藏专辑，支持 Hi-Res / SQ 无损 FLAC 音质偏好、30s 试听标记提示以及带 HTTP `206 Partial Content` + 403 自动刷新的 CORS 音频代理。
- **本地无损曲库（零原生 C++ 依赖）**：
  - 基于 Node.js 22.13+ 内置 `node:sqlite`（WAL 模式），支持 FLAC / WAV（含无标签 DAW 导出目录）/ ALAC (.m4a, `ffmpeg` 实时无损转码) / AIFF / MP3 / AAC，支持 macOS 原生 Finder 选目录与 `chokidar` 实时增量监听。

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

### 2. 直接启动 macOS 桌面 App（独立窗口，无浏览器）

```bash
pnpm install
pnpm app
```

或者直接运行 / 在 Finder 中双击一键启动脚本（会自动安装依赖、编译并直接弹出原生 macOS 桌面 App 窗口）：

```bash
./scripts/start-macos.command
```

> 首次在 Finder 中双击 `.command` 文件如遇权限提示，可先执行 `chmod +x scripts/start-macos.command`。
> 如需前端热更新开发调试，仍可运行 `pnpm dev`。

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