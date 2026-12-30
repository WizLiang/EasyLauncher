# EasyLauncher Community 源码许可范围

Copyright (c) 2026 WizLiang · [EasyLauncher Community](https://github.com/WizLiang/EasyLauncher)

## 许可声明

本说明集中标明下方清单内的源文件所适用的 Mozilla Public License 2.0（SPDX 标识 `MPL-2.0`）。按照许可证附件 A，以下声明适用于清单中的每个文件。

> This Source Code Form is subject to the terms of the Mozilla Public
> License, v. 2.0. If a copy of the MPL was not distributed with this
> file, You can obtain one at https://mozilla.org/MPL/2.0/.

完整许可见代码仓库根目录或 `app.asar` 内的 `LICENSE`。在便携包根目录和升级包的 `CommunityUpdate` 目录中，许可文件名为 `LICENSE-EasyLauncher-Community.txt`。便携包根目录的 `LICENSE` 属于 Electron。

## 怎样获取源码

在 [GitHub Releases](https://github.com/WizLiang/EasyLauncher/releases) 选择与启动器版本一致的标签，下载 **Source code (zip)** 即可免费取得对应源码。版本号见首页下方或应用包内的 `package.json`。本版可直接下载 [v1.5.2 源码 ZIP](https://github.com/WizLiang/EasyLauncher/archive/refs/tags/v1.5.2.zip)。

## 如何复用

- 可以使用、修改和商用受 MPL 2.0 保护的代码。分发时应保留适用的许可和版权声明。分发源码时，受许可的文件及其修改须继续按 MPL 2.0 提供。
- 分发包含这些代码的可执行版本时，应告知接收者如何及时获得对应的 MPL 源码，包括你对受许可文件的修改。若改动了代码，请提供与实际分发版本匹配的源码。
- 新文件若包含受许可的代码，也可能属于 MPL 所定义的修改。独立且不含这些代码的文件可以使用其他许可。具体适用范围以 MPL 2.0 第 1、3 节为准。
- 本次授权不改变原版 EasyLauncher、其他作者的独立贡献、依赖、商标、图标、游戏素材、Flash 或其他本机导入组件的授权。相关说明见同目录的 [第三方组件说明](THIRD-PARTY-NOTICES.md)。先前版本已有的许可继续适用于相应副本。

## 源文件清单

以下路径相对于源码仓库根目录。清单标明本项目直接按 MPL 2.0 提供的源文件。其受许可部分、修改及编译形式同样适用许可证的相应规定。未列出的文件请另行核对来源和授权。

应用包中的 `src/` 对应仓库的 `app/src/`。升级工具的 `update.js` 对应 `scripts/community/update.js`，`lib/` 中的运行时脚本来自 `app/src/main/`。九尾、优先调度和忍战的编译产物分别对应 `scripts/activity/EasyBoss.hx`、`scripts/priority/EasyPriority.hx`、`scripts/gvg/EasyGvg.as`。

```text
.github/scripts/traffic.py
app/src/main/activity-battle.js
app/src/main/activity-priority.js
app/src/main/activity-round.js
app/src/main/backup-center.js
app/src/main/battle-status-catalog.js
app/src/main/battle-status-view.js
app/src/main/battlestatus-adapter.json
app/src/main/beast-schedule.js
app/src/main/black-market-copper.js
app/src/main/boss-entry.js
app/src/main/carnival-reminder.js
app/src/main/carnivalodds-adapter.json
app/src/main/cdn-preview.js
app/src/main/copper-market-preferences.js
app/src/main/coppermarket-adapter.json
app/src/main/daily-copy.js
app/src/main/diagnostics.js
app/src/main/error-report.js
app/src/main/escort-search-plan.js
app/src/main/escort-search.js
app/src/main/escort-watch.js
app/src/main/escortbrowse-adapter.json
app/src/main/escortwatch-adapter.json
app/src/main/flash-assets.js
app/src/main/game-page-settings.js
app/src/main/guest-listeners.js
app/src/main/gvg.js
app/src/main/import-window.js
app/src/main/jigsaw-adapter.json
app/src/main/jigsaw-view.js
app/src/main/ninja-awakening-view.js
app/src/main/ninja-awakening.js
app/src/main/official-sessions.js
app/src/main/power-monitor.js
app/src/main/priority-scene.js
app/src/main/resource-budget.js
app/src/main/runtime-files.js
app/src/main/runtime-install.js
app/src/main/runtime-source.js
app/src/main/runtime-versions.js
app/src/main/session-refresh.js
app/src/main/startup-account.js
app/src/main/tab-resources.js
app/src/main/team-rounds-bridge.js
app/src/main/timed-activities.js
app/src/main/timed-escort.js
app/src/main/wine-compat.js
app/src/preload/import-runtime.js
app/src/renderer/crash-recovery.js
app/src/renderer/escort-watch-panel.js
app/src/renderer/import-runtime.css
app/src/renderer/import-runtime.html
app/src/renderer/import-runtime.js
app/src/renderer/launch-batch.js
app/src/renderer/ninja-awakening-panel.js
app/src/renderer/preview-dialog.css
app/src/renderer/preview-dialog.html
app/src/renderer/preview-dialog.js
app/src/renderer/setting-choices.js
app/src/renderer/tab-resources.js
app/src/renderer/timed-activities.js
app/src/shared/weekly-power.js
scripts/activity-flow.js
scripts/activity/BattleStatusTest.hx
scripts/activity/CarnivalOddsTest.hx
scripts/activity/CopperMarketTest.hx
scripts/activity/EasyBattleStatus.hx
scripts/activity/EasyBoss.hx
scripts/activity/EasyCarnivalOdds.hx
scripts/activity/EasyCopperMarket.hx
scripts/activity/EasyEscortBrowse.hx
scripts/activity/EasyEscortWatch.hx
scripts/activity/EasyJigsaw.hx
scripts/activity/JigsawTest.hx
scripts/activity/build.py
scripts/activity/flash/Boot.hx
scripts/awakening/Flash.as
scripts/awakening/build.js
scripts/build-release.js
scripts/check-syntax.js
scripts/community/build.py
scripts/community/check-windows.ps1
scripts/community/check-wizard.js
scripts/community/compare.js
scripts/community/icons.js
scripts/community/inventory.js
scripts/community/stage.js
scripts/community/update.js
scripts/delta/Update.cmd
scripts/delta/build.py
scripts/delta/prepare.py
scripts/delta/update.js
scripts/dev-wine.js
scripts/gvg/EasyGvg.as
scripts/gvg/Flash.as
scripts/gvg/build.js
scripts/priority/EasyPriority.hx
scripts/priority/build.py
scripts/stage-app.js
scripts/verify-asar.js
tests/account-library.test.js
tests/activity-battle.test.js
tests/activity-flow.test.js
tests/activity-priority.test.js
tests/activity-round.test.js
tests/backup-center.test.js
tests/battle-memory.test.js
tests/battle-status.test.js
tests/black-market-copper.test.js
tests/boss-controls.py
tests/boss-entry.test.js
tests/cache-center.test.js
tests/cache-inspect.test.js
tests/carnival-odds.test.js
tests/cdn-preview.test.js
tests/community-assets.test.js
tests/community-import.test.js
tests/community-update.test.js
tests/crash-recovery.test.js
tests/credentials-and-accounts.test.js
tests/daily-copy.test.js
tests/daily-panel.test.js
tests/daily-queue.test.js
tests/diagnostics.test.js
tests/easyplusplus-layout.test.js
tests/error-report.test.js
tests/escort-search.test.js
tests/escort-watch-controls.py
tests/escort-watch.test.js
tests/fox-activity.test.js
tests/fox-toast.test.js
tests/guest-listeners.test.js
tests/gvg.test.js
tests/jigsaw-view.test.js
tests/launch-batch.test.js
tests/launcher-speed-controls.test.js
tests/minimal-battle.test.js
tests/ninja-awakening.test.js
tests/ninja-bridges.test.js
tests/session-refresh.test.js
tests/settings.test.js
tests/shop-panel.test.js
tests/speed-diagnostics.test.js
tests/stage-app.test.js
tests/system-icons.test.js
tests/tab-resources.test.js
tests/team-rounds.test.js
tests/test_release_draft.py
tests/test_traffic.py
tests/timed-activities.test.js
tests/tray-idle.test.js
tests/tray-region.test.js
tests/update-check.test.js
tests/weekly-power.test.js
tests/wine-compat.test.js
```
