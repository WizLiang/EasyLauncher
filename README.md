# EasyLauncher

> [!WARNING]
> **不要扫描他人发来的登录二维码，即使只是临时借号。** 扫码确认后，对方的设备可能保留登录状态，之后无需再次扫码就能进入游戏。
>
> 「忘记登录」只清理本机的登录状态。即使你修改了 QQ 密码，EasyLauncher 也无法保证其他设备上的游戏会话立即失效。若已误扫，请尽快通过 QQ 和游戏官方安全渠道处理。

[![最新正式版](https://img.shields.io/github/v/release/WizLiang/EasyLauncher?style=flat-square&label=Release)](https://github.com/WizLiang/EasyLauncher/releases/latest)
[![CI](https://github.com/WizLiang/EasyLauncher/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/WizLiang/EasyLauncher/actions/workflows/ci.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square)](#三步安装或更新)
[![Linux Wine](https://img.shields.io/badge/Linux-Wine-1793D1?style=flat-square)](#linux-wine)
[![社区代码 MPL 2.0](https://img.shields.io/badge/Community%20code-MPL%202.0-28694b?style=flat-square)](app/LICENSE-SCOPE.md)

《火影忍者 Online》非官方桌面启动器，支持多账号分组、独立角色会话、自动日常和战斗回放。原版由依赖小黑开发，社区从 1.4.1 版起继续维护。

## 我该用哪个版本？

> [!IMPORTANT]
> **已经装了原作者的 2.x，能正常使用就继续用。请勿把本仓库的补丁装到 2.x 目录。** 遇到 2.x 的问题，请向原作者依赖小黑反馈，等待原作者的后续版本。

本仓库独立维护基于 1.4.1 的社区版，版本号与原作者 2.x 不直接比较。

**维护说明**　原作者依赖小黑回归后、发布 2.x 版本之前，仓库所有者已主动联系过原作者，说明建立本仓库的初衷只是继续维护，并表示可以直接移交仓库或开放管理权，不合适或不需要的功能都可以全部删除；但原作者当时暂无合作打算，随后另行发布了 2.x 版本。仓库所有者本人日常使用 Linux + Wine，后续投入偏向自用、更新随缘；社区贡献者会在有空时继续处理 Issue 和 PR。

**贡献署名**　复用[清单内的社区代码](app/LICENSE-SCOPE.md)时，请保留版权和许可声明。分发修改版时，请按 [MPL 2.0](LICENSE) 向接收者提供相关文件的对应源码。也欢迎附上 [WizLiang/EasyLauncher](https://github.com/WizLiang/EasyLauncher) 及对应的 PR 或提交链接，方便读者找到原贡献者。

**[下载最新正式版](https://github.com/WizLiang/EasyLauncher/releases/latest)** · [安装与更新](#三步安装或更新) · [用户手册](docs/user-guide.md) · [历史版本](https://github.com/WizLiang/EasyLauncher/releases) · [反馈问题](https://github.com/WizLiang/EasyLauncher/issues)

<img src="docs/launcher.png" alt="EasyLauncher 首页展开辅助功能，可设置变速方式、快捷键和自动日常" width="320">

## 核心功能

- **多账号管理** · 账号分组、搜索、置顶、独立角色会话与快捷切换。
- **多开与性能** · 批量启动间隔、同时加载上限、仅前台发声、极简模式（实验）。
- **自动日常** · 角色独立任务队列、配置模板、完成记录与运行汇总。
- **限时活动** · 押镖、仙界战场、竞技场、普通及跨服忍战、组织通灵兽；九尾入侵部分流程待实服验证。
- **游戏辅助** · 战斗回放、独立或统一倍速、批量觉醒。
- **数据管理** · 账号备份、缓存管理、脱敏诊断、每周最高战力记录（实验）。
- **界面增强** · 黑金主题、聊天框收起、忍者突破标注及战力变动详情。

[详细功能说明与常见问题](docs/user-guide.md) · [更新记录](https://github.com/WizLiang/EasyLauncher/releases) · [开发计划](docs/roadmap.md)

## 三步安装或更新

在[发布页](https://github.com/WizLiang/EasyLauncher/releases/latest)的 **Assets** 下载适用的 ZIP，并在解压前[核对 SHA-256](docs/community.md#解压前核对下载文件)。GitHub 自动生成的 Source code 仅供查阅源码。

- **Portable**：首次安装，需自行准备可信且有权使用的原版 Windows x64 1.4.1 ZIP 或兼容安装目录。
- **Update**：已有原版 Windows x64 1.4.1、正式补丁 1.4.6/1.4.7 或兼容社区版，可直接升级，无需中间版本。

社区版不附带原版 Flash、游戏资源和原生辅助程序，不要使用他人的 `data` 文件夹作为安装材料。其他来源参见[兼容来源和详细安装说明](docs/community.md)。

### 首次安装用 Portable

1. 将 `EasyLauncher-Community-v…-Portable.zip` 解压到新的可写目录。
2. 运行 `EasyLauncher.exe`，选择原版 ZIP 或兼容安装目录，无需先安装旧版。
3. 校验完成后程序自动重启，再用自己的账号登录。选择原版 1.4.1 安装根目录时，可另选导入账号卡和分组。密码、登录状态和设置不会复制。

### 原地升级用 Update

1. 完全退出程序和托盘，备份整个安装目录及 `data`，将旧 `CommunityUpdate` 文件夹移到其他位置（如有）。
2. 解压 `EasyLauncher-Community-v…-Update.zip`，使 `CommunityUpdate` 与 `EasyLauncher.exe` 同级。
3. 双击 **`CommunityUpdate\Update.cmd`**，更新成功后再启动，勿运行根目录遗留的旧 `Update.cmd`。保留工具与备份以便回退。

> 从原版 1.4.1 在本机原地更新时，启动器核对更新记录并保留原加密库里的登录记录。「本机待续登」可点「验证并进入」，尝试续用原设备上这个角色的登录。「旧版待验证」只验证原区服浏览器中已有的登录。「旧记录保留」需要通过官方页面登录。最终以官方验证为准。若提示无法确认来源，请退出并检查原安装目录。选择「仅迁移账号卡」会清除旧登录。

<a id="linux-wine"></a>

### Linux / Wine

使用 64 位 Wine，在启动器解压目录运行 `wine EasyLauncher.exe`。详见[Wine 使用说明](docs/user-guide.md#linux--wine-使用说明)。

## 使用帮助

- [用户手册与常见问题](docs/user-guide.md)
- [备份与回退](docs/community.md#备份与回退)
- [安全与隐私](docs/user-guide.md#安全与隐私) · [安全策略](SECURITY.md)
- [开发计划](docs/roadmap.md) · [开发指南](docs/development.md)

## 反馈与贡献

### 反馈问题与提建议（Issue）

如果更新后发现**功能失效、掉登录、兼容异常或任何 Bug**，或者有想加的新功能、觉得不好用的地方，都欢迎直接[提 Issue](https://github.com/WizLiang/EasyLauncher/issues/new/choose)：

- **报 Bug 建议附上**：启动器版本号、Windows 或 Wine 版本、复现步骤和实际表现，方便快速定位。
- **善用内置反馈工具**：遇到故障时，重启前可先打开 **数据管理 → 反馈错误**，预览本次启动的脱敏摘要；没有 GitHub 账号或网页打不开，可选「复制报告」补上复现步骤后私发给维护者，也可导出诊断 JSON。选「打开 GitHub」会通过网址带入预览内容（浏览器可能保留历史记录），请检查后再提交，**提交后所有人都能看到**。
- **保护隐私**：截图和日志请遮住或去除 QQ 号、密码、Cookie 及完整 `data` 目录，不要公开敏感信息。
- **提功能建议**：说说你平时怎么玩、遇到什么痛点和希望的效果即可，维护者按业余时间与可行性排期。

### 参与开发（提交 PR）

也欢迎直接[提交 PR](https://github.com/WizLiang/EasyLauncher/pulls) 一起维护，本地构建和测试方法见[开发指南](docs/development.md)：

- **代码授权**　修改[许可清单](app/LICENSE-SCOPE.md)内的文件时，请按 MPL 2.0 提供修改。新文件如需加入清单，请确认你有权按 MPL 2.0 提交。引入其他来源的代码时，请注明来源和许可，保留原有声明。
- **先过本地检查**：提交前请先跑通 `npm run check`（语法、Lint、单元测试与打包校验），涉及核心业务逻辑的改动请补上对应的回归测试。
- **关于 AI 自动审查**：仓库目前接了多个 AI 审查工具帮忙挑毛病（后续会精简调整，减少刷屏）。提完 PR 后，建议先把其中**确实有效的 Bug、边界或安全意见改一轮**；AI 意见仅供**选择性参考**，遇到误报或不符合游戏实际机制的建议直接回复说明理由跳过即可，不必照单全收，最终由维护者结合实测决定是否合并。
- **Flash 桥接与素材规范**：自写的 AS3 桥接请参考 `scripts/gvg/build.js` / `scripts/awakening/build.js` 编成 JSON 放进 `app/src/main/` 随补丁交付；**请勿把游戏解包素材、无明确授权的图片或第三方二进制直接提交进仓库**（自定义素材请改为读取用户本地 `data/` 目录）。
- **测试数据**：单元测试和演示截图请使用模拟数据，不要带入真实账号或凭证。

本仓库由社区共同参与维护，收到的 Issue 和 PR 会尽快处理。欢迎给[仓库](https://github.com/WizLiang/EasyLauncher)点个 ⭐ Star！

## 项目声明与使用须知

EasyLauncher 是出于个人兴趣、技术学习及软件维护目的开展的非官方、非商业社区维护项目，不代表游戏开发商、运营商或原启动器作者，亦不宣称获得其官方背书。

- 本项目不鼓励、不支持作弊、破坏游戏公平性或损害其他玩家权益的行为。使用者应遵守适用法律法规、游戏用户协议及运营规则，不应将本项目用于违规用途。
- 本项目按现状提供，不保证功能的完整性、稳定性、安全性及后续版本兼容性，也不保证使用后不会受到游戏运营方的账号处罚。
- 使用者应自行评估风险，对自身违规使用行为及其后果承担相应责任。在法律允许的范围内，维护者不对因不当使用产生的损失承担责任；本声明不排除依法不得排除的责任。
- 本项目为业余兴趣项目，不提供商业服务或持续更新、技术支持承诺。维护者可根据个人情况暂停或终止维护。
- 游戏名称、商标、素材及第三方组件的相关权利归各自权利人所有。原代码包及第三方资源的授权范围仍需核实，详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。本声明不替代权利人的授权。

版权或授权问题可通过仓库渠道联系维护者，请勿公开个人信息、登录凭证或其他敏感数据。

### 致谢与许可

**社区原创代码**　[清单内的源文件](app/LICENSE-SCOPE.md)采用 [Mozilla Public License 2.0](LICENSE)，允许修改和商用。分发含这些代码的程序时，请告知接收者如何获取相应的 MPL 源码，包括你对受许可文件的改动。独立且不含这些代码的文件可以使用其他许可。各作者保留自己贡献的版权。

**原版与第三方**　[原版 1.4.1 的应用元数据](https://github.com/WizLiang/EasyLauncher/blob/e9d99720deebc376ea4f0f3e3e5c6c84ec5956f8/app/package.json) 写有 ISC，但原包缺少独立的完整许可证，且有[原版使用声明](https://github.com/WizLiang/EasyLauncher/blob/e9d99720deebc376ea4f0f3e3e5c6c84ec5956f8/app/src/main/usage-notice.js)。社区许可仅涵盖上述代码。复用原版代码、其他作者的贡献或第三方组件，须分别核对相应授权。该许可也不涵盖游戏素材、商标或整个发行包。详见[第三方组件说明](app/THIRD-PARTY-NOTICES.md)。

- 原版 EasyLauncher（1.4.1 及此前版本）作者：**依赖小黑**。
- 原项目参考：火影OL助手、[NarutoOnlineLauncher](https://github.com/kirito10010/naruto-launcher)、GameLauncher、360游戏大厅、KonohaHubLauncher。

## 仓库数据

<a href="https://star-history.com/#WizLiang/EasyLauncher&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=WizLiang/EasyLauncher&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=WizLiang/EasyLauncher&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=WizLiang/EasyLauncher&type=Date" />
 </picture>
</a>

<details>
<summary><strong>展开查看：累计克隆、浏览与补丁下载统计</strong></summary>

[![仓库累计克隆、浏览与补丁下载](https://raw.githubusercontent.com/WizLiang/EasyLauncher/traffic-data/traffic.svg)](https://github.com/WizLiang/EasyLauncher/tree/traffic-data)

数据每日自动归档更新，查看 [每日明细表](https://github.com/WizLiang/EasyLauncher/tree/traffic-data)，统计口径见 [统计说明](docs/traffic.md)。

</details>
