# GPS Race Tester (APK) - Capacitor + BLE + Firebase

## 1. Firebase (sekali sahaja)
1. console.firebase.google.com > Create project.
2. Authentication > Sign-in method > aktifkan **Google**.
3. Firestore Database > Create (production mode) > tab Rules > tampal isi `firestore.rules` > Publish.
4. Project settings > Add app > **Web** > salin config ke `src/firebase-config.js`.
5. Project settings > Add app > **Android**, package name: `com.racetester.gps`.
   Masukkan **SHA-1** (debug): `cd android && ./gradlew signingReport`.
   Muat turun `google-services.json` > letak di `android/app/`.
   (Bila keluarkan APK release, tambah juga SHA-1 keystore release.)

## 2. Bina app
```
npm install
npm run build             # Vite -> folder www/
npx cap add android
npm run sync              # build + cap sync + pasang ikon app (guna ini setiap kali ubah kod)
npx cap open android      # buka Android Studio > Build > Build APK(s)
```
Tambah dalam `android/app/src/main/AndroidManifest.xml` (dalam <manifest>):
```
<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-feature android:name="android.hardware.bluetooth_le" android:required="true" />
```
Dalam `android/app/build.gradle` pastikan ada `apply plugin: 'com.google.gms.google-services'`
(Capacitor biasanya tambah automatik bila `google-services.json` wujud) dan plugin Google Services dalam `android/build.gradle`.
Rujuk README plugin @capacitor-community/bluetooth-le dan @capacitor-firebase/authentication jika versi Capacitor berbeza.

## 3. Firmware ESP32-C3
Lihat `firmware/ble_notify_snippet.ino`. Wajib:
- Nama BLE `ATGM336H_Race_Tester`, service NUS.
- Setiap paket dipecah ikut MTU dan **ditamatkan dengan `\n`** (app susun semula serpihan ikut `\n`).
- Format paket sama seperti HTML asal.

## Peraturan hantar automatik
- Drag 40M: dihantar bila status bertukar kepada SELESAI.
- Max Speed: dihantar bila tekan TAMAT SESI atau BLE terputus.
- Hanya jika GPS lock = YES dan satelit >= 6 (ubah `MIN_SATS` dalam index.html).

## Jika senarai Bluetooth tak keluar
1. Semak permission **Nearby devices** (Android 12+) atau **Location** (Android 11 ke bawah) di Settings app.
2. Pastikan <uses-permission> BLUETOOTH_SCAN & BLUETOOTH_CONNECT ada dalam AndroidManifest.xml, kemudian `npm run sync` dan bina semula.
3. Uji dahulu dengan nRF Connect: ESP32-C3 mesti nampak di sana.
4. Firmware: `adv->setScanResponse(true);` supaya nama peranti muncul.

## Ikon app
Ikon sudah disediakan dalam `resources/android-res/` dan dipasang automatik oleh `npm run sync`
(atau `npm run icons`). Jika ikon lama masih keluar, nyahpasang app dari telefon dan pasang semula.

## Bina APK dengan GitHub (tanpa Android Studio)
1. Cipta repo **private** di GitHub dan upload semua fail projek ini (termasuk folder `.github`, `keystore`, `scripts`).
2. Isi `src/firebase-config.js` (web config) dan upload `google-services.json` ke akar repo.
3. Dalam Firebase > app Android, masukkan SHA-1 keystore tetap dalam projek ini (lihat bawah).
4. Tab **Actions** > **Build APK** > **Run workflow**. Selepas ~5-10 minit, muat turun `GPS-Race-Tester-apk` di bahagian Artifacts.
Keystore dalam `keystore/` ialah keystore debug untuk ujian sahaja.

## Sosial (post, komen, mesej)
- Firebase Console > **Storage** > Get started. Storage mungkin memerlukan pelan **Blaze** (bayar ikut guna, ada kuota percuma). Letakkan **budget alert** untuk keselamatan.
- Storage > Rules: tampal isi `storage.rules` > Publish. Firestore > Rules: tampal semula `firestore.rules` terkini.
- Video: maksimum 30 saat dan 50MB (disemak dalam app dan peraturan Storage). Tiada pemampatan video dalam app, jadi rakam pada 720p.
- Mesej peribadi disimpan di Firestore dan tidak disulitkan hujung ke hujung.
