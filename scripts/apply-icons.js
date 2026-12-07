// Salin ikon app ke projek Android (jalankan selepas `npx cap add android`)
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'resources', 'android-res');
const dst = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
if (!fs.existsSync(dst)) { console.log('Folder android/ belum ada. Jalankan: npx cap add android'); process.exit(0); }
fs.cpSync(src, dst, { recursive: true, force: true });
console.log('Ikon app dipasang.');
