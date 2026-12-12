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


def metric_panel(rows, title, color, offset, first, last):
    total = sum(count for count, _ in rows.values())
    week = [rows.get(last - timedelta(days=n)) for n in reversed(range(7))]
    weekly = sum(item[0] for item in week if item)
    week_label = f"近 7 日新增 {weekly:,}" if all(week) else "近 7 日记录不完整"
    parts = [f'''<g transform="translate({offset},0)">
      <rect x="1" y="1" width="438" height="326" rx="14" fill="white" stroke="#d5dee7"/>
      <rect x="23" y="24" width="5" height="18" rx="2" fill="{color}"/>
      <text x="38" y="39" class="label">{title}</text>
      <text x="24" y="91" class="total">{total:,}</text>
      <text x="413" y="85" text-anchor="end" class="label" fill="{color}">{week_label}</text>''']
    # Calendar coordinates preserve gaps if collection ever stops for more than 14 days.
    left, right, bottom, height = 46, 408, 212, 93
    scale = max(total, 1)
    for tick in sorted({0, scale // 2, scale}):
        y = bottom - height * tick / scale
        parts.append(f'<path d="M{left} {y} H{right}" stroke="#e4e9ed"/><text x="36" y="{y+4}" text-anchor="end" class="tick">{tick}</text>')
    running = 0
    previous = None
    for day, (count, _) in rows.items():
        running += count
        x = left + (right-left) * (day-first).days / max(1, (last-first).days)
        y = bottom - height * running / scale
        if previous and day - previous == timedelta(days=1):
            parts.append(f'<path d="M{prev_x:.2f} {prev_y:.2f} H{x:.2f} V{y:.2f}" fill="none" stroke="{color}" stroke-width="3" stroke-linejoin="round"/>')
        else:
            parts.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="2.5" fill="{color}"/>')
        previous, prev_x, prev_y = day, x, y
    parts.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="4" fill="{color}" stroke="white" stroke-width="1.5"/>')
    parts.append(f'<text x="{left}" y="235" class="tick">{first}</text><text x="{right}" y="235" text-anchor="end" class="tick">{last}</text>')
    parts.append('<path d="M24 251 H414" stroke="#e4e9ed"/><text x="24" y="276" class="tick">每日新增</text>')
    for index, item in enumerate(week):
        day = last - timedelta(days=6-index)
        x = 110 + 48 * index
        count = item[0] if item else "–"
        parts.append(f'<text x="{x}" y="276" text-anchor="middle" class="tick">{day:%m/%d}</text><text x="{x}" y="303" text-anchor="middle" font-size="18" font-weight="600" fill="{color}">{count}</text>')
    return "".join(parts) + "</g>"


def traffic_chart(clones, views):
    first = min(min(clones), min(views))
    last = max(max(clones), max(views))
    panels = metric_panel(clones, "累计克隆次数", "#007b70", 0, first, last)
    panels += metric_panel(views, "累计页面浏览量", "#465db2", 456, first, last)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 896 328" role="img">
<title>已记录的克隆次数与浏览量，{first} 至 {last} UTC</title>
<style>text{{font-family:Inter,"Noto Sans CJK SC","Microsoft YaHei",sans-serif}} .label{{font-size:17px;font-weight:600}} .total{{font-size:50px;font-weight:700}} .tick{{font-size:13px;fill:#516276}}</style>
<g fill="#192f45">{panels}</g>
</svg>
'''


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
            files["traffic.svg"] = traffic_chart(*series)
            lines += ["", "![归档期累计及每日新增](traffic.svg)", "",
                      "曲线只统计已记录日期，最后一天为暂计。去重数不能按日相加。"]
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
    summary = files["README.md"].replace("![归档期累计及每日新增](traffic.svg)", "趋势图与按日明细见本次运行的统计构件。")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
        if fresh:
            stream.write("未找到可接续的历史构件，本次开始新一段统计。\n\n")
        stream.write(summary)


if __name__ == "__main__":
    main()
