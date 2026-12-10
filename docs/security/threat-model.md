# EasyLauncher 威胁模型

本文基于当前 main 的目录结构和对部分关键源码、CI/Release 工作流的初步阅读；不是完整安全审计，不保证全部防护已实现。业务 PR 合并后应随实现更新。

## 范围和资产

- Electron 主进程、Renderer、Preload、游戏页面和 Session；Windows 原生辅助程序、Flash 运行时及 Wine 兼容环境。
- 敏感资产：登录凭证、Cookie/票据、账号信息、本地 data 目录及备份、密钥、用户设置、发布权限与构建产物。

## 信任边界与已观察到的实现

| 边界 | 当前观察 | 审查要求 |
| --- | --- | --- |
| 本地文件 / 账号存储 | `app/src/main/vault.js` 使用 AES-256-GCM，Windows DPAPI 辅助程序保护密钥，经 stdin 传递数据；备份仍是敏感资产 | 核实密钥、文件权限、备份、异常路径及 Wine 环境行为；禁止明文回退 |
| 远程页面 / 主进程 | `application.js` 中主窗口设置 nodeIntegration=false、contextIsolation=true；游戏 guest 有旧版兼容设置（sandbox=false、contextIsolation=false） | 不能据此宣称完整隔离；核实导航、弹窗、权限、来源校验和 guest 可调用能力 |
| Renderer / IPC | `app/src/preload/bridge.js` 按 channel 白名单暴露 send/invoke/on/once | 主进程独立验证发送方、参数、权限及返回值；白名单不等于授权 |
| 登录 / 会话分区 | `credentials.js` 对部分登录 URL 限制 HTTPS、主机及路径；`game-partitions.js` 涉及分区缓存 | 检查重定向、Cookie 域、账号绑定、票据过期、登出和清理失败；避免跨账号污染 |
| 外部资源 / 本地执行 | 存在 Flash、原生辅助程序、网络请求、第三方依赖 | 检查来源、完整性、路径穿越、命令参数、最小权限、资源授权 |
| PR / CI / Release | CI 使用 contents: read；Release 使用 contents: write 并执行构建脚本、可从配置 URL 或 Release 获取基线包 | 外部 PR 不得接触发布密钥；审查工作流、依赖、tag/版本匹配、下载校验及发布产物 |

## 优先风险与验证

- 凭证泄露：日志、备份、IPC、异常信息和错误回退；使用合成凭证测试，不把真实凭证发给外部工具。
- 会话隔离失效：并发登录、退出、删除或过期过程；验证异常、失败重试和跨账号场景。
- 远程内容越权：不可信页面与高权限主进程的交互；审查 IPC 发送方校验、输入约束和导航策略。
- 不可信文件或依赖：路径穿越、恶意依赖、构建脚本及发布基线污染；核实来源和完整性。
- 旧运行时：Electron/Flash 本身的安全限制和兼容性取舍；记录残余风险，避免安全能力的过度承诺。

## 非目标与限制

不以绕过运营方限制、作弊或获取他人账号为目标。当前文件未验证所有调用点、历史数据和发行包，也不覆盖尚未合并的 PR。发现新的模块、信任边界或安全机制变更时应更新本文件。
