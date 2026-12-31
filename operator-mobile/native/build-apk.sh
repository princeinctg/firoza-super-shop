#!/bin/bash
set -e
SDK=$HOME/android-sdk
BT=$SDK/build-tools/34.0.0
AJ=$SDK/platforms/android-34/android.jar
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/gen build/classes build/dex
export PATH="$HOME/jdk17/bin:$PATH"
source ../../scripts/fcm-android-deps.sh com.firoza.supershop.operator build
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/unsigned.apk -I $AJ --manifest AndroidManifest.xml --java build/gen --extra-packages "$FCM_EXTRA_PKGS" --auto-add-overlay --min-sdk-version 23 --target-sdk-version 34 --version-code 32 --version-name 3.12 build/res.zip $FCM_RES_ZIPS
javac -encoding UTF-8 -source 17 -target 17 -cp $AJ:$FCM_CP -d build/classes $(find src build/gen -name '*.java')
$BT/d8 --lib $AJ --min-api 23 --output build/dex $(find build/classes -name '*.class') $FCM_JARS
cp build/dex/classes.dex build/classes.dex && cd build && zip -q unsigned.apk classes.dex && cd ..
$BT/zipalign -f 4 build/unsigned.apk build/aligned.apk
if [ ! -f release.keystore ]; then
  keytool -genkeypair -keystore release.keystore -alias firoza -keyalg RSA -keysize 2048 -validity 10000 -storepass firoza123 -keypass firoza123 -dname "CN=Firoza Super Shop, O=Firoza, C=BD" >/dev/null 2>&1
fi
mkdir -p $HOME/workspace/your_files
$BT/apksigner sign --ks release.keystore --ks-pass pass:firoza123 --key-pass pass:firoza123 --out $HOME/workspace/your_files/Firoza-Operator.apk build/aligned.apk
$BT/apksigner verify --print-certs $HOME/workspace/your_files/Firoza-Operator.apk | head -3
ls -lh $HOME/workspace/your_files/Firoza-Operator.apk
