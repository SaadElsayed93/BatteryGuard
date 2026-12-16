#!/usr/bin/env python3
"""
BatteryGuard Zero-Gradle Build Script
Builds, aligns, and signs BatteryGuard.apk directly using Android SDK Build-Tools + JDK 17+.

Usage:
    python build.py
    python build.py --install   # Also installs via ADB and grants Usage/Background permissions

Environment variables (optional):
    ANDROID_HOME  Path to Android SDK (must contain platforms/android-34 & build-tools/34.x)
    JAVA_HOME     Path to JDK 11+ (uses PATH javac/keytool if unset)
    BG_KEYSTORE   Path to a custom .jks keystore (auto-generates build/debug.jks if unset)
    BG_KEY_ALIAS  Key alias (default: batteryguard)
    BG_KEY_PASS   Keystore & key password (default: batteryguard123 for local debug keystore)
"""

from __future__ import annotations

import argparse
import os
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
BUILD = ROOT / "build"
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


def run(cmd: list[str], cwd: pathlib.Path | None = None) -> None:
    print(">>", " ".join(cmd))
    res = subprocess.run(cmd, cwd=str(cwd) if cwd else None)
    if res.returncode != 0:
        sys.exit(res.returncode)


def find_sdk() -> pathlib.Path:
    for env in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        val = os.environ.get(env)
        if val and pathlib.Path(val).exists():
            return pathlib.Path(val)
    # Fallback to common local paths
    home = pathlib.Path.home()
    candidates = [
        ROOT.parent / "sdk",
        home / "AppData" / "Local" / "Android" / "Sdk",
        home / "Android" / "Sdk",
        home / "Library" / "Android" / "sdk",
    ]
    for c in candidates:
        if c.exists():
            return c
    sys.exit("ERROR: Android SDK not found. Set ANDROID_HOME to your Android SDK directory.")


def find_jdk_tool(name: str) -> str:
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        cand = pathlib.Path(java_home) / "bin" / name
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


def build_apk() -> pathlib.Path:
    sdk = find_sdk()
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
    javac = find_jdk_tool("javac")
    keytool = find_jdk_tool("keytool")

    print(f"Using SDK:         {sdk}")
    print(f"Using Build-Tools: {build_tools.name}")
    print(f"Using Platform:    {platform_dir.name}")

    # Clean build directories
    if BUILD.exists():
        shutil.rmtree(BUILD)
    res_flat = BUILD / "res_flat"
    gen_dir = BUILD / "gen"
    obj_dir = BUILD / "obj"
    dex_dir = BUILD / "dex"
    for d in (res_flat, gen_dir, obj_dir, dex_dir):
        d.mkdir(parents=True, exist_ok=True)

    # 1. Compile resources with aapt2
    res_zip = BUILD / "resources.zip"
    run([aapt2, "compile", "--dir", str(ROOT / "res"), "-o", str(res_zip)])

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
    ])

    # 3. Compile Java sources (including generated R.java)
    java_files = [str(p) for p in (ROOT / "src").rglob("*.java")]
    java_files += [str(p) for p in gen_dir.rglob("*.java")]
    run([
        javac,
        "--release", "8",
        "-encoding", "UTF-8",
        "-classpath", str(android_jar),
        "-d", str(obj_dir),
        *java_files,
    ])

    # 4. Convert .class files to Dalvik bytecode (.dex)
    class_files = [str(p) for p in obj_dir.rglob("*.class")]
    run([
        d8,
        "--min-api", "26",
        "--lib", str(android_jar),
        "--output", str(dex_dir),
        *class_files,
    ])

    # 5. Add classes.dex into APK (zip)
    import zipfile
    with zipfile.ZipFile(unsigned_apk, "a", compression=zipfile.ZIP_DEFLATED) as zf:
        for dex in sorted(dex_dir.glob("*.dex")):
            zf.write(dex, dex.name)

    # 6. Zipalign
    aligned_apk = BUILD / "aligned.apk"
    run([zipalign, "-f", "-p", "4", str(unsigned_apk), str(aligned_apk)])

    # 7. Sign APK
    ks_env = os.environ.get("BG_KEYSTORE")
    ks_path = pathlib.Path(ks_env) if ks_env else (BUILD / "debug.jks")
    ks_alias = os.environ.get("BG_KEY_ALIAS", "batteryguard")
    ks_pass = os.environ.get("BG_KEY_PASS", "batteryguard123")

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
        ])

    final_apk = BUILD / "BatteryGuard.apk"
    run([
        apksigner, "sign",
        "--ks", str(ks_path),
        "--ks-key-alias", ks_alias,
        "--ks-pass", f"pass:{ks_pass}",
        "--key-pass", f"pass:{ks_pass}",
        "--out", str(final_apk),
        str(aligned_apk),
    ])

    run([apksigner, "verify", "--verbose", str(final_apk)])
    size_kb = final_apk.stat().st_size / 1024
    print(f"\nSUCCESS: Built {final_apk} ({size_kb:.1f} KB)")
    return final_apk


def install_apk(apk: pathlib.Path) -> None:
    adb = shutil.which("adb")
    if not adb:
        cand = ROOT.parent / "platform-tools" / ("adb.exe" if is_win() else "adb")
        if cand.exists():
            adb = str(cand)
        else:
            sys.exit("ERROR: 'adb' not found on PATH.")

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
