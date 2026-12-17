# 第三方组件说明

## 社区代码许可

[EasyLauncher Community](https://github.com/WizLiang/EasyLauncher) 由 WizLiang 和社区贡献者维护。WizLiang 有权许可的社区原创代码及修改，以及其他作者明确按 ISC 提供的贡献，采用 ISC 许可证。复用这些代码时须在所有副本中保留版权和许可声明。作者保留各自贡献的版权。

源码仓库和应用包 `app.asar` 内的许可全文均为 `LICENSE`。便携包根目录及升级包 `CommunityUpdate` 目录内另附同一份 `LICENSE-EasyLauncher-Community.txt`。便携包根目录的 `LICENSE` 属于 Electron，`LICENSES.chromium.html` 保留 Chromium 的相关声明。

## 原版和其他来源

原版 EasyLauncher 由依赖小黑开发。原版代码、未明确采用 ISC 的贡献、游戏名称与商标、素材和第三方组件均按各自授权处理。社区代码的 ISC 许可不授予整个启动器或上述内容的商业使用权和再分发权。请结合原始文件声明和提交历史核对来源，授权不明的部分请先向权利人确认。

社区版便携包和应用升级包不附带原版 Flash DLL、游戏 SWF、旧 ABC、视频文件或原生辅助程序。下列来源说明保留供核对。导入后，原 src/flash 中的运行资源保存在 resources/swf/，其余组件沿用原路径。

src/flash/damo.swf 基于官方 OperatingActivityPlugin.swf，使用用户本机 HYOL-Assistant-NB2 的达摩挑战、元旦祭达摩两套 DaMoGame 和 ProgressView 脚本生成。1110 个反编译脚本逐项对照后，修改仅限上述四个类。包含自动敲击、完美判定和跳过教学。原文件 SHA-256 为 0b5aaaf306f0e6694428819373bffe3d27685611b5a23b3ef0f49b8ec6790d7e，生成文件为 063a64d38c0ae44abcb470f9983fe90f639067c2ada403ef0a4e5150862bdfdc。

src/flash/huntlife.swf 取自用户本机 HYOL-Assistant-NB2/resources/mods/swf/huntlife.mod.swf，用于八门修炼页面的「练到黄」「练到红」。与官方原模块反编译的 33 个脚本逐项对比，仅 PracticePanel 发生修改。官方原文件 SHA-256 为 7effcd63d6745153ba03ff68061bfebab58b55b603d0c8e621357ca8b1caf95b，补丁文件为 5b531b8c75eec5d088b27117c9ff9c9d93bec005d51f958bda61f0a9a4c6fdb0。游戏更新导致原文件校验不匹配时使用官方资源。

resources/videos 的奥义视频为腾讯火影忍者 Online 游戏素材的 H.264 转码版本，取自用户提供的 2.3 安装包，只作为该游戏的播放兼容资源；并非 EasyLauncher 原创素材。原始资源 URL、大小及转码内容 SHA-256 记在 manifest.json。应用代码独立实现，未复制参考启动器的 video-cache 模块；应用许可不授予游戏素材的版权或分发权。

## 运行时和依赖

EasyLauncher 使用 Electron、Chromium、Node.js 及构建工具，它们的许可和版权声明随相应发行文件保留。

读取 ZIP 使用 `yauzl` 2.10.0。应用包 `app.asar` 内的 `node_modules` 保留了 `yauzl`、`buffer-crc32`、`fd-slicer`、`pend` 和 `amdefine` 各自的 LICENSE。嵌套依赖 `commander` 的许可见 `lzma-purejs/node_modules/commander/Readme.md`。

`lzma-purejs` 0.9.3 用于读取游戏核心的 LZMA 压缩数据。上游的许可与版权声明保留在依赖包的 README 和源码中。https://github.com/cscott/lzma-purejs

## 导入组件和上游声明

部分游戏标签界面、主题及画质补丁由用户提供的原始启动器源码改造。该源码包的 package.json 声明 ISC，但未附独立、完整的 LICENSE。此声明不能替代对原项目授权范围的核实。原始 ZIP 保留供追溯，不进入发布包。

resources/flash 中的 DLL 为原包附带的第三方二进制，没有对应源码；不能把启动器的 ISC 声明解释为这些组件的分发授权。公开分发前应核实它们的授权，并保留要求的声明。

原版变速组件 resources/native/easy-clock.dll 与 easy-clockctl.exe 仅从用户本地目录或压缩包导入。当前社区仓库未包含对应的 native/ 源码。底层 Hook 库使用 MinHook v1.3.4（Tsuda Kageyu，包含 Vyacheslav Patkov 的 HDE），原包提供的许可声明保留在 resources/native/MinHook-LICENSE.txt。
