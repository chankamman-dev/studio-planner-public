<p align="center">
  <img src="docs/showcase/cover.png" width="100%" alt="Studio Planner · 手办与盲盒设计团队的项目排期工具">
</p>

<p align="center">
  <a href="https://github.com/chankamman-dev/studio-planner-public/releases/download/v0.6.0/Studio-Planner-Setup-0.6.0-x64.exe"><img src="docs/showcase/download.png" width="28%" alt="下载 Studio Planner 0.6.0 · Windows x64"></a>
  &nbsp;
  <a href="#quick-start"><img src="docs/showcase/start.png" width="19%" alt="快速上手"></a>
  &nbsp;
  <a href="#beta"><img src="docs/showcase/beta.png" width="19%" alt="协作预览"></a>
</p>

<p align="center">
  <strong>开发版 v0.8.0 Beta 2</strong> · 上方下载为 <a href="https://github.com/chankamman-dev/studio-planner-public/releases/tag/v0.6.0">0.6.0 正式版</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/showcase/dark.png">
  <img src="docs/showcase/timeline.png" width="100%" alt="人员时间轴，展示五位设计师的两周排期、待排卡片和每日团队负荷">
</picture>

## 一张排期表，四种看法

从头雕、拆件到送审和红蜡下放，**人员时间轴**告诉你谁还有空档。切到项目视角，可以核对交期、跟进返修，或找出还没排满的款式。

| [项目甘特](docs/showcase/gantt.png) | [进度看板](docs/showcase/board.png) | [项目库](docs/showcase/projects.png) |
| :--- | :--- | :--- |
| [![按项目对照工期、送审节点和截止日](docs/showcase/gantt.png)](docs/showcase/gantt.png) | [![按研发阶段排列的项目卡片](docs/showcase/board.png)](docs/showcase/board.png) | [![项目列表和待排人天](docs/showcase/projects.png)](docs/showcase/projects.png) |
| 对照工期和截止线，检查送审前还剩几天。 | 拖动卡片更新进度，查看哪些款式还在修改。 | 按 IP、成员或进度筛选，核对计划和已排人天。 |

<a name="quick-start"></a>

## 快速上手

1. **建好团队**　在「人员管理」添加设计师。标准产能为每天 8 小时，有需要再单独调整。
2. **新建项目**　填好名称并确认负责人即可保存。需要估算时，展开「按款数估算」。
3. **排进时间轴**　在「排期分工」选择成员、开始日期和预计工作天数，确认预计完成日期后保存。也可以直接拖动待排项目到时间轴，或框选日期再点「采用排期」。

> **想先试一试？** 点击左侧「练习」，在独立示例中练习排期，不影响团队项目。本文配图使用虚构数据，点击图片可放大查看。

### 0.8 的新操作

| [项目概览](docs/showcase/overview.png) | [排期分工](docs/showcase/team.png) |
| :--- | :--- |
| [![用一页查看封面、截止日期和下一节点](docs/showcase/overview.png)](docs/showcase/overview.png) | [![74 人天的排期汇总为两行分工](docs/showcase/team.png)](docs/showcase/team.png) |
| 点击项目名称、进度、负责人或日期就能修改。 | 按成员和阶段调整，工作量统一用人天显示。 |

| [项目日期标记](docs/showcase/markers.png) | [剪刀工具](docs/showcase/scissors.png) |
| :--- | :--- |
| [![同一天，两个项目各有一条不同的备注](docs/showcase/markers.png)](docs/showcase/markers.png) | [![在排期条上预览切点和两段的人天](docs/showcase/scissors.png)](docs/showcase/scissors.png) |
| 按 **M**，点击项目条上的某一天，选颜色、写备注。同项目的成员共享这条标记。 | 按 **C**，点击排期条。当天归右段，可以单独拖动。按 **Esc** 退出，**Ctrl+Z** 撤销。 |

- **主栏滚轮** 在「季度」右边。左右拖动或滚动鼠标滚轮即可缩放，按住 **Shift** 细调，双击自适应窗口。
- **右键排期条** 可改派、追加阶段、修改备注或取消这段排期。悬停先看项目摘要。
- **Ctrl+K** 搜索项目和操作，也能查看本周交付与超负荷成员。**F8** 切换专注模式。
- 在「设置 → 外观与动效」选择主题、强调色和动效，也能试听或关闭滚轮音效。偏好保存在这台电脑上。

<a name="beta"></a>

## 协作预览

在同一办公室网络内，管理员点击「协作 → 邀请同事」，选择主机地址，开启共享并生成一次性邀请。成员选择「我有邀请」，粘贴邀请后即可共同编辑项目。

| [局域网协作](docs/showcase/collaboration.png) | [小拍助手](docs/showcase/assistant.png) |
| :--- | :--- |
| [![邀请同事和加入工作区的入口](docs/showcase/collaboration.png)](docs/showcase/collaboration.png) | [![本周可用产能、临期项目和负荷检查](docs/showcase/assistant.png)](docs/showcase/assistant.png) |
| 查看谁正在编辑，遇到冲突可对照变更，必要时回滚历史版本。 | 本机检查产能与交期。模型问答和只读 MCP 接入需要手动开启。 |

[查看协作与助手指南](LAN.md)　·　[对比正式版](https://github.com/chankamman-dev/studio-planner-public/compare/main...codex/lan-collaboration)

## 使用与开发

Windows 上可以创建独立的 [开发版桌面快捷方式](docs/guide.md#实时开发版)。双击启动后，本地界面改动会自动刷新，测试数据与安装版分开保存。编辑项目或填写标记备注时，主进程重启和预加载重载会等到你保存或放弃草稿。

[使用详解](docs/guide.md)　·　[开发、测试与打包](docs/guide.md#本地开发)　·　[提交问题](https://github.com/chankamman-dev/studio-planner-public/issues)

<details>
<summary>数据保存在哪里？如何备份和更新？</summary>

正式版数据保存在 <code>%APPDATA%\Studio Planner</code>。备份前先退出应用，再复制整个目录。请把备份留在自己的设备上。

可从「设置 → 关于 → 检查更新」获取新版本。当前安装包未签名，请从本仓库的 [Releases](https://github.com/chankamman-dev/studio-planner-public/releases) 下载。

</details>
