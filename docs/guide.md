# Studio Planner 0.7.0 Beta 6 使用与开发指南

[返回项目首页](../README.md)

面向手办 / 盲盒模型设计团队的 Windows 桌面排期软件（Electron + React + TypeScript + SQLite）。

## 局域网协作测试版

v0.7.0-beta.6 支持实时协作、历史回滚、SKU 送审、批量排期与工作簿导入导出。管理员在 Windows 主机上共享当前排期，通过一次性邀请让同事一起编辑。默认使用单机模式。操作步骤、权限、备份和冲突处理见 [局域网协作试用指南](../LAN.md)。

开发时运行 \`npm.cmd run test:team\` 可构建并启动两个隐藏的 Electron 实例，在本机回环地址和临时数据库上验证双端同步。请确保 TCP 47823 未被占用。

## 首次使用与助手

左侧工具栏集中了搜索、工作台、通知、撤销和重做。左下角「小拍」打开助手。协作时，在线成员和光标共享开关显示在顶栏下方。

时间轴左上角标出成员工时统计的起止日期，以日期列中心是否可见为准。横向滚动停止后，头像圆环、已排工时和超负荷天数随之更新。筛选单个项目时依然计入成员的其他工作，悬停成员栏可查看完整 15 周汇总。看板与项目库的进度条表示已排工时占计划工时的比例，生产阶段由项目状态标注。

点左侧「练习」可在独立示例中练习放置卡片和补齐工时。需要协作时，在「协作」中选择「邀请同事」或「我有邀请」。排期工作台默认收起，已保存的开合状态优先。缩放与行高在「视图选项」中，操作历史及导入与导出在「更多」中。

小拍助手支持本机排期体检、可选的模型问答和按次开启的只读 MCP。使用范围和接入步骤见 [使用指南](../LAN.md)。执行 `npm.cmd test` 可验证脱敏、日期边界、只读工具和令牌撤销。验证官方 SDK 互通时，在仓库目录先执行 `npm.cmd install --prefix release/design-check/mcp-validation --ignore-scripts --no-audit --no-fund @modelcontextprotocol/sdk@1.32.2`，构建后执行 `node scripts/team-smoke.cjs --check-mcp`。测试需要本机端口 47823 和 47824 可用。

## 设置与关于

- 「排期规则」可预览新增成员的标准周工时。修改默认值后，已有成员仍保留各自的工时。
- 「数据与备份」显示本机数据库、附件和备份目录。点击「立即备份」可保存数据库和项目图片，示例数据仅可在空白单机工作区加载。
- 「关于」可检查更新、访问开发者 [chankamman](https://github.com/chankamman-dev) 的 GitHub 和 [X 主页](https://x.com/chankamman1)、查看项目源码或反馈问题。团队成员可从顶栏直接打开「关于」。

## 界面与图标

顶栏的小拍显示工作区日期，悬停眨眼，点击翻页。系统开启减少动态效果后，应用会关闭过渡动画。时间轴默认在空间足够时从本周一开始展示。

日历图标由 `src/renderer/src/paipai.svg` 统一生成。修改后运行 `node scripts/generate-icon.mjs` 更新 Windows 图标。运行 `npm.cmd run preview:design` 在独立临时工作区载入示例，输出界面截图和可交互的 `release/design-check/paipai.html`。

## 核心功能

### 1. 四种互补视图（共享同一本机 SQLite 数据库）
- **人员时间轴（主视图）**：
  - 跨月连续横向滚动资源甘特图，顶部固定「年月 + 日期/星期」双层表头与今日高亮列。
  - 支持 **周 / 双周 / 月 / 季度** 档位、缩放滑块、**`Ctrl + 滚轮` 围绕光标平滑缩放**（CSS 变量 `--dw` 驱动零重绘缩放）与 **自适应视口**。
  - **可收起的左侧「项目排期池」**：支持一键收起为贴边展开条，卡片展示等级、进度、SKU 及送审/截止/红蜡节点；直接将卡片拖入右侧成员行即可排期或添加多人协作。
  - **直觉式拖拽操控**：左右拖动条体改期、上下跨行拖给他人改派、拖动条体两端拉长或缩短工期、空白区横拉框选新建项目，所有拖拽均支持左侧一键「撤销」。
  - **排期条快捷备注与协作**：悬停排期条可直接点击 **`备注`** 补充阶段标签（如 `模型R1反馈修改`）或点击 **`+ 协作`** 快速加人。
  - **底部信息区**：内置「舒适 / 紧凑」行密度切换、「团队每日总负荷」汇总行与可折叠的「进行中排期项目总览」视觉卡槽。
- **项目甘特图**：按项目为行，直观展示跨月总工期、多位协作成员子条、红线截止日与关键里程碑节点。
- **进度看板**：按研发阶段 5 列分组呈现大封面图卡片，支持**跨列拖拽直接更新项目进度**。
- **项目库**：高密度结构化表格，支持按关键字、进度、IP、成员与「仅看未排满/待定」筛选。

### 2. 单项目多人协作 & SKU 客观工时/交期评估
- **8 小时标准工作日**：默认每人每日 8h（480 分钟，0.5 小时步长，内部整数分钟计算，支持按成员单独调整）。
- **SKU 客观需求估算**：支持 `SKU 款数 × 单款标准工时`（内置雕像化 40h / 长型体·搪胶毛绒 32h / 可爱捏 24h / 萌粒 16h 预设）自动算出客观总工时，拖拽改期绝不覆盖需求总量。
- **独立截止日 & 关键节点（Milestones）**：将项目硬截止日、R1/R2 送审、红蜡下放等节点从个人排期条中解耦，自动输出「人力与交期客观评估」（剩余工作日上限、缺口人天/款数、单人预计顺延日期与建议最少协作人数），支持一键分配协作成员补齐缺口。

### 3. 离线参考图附件（自动缩略图缓存）
- 编辑项目时支持 **点击选图、拖入图片文件、直接 `Ctrl + V` 粘贴截图**。
- 原图离线保存在 `%APPDATA%\Studio Planner\attachments\`，主进程通过 Electron 原生 `nativeImage` 自动生成轻量缩略图（`attachments/thumbs/`）供各视图流畅加载，点击图片仍可打开高清大图灯箱预览。

---

## 项目目录结构

```text
studio-planner/
├─ build/                    # 应用图标（icon.ico / icon.png）
├─ scripts/                  # 构建辅助脚本（图标生成）
├─ src/
│  ├─ main/                  # Electron 主进程（SQLite 数据库、附件缩略图、IPC、窗口管理）
│  ├─ preload/               # 安全隔离 Preload 桥接（contextIsolation + sandbox）
│  ├─ shared/                # 纯函数领域层（日期/时区、排期引擎、可行性评估、时间轴计算及单元测试）
│  └─ renderer/              # React + TypeScript 桌面界面（四视图、项目抽屉、人员/设置弹窗、灯箱）
├─ electron.vite.config.ts   # electron-vite 构建配置
├─ electron-builder.yml      # Windows x64 NSIS 打包配置
├─ vitest.config.mts         # 单元测试配置
└─ package.json / package-lock.json
```

---

## 本地开发

环境要求：**Node.js v22 LTS**（直接使用 Electron 内置 Node 运行时的原生 `node:sqlite`，无需 Visual Studio C++ 编译环境）。

> Windows PowerShell 如受执行策略限制无法直接调用 `npm`，请使用 `npm.cmd`。

```powershell
# 1. 安装依赖
npm.cmd install

# 2. TypeScript 类型检查
npm.cmd run typecheck

# 3. 运行单元测试（日期、多人排期、SKU 交期评估、时间轴拖拽、SQLite 持久化）
npm.cmd test

# 4. 开发模式启动（使用独立的 Studio Planner Dev 数据库）
npm.cmd run dev

# 5. 构建 Windows x64 完整 NSIS 安装包
npm.cmd run build:win
```

---

## 安装与更新

从 [GitHub Releases](https://github.com/chankamman-dev/studio-planner-public/releases) 下载 Windows x64 安装包。应用启动后会检查更新，也可以在「设置 → 关于 → 检查更新」手动检查。确认后下载，下载完成后可选择立即重启安装或稍后处理。

正式版数据位于 `%APPDATA%\Studio Planner`。手动备份前先退出应用，再复制 `studio-planner.sqlite` 和 `attachments`。公开仓库不保存实际项目、人员或附件。

发布新版本时提升 `package.json` 和锁文件中的版本号，运行 `npm.cmd run build:win`，以 `v<版本号>` 创建 GitHub Release 并一并上传安装程序、`latest.yml` 和 `.blockmap`。上传完毕后再公开发布。当前安装包未进行 Authenticode 签名，更新来源为此仓库的 HTTPS Releases，下载时校验发布清单中的 SHA-512。
