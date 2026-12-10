# EasyLauncher 1.4.1 本地研究基线

应用代码取自 Windows x64 发行包 `EasyLauncher-1.4.1-x64.zip` 的 `resources/app.asar`。原包 SHA-256 为 `a774420341b27c1d68302c027817f250e604591ba1b7805d3e1afd36670bd6ff`。这里记录发行时交付的代码，原项目的 Git 历史和构建环境尚未取得。

`app/main.js` 是 Electron 入口，`app/src/main/` 和 `app/src/renderer/` 分别包含主进程和界面代码。原始作者字段、ISC 声明和第三方说明分别保存在 [package.json](app/package.json) 和 [THIRD-PARTY-NOTICES.md](app/THIRD-PARTY-NOTICES.md)。

本地 app 目录包含完整解包内容。Git 排除了随包依赖、Flash 资源目录和二进制文件。原包中的 Electron、Flash 插件和 Windows 原生辅助程序位于 ASAR 外部。应用清单没有构建脚本或 Electron 开发版本声明。修改 JS 后复用原运行时进行测试，以及从源码重建整个发行包，是两个分别需要验证的目标。
