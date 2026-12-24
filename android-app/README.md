# Pluto for Android (native)

The app for users: claim expenses, attach receipts, follow approvals and payments. Kotlin and Jetpack Compose, on the same Supabase project as the website.

- **Users only.** Approvers, admins and super admins are told to sign in on a computer. `mayUseApp` in `data/Rules.kt` decides; it is checked at sign-in and again at every sync.
- **Separate from `android-twa/`.** This app is `app.pluto.android`, so both can be installed side by side.
- The Supabase address and publishable key come from the repository's `.env`.

## Build

Needs JDK 17 or newer and Android SDK 36.

```sh
./gradlew :app:assembleDebug          # to try it
./gradlew :app:testDebugUnitTest      # rules, sync and screens (-Pshots=/some/dir saves pictures)
PLUTO_KEYSTORE=/path/pluto-release.jks PLUTO_KEYSTORE_PASSWORD=... ./gradlew :app:assembleRelease
```

Every release must be signed with the same Pluto key and raise `versionCode` in `app/build.gradle.kts`. The key never goes in the repository.

`-PplutoTestServer=http://10.0.2.2:8787` points a debug build at a stand-in server.

Fonts: Bricolage Grotesque and Figtree, both under the SIL Open Font License.
