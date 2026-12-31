# EasyLauncher Community 迁移记录（#90）

从 **v1.5.0** 起，[正式版](https://github.com/WizLiang/EasyLauncher/releases/latest)提供 Windows x64 的 Portable 和 Update 两种 ZIP。首次使用需要自行准备一份兼容的本地资源。已有完整的旧版安装时可以就地升级，请勿混用以前的累积补丁。

## 社区维护说明

本仓库独立维护基于 1.4.1 的社区版。若原作者 2.x 已正常使用，请继续使用 2.x，不要混用社区版补丁。两个版本分别发布，功能与修复请查看各自发布记录。与原作者的沟通情况、维护安排及贡献署名说明详见[项目主页](../README.md#我该用哪个版本)。

## 解压前核对下载文件

发布后，从[本仓库的发布页](https://github.com/WizLiang/EasyLauncher/releases)独立取得对应 ZIP 的 SHA-256。请勿使用压缩包内部或他人转发的校验值。Windows 可在下载目录打开 PowerShell 运行以下命令，逐一对照文件名和哈希值。Linux 可使用 `sha256sum`。校验不一致或无法确认来源时，请勿解压或运行。

```powershell
Get-FileHash -Algorithm SHA256 -Path .\EasyLauncher-Community-*.zip
```

请用已核对的完整 ZIP 解压到新目录。换用新升级包时先把原 `CommunityUpdate` 文件夹移到其他位置，避免混用不同版本的文件。更新和回退命令会在加载脚本前再次核对需要的文件。此项检查用于发现解压或保存期间的损坏，仍须先核对 ZIP 本身。

## 选择安装方式

| 手头的文件 | 操作 |
| --- | --- |
| 原版 Windows x64 1.4.1 ZIP | 只解压 Community Portable 到独立目录。双击 `EasyLauncher.exe`，点「选择本地文件」并指定原版 ZIP。无需安装、运行或解压原版。 |
| 没有原版 ZIP，也没有可用目录 | 暂时无法导入。请先自行准备可信且有权使用的兼容来源。社区版的 Portable、Update、GitHub 源码压缩包均不含所需组件。 |
| 已安装原版 1.4.1 或正式补丁 1.4.6、1.4.7，想保留现有数据 | 退出程序和托盘，在本机备份整个安装目录及 `data`。将社区版 Update ZIP 解压到原目录，确保 `CommunityUpdate` 与 `EasyLauncher.exe` 同级。运行 `CommunityUpdate/Update.cmd`，无需先升级到 1.4.7。请勿误点根目录的旧版 `Update.cmd`。 |
| 已有上述任一安装，想另装一份 Portable | 将便携包解压到新目录。在向导中选择原安装目录、其中的 `resources` 或 `resources/app.asar`。默认仅导入运行组件。使用原 Windows 用户、退出旧版、选择原版 1.4.1 安装根目录且新目录没有账号库和密钥时，可另选导入账号卡和分组。原目录保持不变，密码、登录状态和设置不会复制。选择 ASAR 时请保留同目录中的 `flash` 和 `native` 文件夹。 |
| 已经在用社区便携版 | 日常只需 Update ZIP。需要修复资源时，退出托盘并运行便携包的 `Import.cmd`。也可在向导中选择带有外置资源的社区版目录。 |
| 其他 1.4.x 补丁或改动过的应用包 | 不要直接运行新升级包。持有可校验的原版备份时，可先按 [v1.4.7 的说明](https://github.com/WizLiang/EasyLauncher/releases/tag/v1.4.7)在副本中恢复到正式的 1.4.7，再用 Update。也可另装 Portable 并选择完整的原版 1.4.1 ZIP。 |

向导使用软件渲染，便于在缺少显卡加速的环境中启动。选择来源后，向导校验清单并复检落盘结果，成功后自动重启一次，游戏沿用原来的渲染设置。仅缺可选增强时不要求重新导入。只支持表中的来源，不支持 EXE 安装器。不要从陌生人处接收资源包或共用账号目录。

从原版 1.4.1 在本机原地更新时，启动器核对更新记录并保留原加密库里的登录记录。「本机待续登」可点「验证并进入」，尝试续用原设备上这个角色的登录。「旧版待验证」只验证原区服浏览器中已有的登录。「旧记录保留」需要通过官方页面登录。最终以官方验证为准。若提示无法确认来源，请退出并检查原安装目录。选择「仅迁移账号卡」会清除旧登录。

原地更新后若提示「旧记录身份无法确认」，可在角色卡点「选择登录 → 验证旧版登录」。在个人电脑上也可选「记住此设备」，通过官网重新登录同一账号和区服。确认角色后才会替换旧绑定，无需先点「忘记登录」。

启动器只提醒正式版更新。已有完整组件的社区版可以用最新正式版的 Update 包直接升级，无需逐版更新或重新导入组件。下载和更新由用户手动操作。

有游戏标签时，关闭窗口会先询问。请先确认任务已结束，再从托盘退出启动器，避免更新时程序仍在运行。

更新工具按安装来源分别检查 `resources/app.asar`。旧升级包不会覆盖较新的版本。

- **原版 1.4.1 和正式补丁 1.4.6、1.4.7** 按应用包的 SHA-256 识别。校验通过后，从旧包提取并补齐 60 项资源，再校验配套组件。无需原版 ZIP 或 `app.asar.before-pr6`，已有备份会保留。修改过的 1.4.x 应用包无法直接升级。
- **社区版** 按应用包内 `package.json` 的名称、入口、布局标记和版本号识别，沿用外置运行组件。即使自行改过代码，只要这些信息仍符合要求，升级工具也可能接受并替换整个应用包。若要保留本地修改，请先单独备份，或将 Portable 解压到新目录使用。

后续社区版更新会替换应用代码，并在 `resources/icons/` 下安装 `CommunityStar.ico` 和 `CommunityStar-Tray.png`。重复更新会补齐缺失的社区图标，不会重写相同的应用包。原有图标会保留。回退到旧版后，新图标文件留在目录中，旧版继续使用自己的图标。

## 备份与回退

**社区版 v1.5.0 及以后**：回退前完全退出启动器，在同一目录运行 `CommunityUpdate/Rollback.cmd`。程序从 `resources/community-backups/` 恢复上一个应用包。例如，从 1.4.6 直接升级后回退就会恢复 1.4.6。外置组件和 `data` 保持原样。回退不恢复账号或设置的历史快照，若旧版不识别新版数据，请停止写入并使用升级前的本机备份。

更新与回退一次只能运行一个。如果断电后仍提示操作正在进行，请先确认所有启动器和更新工具已退出。仅在 `resources/.community-updating` 是空目录时将其移除，再重试。请保留所有备份文件，包括 `resources/community-backups/` 与已有的原版备份。

### 旧版累积补丁与账号恢复

**以下旧补丁操作仅适用于仍在使用 1.4.x 累积补丁的目录。** 切勿在社区独立版上运行旧补丁。

1. **先备份**。若日常面板提示跳过任务，请先修复并保存配置。完全退出启动器（包括托盘），将整个 `data` 文件夹和 `resources/app.asar` 另存到本机，保留升级前的备份。
2. **按目标二选一**，操作时保留 `app.asar.before-pr6` 原文件。
   - **回到原版 1.4.1**。在 `resources` 中复制一份 `app.asar.before-pr6`，将副本改名为 `app.asar` 并替换现有文件。
   - **切换到指定补丁**（如 v1.4.4 → v1.4.2）。从[历史版本](https://github.com/WizLiang/EasyLauncher/releases)下载基于同一份 1.4.1 且支持复用原版备份的累积补丁。将 ZIP 完整解压到启动器目录，覆盖旧补丁文件后双击 `Update.cmd`。
3. **启动并核对**。进入角色前先核对旧版的仙界全局开关，旧版无法沿用逐角色、逐活动的关闭设置。检查版本号、账号卡和日常队列。旧版可能无法读取新版数据。若提示「账号数据格式错误」或日常面板打不开，请先退出并重新安装回退前的补丁，不要删卡或清空 `data`。

**找不到原版备份或校验失败？** 暂停覆盖，另建目录完整解压自己保存的原版 1.4.1，再按需安装目标补丁。原版 `resources/app.asar` 的 SHA-256 应为 `8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a`。

**回退程序不会恢复已清除或过期的登录凭证。** 只有需要找回账号资料时，才按以下方法恢复迁移备份。

完全退出启动器（含托盘），将当前的 `data/accounts.enc` 和 `data/accounts.enc.key` 一起另存。把选中的 `data/accounts.enc.before-*.bak` 复制为 `data/accounts.enc`，并确保 `data/accounts.enc.key` 是创建这份备份时配套的密钥。在原电脑上用创建备份的 Windows 用户启动支持该格式的新版（Wine 使用原前缀），确认账号和分组可见后再回退。若已先回退并提示「账号数据格式错误」，先重新应用该新版补丁完成恢复。

恢复迁移备份会清理所有新旧游戏分区的 Cookie 和站点存储，所有角色都要重新登录。迁移备份只包含账号和分组等资料，请先备份完整的 `data`。

## 构建和验收

构建使用 Node.js、npm、Python 3 和 [Electron 11.5.0 官方 Windows x64 ZIP](https://github.com/electron/electron/releases/tag/v11.5.0)。脚本先核对下载文件的 SHA-256。该旧运行时用于兼容 Flash，随包保留许可声明。无需指定原版启动器路径。

```sh
npm ci
npm --prefix app ci --omit=dev
npm run check
python3 scripts/community/build.py /path/to/electron-v11.5.0-win32-x64.zip
# 有本地正式版副本时，另做资源与合成入口对照
npm run community:compare -- /path/to/v1.4.7/resources/app.asar
```

`dist/community/` 生成 Portable、Update 两个 ZIP 和 `SHA256SUMS.txt`。构建不会创建标签或发布 Release。新版 ASAR 排除 `src/flash` 和本地运行组件，便携包只附官方运行时、社区应用、图标、说明和导入入口。不要把本地导入后的目录再次打包上传。

Windows CI 用全新目录验证打包、无资源启动、关闭向导和同版本更新。Windows 和 Wine 的真实来源导入、旧版升级与回退，以及登录与多开、战力、变速、回放、日常和限时活动需分别验证。各平台仍待完成的项目由 [#90](https://github.com/WizLiang/EasyLauncher/issues/90) 跟踪。合成入口比对不能替代游戏内验证。

## 本地来源和组件边界

[运行资源清单](../app/src/main/runtime-manifest.json) 的键相对于目标 `resources/`。每项记录角色、精确字节数和 SHA-256。以原版 Windows x64 1.4.1 为唯一清单基准。散列用于识别已核对的文件，不证明授权或兼容性。运行时不采信来源目录里的校验清单。

| 来源 | 目标 | 用途和缺失处理 |
| --- | --- | --- |
| 原包 `resources/flash/` | 原路径 | 32 和 34 两种 Flash 插件。按当前设置选择其一，选中的版本必需。导入时尽量保留两种。 |
| 旧 `app.asar/src/flash/visibility.abc` | `swf/visibility.abc` | 启动器与游戏的基础显示桥接，必需。 |
| 同目录其余 21 个 ABC | `swf/` | 日常、活动、回放和界面增强等按需启用。 |
| 同目录 24 个 SWF、14 个 JSON | `swf/` | 可选的活动、战斗、修行、时装、帧率和回放等模块及元数据。无需导入 AS 源文件或补丁草稿。 |
| 原包 `resources/native/` | 原路径 | 账号数据保护助手必需。音量助手、变速组件和对应的 MinHook 声明按功能使用。 |
| 原包 `resources/videos/manifest.json` | 原路径 | 可选的视频索引。缺少时使用游戏原片，不导入媒体目录。 |
| 社区版自制图标 | `icons/` | [构建脚本](../scripts/community/icons.js) 生成明暗 PNG、ICO 与托盘图标，供向导、使用声明和主窗口使用。无需导入旧图标。 |

已核对正式补丁 1.4.6、1.4.7 和原版 1.4.1 的 60 个内嵌资源，均与清单中的大小和 SHA-256 一致。社区仓库中自行编译的桥接 JSON 继续随应用代码构建。当前工作树没有第三方说明中提及的 `native/` 源码，不能据此假定允许再分发原生程序。Flash、游戏资源、原包辅助程序和视频索引仅从用户选择的本地来源按清单导入，不进入公开构建产物。原始应用代码授权范围仍需单独核实。

### 复核清单

仅在维护者已有解压后的原版 1.4.1、已安装根目录开发依赖时运行。参数为含 `resources/` 的目录。工具只读取指定文件并输出清单，不改安装目录。对新增版本须另行复核来源、用途与兼容性，勿根据本地未知文件自动扩充信任范围。

```sh
node scripts/community/inventory.js /path/to/1.4.1 > /tmp/runtime-manifest.json
diff -u app/src/main/runtime-manifest.json /tmp/runtime-manifest.json
```
