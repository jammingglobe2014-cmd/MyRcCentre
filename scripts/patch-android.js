// Tambah permission Bluetooth ke AndroidManifest.xml (dijalankan oleh GitHub Actions)
const fs = require('fs'), path = require('path');
const f = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let x = fs.readFileSync(f, 'utf8');
if (!x.includes('BLUETOOTH_SCAN')) {
  const perms = `
    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-feature android:name="android.hardware.bluetooth_le" android:required="true" />
`;
  x = x.replace('<application', perms + '\n    <application');
  if (!x.includes('xmlns:tools')) x = x.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
  x = x.replace('android:usesPermissionFlags="neverForLocation"', 'android:usesPermissionFlags="neverForLocation" tools:targetApi="s"');
  fs.writeFileSync(f, x);
  console.log('Permission Bluetooth ditambah.');
} else console.log('Permission sudah ada.');
