#!/usr/bin/env python3
"""Build a standalone Windows x64 (.exe) package in dist/tetrio-replay-renderer-win32-x64/
with Electron and ffmpeg.exe bundled (zero runtime dependencies on Windows).
"""

import argparse
import os
import shutil
import subprocess
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".build-cache"
DIST_DIR = ROOT / "dist"
OUT_DIR = DIST_DIR / "tetrio-replay-renderer-win32-x64"
ZIP_OUT = DIST_DIR / "tetrio-replay-renderer-win32-x64.zip"
NATIVE_OUT_DIR = DIST_DIR / "Trdr-win32-x64"
NATIVE_ZIP_OUT = DIST_DIR / "Trdr-win32-x64.zip"
_target_env = os.environ.get("CARGO_TARGET_DIR")
NATIVE_TARGET_DIR = Path(_target_env) if _target_env else (ROOT / "native-ui" / "target")
NATIVE_EXE = NATIVE_TARGET_DIR / "x86_64-pc-windows-gnu" / "release" / "Trdr.exe"

ELECTRON_VERSION = "v43.8.13"
ELECTRON_URL = f"https://github.com/electron/electron/releases/download/{ELECTRON_VERSION}/electron-{ELECTRON_VERSION}-win32-x64.zip"
FFMPEG_URL = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"


def download(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        print(f"[cache] {dest.name}")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".part")
    print(f"[download] {url}")
    # Use curl for fast, reliable GitHub redirects & progress
    subprocess.run(["curl", "-fL", "--progress-bar", "-o", str(tmp), url], check=True)
    tmp.rename(dest)


def populate_electron_engine(
    target_dir: Path,
    electron_zip: Path,
    ffmpeg_zip: Path | None,
    include_ui: bool,
    include_ffmpeg: bool = True,
) -> None:
    print("[extract] Electron win32-x64...")
    with zipfile.ZipFile(electron_zip, "r") as zf:
        zf.extractall(target_dir)

    # Trim non-English Chromium locales (~46 MB) and license dump (~20 MB)
    locales_dir = target_dir / "locales"
    if locales_dir.is_dir():
        for pak in locales_dir.iterdir():
            if pak.name != "en-US.pak":
                pak.unlink()
    licenses_html = target_dir / "LICENSES.chromium.html"
    if licenses_html.exists():
        licenses_html.unlink()

    # Rename electron.exe -> trdr-engine.exe (or Trdr.exe for standalone Electron)
    electron_exe = target_dir / "electron.exe"
    target_exe = target_dir / ("Trdr.exe" if include_ui else "trdr-engine.exe")
    if electron_exe.exists():
        electron_exe.rename(target_exe)

    # Copy app source into resources/app/
    app_dir = target_dir / "resources" / "app"
    app_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "package.json", app_dir / "package.json")
    ignore_names = ["__pycache__", "*.pyc"]
    if not include_ui:
        ignore_names.append("ui")
    shutil.copytree(
        ROOT / "src",
        app_dir / "src",
        ignore=shutil.ignore_patterns(*ignore_names),
    )

    if include_ffmpeg and ffmpeg_zip is not None:
        # Extract ffmpeg.exe into resources/bin/ffmpeg.exe
        bin_dir = target_dir / "resources" / "bin"
        bin_dir.mkdir(parents=True, exist_ok=True)
        print("[extract] ffmpeg.exe...")
        with zipfile.ZipFile(ffmpeg_zip, "r") as zf:
            ffmpeg_member = next((m for m in zf.namelist() if m.endswith("/bin/ffmpeg.exe")), None)
            if not ffmpeg_member:
                raise RuntimeError("Could not find bin/ffmpeg.exe in FFmpeg archive")
            with zf.open(ffmpeg_member) as src, open(bin_dir / "ffmpeg.exe", "wb") as dst:
                shutil.copyfileobj(src, dst)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--native", action="store_true", help="Build Trdr-win32-x64 with native UI as the only root .exe")
    args = parser.parse_args()

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    electron_zip = CACHE_DIR / f"electron-{ELECTRON_VERSION}-win32-x64.zip"
    ffmpeg_zip = CACHE_DIR / "ffmpeg-win64-gpl.zip"

    download(ELECTRON_URL, electron_zip)
    if not args.native:
        download(FFMPEG_URL, ffmpeg_zip)

    if args.native:
        print("[build] Compiling Trdr.exe (native UI)...")
        subprocess.run(
            ["cargo", "build", "--release", "--target", "x86_64-pc-windows-gnu"],
            cwd=str(ROOT / "native-ui"),
            check=True,
        )
        if not NATIVE_EXE.is_file():
            raise RuntimeError(f"Missing built binary: {NATIVE_EXE}")

        if NATIVE_OUT_DIR.exists():
            shutil.rmtree(NATIVE_OUT_DIR)
        NATIVE_OUT_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(NATIVE_EXE, NATIVE_OUT_DIR / "Trdr.exe")

        wv2_dll = next(
            (NATIVE_TARGET_DIR / "x86_64-pc-windows-gnu" / "release" / "build").glob(
                "webview2-com-sys/*/out/x64/WebView2Loader.dll"
            ),
            None,
        )
        if not wv2_dll or not wv2_dll.is_file():
            raise RuntimeError("Could not find x64 WebView2Loader.dll in target/build")
        shutil.copy2(wv2_dll, NATIVE_OUT_DIR / "WebView2Loader.dll")

        renderer_dir = NATIVE_OUT_DIR / "renderer"
        renderer_dir.mkdir(parents=True, exist_ok=True)
        populate_electron_engine(
            renderer_dir,
            electron_zip,
            None,
            include_ui=False,
            include_ffmpeg=False,
        )

        if NATIVE_ZIP_OUT.exists():
            NATIVE_ZIP_OUT.unlink()
        print(f"[zip] Creating {NATIVE_ZIP_OUT.name}...")
        shutil.make_archive(str(NATIVE_ZIP_OUT.with_suffix("")), "zip", root_dir=DIST_DIR, base_dir=NATIVE_OUT_DIR.name)

        print(f"\nDone! Native Windows build ready:")
        print(f"  EXE: {NATIVE_OUT_DIR / 'Trdr.exe'}")
        print(f"  ZIP: {NATIVE_ZIP_OUT}")
        return

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    populate_electron_engine(OUT_DIR, electron_zip, ffmpeg_zip, include_ui=True)

    # Create portable zip archive
    if ZIP_OUT.exists():
        ZIP_OUT.unlink()
    print(f"[zip] Creating {ZIP_OUT.name}...")
    shutil.make_archive(str(ZIP_OUT.with_suffix("")), "zip", root_dir=DIST_DIR, base_dir=OUT_DIR.name)

    print(f"\nDone! Windows build ready:")
    print(f"  EXE: {OUT_DIR / 'tetrio-replay-renderer.exe'}")
    print(f"  ZIP: {ZIP_OUT}")


if __name__ == "__main__":
    main()

