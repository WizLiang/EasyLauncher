import csv
import io
import json
import os
import re
import subprocess
from zipfile import ZipFile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path



def daily_csv(rows, metric, unique_column):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(["date_utc", metric, unique_column])
    for day, (count, uniques) in rows.items():
        writer.writerow([day, count, uniques])
    return output.getvalue()


def traffic_chart(clones, views, downloads, updated, as_of):
    status = f"流量数据截至 {as_of} UTC" if as_of else "尚未采集克隆和浏览数据"
    cards = []
    for x, label, total in [
        (100, "累计克隆", f"{sum(count for count, _ in clones.values()):,}" if clones else "—"),
        (300, "累计浏览", f"{sum(count for count, _ in views.values()):,}" if views else "—"),
        (500, "补丁下载", f"{downloads:,}"),
    ]:
        cards.append(f'''<g text-anchor="middle">
<text x="{x}" y="24" class="label">{label}</text>
<text x="{x}" y="66" class="number">{total}</text>
</g>''')
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="600" height="108" viewBox="0 0 600 108" role="img">
<title>仓库累计克隆、浏览与补丁下载次数</title>
<style>
svg{{--fg:#1f2328;--muted:#656d76;--divider:#d0d7de}}
@media(prefers-color-scheme:dark){{svg{{--fg:#e6edf3;--muted:#8b949e;--divider:#30363d}}}}
text{{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;fill:var(--fg)}}
.label{{font-size:18px;fill:var(--muted)}} .number{{font-size:36px;font-weight:700;font-variant-numeric:tabular-nums}}
.small{{font-size:12px;fill:var(--muted)}}
</style>
<path d="M200 14V70 M400 14V70" stroke="var(--divider)" fill="none"/>
{"".join(cards)}
<text x="12" y="96" class="small">{status}</text>
<text x="588" y="96" text-anchor="end" class="small">报告更新 {updated} UTC</text>
</svg>
'''


def unavailable_chart(downloads, updated):
    return traffic_chart({}, {}, downloads, updated, None)


def update(data, releases, today, created, snapshots):
    assets = data.setdefault("assets", {})
    for release in releases:
        if release.get("draft"):
            continue
        for asset in release["assets"]:
            if re.fullmatch(r"EasyLauncher-1\.4\.1-update-[\w.-]+\.zip", asset["name"], re.I):
                key = str(int(asset["id"]))
                assets[key] = max(assets.get(key, 0), int(asset["download_count"]))
    downloads = sum(assets.values())
    data.setdefault("downloads", {})[today.isoformat()] = downloads
    lines = ["# EasyLauncher 统计", "", f"**Release 补丁累计下载 {downloads:,} 次** · 更新于 {today} UTC", ""]
    started = data.setdefault("archive_start", min(data["downloads"]))
    lines += [f"本段归档始于 {started} UTC。仅汇总本段采集到的附件，无法补回更早已删除的附件。", ""]
    if snapshots:
        for metric in ("clones", "views"):
            rows = data.setdefault(metric, {})
            first = max(created, today - timedelta(days=13))
            for i in range((today-first).days + 1):
                rows[(first+timedelta(days=i)).isoformat()] = [0, 0]
            for item in snapshots[metric][metric]:
                day = date.fromisoformat(item["timestamp"][:10])
                if first <= day <= today:
                    if not 0 <= item["uniques"] <= item["count"]:
                        raise ValueError("Invalid traffic counts")
                    rows[day.isoformat()] = [item["count"], item["uniques"]]
        data["as_of"] = today.isoformat()
        data["window"] = {m: [s["count"], s["uniques"]] for m, s in snapshots.items()}
    else:
        lines.append("本次未获取流量。保留上次记录，缺失日期不计为零。")
    files = {}
    if data.get("as_of"):
        lines += ["", f"最近 14 天（截至 {data['as_of']} UTC，含当日暂计）", "",
                  "| 指标 | 次数 | 窗口内去重 |", "| --- | ---: | ---: |"]
        series = []
        for m, label, unique in [("clones", "克隆", "unique_cloners"), ("views", "浏览", "unique_visitors")]:
            total, people = data["window"][m]
            lines.append(f"| {label} | {total:,} | {people:,} |")
            rows = {date.fromisoformat(k): v for k,v in sorted(data[m].items())}
            files[m+".csv"] = daily_csv(rows, m, unique)
            series.append(rows)
        if all(series):
            lines.append(f"\n归档期累计克隆 {sum(v[0] for v in series[0].values()):,} 次，浏览 {sum(v[0] for v in series[1].values()):,} 次。")
            files["traffic.svg"] = traffic_chart(*series, downloads, today, data["as_of"])
            lines += ["", "![归档期累计次数](traffic.svg)", "",
                      "累计数字包含当日暂计；每日明细见 CSV，缺失日期不计为零。去重数不能按日相加。"]
    if "traffic.svg" not in files:
        files["traffic.svg"] = unavailable_chart(downloads, today)
        lines += ["", "![归档期累计次数](traffic.svg)"]
    lines += ["", "按补丁附件 ID 累计已观测下载次数，重复下载也会计数。克隆和下载均不能代表用户人数。"]
    files["README.md"] = "\n".join(lines)+"\n"
    files["history.json"] = json.dumps(data, sort_keys=True, indent=2)+"\n"
    return files


def get(path):
    endpoint = f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/{path}"
    return subprocess.check_output(["gh", "api", endpoint])


def previous(get_data=get):
    # Only trust successful runs of this workflow on the default branch.
    repo = os.environ["GITHUB_REPOSITORY"]
    query = "workflows/traffic.yml/runs?branch=main&status=success&per_page=100"
    runs = json.loads(get_data(query))["workflow_runs"]
    runs = [r for r in runs if r["head_branch"] == "main" and r["conclusion"] == "success"
            and r["event"] in ("schedule", "push", "workflow_dispatch")
            and (r.get("head_repository") or {}).get("full_name") == repo
            and r["path"] == ".github/workflows/traffic.yml"]
    runs.sort(key=lambda r: (r["updated_at"], r["id"]), reverse=True)
    for run in runs:
        artifacts = json.loads(get_data(f"runs/{int(run['id'])}/artifacts?per_page=100"))["artifacts"]
        for artifact in artifacts:
            if artifact["name"] != "traffic-history-" + str(run["run_attempt"]) or artifact["expired"]:
                continue
            if run["id"] != runs[0]["id"]:
                print("::warning::Using an earlier available archive. Check for collection gaps.")
            if artifact["size_in_bytes"] > 16000000:
                raise ValueError("Unexpected archive size")
            raw = get_data(f"artifacts/{int(artifact['id'])}/zip")
            with ZipFile(io.BytesIO(raw)) as archive:
                if archive.getinfo("history.json").file_size > 8000000:
                    raise ValueError("Unexpected history size")
                data = json.loads(archive.read("history.json"))
                if not isinstance(data, dict) or not data.get("downloads"):
                    raise ValueError("Incomplete history")
                return data
    published = Path("published-history.json")
    if published.exists():
        data = json.loads(published.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not data.get("downloads"):
            raise ValueError("Incomplete published history")
        print("Restoring history from traffic-data branch.")
        return data
    print("::warning::No previous artifact available. Starting a new history segment.")
    return {}


def main():
    data = previous()
    fresh = not data
    releases = [item for page in json.loads(Path("releases.json").read_text()) for item in page]
    snapshots = {m: json.loads(Path(m+".json").read_text()) for m in ("clones", "views")} if Path("available").exists() else None
    files = update(data, releases, datetime.now(timezone.utc).date(), date.fromisoformat(Path("created").read_text()[:10]), snapshots)
    out = Path("report")
    out.mkdir()
    for name, body in files.items():
        (out/name).write_text(body, encoding="utf-8")
    summary = files["README.md"].replace("![归档期累计次数](traffic.svg)", "累计统计与按日明细见本次运行的统计构件。")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
        if fresh:
            stream.write("未找到可接续的历史构件，本次开始新一段统计。\n\n")
        stream.write(summary)


if __name__ == "__main__":
    main()
