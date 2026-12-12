# EasyLauncher

> 《火影忍者 Online》桌面启动器 —— 多账号分组管理、按区服隔离的官方登录会话、战斗回放与本地体验优化。

[![Latest Release](https://img.shields.io/github/v/release/WizLiang/EasyLauncher?include_prereleases&style=flat-square&color=0a0a0c)](https://github.com/WizLiang/EasyLauncher/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/WizLiang/EasyLauncher/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/WizLiang/EasyLauncher/actions/workflows/ci.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078d4?style=flat-square)](#快速开始与增量更新)
[![Linux Wine](https://img.shields.io/badge/Linux-Wine_11%2B-1793d1?style=flat-square)](#在-linux-上使用-wine-运行)
[![License](https://img.shields.io/badge/license-ISC_(see_notices)-6e5aff?style=flat-square)](app/THIRD-PARTY-NOTICES.md)

EasyLauncher 是《火影忍者 Online》的桌面启动器，可用于选择账号和区服、打开游戏窗口及查看回放。原版作者为依赖小黑，本仓库从 1.4.1 版起继续维护。

> [!IMPORTANT]
> 本项目为非官方、非商业的个人兴趣维护项目。本仓库**不分发**完整 1.4.1 原版运行包、Flash 插件或游戏素材，仅提供应用层源码与基于固定 1.4.1 原版的累积增量更新包。使用前请先阅读文末的 [项目声明与使用须知](#项目声明与使用须知)。

> [!WARNING]
> **扫码登录与账号安全**
>
> **已安装 v1.4.3 的用户**仍使用旧登录方式。启动器保存的扫码票据最多复用 5 天，官方凭证可能更早过期。如果账号卡显示「未保存凭证」且「进入」变灰，请重新在官方页面登录。
>
> **正在评审的新版登录方式**（[#21](https://github.com/WizLiang/EasyLauncher/pull/21)）取消了本地 5 天上限，可以一直从原账号卡进入。首次升级会清理旧扫码票据和旧版按 QQ、区服命名的浏览器分区，保留角色卡、分组、备注和手工填写的 QQ 密码。第一次从旧卡进入时，请按官方页面提示登录。选「仅本次登录」，关闭标签后清理会话；选「记住此设备」，下次从同一张卡进入时可复用该角色的官方会话，有效期由官方决定。修改备注会保留已记住的登录。
>
> 受游戏现有登录机制及旧版 Flash 运行环境的限制，请谨慎为他人提供扫码登录授权，尤其不要在陌生人控制的设备或来源不明的客户端上完成扫码登录。若怀疑凭证已泄露，请及时通过腾讯官方账号安全渠道检查登录设备及会话，并采取相应的安全措施。

## 核心功能

- **多账号与会话隔离**：支持账号分组、多区服角色卡管理、一键启动，并按 QQ 与区服隔离独立进程与浏览器会话分区。
- **官方登录会话**　新开标签可以选「仅本次登录」或「记住此设备」。记住后，可从同一张账号卡继续使用该区服的浏览器会话，登录有效期由官方决定。
- **渲染与运行优化**：支持内置 Flash 内核切换（32 / 34）、渲染模式与画质调节、渲染缩放、实验性 60 FPS、奥义视频缓存以及全局/分标签变速控制。
- **回放与日常减负**：内置战斗回放采集与播放、自动日常队列、喵问答及多项界面辅助开关，支持自定义快捷键、老板键与系统托盘。
- **便携数据目录**：所有账号、设置、缓存、录像与日志均保存在程序同级的 `data/` 目录中，不写入系统用户目录，方便备份与迁移。

## 快速开始与增量更新

### 准备底包（Windows x64 1.4.1）

将自备的 Windows x64 原版发行包 `EasyLauncher-1.4.1-x64.zip` 完整解压到一个固定且可写的目录（例如 `D:\Apps\EasyLauncher`），在该目录中启动 `EasyLauncher.exe`。启动器会把全部本地数据写入旁边的 `data/`。

本仓库的累积增量更新均锚定同一份原版底包，其 `resources/app.asar` 的 SHA-256 应为：

```text
8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a
```

### 安装增量更新（Windows）

每个新版本均以同一份 1.4.1 原版为底包构建累积更新。已经安装过旧版更新的用户**可以跳过中间版本**，直接下载最新的增量 ZIP：

1. 完全退出 EasyLauncher，包括系统托盘里的驻留程序。
2. 打开 [Releases](https://github.com/WizLiang/EasyLauncher/releases)，在对应版本的 **Assets** 下下载文件名以 `EasyLauncher-1.4.1-` 开头的增量 ZIP，将压缩包内的文件一起解压到 `EasyLauncher.exe` 所在目录。
3. 双击运行 `Update.cmd`，看到「更新完成」提示后再启动程序。

### 批量觉醒

此功能已合入主分支。v1.4.3 的补丁未包含该入口，下载前请查看[正式版发布说明](https://github.com/WizLiang/EasyLauncher/releases/latest)。

在游戏内打开「忍者」，选中一名忍者，切到底部的「觉醒」。从游戏窗口右上角进入「更多 → 批量觉醒」，预览后点「开始批量觉醒」。启动器从右侧列表顶部逐行查看带感叹号的忍者，自动向下滚动。点开一名忍者后，只有橙色「一键觉醒」可用才点一次，实际提升的阶数和材料消耗由游戏决定。可在工具栏点「停止觉醒」，切换标签或离开游戏窗口也会停止。

**游戏原有的感叹号有时不会及时刷新。** 一名忍者用掉共用材料后，其他忍者的卡片上可能还留着感叹号。点开后，如果材料数量显示为红色，或角色未达到所需等级，「一键觉醒」按钮可能已经变灰。批量觉醒以当前忍者面板为准，跳过这一名，继续检查后面的忍者。

### 设置游戏倍速

Windows 和 Wine 的设置入口相同。

1. 在启动器首页（有「火影忍者 Online」启动按钮的窗口）展开「辅助功能」。第一行是「变速设置」，默认选中「标签页单独控制」。选择「统一控制」后，所有游戏标签共用一个倍率。
2. 打开游戏，等画面载入后点游戏窗口顶部的倍率菜单（初始显示「1x 还原」），选择所需倍率，例如 2×。要恢复原速，再选「1x 还原」。

Wine 下，点击「变速设置」右侧的当前选项即可展开菜单，选中控制方式后菜单会收起。下一行的数字用来设置快捷键的目标倍率。例如选 20 后，按配置的快捷键可在 1× 和 20× 之间切换。

切换控制方式失败时，选择框会回到原来的选项。若启动器无法确认所有标签都已恢复原倍率，会在「变速设置」下方提示你稍后重试。

### 备份与回退

- 首次更新会在 `resources/app.asar.before-pr6` 自动保留原版备份。请保留该文件，后续跨版本更新会自动校验并复用这份备份；若底包校验不匹配，请从自己的原版发行包恢复。
- 如果日常面板提示跳过了任务，请在回退前核对当前计划，补回需要的任务并保存，或切换到旧版能正常打开的配置；重新打开面板确认当前配置无跳过提示后再回退。若回退后日常面板打不开，可重新应用新版补丁并按上述步骤修复配置。
- **手动恢复账号备份。** 完全退出启动器（含托盘），将当前的 `data/accounts.enc` 和 `data/accounts.enc.key` 一起另存。把选中的 `data/accounts.enc.before-*.bak` 复制为 `data/accounts.enc`，并确保 `data/accounts.enc.key` 是创建这份备份时配套的密钥。在原电脑上用创建备份的 Windows 用户启动支持该格式的新版（Wine 使用原前缀），确认账号和分组可见后再回退。若已先回退并提示「账号数据格式错误」，先重新应用该新版补丁完成恢复。
- 如需回退程序，完全退出启动器后将 `resources/app.asar.before-pr6` 复制回 `resources/app.asar`；此前已过期或已清除的登录凭证需要重新登录。

### 在 Linux 上使用 Wine 运行

在 Linux 上可使用 64 位 Wine 运行，在解压目录执行：

```sh
wine EasyLauncher.exe
```

启动器在 Wine 下默认使用简体中文，避免 Flash 动态文字显示成细线。游戏窗口右上角的最大化按钮按当前显示器的工作区放大，再点一次可还原。

Wine 11.0 单开使用「统一控制」已用离线 Flash 动画验证，切换倍率和还原 1× 均生效。[设置游戏倍速](#设置游戏倍速)

**选择「标签页单独控制」时**，启动器需要确认 Flash 属于哪个游戏标签。在 Wine 11.0 的离线对照中，原版 1.4.1 和补丁版在动画开始播放后，单开、双开点 2× 都停在 1×。补丁版提示「候选 1，检查失败 0，匹配 0」时，Flash 已经加载，但启动器无法确认归属。倍率菜单和设置里的切换快捷键都会遇到这个限制。

还原一个标签到 1× 前，请先等其他刚刷新的变速标签加载完成。若启动器仍无法确认其他变速标签的归属，目标标签也可能暂时无法单独还原。

## 安全与隐私

- 账号资料和用户手工填写的 QQ 密码通过 Windows DPAPI 和 AES-256-GCM 在本机加密保存。扫码登录留在当前浏览器会话中。切换账号、区服或设备时，官方页面可能要求再次登录。
- 「仅本次登录」的浏览器数据随标签关闭而清理。「记住此设备」只关联当前角色卡。正常关闭后可以继续使用官方会话。如果启动器异常退出，或关闭时账号文件写入失败，当时仍在使用的角色下次可能需要重新扫码。点击「忘记登录」或删除卡片会同时解除所有共用该会话的标签，最后一个标签关闭后清理浏览器数据。中断的清理会在重启后继续。
- 如需重新扫码，可在游戏窗口的「⋯」菜单打开官方登录页。已选择「忘记登录」的角色可以从原卡片重新进入。
- **固有环境限制**：旧版 Electron / Flash 运行环境具有固有安全限制，本地自动清理亦不能替代腾讯服务端的会话吊销，无法撤销其他设备或第三方已持有的登录凭证。请勿在不可信设备或高敏感场景下留存登录态，谨慎为他人扫码授权。

**账号迁移备份（自 v1.4.3 起）** 只加密保存账号、分组和区服等恢复资料。手动恢复前请备份完整的 `data` 文件夹。恢复时会清理当前启动器所有新旧游戏分区的 Cookie 和站点存储（包括本地存储、IndexedDB），已经记住的角色也需要重新登录。启动时会尝试脱敏程序自身创建且名称符合规则的历史迁移备份，无法安全处理时会提醒用户。用户自行复制的备份不受此机制管理，文件重写也不等同于磁盘安全擦除。

更多安全细节请查阅：

- [安全策略 (SECURITY.md)](SECURITY.md) — 支持范围、漏洞私下报告流程与安全审查要求
- [威胁模型 (docs/security/threat-model.md)](docs/security/threat-model.md) — 敏感资产、信任边界与已知限制
- [第三方组件说明 (app/THIRD-PARTY-NOTICES.md)](app/THIRD-PARTY-NOTICES.md) — 上游代码、依赖与二进制资源授权核实说明

## 开发、测试与发布

### 目录结构

| 路径 | 说明 |
| --- | --- |
| `app/main.js` | Electron 主进程入口 |
| `app/src/main/` | 主进程业务逻辑（账号、凭证、分区、更新检查、辅助模块等） |
| `app/src/preload/` | 预加载脚本与受控 IPC 白名单桥接（`bridge.js`） |
| `app/src/renderer/` | 启动器主界面、游戏窗口与侧边栏前端代码 |
| `app/src/shared/` | 主进程与渲染进程共享的数据与常量 |
| `scripts/` | 语法校验、`asar` 验证、Linux Wine 调试与增量包构建脚本 |
| `tests/` | 基于 Node 原生 `node:test` 的核心逻辑单元测试 |

### 本地检查与单元测试

需要 Node.js 18+（CI 使用 Node 22）：

```sh
npm ci
npm --prefix app ci --omit=dev
npm run check
```

`npm run check` 会依次执行 JS/JSON 语法与结构检查、ESLint 静态分析、单元测试以及 `@electron/asar` 打包完整性校验。

### 客户端本地调试

调试界面或游戏内行为时，可复用 1.4.1 原版发行包中的 Electron、Flash 插件与 Windows 辅助程序：

- **Windows 手动覆盖**：
  1. 另解压一份完整 1.4.1 发行包作为测试目录。
  2. 用 `@electron/asar` 在测试目录执行 `asar extract resources/app.asar resources/app`，再把原 `app.asar` 移出 `resources/` 备份。
  3. 将本仓库 `app/` 内的内容覆盖到测试目录的 `resources/app/`，保留解包得到的依赖与资源，然后启动 `EasyLauncher.exe`。
- **Linux + Wine 一键同步与启动**：
  ```sh
  # 仅同步最新 app/ 代码到已解压的测试目录
  npm run wine:sync

  # 同步并通过本地 Wine 启动（首次无运行目录时可附加 -- --base-zip /path/to/EasyLauncher-1.4.1-x64.zip）
  npm run wine:run
  ```

### 构建累积更新包与发布草稿

维护者在完整 Git 检出中安装依赖（`npm ci`）后，使用 Python 3.8+ 从当前提交构建累积增量更新包：

```sh
python3 scripts/delta/build.py /path/to/EasyLauncher-1.4.1-x64.zip dist/EasyLauncher-1.4.1-update.zip
```

发布前请复核相对 1.4.1 新增代码与资源的授权范围，实测首次更新与跨版本更新；推送版本标签后，在 GitHub Actions 中手动触发 **Prepare release draft** 工作流（该工作流仅创建 Release 草稿，不自动构建或上传附件），再由维护者将本地构建好的增量 ZIP 手动附到该 GitHub Release 草稿后发布。开发流程与代码审查规范详见 [开发与审查指南 (AGENTS.md)](AGENTS.md)。

## 反馈与参与贡献

本项目利用业余时间维护，有空就会持续修复问题与更新，欢迎大家一起完善：

- **提交 Issue**：使用中遇到 Bug 或有功能建议，欢迎前往 [Issues](https://github.com/WizLiang/EasyLauncher/issues) 反馈。反馈 Bug 时，欢迎附上复现步骤、运行环境（Windows 或 Linux + Wine 版本）、界面截图以及 `data/logs/EasyLauncher.log` 相关日志片段，方便定位排查。
- **注意脱敏**：公开截图或日志前，请先隐去或删除 QQ 号、密码、Cookie、登录票据及本机敏感路径等个人信息；若涉及安全漏洞，请按 [安全策略 (SECURITY.md)](SECURITY.md) 私下报告。
- **提交 Pull Request**：欢迎直接修改代码并提交 [Pull Request](https://github.com/WizLiang/EasyLauncher/pulls) 一起维护；提交前建议本地运行 `npm run check` 并参考 [开发与审查指南 (AGENTS.md)](AGENTS.md)。

## 项目声明与使用须知

EasyLauncher 是出于个人兴趣、技术学习及软件维护目的开展的非官方、非商业社区维护项目，不代表游戏开发商、运营商或原启动器作者，亦不宣称获得其官方背书。

- 本项目不鼓励、不支持作弊、破坏游戏公平性或损害其他玩家权益的行为。使用者应遵守适用法律法规、游戏用户协议及运营规则，不应将本项目用于违规用途。
- 本项目按现状提供，不保证功能的完整性、稳定性、安全性及后续版本兼容性，也不保证使用后不会受到游戏运营方的账号处罚。
- 使用者应自行评估风险，对自身违规使用行为及其后果承担相应责任。在法律允许的范围内，维护者不对因不当使用产生的损失承担责任；本声明不排除依法不得排除的责任。
- 本项目为业余兴趣项目，不提供商业服务或持续更新、技术支持承诺。维护者可根据个人情况暂停或终止维护。
- 游戏名称、商标、素材及第三方组件的相关权利归各自权利人所有。原代码包及第三方资源的授权范围仍需核实，详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。本声明不替代权利人的授权。

如发现安全漏洞，请参照 [安全策略](SECURITY.md) 私下报告；版权或授权问题可通过仓库渠道联系维护者，请勿公开个人信息、登录凭证或其他敏感数据。

## 致谢与许可

- 原版 EasyLauncher（1.4.1 及此前版本）作者：**依赖小黑**。
- 原项目参考：火影OL助手、[NarutoOnlineLauncher](https://github.com/kirito10010/naruto-launcher)、GameLauncher、360游戏大厅、KonohaHubLauncher。
- 1.4.1 的应用代码来自原发行包，元数据与声明见 [app/package.json](app/package.json)，第三方组件与授权边界详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。
