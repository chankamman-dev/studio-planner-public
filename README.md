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
  <strong>v0.7.0 Beta 6</strong> · 上方下载为 <a href="https://github.com/chankamman-dev/studio-planner-public/releases/tag/v0.6.0">0.6.0 正式版</a>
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

1. **建好团队**　在「人员管理」添加设计师，填写每人每天可用的工时。
2. **估算工作量**　新建项目，填入款数和单款工时。例如 6 款 × 24 小时，共需 144 小时。再设置送审节点和截止日。
3. **排进时间轴**　把待排项目拖到成员对应的日期。拖动两端调整工期，若还有缺口，打开项目添加分工。

> **想先试一试？** 点击左侧「练习」，在独立示例中练习排期，不影响团队项目。本文配图使用虚构数据，点击图片可放大查看。

<a name="beta"></a>

## 协作预览

在同一办公室网络内，管理员点击「协作 → 邀请同事」，选择主机地址，开启共享并生成一次性邀请。成员选择「我有邀请」，粘贴邀请后即可共同编辑项目。

| [局域网协作](docs/showcase/collaboration.png) | [小拍助手](docs/showcase/assistant.png) |
| :--- | :--- |
| [![邀请同事和加入工作区的入口](docs/showcase/collaboration.png)](docs/showcase/collaboration.png) | [![本周可用工时、临期项目和负荷检查](docs/showcase/assistant.png)](docs/showcase/assistant.png) |
| 查看谁正在编辑，遇到冲突可对照变更，必要时回滚历史版本。 | 本机检查工时与交期。模型问答和只读 MCP 接入需要手动开启。 |

[查看协作与助手指南](LAN.md)　·　[对比正式版](https://github.com/chankamman-dev/studio-planner-public/compare/main...codex/lan-collaboration)

## 使用与开发

[使用详解](docs/guide.md)　·　[开发、测试与打包](docs/guide.md#本地开发)　·　[提交问题](https://github.com/chankamman-dev/studio-planner-public/issues)

<details>
<summary>数据保存在哪里？如何备份和更新？</summary>

正式版数据保存在 <code>%APPDATA%\Studio Planner</code>。备份前先退出应用，再复制整个目录。请把备份留在自己的设备上。

可从「设置 → 关于 → 检查更新」获取新版本。当前安装包未签名，请从本仓库的 [Releases](https://github.com/chankamman-dev/studio-planner-public/releases) 下载。

</details>
