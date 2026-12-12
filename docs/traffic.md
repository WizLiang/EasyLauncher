# 仓库统计

[查看汇总](https://github.com/WizLiang/EasyLauncher/tree/traffic-history) · [运行采集](https://github.com/WizLiang/EasyLauncher/actions/workflows/traffic.yml)

工作流首次合入 main、手动运行和每天北京时间 13:37 时采集。结果写入独立的 traffic-history 分支。采集本身无需克隆仓库。

- 克隆和浏览数据使用 [GitHub Traffic API](https://docs.github.com/en/rest/metrics/traffic) 的 14 天窗口。每次刷新仓库创建以来最近 13 个完整 UTC 日与当日暂计，按日期覆盖。已采集的更早记录会长期保留在公开归档中。中断较久造成的缺口留空。
- 仅当所有能在本仓库运行自定义工作流的写入者均可信时，才在仓库 Actions Secrets 设置 TRAFFIC_TOKEN，使用仅限本仓库、Administration 只读的细粒度令牌。未设置或过期时仍更新补丁下载量。写入统计使用工作流自带的令牌。若写入者不再可信，请撤销原令牌并删除仓库级秘密，改用限定 main 且需独立审批的环境秘密，并在归档作业中指定该环境。
- Release 仅统计公开版本中符合补丁命名规则的 ZIP。按附件 ID 保留已观测最大计数，删除附件后已采集的次数仍保留。首次采集前已删除的附件无法补算。页面仅显示总计。
- 统计分支公开，不记录访问者身份。参考 [OpenLA500](https://github.com/WizLiang/LLaMA2-on-OpenLA500/tree/master/doc/traffic) 的每日归档方式。

归档作业需要仓库级 Contents 写权限，工作流自身不能把令牌限制到一个分支。建议用仓库规则保护 main 和发布标签，审查工作流和采集脚本的修改。写入时如果统计分支已变化，任务会失败，请检查分支后重新运行。
