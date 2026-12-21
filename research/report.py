"""Build offline performance figures from the recorded batches, without network access."""
import csv
import json
import statistics
from pathlib import Path

root = Path(__file__).parent
def read(file):
    with (root/file).open(encoding="utf8") as f:
        return list(csv.DictReader(f))

raw = read("canvas_timings.csv")
env = json.loads((root/"environment.json").read_text())
filters = {(r["filter"],r["metric"]):float(r["mean"]) for r in read("filter_summary.csv")}
def bars(title, entries, unit):
    top = max(value for _,value in entries)
    return '<section><h2>'+title+'</h2>'+''.join(
        f'<div class="row"><span>{name}</span><div><i style="width:{value/top*100:.2f}%"></i></div><b>{value:.2f} {unit}</b></div>'
        for name,value in entries)+'</section>'

names = {"redraw_1000":"重绘 1,000 段线条","fill":"空白画布整幅填色","png_1920_1440":"导出 PNG"}
stats = []
for key, name in names.items():
    values = sorted(float(row["ms"]) for row in raw if row["component"]==key)
    assert len(values)==30
    stats.append((name,statistics.median(values),values[28]))
with (root/"canvas_summary.csv").open("w",encoding="utf-8-sig",newline="") as out:
    writer=csv.writer(out)
    writer.writerow(["operation","n","median_ms","p95_ms"])
    for k,(_,m,p) in zip(names,stats):
        writer.writerow([k,30,round(m,3),round(p,3)])

html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>AirDraw · 第四阶段性能验证</title>
<style>body{max-width:900px;margin:40px auto;padding:0 18px;font:15px/1.65 system-ui;color:#1b304b}small{color:#475f77}
h1{margin:6px 0 0}h2{font-size:18px}section{break-inside:avoid;padding:8px 16px 16px;border:1px solid #ccdbea;border-radius:12px;margin-top:15px}
.row{display:grid;grid-template-columns:25% 1fr 20%;gap:12px;align-items:center;margin:7px 0}.row div{background:#eaf0f6;border-radius:6px}
i{display:block;height:13px;background:#247a81;border-radius:6px;print-color-adjust:exact}b{text-align:right;font-variant-numeric:tabular-nums}table{width:100%;border-collapse:collapse}
th,td{text-align:right;padding:6px;border-bottom:1px solid #cad6df}th:first-child,td:first-child{text-align:left}
@media print{body{font-size:12px;margin:0}h1{font-size:22px}}</style>
<small>AIRDRAW　/　04　　性能测试与结果边界</small><h1>画布操作耗时与防抖对照</h1>
<p>本页包含本机计时和可复现的合成轨迹实验。真人手势、测距误差与摄像头帧率待采集。</p>"""
html += f'<small>{env["cpu"]} · macOS arm64 · Chrome 159.0.8154.108 无头模式 · 1920 × 1440 · {env["date"][:10]}</small>'
html += bars("图 1　画布操作中位耗时（每项 30 次）", [(n,m) for n,m,_ in stats],"ms")
html += '<table><tr><th>操作</th><th>中位数 / ms</th><th>P95 / ms</th></tr>'+''.join(f'<tr><td>{n}</td><td>{m:.2f}</td><td>{p:.2f}</td></tr>' for n,m,p in stats)+'</table>'
html += '<p>每项先预热 4 次。重绘和填色包含一次单像素回读，导出包含 PNG 编码。P95 取升序第 29 项。整幅填色耗时最长，仅在此场景中可确定优先优化顺序。</p>'
modes={"off":"关闭","medium":"适中","strong":"强","adaptive":"自适应"}
for title,metric in [("图 2　合成静止轨迹的相邻位移 RMS","static_motion_rms_px"),("图 3　合成运动轨迹相对目标的同步位置 RMSE","moving_error_rms_px")]:
    html+=bars(title,[(label,filters[key,metric]) for key,label in modes.items()],"px")
html+='''<p>30 组配对随机种子，每组 600 个点、30 Hz。前 300 点固定，后 300 点按正弦轨迹运动。两个坐标分别加入 ±4 px 均匀噪声。静止阶段排除前 30 点。各图横轴独立，数值越小越好。</p>
<p>强防抖的静止位移最低。关闭防抖的同步运动误差最低。自适应在三种开启防抖的设置中运动误差最低。结果依赖输入轨迹与噪声模型，无法直接推出真人体验或最佳距离。</p></html>'''
(root/"performance.html").write_text(html,encoding="utf8")
