# EasyLauncher

EasyLauncher 是《火影忍者 Online》的桌面启动器，可用于选择账号和区服、打开游戏窗口及查看回放。本仓库从 1.4.1 版起继续维护。

## 运行

将 Windows x64 发行包 `EasyLauncher-1.4.1-x64.zip` 完整解压到一个可写目录，在该目录中启动 `EasyLauncher.exe`。启动器会把数据写入旁边的 `data/`，日常使用建议选一个固定的目录。

在 Linux 上可以用 64 位 Wine 运行。在解压目录执行：

```sh
wine EasyLauncher.exe
```

已在 Linux + Wine 11.0 下使用本仓库的应用代码启动，点击首次使用声明的「继续」后可进入主界面。登录、进区和游戏内操作仍待验证。

## 修改和测试

Electron 入口是 `app/main.js`，主进程和界面代码分别在 `app/src/main/` 和 `app/src/renderer/`。要测试修改，可以复用 1.4.1 发行包中的 Electron、Flash 插件和 Windows 辅助程序。

1. 另解压一份完整发行包作为测试目录。
2. 用 `@electron/asar` 提供的命令在测试目录执行 `asar extract resources/app.asar resources/app`，然后把原来的 `app.asar` 移到 `resources/` 之外备份。
3. 把仓库中 `app/` 的**内容**复制到测试目录的 `resources/app/`，覆盖同名文件，保留解包得到的依赖和资源。
4. 从测试目录启动 `EasyLauncher.exe`。以后修改 JS 或界面文件后，覆盖对应文件并重启即可。

1.4.1 的应用代码来自原发行包。原作者和许可证信息见 [package.json](app/package.json)，依赖声明见 [第三方说明](app/THIRD-PARTY-NOTICES.md)。
