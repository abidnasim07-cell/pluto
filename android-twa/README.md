# Pluto Android app (Trusted Web Activity)

A thin Android wrapper that opens the live site (https://cloudpluto.vercel.app/app) full-screen.
Web deploys show up in the app straight away; a new APK is only needed to change the app's
name, icon, start URL or colours.

Package: `app.vercel.cloudpluto.twa`. Full-screen (no URL bar) depends on
`public/.well-known/assetlinks.json` matching the signing key's SHA-256 fingerprint.

## Rebuild

Needs JDK 17+, Gradle 8.9+ and the Android SDK (platform 35). The keystore is NOT in git.

```
cd android-twa
echo "sdk.dir=/path/to/android-sdk" > local.properties
export PLUTO_KEYSTORE=/path/to/pluto-release.jks PLUTO_KEYSTORE_PASSWORD=...
gradle assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
```

Bump `versionCode` in `app/build.gradle` for each new APK, and always sign with the same keystore,
or phones will refuse the update.
