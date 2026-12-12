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
  <a href="https://github.com/chankamman-dev/studio-planner-public/releases/tag/v0.6.0">v0.6.0 正式版</a> · Windows x64 · 离线使用 · <a href="https://github.com/chankamman-dev/studio-planner-public/releases">版本记录</a>
</p>

![人员时间轴，展示五位设计师的两周排期、待排卡片和每日团队负荷](docs/showcase/timeline.png)

## 一张排期表，四种看法

从头雕、拆件到送审和红蜡下放，**人员时间轴**告诉你谁还有空档。切到项目视角，可以核对交期、跟进返修，或找出还没排够工时的款式。

| [项目甘特](docs/showcase/gantt.png) | [进度看板](docs/showcase/board.png) | [项目库](docs/showcase/projects.png) |
| :--- | :--- | :--- |
| [![按项目对照工期、送审节点和截止日](docs/showcase/gantt.png)](docs/showcase/gantt.png) | [![按研发阶段排列的项目卡片](docs/showcase/board.png)](docs/showcase/board.png) | [![项目列表和剩余工时](docs/showcase/projects.png)](docs/showcase/projects.png) |
| 对照工期和截止线，检查送审前还剩几天。 | 拖动卡片更新进度，查看哪些款式还在修改。 | 按 IP、成员或进度筛选，核对计划和已排工时。 |

<a name="quick-start"></a>

## 快速上手

1. **建好团队**　安装 [Windows x64 正式版](https://github.com/chankamman-dev/studio-planner-public/releases/tag/v0.6.0)，在「人员管理」添加设计师，填写每人每天可用的工时。
2. **估算工作量**　新建项目，填入款数和单款工时。例如 6 款 × 24 小时，共需 144 小时。再设置送审节点和截止日。
3. **排进时间轴**　把待排项目拖到成员对应的日期。拖动两端调整工期，若还有缺口，打开项目添加分工。

> **想先试一试？** 空白工作区可以加载 3 人、4 个项目的示例。本文配图使用虚构数据，点击图片可放大查看。

<a name="beta"></a>

## 协作预览

**[v0.7.0 Beta 4 开发分支](https://github.com/chankamman-dev/studio-planner-public/tree/codex/lan-collaboration)** 支持办公室局域网共享。管理员从一台 Windows 电脑邀请成员，同事可以共同编辑项目，查看谁正在修改同一份排期。

测试版还增加了逐款送审记录、批量改派、Excel 导入导出和小拍助手。模型问答与只读 MCP 接入均需手动开启。上方的 **0.6.0 安装包**提供本机版功能。

[查看协作与助手指南](https://github.com/chankamman-dev/studio-planner-public/blob/codex/lan-collaboration/LAN.md)　·　[对比两个版本](https://github.com/chankamman-dev/studio-planner-public/compare/main...codex/lan-collaboration)

## 使用与开发

[使用详解](docs/guide.md)　·　[开发、测试与打包](docs/guide.md#本地开发)　·　[提交问题](https://github.com/chankamman-dev/studio-planner-public/issues)

<details>
<summary>数据保存在哪里？如何备份和更新？</summary>

正式版数据保存在 <code>%APPDATA%\Studio Planner</code>。备份前先退出应用，再复制整个目录。请把备份留在自己的设备上。

可从「设置 → 检查更新」获取新版本。当前安装包未签名，请从本仓库的 [Releases](https://github.com/chankamman-dev/studio-planner-public/releases) 下载。

</details>
