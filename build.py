#!/usr/bin/env python3
"""
BatteryGuard Zero-Gradle Build Script
Builds, aligns, and signs BatteryGuard.apk directly using Android SDK Build-Tools + JDK 11+.

Usage:
    python build.py
    python build.py --install   # Also installs via ADB and grants Usage/Background permissions

Auto-discovery order:
    1. Environment variables: ANDROID_HOME, JAVA_HOME, BG_KEYSTORE, BG_KEY_ALIAS, BG_KEY_PASS
    2. Local portable toolchain under ./.local_tools/ (jdk, sdk, platform-tools, keystore/local_signing.json)
    3. System PATH & standard Android SDK directories (auto-generates build/debug.jks if no keystore found)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent
LOCAL_TOOLS = ROOT / ".local_tools"
BUILD = ROOT / "build"
DIST = ROOT / "dist"
APP_ID = "com.sa3d.batteryguard"


def is_win() -> bool:
    return os.name == "nt"


def exe(path: pathlib.Path) -> str:
    if is_win():
        for ext in (".exe", ".bat", ".cmd"):
            cand = path.with_suffix(ext)
            if cand.exists():
                return str(cand)
    return str(path)


def run(cmd: list[str], cwd: pathlib.Path | None = None, env: dict | None = None) -> None:
    print(">>", " ".join(cmd))
    res = subprocess.run(cmd, cwd=str(cwd) if cwd else None, env=env)
    if res.returncode != 0:
        sys.exit(res.returncode)


def find_sdk() -> pathlib.Path:
    for env_k in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        val = os.environ.get(env_k)
        if val and pathlib.Path(val).exists():
            return pathlib.Path(val)
    home = pathlib.Path.home()
    candidates = [
        LOCAL_TOOLS / "sdk",
        ROOT.parent / "sdk",
        home / "AppData" / "Local" / "Android" / "Sdk",
        home / "Android" / "Sdk",
        home / "Library" / "Android" / "sdk",
    ]
    for c in candidates:
        if c.exists():
            return c
    sys.exit("ERROR: Android SDK not found. Set ANDROID_HOME or place SDK under .local_tools/sdk.")


def find_java_home() -> pathlib.Path | None:
    jh = os.environ.get("JAVA_HOME")
    if jh and pathlib.Path(jh).exists():
        return pathlib.Path(jh)
    local_jdk = LOCAL_TOOLS / "jdk"
    if (local_jdk / "bin").exists():
        return local_jdk
    return None


def find_jdk_tool(name: str, java_home: pathlib.Path | None) -> str:
    if java_home:
        cand = java_home / "bin" / name
        resolved = exe(cand)
        if pathlib.Path(resolved).exists():
            return resolved
    found = shutil.which(name)
    if found:
        return found
    sys.exit(f"ERROR: '{name}' not found. Install JDK 11+ or set JAVA_HOME.")


def pick_highest_dir(parent: pathlib.Path, prefix: str = "") -> pathlib.Path:
    if not parent.exists():
        sys.exit(f"ERROR: Directory not found: {parent}")
    dirs = [d for d in parent.iterdir() if d.is_dir() and d.name.startswith(prefix)]
    if not dirs:
        sys.exit(f"ERROR: No matching directory under {parent}")
    return sorted(dirs, key=lambda p: p.name)[-1]


def resolve_signing() -> tuple[pathlib.Path, str, str]:
    ks_env = os.environ.get("BG_KEYSTORE")
    if ks_env:
        return (
            pathlib.Path(ks_env),
            os.environ.get("BG_KEY_ALIAS", "batteryguard"),
            os.environ.get("BG_KEY_PASS", "batteryguard123"),
        )
    local_cfg = LOCAL_TOOLS / "keystore" / "local_signing.json"
    if local_cfg.exists():
        cfg = json.loads(local_cfg.read_text(encoding="utf-8"))
        ks_path = (local_cfg.parent / cfg["keystore"]).resolve()
        if ks_path.exists():
            return ks_path, cfg["alias"], cfg["password"]
    return BUILD / "debug.jks", "batteryguard", "batteryguard123"


def build_apk() -> pathlib.Path:
    sdk = find_sdk()
    java_home = find_java_home()
    build_tools = pick_highest_dir(sdk / "build-tools")
    platform_dir = sdk / "platforms" / "android-34"
    if not platform_dir.exists():
        platform_dir = pick_highest_dir(sdk / "platforms", "android-")
    android_jar = platform_dir / "android.jar"
    if not android_jar.exists():
        sys.exit(f"ERROR: android.jar not found at {android_jar}")

    aapt2 = exe(build_tools / "aapt2")
    d8 = exe(build_tools / "d8")
    zipalign = exe(build_tools / "zipalign")
    apksigner = exe(build_tools / "apksigner")
    javac = find_jdk_tool("javac", java_home)
    keytool = find_jdk_tool("keytool", java_home)

    tool_env = os.environ.copy()
    if java_home:
        tool_env["JAVA_HOME"] = str(java_home)
        tool_env["PATH"] = str(java_home / "bin") + os.pathsep + tool_env.get("PATH", "")

    print(f"Using SDK:         {sdk}")
    print(f"Using JDK:         {java_home or 'PATH'}")
    print(f"Using Build-Tools: {build_tools.name}")
    print(f"Using Platform:    {platform_dir.name}")

    if BUILD.exists():
        shutil.rmtree(BUILD)
    gen_dir = BUILD / "gen"
    obj_dir = BUILD / "obj"
    dex_dir = BUILD / "dex"
    for d in (gen_dir, obj_dir, dex_dir):
        d.mkdir(parents=True, exist_ok=True)

    # 1. Compile resources with aapt2
    res_zip = BUILD / "resources.zip"
    run([aapt2, "compile", "--dir", str(ROOT / "res"), "-o", str(res_zip)], env=tool_env)

    # 2. Link resources & package assets into base APK
    unsigned_apk = BUILD / "unsigned.apk"
    run([
        aapt2, "link",
        "-I", str(android_jar),
        "--manifest", str(ROOT / "AndroidManifest.xml"),
        "-A", str(ROOT / "assets"),
        "--java", str(gen_dir),
        "-o", str(unsigned_apk),
        str(res_zip),
    ], env=tool_env)

    # 3. Compile Java sources
    java_files = [str(p) for p in (ROOT / "src").rglob("*.java")]
    java_files += [str(p) for p in gen_dir.rglob("*.java")]
    run([
        javac,
        "--release", "8",
        "-encoding", "UTF-8",
        "-classpath", str(android_jar),
        "-d", str(obj_dir),
        *java_files,
    ], env=tool_env)

    # 4. Convert .class files to Dalvik bytecode (.dex)
    class_files = [str(p) for p in obj_dir.rglob("*.class")]
    run([
        d8,
        "--min-api", "26",
        "--lib", str(android_jar),
        "--output", str(dex_dir),
        *class_files,
    ], env=tool_env)

    # 5. Add classes.dex into APK
    with zipfile.ZipFile(unsigned_apk, "a", compression=zipfile.ZIP_DEFLATED) as zf:
        for dex in sorted(dex_dir.glob("*.dex")):
            zf.write(dex, dex.name)

    # 6. Zipalign
    aligned_apk = BUILD / "aligned.apk"
    run([zipalign, "-f", "-p", "4", str(unsigned_apk), str(aligned_apk)], env=tool_env)

    # 7. Sign APK
    ks_path, ks_alias, ks_pass = resolve_signing()
    if not ks_path.exists():
        print(f"Generating local debug keystore at {ks_path} ...")
        run([
            keytool, "-genkeypair", "-v",
            "-keystore", str(ks_path),
            "-storepass", ks_pass,
            "-keypass", ks_pass,
            "-alias", ks_alias,
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=BatteryGuard, OU=Dev, O=BatteryGuard, L=Cairo, ST=Cairo, C=EG",
        ], env=tool_env)

    final_apk = BUILD / "BatteryGuard.apk"
    run([
        apksigner, "sign",
        "--ks", str(ks_path),
        "--ks-key-alias", ks_alias,
        "--ks-pass", f"pass:{ks_pass}",
        "--key-pass", f"pass:{ks_pass}",
        "--out", str(final_apk),
        str(aligned_apk),
    ], env=tool_env)

    run([apksigner, "verify", "--verbose", str(final_apk)], env=tool_env)

    # Copy ready APK to dist/BatteryGuard.apk AND versioned dist/BatteryGuard-v<ver>.apk
    DIST.mkdir(exist_ok=True)
    dist_apk = DIST / "BatteryGuard.apk"
    shutil.copy2(final_apk, dist_apk)

    manifest_txt = (ROOT / "AndroidManifest.xml").read_text(encoding="utf-8")
    m_code = re.search(r'android:versionCode="(\d+)"', manifest_txt)
    m_name = re.search(r'android:versionName="([^"]+)"', manifest_txt)
    ver_code = int(m_code.group(1)) if m_code else 1
    ver_name = m_name.group(1) if m_name else "1.0"
    versioned_apk = DIST / f"BatteryGuard-v{ver_name}.apk"
    shutil.copy2(final_apk, versioned_apk)
    sha256 = hashlib.sha256(dist_apk.read_bytes()).hexdigest()
    meta = {
        "versionName": ver_name,
        "versionCode": ver_code,
        "filename": versioned_apk.name,
        "sha256": sha256,
        "size": dist_apk.stat().st_size,
        "builtAt": int(time.time() * 1000),
    }
    (DIST / "apk_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    size_kb = dist_apk.stat().st_size / 1024
    print(f"\nSUCCESS: Built {versioned_apk} & {dist_apk} ({size_kb:.1f} KB, v{ver_name} code={ver_code})")
    return dist_apk


def install_apk(apk: pathlib.Path) -> None:
    adb = None
    for cand in (
        LOCAL_TOOLS / "platform-tools" / ("adb.exe" if is_win() else "adb"),
        ROOT.parent / "platform-tools" / ("adb.exe" if is_win() else "adb"),
    ):
        if cand.exists():
            adb = str(cand)
            break
    if not adb:
        adb = shutil.which("adb")
    if not adb:
        sys.exit("ERROR: 'adb' not found under .local_tools/platform-tools or PATH.")

    run([adb, "install", "-r", "-g", str(apk)])
    run([adb, "shell", "appops", "set", APP_ID, "GET_USAGE_STATS", "allow"])
    run([adb, "shell", "appops", "set", APP_ID, "RUN_ANY_IN_BACKGROUND", "allow"])
    run([adb, "shell", "dumpsys", "deviceidle", "whitelist", f"+{APP_ID}"])
    run([adb, "shell", "am", "start", "-n", f"{APP_ID}/.MainActivity"])
    print("\nInstalled, granted permissions, and launched BatteryGuard!")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build BatteryGuard Android APK without Gradle.")
    parser.add_argument("--install", action="store_true", help="Install APK via ADB and grant permissions")
    args = parser.parse_args()

    apk = build_apk()
    if args.install:
        install_apk(apk)


if __name__ == "__main__":
    main()
