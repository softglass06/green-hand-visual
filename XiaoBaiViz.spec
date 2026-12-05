# -*- mode: python ; coding: utf-8 -*-
# 小白可视化打包配置：把后端 Flask + 前端静态资源打进单个 exe。
# 用法：pyinstaller --noconfirm --clean XiaoBaiViz.spec
# 产物：dist/XiaoBaiViz.exe（可改名为 小白可视化.exe 分发）
import os

frontend_datas = [("frontend", "frontend")]

a = Analysis(
    ["backend/app.py"],
    pathex=[os.path.abspath("backend")],
    binaries=[],
    datas=frontend_datas,
    hiddenimports=["crawler.crawler", "crawler.renderer", "crawler.exporter", "dataset"],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "unittest", "pydoc", "selenium"],
    noarchive=False,
    optimize=1,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="XiaoBaiViz",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,   # 保留控制台窗口，便于用户看到状态和停止服务
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
