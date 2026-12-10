# EasyLauncher

EasyLauncher 是《火影忍者 Online》的桌面启动器，可用于选择账号和区服、打开游戏窗口及查看回放。原版作者为依赖小黑，本仓库由 WizLiang 从 1.4.1 版起继续维护。

## 项目声明与使用须知

EasyLauncher 是出于个人兴趣、技术学习及软件维护目的开展的非官方、非商业社区维护项目，不代表游戏开发商、运营商或原启动器作者，亦不宣称获得其官方背书。

- 本项目不鼓励、不支持作弊、破坏游戏公平性或损害其他玩家权益的行为。使用者应遵守适用法律法规、游戏用户协议及运营规则，不应将本项目用于违规用途。
- 本项目按现状提供，不保证功能的完整性、稳定性、安全性及后续版本兼容性，也不保证使用后不会受到游戏运营方的账号处罚。
- 使用者应自行评估风险，对自身违规使用行为及其后果承担相应责任。在法律允许的范围内，维护者不对因不当使用产生的损失承担责任；本声明不排除依法不得排除的责任。
- 本项目为业余兴趣项目，不提供商业服务或持续更新、技术支持承诺。维护者可根据个人情况暂停或终止维护。
- 游戏名称、商标、素材及第三方组件的相关权利归各自权利人所有。原代码包及第三方资源的授权范围仍需核实，详见 [第三方组件说明](app/THIRD-PARTY-NOTICES.md)。本声明不替代权利人的授权。

如发现安全漏洞，请参照 [安全策略](SECURITY.md) 私下报告；版权或授权问题可通过仓库渠道联系维护者，请勿公开个人信息、登录凭证或其他敏感数据。

## 运行

将 Windows x64 发行包 `EasyLauncher-1.4.1-x64.zip` 完整解压到一个可写目录，在该目录中启动 `EasyLauncher.exe`。启动器会把数据写入旁边的 `data/`，日常使用建议选一个固定的目录。

在 Linux 上可以用 64 位 Wine 运行。在解压目录执行：

```sh
wine EasyLauncher.exe
```

已在 Linux + Wine 11.0 下使用本仓库的应用代码启动，点击首次使用声明的「继续」后可进入主界面。登录、进区和游戏内操作仍待验证。

## 安装增量更新

每个新版都以同一份 Windows x64 1.4.1 为底包。已经安装过更新的用户可以跳过中间版本，直接下载最新的增量 ZIP。

本次更新将启动器保存的登录票据有效期限制为最多五天。票据到期后需重新登录；仍在使用的区服标签会在关闭后清理对应的登录 Cookie。

1. 完全退出 EasyLauncher，包括托盘里的程序。
2. 打开 [Releases](https://github.com/WizLiang/EasyLauncher/releases)，在版本的 **Assets** 下下载文件名以 `EasyLauncher-1.4.1-` 开头的增量 ZIP。把里面的文件一起解压到 `EasyLauncher.exe` 所在目录。
3. 双击 `Update.cmd`，看到「更新完成」后再打开启动器。

首次更新会在 `resources/app.asar.before-pr6` 保留原版备份。请保留它，后续更新会自动校验并使用这份备份。底包不匹配时，从自己的原版发行包恢复。指定原版 `resources/app.asar` 的 SHA-256 为 `8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a`。如果日常面板提示跳过了任务，请在回退前核对当前计划，补回需要的任务并保存，或切换到旧版能正常打开的配置。重新打开面板，确认当前配置无跳过提示后再回退。如果回退后日常面板打不开，可以重新应用新版补丁并按上述步骤修复配置。

如需回退程序，退出启动器后将备份复制回 `resources/app.asar`；之前已过期的登录凭证需要重新登录。

维护者在完整 Git 检出中执行 `npm ci`，然后用 Python 3.8+ 从当前提交构建累积更新包：

```sh
python3 scripts/delta/build.py /path/to/EasyLauncher-1.4.1-x64.zip dist/EasyLauncher-1.4.1-update.zip
```

发布前复核相对 1.4.1 新增的代码和资源授权，验证首次更新和跨版本更新，再把增量 ZIP 附到 GitHub Release 草稿。

## 修改和测试

Electron 入口是 `app/main.js`，主进程和界面代码分别在 `app/src/main/` 和 `app/src/renderer/`。要测试修改，可以复用 1.4.1 发行包中的 Electron、Flash 插件和 Windows 辅助程序。

1. 另解压一份完整发行包作为测试目录。
2. 用 `@electron/asar` 提供的命令在测试目录执行 `asar extract resources/app.asar resources/app`，然后把原来的 `app.asar` 移到 `resources/` 之外备份。
3. 把仓库中 `app/` 的**内容**复制到测试目录的 `resources/app/`，覆盖同名文件，保留解包得到的依赖和资源。
4. 从测试目录启动 `EasyLauncher.exe`。以后修改 JS 或界面文件后，覆盖对应文件并重启即可。

1.4.1 的应用代码来自原发行包。原作者和许可证信息见 [package.json](app/package.json)，依赖声明见 [第三方说明](app/THIRD-PARTY-NOTICES.md)。
