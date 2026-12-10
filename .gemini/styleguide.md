# EasyLauncher 代码审查指南 (Gemini Code Assist Style Guide)

## 审查语言
- 请统一使用**简体中文**撰写 PR 摘要（Summary）和所有行内代码审查评论（Review Comments）。

## 项目背景与架构约束
EasyLauncher 是基于 Electron (CommonJS) 的桌面游戏启动器，需同时兼容 **Windows x64** 与 **Linux + Wine (64-bit)** 运行环境。审查时请重点关注以下核心约束：

1. **凭证与隐私安全（最高优先级）**
   - 严禁在任何日志（`logger.js`、控制台或报错弹窗）中输出 `skey`、`p_skey`、`access_token`、`openid`、Cookie 明文或账号密码。
   - 严禁跨 QQ 账号混用会话分区（`session` / `partition`）或伪造、扩大腾讯官方登录票据的作用域。
   - 本地持久化写入必须保持原子性（如临时文件 + `fsync` + `rename`）或通过加密 `vault` 存储，异常时不得覆盖损坏用户原有 `data/` 数据。

2. **Electron 进程与 IPC 边界**
   - 渲染进程与网页预加载脚本必须维持 `contextIsolation: true`、`nodeIntegration: false`。
   - 新增或删除 IPC 通道时，检查 `app/src/preload/bridge.js` 白名单、`app/src/main/application.js` 处理器与渲染层调用是否同步一致。
   - 注意部分 `app/src/main/` 中的辅助函数（如 `readSelection`、`readStorage`）会通过 `.toString()` 序列化后注入受控官方页面执行，修改这些函数时不可引用主进程闭包变量。

3. **跨平台与资源清理**
   - 文件路径处理需兼顾 Windows 与 Wine 环境；避免引入导致 `app.asar` 体积膨胀的开发期依赖（开发工具应置于仓库根目录 `package.json`，而非 `app/package.json`）。
   - 检查定时器（`setInterval` / `setTimeout`）、`ipcMain` 监听器和 `WebContents` 事件在标签页或窗口销毁（`destroyed` / `closed`）时是否正确清理，防止内存泄漏。

## 降噪原则
- **不纠结排版风格**：仓库历史代码采用紧凑型单文件/单行风格，**请勿**对缩进、空格、换行或空 `catch (_) {}` 提出纯格式类意见。
- **聚焦实质问题**：仅针对逻辑缺陷、竞态条件、安全隐患、资源泄漏、边界异常和跨平台兼容性提出审查建议。
