# Firebase Cloud Messaging Android deps for the manual (no-Gradle) APK
# builds. Sourced by each shell's build-apk.sh:
#   source ../../scripts/fcm-android-deps.sh <package> <build-dir>
# Sets: FCM_CP (javac classpath), FCM_JARS (d8 inputs), FCM_RES_ZIPS
# (aapt2 compiled library resources), FCM_EXTRA_PKGS (library R packages).
#
# google-services.json is NEVER committed (repo is public). It is read
# from $GOOGLE_SERVICES_JSON or ~/workspace/firoza-secrets/google-services.json
# and only the generated values.xml lands in the local build dir / APK.
FCM_PACKAGE="$1"
FCM_BUILD="$2"
FCM_CACHE="${FCM_CACHE:-$HOME/.cache/firoza-fcm-deps}"
mkdir -p "$FCM_CACHE/libs" "$FCM_CACHE/extracted" "$FCM_BUILD/fcm-res"

# NOTE 2026-12-28 5-step audit (proven binary scan): play-services-tasks
# 18.1.0 + cloud-messaging 17.2.0 require basement 18.3.0; with 18.2.0
# Tasks.call -> Preconditions.checkNotGoogleApiHandlerThread() is missing
# = NoSuchMethodError seconds after launch (FCM token fetch). Base/basement
# aligned 18.3.0, components 17.1.5, installations-interop 17.1.1 per POMs.
# NOTE 2026-12-28 crash fix 2 (proven, King crash logs Dbx7kd/JVPVgk/yAHvtr):
# firebase-annotations 16.1.0 lacks annotations/concurrent/Background
# (added 16.2.0); FirebaseInstallationsRegistrar loads Background.class
# at FirebaseApp init -> NoClassDefFoundError in FirebaseInitProvider,
# all 3 apps crash on open. Keep >=16.2.0.
# NOTE 2026-12-28 crash fix: annotation/collection plain jars are KMP
# metadata with ZERO .class files, and coroutines/concurrent/arch-core
# transitive deps were missing -> NoClassDefFoundError on app open in
# all 3 shells. Keep the full transitive set below.
# group artifact version type — pinned, downloaded from Google Maven /
# Maven Central at build time (nothing binary committed to the repo).
FCM_DEPS="
com.google.firebase firebase-messaging 23.4.1 aar
com.google.firebase firebase-common 20.4.2 aar
com.google.firebase firebase-components 17.1.5 aar
com.google.firebase firebase-installations 17.2.0 aar
com.google.firebase firebase-installations-interop 17.1.1 aar
com.google.firebase firebase-iid-interop 17.1.0 aar
com.google.firebase firebase-measurement-connector 19.0.0 aar
com.google.firebase firebase-datatransport 18.1.7 aar
com.google.firebase firebase-encoders-json 18.0.0 aar
com.google.firebase firebase-annotations 16.2.0 jar
com.google.firebase firebase-encoders 17.0.0 jar
com.google.firebase firebase-encoders-proto 16.0.0 jar
com.google.android.gms play-services-base 18.3.0 aar
com.google.android.gms play-services-basement 18.3.0 aar
com.google.android.gms play-services-tasks 18.1.0 aar
com.google.android.gms play-services-cloud-messaging 17.2.0 aar
com.google.android.gms play-services-stats 17.0.2 aar
com.google.android.datatransport transport-api 3.1.0 aar
com.google.android.datatransport transport-runtime 3.1.9 aar
com.google.android.datatransport transport-backend-cct 3.1.9 aar
androidx.core core 1.13.1 aar
androidx.lifecycle lifecycle-runtime 2.7.0 aar
androidx.versionedparcelable versionedparcelable 1.1.1 aar
androidx.annotation annotation-jvm 1.8.0 jar
androidx.annotation annotation-experimental 1.4.0 aar
androidx.lifecycle lifecycle-common 2.7.0 jar
androidx.collection collection 1.0.0 jar
org.jetbrains.kotlin kotlin-stdlib 1.9.0 jar
com.google.errorprone error_prone_annotations 2.18.0 jar
com.google.code.findbugs jsr305 3.0.2 jar
javax.inject javax.inject 1 jar
com.google.guava listenablefuture 1.0 jar
androidx.concurrent concurrent-futures 1.1.0 jar
androidx.arch.core core-common 2.2.0 jar
androidx.arch.core core-runtime 2.2.0 aar
androidx.interpolator interpolator 1.0.0 aar
androidx.profileinstaller profileinstaller 1.3.1 aar
androidx.fragment fragment 1.6.2 aar
androidx.activity activity 1.8.2 aar
androidx.savedstate savedstate 1.2.1 aar
androidx.loader loader 1.1.0 aar
androidx.lifecycle lifecycle-viewmodel 2.7.0 aar
androidx.lifecycle lifecycle-livedata-core 2.7.0 aar
androidx.legacy legacy-support-core-utils 1.0.0 aar
org.jetbrains.kotlinx kotlinx-coroutines-core-jvm 1.6.4 jar
org.jetbrains.kotlinx kotlinx-coroutines-android 1.6.4 jar
org.jetbrains.kotlinx kotlinx-coroutines-play-services 1.6.4 jar
org.checkerframework checker-qual 3.33.0 jar
org.jspecify jspecify 1.0.0 jar
com.google.firebase firebase-common-ktx 20.4.2 aar
androidx.lifecycle lifecycle-viewmodel-savedstate 2.7.0 aar
androidx.startup startup-runtime 1.1.1 aar
androidx.tracing tracing 1.2.0 aar
androidx.viewpager viewpager 1.0.0 aar
androidx.core core-ktx 1.13.1 aar
androidx.customview customview 1.1.0 aar
"

FCM_CP=""
FCM_JARS=""
FCM_RES_ZIPS=""
# Library packages whose R classes aapt2 must generate.
FCM_EXTRA_PKGS="androidx.core:com.google.android.gms.base:com.google.android.gms.common:com.google.firebase:com.google.firebase.messaging:androidx.lifecycle.runtime:androidx.fragment:androidx.activity:androidx.savedstate:androidx.profileinstaller:androidx.loader:androidx.lifecycle.viewmodel:androidx.startup:androidx.customview:androidx.tracing"

while read -r group artifact version type; do
  [ -z "$group" ] && continue
  file="$FCM_CACHE/libs/$artifact-$version.$type"
  if [ ! -f "$file" ]; then
    path="$(echo "$group" | tr . /)/$artifact/$version/$artifact-$version.$type"
    curl -fsSL --max-time 120 -o "$file" "https://dl.google.com/dl/android/maven2/$path" \
      || curl -fsSL --max-time 120 -o "$file" "https://repo.maven.apache.org/maven2/$path"
  fi
  if [ "$type" = "aar" ]; then
    dir="$FCM_CACHE/extracted/$artifact-$version"
    if [ ! -f "$dir/classes.jar" ]; then
      mkdir -p "$dir" && (cd "$dir" && unzip -oq "$file")
    fi
    jar="$dir/classes.jar"
    if [ -d "$dir/res" ] && [ -n "$(find "$dir/res" -type f | head -1)" ]; then
      zip="$FCM_BUILD/fcm-res/$artifact.zip"
      "$BT/aapt2" compile --dir "$dir/res" -o "$zip"
      FCM_RES_ZIPS="$FCM_RES_ZIPS $zip"
    fi
  else
    jar="$file"
  fi
  FCM_CP="${FCM_CP:+$FCM_CP:}$jar"
  FCM_JARS="$FCM_JARS $jar"
done <<EOF
$FCM_DEPS
EOF

# Generate google-services values for this package (local build dir only).
GS_JSON="${GOOGLE_SERVICES_JSON:-$HOME/workspace/firoza-secrets/google-services.json}"
if [ ! -f "$GS_JSON" ]; then
  echo "ERROR: google-services.json not found at $GS_JSON (set GOOGLE_SERVICES_JSON)" >&2
  exit 1
fi
mkdir -p "$FCM_BUILD/fcm-res/gs/values"
python3 - "$GS_JSON" "$FCM_PACKAGE" "$FCM_BUILD/fcm-res/gs/values/google-services.xml" <<'PY'
import json, sys, xml.sax.saxutils as x
data = json.load(open(sys.argv[1])); pkg = sys.argv[2]
client = next((c for c in data.get("client", [])
               if c.get("client_info", {}).get("android_client_info", {}).get("package_name") == pkg), None)
if not client:
    sys.exit(f"google-services.json has no client for {pkg}")
info = data.get("project_info", {})
api_key = (client.get("api_key") or [{}])[0].get("current_key", "")
vals = {
    "google_app_id": client["client_info"]["mobilesdk_app_id"],
    "google_api_key": api_key,
    "google_crash_reporting_api_key": api_key,
    "gcm_defaultSenderId": str(info.get("project_number", "")),
    "project_id": info.get("project_id", ""),
    "google_storage_bucket": info.get("storage_bucket", ""),
}
out = ['<?xml version="1.0" encoding="utf-8"?>', "<resources>"]
for k, v in vals.items():
    if v:
        out.append(f'    <string name="{k}" translatable="false">{x.escape(str(v))}</string>')
out.append("</resources>")
open(sys.argv[3], "w").write("\n".join(out) + "\n")
print(f"google-services values generated for {pkg}")
PY
"$BT/aapt2" compile --dir "$FCM_BUILD/fcm-res/gs" -o "$FCM_BUILD/fcm-res/google-services.zip"
FCM_RES_ZIPS="$FCM_RES_ZIPS $FCM_BUILD/fcm-res/google-services.zip"
