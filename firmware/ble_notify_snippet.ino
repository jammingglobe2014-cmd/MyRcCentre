// Snippet BLE untuk ESP32-C3 (Arduino-ESP32). Gabungkan dengan kod GPS anda.
// Penting: setiap paket dihantar dipecah ikut MTU dan ditamatkan dengan '\n'.
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define SERVICE_UUID "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID      "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
#define TX_UUID      "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

BLECharacteristic *txChar;
bool bleConnected = false;
uint16_t blePayload = 20;               // dikemas kini bila MTU dirunding

class SrvCb : public BLEServerCallbacks {
  void onConnect(BLEServer *s) override { bleConnected = true; }
  void onDisconnect(BLEServer *s) override { bleConnected = false; blePayload = 20; BLEDevice::startAdvertising(); }
  void onMtuChanged(BLEServer *s, esp_ble_gatts_cb_param_t *p) override { blePayload = p->mtu.mtu - 3; }
};

class RxCb : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String cmd = c->getValue().c_str();
    cmd.trim();
    if (cmd == "RESET_DATA") { /* reset max speed, fasa & drag di sini */ }
  }
};

void bleBegin() {
  BLEDevice::init("ATGM336H_Race_Tester");
  BLEDevice::setMTU(247);
  BLEServer *srv = BLEDevice::createServer();
  srv->setCallbacks(new SrvCb());
  BLEService *svc = srv->createService(SERVICE_UUID);
  txChar = svc->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCb());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);   // nama muat dalam scan response
  adv->start();
}

// Panggil dengan string paket penuh: "laju,max,fasa,run,sat,lock,...|p1|p2|p3|p4|p5|nmea"
void bleSendPacket(const String &pkt) {
  if (!bleConnected) return;
  String msg = pkt + "\n";
  for (size_t i = 0; i < msg.length(); i += blePayload) {
    String part = msg.substring(i, i + blePayload);
    txChar->setValue((uint8_t *)part.c_str(), part.length());
    txChar->notify();
    delay(4);
  }
}
