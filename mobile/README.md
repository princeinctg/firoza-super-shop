# Firoza Super Shop — Customer Android App

Same live backend/database as the customer website:
https://firoza-super-shop-server.onrender.com
Package: com.firoza.supershop · Customer logo icon/splash included.

## Build APK (free, EAS cloud — needs a free Expo account)
1. Create free account: https://expo.dev/signup
2. In this folder run:
   npx eas-cli login
   npx eas-cli build --platform android --profile preview
3. EAS gives a download link for the APK — install it on the phone.

Local build alternative: Android Studio / JDK 17 + Android SDK, then
npx expo prebuild --platform android && cd android && ./gradlew assembleRelease
