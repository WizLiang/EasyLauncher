# EasyLauncher

[![最新正式版](https://img.shields.io/github/v/release/WizLiang/EasyLauncher?style=flat-square&label=Release)](https://github.com/WizLiang/EasyLauncher/releases/latest)
[![CI](https://github.com/WizLiang/EasyLauncher/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/WizLiang/EasyLauncher/actions/workflows/ci.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square)](#三步安装或更新)
[![Linux Wine](https://img.shields.io/badge/Linux-Wine-1793D1?style=flat-square)](#linux-wine)

《火影忍者 Online》非官方桌面启动器，支持多账号分组、独立角色会话、自动日常和战斗回放。原版由依赖小黑开发，社区从 1.4.1 版起继续维护。

**[下载最新正式补丁](https://github.com/WizLiang/EasyLauncher/releases/latest)** · [历史版本与更新记录](https://github.com/WizLiang/EasyLauncher/releases) · [反馈问题](https://github.com/WizLiang/EasyLauncher/issues) · [仓库统计](https://github.com/WizLiang/EasyLauncher/actions/workflows/traffic.yml) · [统计说明](docs/traffic.md)

需要自备 Windows x64 原版 1.4.1。发布页只提供累积补丁，可从原版或保留原版备份的旧补丁直接更新。

> [!IMPORTANT]
> 从旧版升级到 [v1.4.4](docs/releases/v1.4.4.md) 会清理旧扫码票据和旧 QQ 分区。请提前备份 `data`，并准备好重新扫码。

<img src="docs/launcher.png" alt="EasyLauncher 首页展开辅助功能，可设置变速方式、快捷键和自动日常" width="320">

## 核心功能

- **多账号管理** · 按区服建立角色卡，分组启动，每个角色独立保留官方登录会话。
- **自动日常** · 按角色安排任务队列，配置任务顺序和难度。
- **限时活动** · 在「自动日常 → 限时活动」按组织预约日设置通灵兽提醒，九尾流程未经实测。进场后可手动计时，游戏确认奖励后再点「记一次」。通灵每天最多记两次，九尾记录是否领奖，北京时间零点重置。计时不会替你操作游戏。
- **批量觉醒** · 按忍者列表顺序检查并执行一键觉醒，跳过不可用的按钮。
- **战斗回放与倍速** · 保存和播放战斗回放，游戏倍速可按标签单独控制或统一调整。
- **极简模式（实验）** · 多开时可一键降低画质、恢复原版帧率，减少奥义视频播放。
- **每周最高战力（实验）** · 在账号卡对比本周与上周识别到的最高战力。

## 三步安装或更新

1. 首次使用请将原版完整解压到固定、可写的目录。已有启动器请完全退出（包括托盘），将整个 `data` 文件夹复制到本机其他位置备份。
2. 在发布页的 **Assets** 下载 `EasyLauncher-1.4.1-update-*.zip`，解压到启动器目录，确认 `Update.cmd` 与 `EasyLauncher.exe` 在同一层。
3. 双击 `Update.cmd`，看到「更新完成」后启动 `EasyLauncher.exe`。请保留自动生成的 `resources/app.asar.before-pr6`，以后可跳过中间版本直接更新。

需要切换补丁版本、还原 1.4.1 或排查底包校验失败时，请展开下方「备份与回退」。

## 常见问题

### 账号与登录

**更新后要重新扫码吗？** 从旧版升级后请从原卡进入，按官方页面提示重新登录。角色卡、分组、备注和手工保存的 QQ 密码都会保留，无需删卡。

**登录能保持多久？** 新版取消本地 5 天上限，登录有效期由官方决定。「仅本次登录」随标签关闭清理。「记住此设备」只供同一角色卡复用，换区、异常退出或官方会话过期都可能要再扫码。「忘记登录」会停止共用该会话的标签上的角色任务，最后一个标签关闭后清理会话。

### 游戏与更新

**怎样设置倍速？Wine 下倍速无效怎么办？** 在首页「辅助功能 → 变速设置」选择控制方式。默认「标签页单独控制」只影响当前标签。Wine 单开时若无法确认 Flash 进程，可改用「统一控制」，所有游戏标签会共用倍率。

1. 画面载入后，点击游戏窗口顶部的倍率菜单，选择所需倍率。选「1x 还原」可恢复原速。
2. 首页「变速设置」下一行可设置目标倍率和快捷键。默认用空格在 1× 和目标倍率之间切换。

**怎样批量觉醒？** 在游戏「忍者 → 觉醒」选好一名忍者，再点窗口右上角「更多 → 批量觉醒」。确认后按右侧列表顺序滚动到底，每名带感叹号且橙色「一键觉醒」可用的忍者点一次。共用材料按顺序消耗，实际阶数由游戏决定。感叹号可能滞后，按钮变灰就跳过。可点「停止觉醒」或切换标签停止。

**怎样减少多开负担？** 在首页「偏好设置」打开「极简模式（实验）」。所有标签暂用低画质和原版帧率，支持的奥义视频会换成本地短片。若闪黑或战斗停顿，请关闭后刷新游戏。

**怎样看每周最高战力？** 在首页「辅助功能」开启「战力变动详情」和「自动记录每周最高战力（实验）」。使用原始缩放，在前台主城完整显示左上角战力约 20 秒，再看账号卡。只比较本周与上周实际识别到的最高值，未展示的阵容不计入。北京时间周一换周。点击卡片上的战力可清除误读记录。

**收到更新提示怎么办？** 点「前往下载页」下载补丁，再点「打开安装目录」定位文件夹，按上面三步操作。关闭弹窗后可点首页右下角版本号再看。

<a id="linux-wine"></a>
<details>
<summary><strong>Linux / Wine 使用说明</strong></summary>

使用 64 位 Wine，在启动器解压目录打开终端运行：

```sh
wine EasyLauncher.exe
```

- 启动器在 Wine 下默认使用简体中文，减少 Flash 动态文字显示成细线的问题。
- 点击游戏窗口右上角的最大化按钮可放大到当前显示器的工作区，再点一次可还原。
- 在 Wine 11.0 的离线测试中，单开使用「统一控制」能切换倍率和还原 1×。「标签页单独控制」可能无法识别对应的 Flash 进程。
- 切换控制方式时，启动器会先尝试将所有标签还原为 1×。若提示还原失败，请等其他标签加载完成后重试。

</details>

<details>
<summary><strong>安全与隐私</strong></summary>

- **完整的 `data` 备份含账号与会话信息，仅保存在本机，不要发给他人，也不要上传到 Issue 或 PR。**
- 只在可信设备上扫码。清除本机登录状态无法撤销其他设备上已有的会话。怀疑账号泄露时，请通过官方账号安全渠道处理。
- 旧版 Electron 和 Flash 存在安全限制。共用电脑上建议选择「仅本次登录」，不要保存密码。
- 每周战力识别仅在本机内存中处理前台游戏标签左上角的画面，不保存或上传截图。

详见[安全策略](SECURITY.md)和[威胁模型](docs/security/threat-model.md)。发现漏洞请按安全策略私下报告。

</details>

<details>
<summary><strong>备份与回退 · 底包校验与账号恢复</strong></summary>

**可以直接切换到指定的兼容补丁，无需逐版回退，也不用先还原 1.4.1。** 首次打补丁时生成的 `resources/app.asar.before-pr6` 始终保存原版 1.4.1。

1. **先备份**。若日常面板提示跳过任务，请先修复并保存配置。完全退出启动器（包括托盘），将整个 `data` 文件夹和 `resources/app.asar` 另存到本机，保留升级前的备份。
2. **按目标二选一**，操作时保留 `app.asar.before-pr6` 原文件。
   - **回到原版 1.4.1**。在 `resources` 中复制一份 `app.asar.before-pr6`，将副本改名为 `app.asar` 并替换现有文件。
   - **切换到指定补丁**（如 v1.4.4 → v1.4.2）。从[历史版本](https://github.com/WizLiang/EasyLauncher/releases)下载基于同一份 1.4.1 且支持复用原版备份的累积补丁。将 ZIP 完整解压到启动器目录，覆盖旧补丁文件后双击 `Update.cmd`。
3. **启动并核对**。进入角色前先核对旧版的仙界全局开关，旧版无法沿用逐角色、逐活动的关闭设置。检查版本号、账号卡和日常队列。旧版可能无法读取新版数据。若提示「账号数据格式错误」或日常面板打不开，请先退出并重新安装回退前的补丁，不要删卡或清空 `data`。

**找不到原版备份或校验失败？** 暂停覆盖，另建目录完整解压自己保存的原版 1.4.1，再按需安装目标补丁。原版 `resources/app.asar` 的 SHA-256 应为 `8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a`。

**回退程序不会恢复已清除或过期的登录凭证。** 只有需要找回账号资料时，才按以下方法恢复迁移备份。

完全退出启动器（含托盘），将当前的 `data/accounts.enc` 和 `data/accounts.enc.key` 一起另存。把选中的 `data/accounts.enc.before-*.bak` 复制为 `data/accounts.enc`，并确保 `data/accounts.enc.key` 是创建这份备份时配套的密钥。在原电脑上用创建备份的 Windows 用户启动支持该格式的新版（Wine 使用原前缀），确认账号和分组可见后再回退。若已先回退并提示「账号数据格式错误」，先重新应用该新版补丁完成恢复。

恢复迁移备份会清理所有新旧游戏分区的 Cookie 和站点存储，所有角色都要重新登录。迁移备份只包含账号和分组等资料，请先备份完整的 `data`。

</details>

## 反馈与贡献

有想加的功能或用起来不顺手的地方？欢迎[提 Issue](https://github.com/WizLiang/EasyLauncher/issues/new/choose)，说说你遇到的场景和希望的效果。反馈故障时，请附上启动器版本、Windows 或 Wine 版本和复现步骤，截图请遮住账号信息。

也欢迎直接[提交 PR](https://github.com/WizLiang/EasyLauncher/pulls) 一起维护。构建和测试方法见[开发指南](docs/development.md)。

通常每周发布一版，具体时间视改动和测试进度而定。欢迎给[仓库](https://github.com/WizLiang/EasyLauncher)点个 ⭐ Star！

## 项目声明与使用须知

EasyLauncher 是出于个人兴趣、技术学习及软件维护目的开展的非官方、非商业社区维护项目，不代表游戏开发商、运营商或原启动器作者，亦不宣称获得其官方背书。

- 本项目不鼓励、不支持作弊、破坏游戏公平性或损害其他玩家权益的行为。使用者应遵守适用法律法规、游戏用户协议及运营规则，不应将本项目用于违规用途。
- 本项目按现状提供，不保证功能的完整性、稳定性、安全性及后续版本兼容性，也不保证使用后不会受到游戏运营方的账号处罚。
- 使用者应自行评估风险，对自身违规使用行为及其后果承担相应责任。在法律允许的范围内，维护者不对因不当使用产生的损失承担责任；本声明不排除依法不得排除的责任。
- 本项目为业余兴趣项目，不提供商业服务或持续更新、技术支持承诺。维护者可根据个人情况暂停或终止维护。
- 游戏名称、商标、素材及第三方组件的相关权利归各自权利人所有。原代码包及第三方资源的授权范围仍需核实，详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。本声明不替代权利人的授权。

版权或授权问题可通过仓库渠道联系维护者，请勿公开个人信息、登录凭证或其他敏感数据。

### 致谢与许可

- 原版 EasyLauncher（1.4.1 及此前版本）作者：**依赖小黑**。
- 原项目参考：火影OL助手、[NarutoOnlineLauncher](https://github.com/kirito10010/naruto-launcher)、GameLauncher、360游戏大厅、KonohaHubLauncher。
- 1.4.1 的应用代码来自原发行包，元数据与声明见 [app/package.json](app/package.json)，第三方组件与授权边界详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。
