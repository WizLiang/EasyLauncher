# 仓库统计

打开 [Actions 仓库统计](https://github.com/WizLiang/EasyLauncher/actions/workflows/traffic.yml)，点击最近一次成功运行，在 Summary 中查看累计克隆、浏览和补丁下载次数。Artifacts 下的 `traffic-history-*` 包含历史 JSON 和汇总，有流量数据时还包含 CSV 和趋势图。

首次合入 main、手动运行和每天北京时间 13:37 采集。归档任务只读仓库和 Actions，接续本仓库 main 上同一工作流最近 100 次成功运行中可用的构件。构件申请保留 90 天，受仓库保留策略限制。停跑过久或删除构件可能造成断档，建议定期下载备份。找不到历史时会在摘要中提示重新起算。

- 克隆和浏览数据使用 [GitHub Traffic API](https://docs.github.com/en/rest/metrics/traffic) 的 14 天窗口。每次刷新仓库创建以来最近 13 个完整 UTC 日与当日暂计，按日期覆盖。已采集的更早记录会随每日构件接续。中断较久造成的缺口留空。
- 在 Settings → Environments 新建 `traffic`，先将部署分支限制为仅允许 Branch `main`，再添加环境秘密 `TRAFFIC_READ_TOKEN`。令牌只授权本仓库的 Administration 读取权限。不要用同名仓库级或组织级秘密。若曾配置仓库级 `TRAFFIC_TOKEN`，请删除并撤销旧令牌后重新签发。
- 读取作业不授予内置令牌任何写权限，仅传递统计数据。归档作业使用自带令牌，无法取得该环境秘密。未设置或过期时仍更新补丁下载量。若启用环境审批，每次采集都需获批。
- Release 仅统计公开版本中符合补丁命名规则的 ZIP。按附件 ID 保留已观测最大计数，删除附件后已采集的次数仍保留。首次采集前已删除的附件无法补算。页面仅显示总计。
