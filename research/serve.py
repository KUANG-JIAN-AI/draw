"""Serve only the benchmark and its JS imports on loopback."""
from pathlib import Path
from flask import Flask, send_from_directory

root = Path(__file__).resolve().parent
app = Flask(__name__,static_folder=None)

@app.get("/research/canvas-benchmark.html")
def page():
    return send_from_directory(root, "canvas-benchmark.html")

@app.get("/static/js/<name>.js")
def module(name):
    return send_from_directory(root.parent / "static/js", name+".js")

if __name__ == "__main__":
    app.run(host="127.0.0.1",port=53725)
