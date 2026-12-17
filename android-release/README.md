# PrimeMeet Android release

This branch prepares the existing PrimeMeet PWA for Android distribution using a Trusted Web Activity (TWA). The production web app remains hosted at:

- https://prime-meet.oghenetegaumunadi.workers.dev
- Web manifest: https://prime-meet.oghenetegaumunadi.workers.dev/manifest.webmanifest

## Fixed Android identity

- Application ID: `com.koastatech.primemeet`
- Display name: `PrimeMeet`
- Initial version: `1.0.0` (version code `1`)

Do not change the application ID after the first Play Store release.

## Current approach

The Android shell uses Bubblewrap / Trusted Web Activity and reuses the production PWA. It does not replace the web application or its Supabase and Cloudflare services.

## Required before a signed release

1. Run Bubblewrap's PWA quality validation against the production URL and resolve any failures.
2. Generate and securely retain the permanent Android upload keystore. Never commit the keystore or passwords.
3. Generate the Android project from `twa-manifest.json` with the current Bubblewrap CLI.
4. Build and test a signed APK on physical Android devices.
5. Obtain the SHA-256 signing certificate fingerprint and publish the matching Digital Asset Links JSON at `/.well-known/assetlinks.json` on the production origin.
6. Verify TWA domain association and notification behavior, including notification permission, push delivery, tap-through navigation, and sign-in/session persistence.
7. Confirm the generated Android project targets the Google Play-required API level at submission time (currently API 36 for new apps and updates from 31 August 2026).
8. Produce and review the signed Android App Bundle (.aab), store listing, privacy policy, Data Safety declaration, content rating, and reviewer access instructions.

## Signing and secrets

The configured keystore path is `./android.keystore` and alias is `primemeet`. The actual keystore is intentionally not present in this repository. Store its passwords and encoded keystore only in a secure secret manager / GitHub Actions secrets if CI signing is introduced.

## Important

The TWA project is not ready for Play Store submission until Digital Asset Links verification, real-device testing, signing, policy declarations, and Play Console review are complete. The production `main` branch is intentionally untouched while this work is prepared.
