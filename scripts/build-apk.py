#!/usr/bin/env python3
import os
import sys
import shutil
import subprocess
import glob
import zipfile

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ANDROID_DIR = os.path.join(BASE_DIR, 'android')
RES_DIR = os.path.join(ANDROID_DIR, 'res')
SRC_DIR = os.path.join(ANDROID_DIR, 'src')
BIN_DIR = os.path.join(ANDROID_DIR, 'bin')
KEYSTORE_DIR = os.path.join(ANDROID_DIR, 'keystore')
KEYSTORE = os.path.join(KEYSTORE_DIR, 'release.keystore')
OUTPUT_DIR = os.path.join(BASE_DIR, 'public', 'downloads')
OUTPUT_APK = os.path.join(OUTPUT_DIR, 'AkramWhatsAppPro.apk')
DIST_DIR = os.path.join(BASE_DIR, 'dist')
DIST_APK = os.path.join(DIST_DIR, 'downloads', 'AkramWhatsAppPro.apk')

def log(msg):
    print(f"[APK-BUILDER] {msg}", flush=True)

def find_tool(name, extra_paths=None):
    found = shutil.which(name)
    if found:
        return found
    if extra_paths:
        for p in extra_paths:
            if p and os.path.isfile(p) and os.access(p, os.X_OK):
                return p
    for env_var in ['ANDROID_HOME', 'ANDROID_SDK_ROOT']:
        val = os.environ.get(env_var)
        if val:
            matches = glob.glob(os.path.join(val, 'build-tools', '*', name))
            if matches:
                return sorted(matches)[-1]
    return None

def find_android_jar():
    candidates = [
        '/usr/lib/android-sdk/platforms/android-23/android.jar',
        '/usr/lib/android-sdk/platforms/android-34/android.jar',
        '/usr/lib/android-sdk/platforms/android-33/android.jar',
        os.path.expanduser('~/Android/Sdk/platforms/android-34/android.jar'),
        os.path.expanduser('~/Android/Sdk/platforms/android-33/android.jar'),
    ]
    for env_var in ['ANDROID_HOME', 'ANDROID_SDK_ROOT']:
        val = os.environ.get(env_var)
        if val:
            matches = glob.glob(os.path.join(val, 'platforms', 'android-*', 'android.jar'))
            if matches:
                return sorted(matches)[-1]
    for c in candidates:
        if os.path.isfile(c):
            return c
    matches = glob.glob('/usr/**/android.jar', recursive=True)
    if matches:
        return matches[0]
    return None

def ensure_keystore():
    os.makedirs(KEYSTORE_DIR, exist_ok=True)
    if not os.path.isfile(KEYSTORE):
        log("Generating signing keystore...")
        keytool = shutil.which('keytool') or '/usr/bin/keytool'
        cmd = [
            keytool, '-genkeypair', '-v',
            '-keystore', KEYSTORE,
            '-storepass', 'akramwhatsapppro',
            '-alias', 'akrampro',
            '-keypass', 'akramwhatsapppro',
            '-keyalg', 'RSA',
            '-keysize', '2048',
            '-validity', '10000',
            '-dname', 'CN=واتساب أكرم, OU=AkramTech, O=Akram WhatsApp Pro, L=Sanaa, ST=Yemen, C=YE'
        ]
        subprocess.check_call(cmd)
        log("Keystore generated successfully.")

def build_genuine_apk():
    log("Starting genuine Android APK compilation...")
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    os.makedirs(BIN_DIR, exist_ok=True)
    classes_dir = os.path.join(BIN_DIR, 'classes')
    shutil.rmtree(classes_dir, ignore_errors=True)
    os.makedirs(classes_dir, exist_ok=True)

    android_jar = find_android_jar()
    if not android_jar:
        raise RuntimeError("android.jar not found! Please install android-sdk platform.")
    log(f"Using android.jar: {android_jar}")

    aapt = find_tool('aapt', ['/usr/bin/aapt'])
    if not aapt:
        raise RuntimeError("aapt tool not found!")
    log(f"Using aapt: {aapt}")

    javac = find_tool('javac', ['/usr/bin/javac'])
    if not javac:
        raise RuntimeError("javac tool not found!")
    log(f"Using javac: {javac}")

    dx = find_tool('dx', ['/usr/lib/android-sdk/build-tools/debian/dx', '/usr/bin/dalvik-exchange'])
    d8 = find_tool('d8')
    if not dx and not d8:
        raise RuntimeError("Neither dx nor d8 found!")
    log(f"Using DEX compiler: {d8 if d8 else dx}")

    zipalign = find_tool('zipalign', ['/usr/bin/zipalign'])
    if not zipalign:
        raise RuntimeError("zipalign tool not found!")
    log(f"Using zipalign: {zipalign}")

    apksigner = find_tool('apksigner', ['/usr/bin/apksigner'])
    if not apksigner:
        raise RuntimeError("apksigner tool not found!")
    log(f"Using apksigner: {apksigner}")

    ensure_keystore()

    unaligned_apk = os.path.join(BIN_DIR, 'unaligned.apk')
    if os.path.isfile(unaligned_apk):
        os.remove(unaligned_apk)

    # 1. Package resources and generate R.java
    log("Step 1/5: Packaging resources with aapt...")
    manifest_xml = os.path.join(ANDROID_DIR, 'AndroidManifest.xml')
    cmd_aapt = [
        aapt, 'package', '-f', '-m',
        '-J', SRC_DIR,
        '-M', manifest_xml,
        '-S', RES_DIR,
        '-I', android_jar,
        '-F', unaligned_apk
    ]
    subprocess.check_call(cmd_aapt)

    # 2. Compile Java sources
    log("Step 2/5: Compiling Java source files with javac...")
    java_files = glob.glob(os.path.join(SRC_DIR, '**', '*.java'), recursive=True)
    if not java_files:
        raise RuntimeError(f"No Java source files found in {SRC_DIR}")
    cmd_javac = [
        javac, '-source', '8', '-target', '8',
        '-cp', android_jar,
        '-d', classes_dir
    ] + java_files
    subprocess.check_call(cmd_javac)

    # 3. Convert to DEX
    log("Step 3/5: Converting class bytecode to Dalvik DEX...")
    classes_dex = os.path.join(BIN_DIR, 'classes.dex')
    if os.path.isfile(classes_dex):
        os.remove(classes_dex)
    if d8:
        compiled_classes = glob.glob(os.path.join(classes_dir, '**', '*.class'), recursive=True)
        cmd_dex = [d8, '--lib', android_jar, '--output', BIN_DIR] + compiled_classes
        subprocess.check_call(cmd_dex)
    else:
        cmd_dex = [dx, '--dex', f'--output={classes_dex}', classes_dir]
        subprocess.check_call(cmd_dex)

    if not os.path.isfile(classes_dex):
        raise RuntimeError(f"Failed to generate {classes_dex}")

    # Add classes.dex and web assets into unaligned APK
    log("Adding classes.dex and web assets to APK archive...")
    with zipfile.ZipFile(unaligned_apk, 'a', compression=zipfile.ZIP_DEFLATED) as apk_zip:
        apk_zip.write(classes_dex, 'classes.dex')
        # Embed web assets
        if os.path.isdir(DIST_DIR):
            for root, dirs, files in os.walk(DIST_DIR):
                for file in files:
                    full_p = os.path.join(root, file)
                    rel_p = os.path.relpath(full_p, DIST_DIR)
                    # Don't embed downloads inside the APK itself
                    if rel_p.startswith('downloads/'):
                        continue
                    arcname = f"assets/www/{rel_p}"
                    apk_zip.write(full_p, arcname)

    # 4. Zipalign APK
    log("Step 4/5: Aligning APK with 4-byte boundaries (zipalign)...")
    aligned_apk = os.path.join(BIN_DIR, 'aligned.apk')
    if os.path.isfile(aligned_apk):
        os.remove(aligned_apk)
    cmd_zipalign = [zipalign, '-v', '-p', '4', unaligned_apk, aligned_apk]
    subprocess.check_call(cmd_zipalign, stdout=subprocess.DEVNULL)

    # 5. Sign APK with apksigner (v1, v2, v3 schemes)
    log("Step 5/5: Cryptographically signing APK with apksigner...")
    if os.path.isfile(OUTPUT_APK):
        os.remove(OUTPUT_APK)
    cmd_sign = [
        apksigner, 'sign',
        '--ks', KEYSTORE,
        '--ks-pass', 'pass:akramwhatsapppro',
        '--key-pass', 'pass:akramwhatsapppro',
        '--ks-key-alias', 'akrampro',
        '--out', OUTPUT_APK,
        aligned_apk
    ]
    subprocess.check_call(cmd_sign)

    # Verify signature
    cmd_verify = [apksigner, 'verify', '-v', OUTPUT_APK]
    verify_proc = subprocess.run(cmd_verify, capture_output=True, text=True)
    if verify_proc.returncode != 0:
        raise RuntimeError(f"APK verification failed:\n{verify_proc.stderr}")

    size_bytes = os.path.getsize(OUTPUT_APK)
    size_mb = size_bytes / (1024 * 1024)
    log(f"SUCCESS: Genuine Android APK built and verified: {OUTPUT_APK} ({size_mb:.2f} MB / {size_bytes} bytes)")

    # Copy to dist/downloads/ if dist directory exists
    if os.path.isdir(DIST_DIR):
        os.makedirs(os.path.join(DIST_DIR, 'downloads'), exist_ok=True)
        shutil.copyfile(OUTPUT_APK, DIST_APK)
        log(f"Copied APK to production distribution folder: {DIST_APK}")

if __name__ == '__main__':
    try:
        build_genuine_apk()
    except Exception as e:
        log(f"ERROR: {e}")
        sys.exit(1)
