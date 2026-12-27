# 开发与发布

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `app/main.js` | Electron 主进程入口 |
| `app/src/main/` | 主进程业务逻辑（账号、凭证、分区、更新检查、辅助模块等） |
| `app/src/preload/` | 预加载脚本与受控 IPC 白名单桥接（`bridge.js`） |
| `app/src/renderer/` | 启动器主界面、游戏窗口与侧边栏前端代码 |
| `app/src/shared/` | 主进程与渲染进程共享的数据与常量 |
| `scripts/` | 语法校验、`asar` 验证、Linux Wine 调试与增量包构建脚本 |
| `tests/` | 基于 Node 原生 `node:test` 的核心逻辑单元测试 |

## 本地检查与单元测试

需要 Node.js 18+（CI 使用 Node 22）：

```sh
npm ci
npm --prefix app ci --omit=dev
npm run check
```

`npm run check` 会依次执行 JS/JSON 语法与结构检查、ESLint 静态分析、单元测试以及 `@electron/asar` 打包完整性校验。

## 客户端本地调试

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

## 社区版发行（v1.5.0 起）

完成本地检查后，按[社区版构建和验收](community.md#构建和验收)准备官方 Electron Windows x64 ZIP。

```sh
npm run community:build -- /path/to/electron-v11.5.0-win32-x64.zip
```

在 `dist/community/` 检查 Portable、Update 和 `SHA256SUMS.txt`。两个 ZIP 的社区许可、[源文件清单](../app/LICENSE-SCOPE.md)和第三方说明均来自同一个已校验的应用包。新增或移动有权按 MPL 2.0 提供的源文件时，同步维护清单。发布时让版本标签指向用于构建的提交，确认接收者能从对应 Release 获得匹配的源码。

## 历史版本的累积补丁（仅 1.4.x）

复现旧版补丁时请检出对应的 1.4.x 标签。下面的脚本依赖原版内嵌资源和原有依赖布局，无法生成社区版 Portable 或 Update。

### 单独构建累积更新包

维护者在完整 Git 检出中安装依赖（`npm ci`）后，使用 Python 3.8+ 从当前提交构建累积增量更新包：

```sh
python3 scripts/delta/build.py /path/to/EasyLauncher-1.4.1-x64.zip dist/EasyLauncher-1.4.1-update.zip
```

### 一键准备旧版补丁

在完整检出中安装上述依赖和 GitHub CLI，运行 `gh auth login`。将新版本号同步到 `app/package.json` 和 `app/package-lock.json`，合入 main 后同步本地代码与标签。使用干净的工作区，准备原版 ZIP 和上一个正式版的补丁 ZIP。

```sh
npm run release:prepare -- /path/to/EasyLauncher-1.4.1-x64.zip /path/to/previous-update.zip
```

追加 `--dry-run` 仅在本地演练。优先读取 `docs/releases/v版本号.md`，缺少时使用上一正式标签以来的应用提交标题。可用 `--notes /path/to/notes.md` 指定给玩家看的文字。脚本执行全量检查，验证原版安装、旧补丁跳版和重复安装，在 `dist/v版本号/` 输出 ZIP、SHA-256 和说明。校验使用 Node 调用补丁中的 update.js，Windows 双击入口仍需实机验证。

正式运行会核对远程 main，创建绑定该提交的草稿并上传 ZIP。上传中断且草稿无附件时，保留原提交和相同说明重跑即可，即使 main 已前进也能续传。说明变更会停止上传，请核对并同步草稿正文后重跑。若残留未完成的附件，请先核对草稿、提交和文件名，仅手动删除确认未完成的附件后重跑。发布前再次确认标签和目标提交与本次构建一致。已有标签、草稿目标或附件冲突时停止。核对说明、附件及授权范围后，在网页点击 **Publish release**。已有 Actions 草稿流程是另一个入口，同一版本任选其一。

## 参与和审查

- 从 main 建分支，提交前运行 `npm run check`。界面改动请注明测试环境和未验证项。详见 [开发与审查指南](../AGENTS.md)。
- 普通 PR 由 CI 自动检查。新建 PR 或将草稿转为待审都不会自动触发 CodeRabbit。如需审查，请在 PR 下评论 `@coderabbitai review`。
- 维护者的 PR 同时启用 Codex 代码与安全审查，两项范围均在 Codex 仓库设置中选「团队 PR」。
- 外部 PR 由维护者先看变更和检查结果，需要时再评论 `@codex review` 或 `@codex security review`。维护者确认问题解决后合并。

### 文档维护

- README 作为项目主页，只保留主要功能、下载入口、简明安装步骤及必要声明。
- 操作步骤、常见问题、功能限制与实测状态更新到[用户手册](user-guide.md)，安装兼容与回退维护在[社区版说明](community.md)。
- 版本变更与修复写入 `docs/releases/v版本号.md`；不要把完整更新说明重复放进 README。
- 新功能建议优先创建 Issue；[开发计划](roadmap.md)仅维护重点事项及跟踪链接。

### 限时活动适配器

使用 Haxe 4.3.3 运行 `python3 scripts/activity/build.py`，将自编写的 `scripts/activity/EasyBoss.hx` 和生成的 `app/src/main/boss-adapter.json` 一起提交。常规增量构建直接使用已提交的适配器，无需安装 Haxe。

### 战斗状态面板

使用 Haxe 4.3.3 运行 `haxe -cp scripts/activity -main BattleStatusTest --interp` 验证叠层规则，再执行 `python3 scripts/activity/build.py battleStatus`。提交源文件与 `app/src/main/battlestatus-adapter.json`。运行 `node --test tests/battle-status.test.js tests/battle-views.test.js` 检查面板接入和异常回退。

本机有授权的测试材料时，可将 `BATTLE_MOVIE` 指向 BattlePlugin.swf、`BATTLE_RESOURCES` 指向含 swf 子目录的 1.4.1 组件目录、`BATTLE_STATUS_SOURCE` 指向 2.3.3 原始状态表 JSON，再执行上述 Node 测试。集成测试检查名称表导入、缓存更新和关闭面板后的特效清理。状态表、原包和游戏文件均留在本机。

### 黑市铜币购买

用 Haxe 4.3.3 运行 `python3 scripts/activity/build.py copper` 生成 `app/src/main/coppermarket-adapter.json`。运行 `haxe -cp scripts/activity -main CopperMarketTest --interp` 测试合成货架和回执，运行 `node --test tests/black-market-copper.test.js` 检查定时、角色切换和关闭行为。测试无需登录或消费。

### 编译忍者觉醒和突破属性

使用 Java 和 Flex SDK 4.6，在仓库根目录执行 `node scripts/awakening/build.js /path/to/flex_sdk/lib`。脚本同时编译 `EasyAwaken.as` 和 `EasyBreakAttrs.as`。`Flash.as` 仅提供编译期声明，实际类型由 Flash Player 提供。将源码及对应的 `app/src/main/awaken-bridge.json`、`break-attrs-bridge.json` 一起提交，累计补丁会自动包含这两份文件。验证时用干净的 1.4.1 底包，检查觉醒入口与突破等级、先攻标注。
