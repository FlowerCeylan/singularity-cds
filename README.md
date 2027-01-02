# Singularity Turntable (`vinyl-player`) — macOS & Windows Desktop App

一款面向个人发烧友的**程序化 3D 拟物高保真黑胶唱片机**桌面应用（原生独立 macOS / Windows Electron 窗口，无浏览器地址栏）。

## 核心能力

- **程序化 3D 拟物实机（Three.js + R3F + Drei）**：
  - 按 **Technics SL-1200G / Thorens** 真实比例建模：可切换**拉丝银铝 / 缎面胡桃木**底座、4 排频闪测速点铝转盘、红橙色频闪灯、各向异性 GGX“蝴蝶结”反光 180g 唱片沟槽、纸质中心标（支持 3D A/B 面翻转）、S 型镀铬唱臂与移动磁铁唱头、可开合透明亚克力防尘盖，以及 3 组摄影机机位（3/4 实机视角 / 俯视落针 / 唱针微距）。
  - **McIntosh / Luxman 风格拟物前级面板**：金属推键、滚花铝制旋转电位器（Output / Warmth / Crackle）、双声道暖色背光 IEC 60268-17 模拟 VU 表、机械开关与落针 Foley 拟音、可选模拟暖声/黑胶底噪与尾槽循环（默认保持 Pure Direct 纯直通无染色）。
- **网易云音乐 VIP 登录与云端压片同步**：
  - 基于严格隔离在后端 `apps/server/src/adapters/netease/` 的 `@mf-creations/neteasecloudmusicapi`，支持 **App 扫码登录**与 **MUSIC_U Cookie 导入兜底**（凭证仅存本机数据目录；macOS/Linux 自动设置 `chmod 600`，Windows 依赖系统用户目录权限）。
  - 串行低频同步「我喜欢的音乐」、歌单（超 12 首或 44 分钟自动压制为多张黑胶碟并分 A/B 面）与收藏专辑；为避免触发上游风控，默认同步上限为前 12 个歌单、每单 48 首、前 12 张收藏专辑（同步结果会提示截断情况，亦可通过环境变量 `VINYL_NETEASE_MAX_PLAYLISTS` / `VINYL_NETEASE_MAX_TRACKS_PER_PLAYLIST` / `VINYL_NETEASE_MAX_ALBUMS` 适度调整）。支持 Hi-Res / SQ 无损 FLAC 音质偏好、30s 试听标记提示以及带 HTTP `206 Partial Content` + 403 自动刷新的音频代理。
- **本地无损曲库（零原生 C++ 依赖）**：
  - 基于 Node.js 22.13+ 内置 `node:sqlite`（WAL 模式），支持 FLAC / WAV（含无标签 DAW 导出目录）/ ALAC (.m4a) / AIFF / MP3 / AAC；Electron 不原生支持的格式通过 `ffmpeg` 按需无损转码为本地磁盘缓存 FLAC（默认上限 512MB，LRU 自动清理），完整支持 HTTP `206 Partial Content` 与黑胶沟槽落针定位。支持 macOS 原生 Finder 选目录与 `chokidar` 实时增量监听。

---

## Windows & macOS 快速启动与即时测试

### 1. 环境准备（Node.js >= 22.13.0）

**macOS**：
```bash
brew install node@22 pnpm ffmpeg
echo 'export PATH="/opt/homebrew/opt/node@22/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

**Windows**（PowerShell）：
```powershell
winget install OpenJS.NodeJS.LTS Gyan.FFmpeg
corepack enable pnpm
```

### 2. 双平台一键启动桌面 App（独立窗口，无浏览器）

- **macOS**：双击或运行 `./scripts/start-macos.command`
- **Windows**：双击或运行 `scripts\start-windows.bat`
- **跨平台命令行**：`pnpm install && pnpm app`

### 3. 即时热更新测试（改代码秒级刷新）

- **桌面窗口热重载**（Windows / macOS 通用）：
  ```bash
  pnpm dev:app
  ```
  自动同时启动 Fastify + Vite HMR + Electron 原生桌面窗口，修改 UI 或 3D 场景秒级生效。
- **局域网双机即时互测**（Mac 改代码，Windows / 手机实时看效果）：
  ```bash
  pnpm dev:lan
  ```
  另一台设备浏览器打开 `http://<主机局域网IP>:5173` 即可同步热更新。（注意：默认模式仅允许本机 `127.0.0.1` / `localhost` 访问 API；`dev:lan` 会放宽至私有局域网来源，请勿在公共 Wi-Fi 等不可信网络中开启。）

---

## 快捷键

- `Space`：Start / Stop 转盘启停
- `L`：抬起 / 放下唱臂液压杆（Cue Lever）
- **按住 3D 黑胶沟槽拖动**：手动落针定位任意曲目与时间点

---

## 目录结构

```text
├── .github/workflows/ci.yml        # GitHub Actions Windows + macOS 双系统自动测试
├── AGENTS.md                       # Antigravity 全局规则与不变量
├── .agents/rules/                  # 3D/物理与后端/音频作用域规则
├── docs/                           # 架构、物理数学、插件清单与 5 阶段路线图
├── packages/shared/                # 共享 TypeScript 契约与 Zod Schema
├── apps/server/                    # Node.js 22 + Fastify + node:sqlite 后端
├── apps/web/                       # React 19 + Three.js + R3F + Web Audio 前端
├── apps/desktop/                   # Electron 原生桌面外壳（macOS / Windows）
└── scripts/                        # start-macos.command / start-windows.bat / dev-app.mjs
```

## 自动化测试与双平台 CI

仓库已配置 [ci.yml](.github/workflows/ci.yml)，每次推送至 `main` 或发起 PR 时会自动在 **`macos-latest`** 与 **`windows-latest`** 并行运行全套验证：

```bash
pnpm typecheck    # 全仓严格 TypeScript 类型检查
pnpm lint         # ESLint 规范检查
pnpm test         # 核心单测（Range 206、A/B 面、node:sqlite、VU 物理、网易云解析）
pnpm build        # 全量构建 shared / server / web
pnpm test:e2e     # 真实 Fastify 服务 E2E（WAV 扫描、封面缓存、HTTP 206/416/CORS）
pnpm test:smoke   # 真实 Electron 桌面窗口冒烟测试
```
