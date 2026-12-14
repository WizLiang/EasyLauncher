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

## 单独构建累积更新包

维护者在完整 Git 检出中安装依赖（`npm ci`）后，使用 Python 3.8+ 从当前提交构建累积增量更新包：

```sh
python3 scripts/delta/build.py /path/to/EasyLauncher-1.4.1-x64.zip dist/EasyLauncher-1.4.1-update.zip
```

## 一键准备正式版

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

### 限时活动适配器

使用 Haxe 4.3.3 运行 `python3 scripts/activity/build.py`，将自编写的 `scripts/activity/EasyBoss.hx` 和生成的 `app/src/main/boss-adapter.json` 一起提交。常规增量构建直接使用已提交的适配器，无需安装 Haxe。
