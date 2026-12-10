# 第三方组件说明

src/flash/damo.swf 基于官方 OperatingActivityPlugin.swf，使用用户本机 HYOL-Assistant-NB2 的达摩挑战、元旦祭达摩两套 DaMoGame 和 ProgressView 脚本生成。1110 个反编译脚本逐项对照后，修改仅限上述四个类。包含自动敲击、完美判定和跳过教学。原文件 SHA-256 为 0b5aaaf306f0e6694428819373bffe3d27685611b5a23b3ef0f49b8ec6790d7e，生成文件为 063a64d38c0ae44abcb470f9983fe90f639067c2ada403ef0a4e5150862bdfdc。

src/flash/huntlife.swf 取自用户本机 HYOL-Assistant-NB2/resources/mods/swf/huntlife.mod.swf，用于八门修炼页面的「练到黄」「练到红」。与官方原模块反编译的 33 个脚本逐项对比，仅 PracticePanel 发生修改。官方原文件 SHA-256 为 7effcd63d6745153ba03ff68061bfebab58b55b603d0c8e621357ca8b1caf95b，补丁文件为 5b531b8c75eec5d088b27117c9ff9c9d93bec005d51f958bda61f0a9a4c6fdb0。游戏更新导致原文件校验不匹配时使用官方资源。

resources/videos 的奥义视频为腾讯火影忍者 Online 游戏素材的 H.264 转码版本，取自用户提供的 2.3 安装包，只作为该游戏的播放兼容资源；并非 EasyLauncher 原创素材。原始资源 URL、大小及转码内容 SHA-256 记在 manifest.json。应用代码独立实现，未复制参考启动器的 video-cache 模块；应用许可不授予游戏素材的版权或分发权。

EasyLauncher 使用 Electron、Chromium、Node.js 及构建工具，它们的许可和版权声明随相应发行文件保留。

`lzma-purejs` 0.9.3 用于读取游戏核心的 LZMA 压缩数据。上游的许可与版权声明保留在依赖包的 README 和源码中。https://github.com/cscott/lzma-purejs

部分游戏标签界面、主题及画质补丁由用户提供的原始启动器源码改造。该源码包的 package.json 声明 ISC，但未附独立、完整的 LICENSE。此声明不能替代对原项目授权范围的核实。原始 ZIP 保留供追溯，不进入发布包。

resources/flash 中的 DLL 为原包附带的第三方二进制，没有对应源码；不能把启动器的 ISC 声明解释为这些组件的分发授权。公开分发前应核实它们的授权，并保留要求的声明。

当前变速组件 resources/native/easy-clock.dll 与 easy-clockctl.exe 由本仓库 native/ 中的源码构建，不再使用原包的 speedhook.dll、speedctl.exe，也没有复制 HYOL-Assistant 的 DLL 或实现代码。底层 Hook 库使用 MinHook v1.3.4（Tsuda Kageyu，包含 Vyacheslav Patkov 的 HDE），源于 https://github.com/TsudaKageyu/minhook 的 c3fcafdc10146beb5919319d0683e44e3c30d537。其完整 BSD 许可保留于 native/vendor/minhook/LICENSE.txt，并随二进制以 resources/native/MinHook-LICENSE.txt 分发。
