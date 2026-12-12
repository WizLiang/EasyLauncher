# 仓库统计

[查看汇总](https://github.com/WizLiang/EasyLauncher/tree/traffic-history) · [运行采集](https://github.com/WizLiang/EasyLauncher/actions/workflows/traffic.yml)

工作流首次合入 main、手动运行和每天北京时间 13:37 时采集。结果写入独立的 traffic-history 分支。采集本身无需克隆仓库。

- 克隆和浏览数据使用 [GitHub Traffic API](https://docs.github.com/en/rest/metrics/traffic) 的 14 天窗口。每次刷新仓库创建以来最近 13 个完整 UTC 日与当日暂计，按日期覆盖。已采集的更早记录会长期保留在公开归档中。中断较久造成的缺口留空。
- 在 Settings → Environments 新建 `traffic`，先将部署分支限制为仅允许 Branch `main`，再添加环境秘密 `TRAFFIC_READ_TOKEN`。令牌只授权本仓库的 Administration 读取权限。不要用同名仓库级或组织级秘密。若曾配置仓库级 `TRAFFIC_TOKEN`，请删除并撤销旧令牌后重新签发。
- 读取作业不授予内置令牌任何写权限，仅传递统计数据。写入作业使用自带令牌，无法取得该环境秘密。未设置或过期时仍更新补丁下载量。若启用环境审批，每次采集都需获批。
- Release 仅统计公开版本中符合补丁命名规则的 ZIP。按附件 ID 保留已观测最大计数，删除附件后已采集的次数仍保留。首次采集前已删除的附件无法补算。页面仅显示总计。
- 统计分支公开，不记录访问者身份。参考 [OpenLA500](https://github.com/WizLiang/LLaMA2-on-OpenLA500/tree/master/doc/traffic) 的每日归档方式。

归档作业需要仓库级 Contents 写权限，工作流自身不能把令牌限制到一个分支。建议用仓库规则保护 main 和发布标签，审查工作流和采集脚本的修改。写入时如果统计分支已变化，任务会失败，请检查分支后重新运行。
