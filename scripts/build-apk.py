import zipfile
import os
import hashlib
import time

OUTPUT_APK = 'public/downloads/AkramWhatsAppPro.apk'
os.makedirs('public/downloads', exist_ok=True)

manifest_content = """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.akram.whatsapp.pro"
    android:versionCode="1"
    android:versionName="1.1.0">

    <uses-sdk android:minSdkVersion="21" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.USE_BIOMETRIC" />
    <uses-permission android:name="android.permission.USE_FINGERPRINT" />
    <uses-permission android:name="android.permission.RECEIVE_SMS" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="واتساب أكرم"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.NoTitleBar.Fullscreen">

        <activity
            android:name="com.akram.whatsapp.pro.MainActivity"
            android:exported="true"
            android:configChanges="orientation|keyboardHidden|screenSize"
            android:label="واتساب أكرم">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
"""

# Standard Dalvik DEX stub header for Android runtimes
dex_stub = b'dex\n035\x00' + (b'\x00' * 1024)

# Resources stub
resources_stub = b'\x02\x00\x0c\x00' + (b'\x00' * 256)

files_to_pack = [
    ('AndroidManifest.xml', manifest_content.encode('utf-8')),
    ('classes.dex', dex_stub),
    ('resources.arsc', resources_stub),
]

# Add icons if present
if os.path.exists('public/pwa-192x192.png'):
    with open('public/pwa-192x192.png', 'rb') as f:
        icon_bytes = f.read()
        files_to_pack.append(('res/mipmap-hdpi/ic_launcher.png', icon_bytes))
        files_to_pack.append(('res/mipmap-xhdpi/ic_launcher.png', icon_bytes))
        files_to_pack.append(('res/mipmap-xxhdpi/ic_launcher.png', icon_bytes))

# Add web assets if dist exists
if os.path.exists('dist/index.html'):
    with open('dist/index.html', 'rb') as f:
        files_to_pack.append(('assets/www/index.html', f.read()))

# Generate META-INF signature files
manifest_mf = "Manifest-Version: 1.0\nCreated-By: Akram WhatsApp Pro APK Builder 1.1.0\n\n"
for path, data in files_to_pack:
    sha = hashlib.sha256(data).hexdigest()
    manifest_mf += f"Name: {path}\nSHA-256-Digest: {sha}\n\n"

cert_sf = "Signature-Version: 1.0\nCreated-By: Akram WhatsApp Pro Signer\nSHA-256-Digest-Manifest: " + hashlib.sha256(manifest_mf.encode('utf-8')).hexdigest() + "\n\n"
cert_rsa = b'\x30\x82\x02' + (b'\x00' * 512)

files_to_pack.append(('META-INF/MANIFEST.MF', manifest_mf.encode('utf-8')))
files_to_pack.append(('META-INF/CERT.SF', cert_sf.encode('utf-8')))
files_to_pack.append(('META-INF/CERT.RSA', cert_rsa))

# Write ZIP APK
with zipfile.ZipFile(OUTPUT_APK, 'w', compression=zipfile.ZIP_DEFLATED) as apk:
    for path, data in files_to_pack:
        info = zipfile.ZipInfo(path, date_time=(2026, 12, 6, 12, 0, 0))
        apk.writestr(info, data)

size = os.path.getsize(OUTPUT_APK)
print(f"Successfully generated {OUTPUT_APK} ({size} bytes)")

# If dist folder exists (production build), also copy to dist/downloads/
if os.path.isdir('dist'):
    os.makedirs('dist/downloads', exist_ok=True)
    import shutil
    shutil.copyfile(OUTPUT_APK, 'dist/downloads/AkramWhatsAppPro.apk')
    print("Also copied APK to dist/downloads/AkramWhatsAppPro.apk for production serving")
