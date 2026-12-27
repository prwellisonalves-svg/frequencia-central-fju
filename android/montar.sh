#!/bin/bash
# Uso: SENHA=... VC=1 VN=1.0 ./montar.sh  → central-fju.apk
set -e; cd "$(dirname "$0")"; rm -rf out; mkdir -p out/c out/d
lib/aapt2 compile --dir res -o out/res.zip
lib/aapt2 link -I lib/android.jar --manifest AndroidManifest.xml --min-sdk-version 23 --target-sdk-version 35 --version-code $VC --version-name $VN --java out/gen -o out/base.apk out/res.zip
CP=lib/browser.jar:lib/core.jar:lib/annotation.jar:lib/collection.jar:lib/cf.jar:lib/lf.jar:lib/abh.jar
javac -nowarn --release 8 -cp lib/android.jar:$CP -d out/c $(find src out/gen -name '*.java') 2>&1 | grep -v "JAVA_TOOL\|warning\|^Note" || true
cat > out/r.pro <<'P'
-keep class app.centralfju.frequencia.Entrada { *; }
-keep class android.support.customtabs.** { *; }
-keep class androidx.browser.customtabs.** { *; }
-keep class androidx.browser.trusted.** { *; }
-keep class com.google.androidbrowserhelper.trusted.DelegationService { *; }
-keep class com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity { *; }
-dontobfuscate
-dontwarn **
P
(cd out/c && zip -qr ../c.jar .)
java -cp lib/r8.jar com.android.tools.r8.R8 --release --min-api 23 --lib lib/android.jar --lib $(dirname $(dirname $(readlink -f $(which javac)))) --pg-conf out/r.pro --output out/d out/c.jar ${CP//:/ } 2>&1 | grep -v JAVA_TOOL || true
cp out/base.apk out/u.apk; (cd out/d && zip -q ../u.apk classes.dex)
zipalign -f -p 4 out/u.apk out/a.apk
apksigner sign --ks chave/central-fju.jks --ks-key-alias central-fju --ks-pass env:SENHA --out central-fju.apk out/a.apk 2>&1 | grep -v JAVA_TOOL || true
ls -la central-fju.apk
