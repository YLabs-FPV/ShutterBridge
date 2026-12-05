#include "camera/dji/DjiOsmoCamera.h"

#include <Arduino.h>

#include <cstring>

#include "camera/AdvertProbe.h"
#include "camera/BleTxPower.h"
#include "camera/dji/DjiFormats.h"
#include "config/Settings.h"
#include "net/RadioCoex.h"

namespace {
    constexpr uint16_t UUID_SERVICE = 0xFFF0;
    constexpr uint16_t UUID_WRITE   = 0xFFF5;
    constexpr uint16_t UUID_NOTIFY  = 0xFFF4;

    // Opaque identify handshake, replayed as-is to open the control gate
    const uint8_t IDENTIFY[] = {0x55, 0x22, 0x04, 0xea, 0x02, 0x07, 0x6b, 0xb9, 0x40,
                                0x07, 0x45, 0x0f, 0x30, 0x30, 0x31, 0x37, 0x34, 0x38,
                                0x30, 0x38, 0x39, 0x34, 0x35, 0x33, 0x33, 0x35, 0x32,
                                0x04, 0x32, 0x30, 0x35, 0x30, 0xc7, 0x88};

    // Named camera parameter carrying [resolution idx][fps idx]...
    constexpr char PARAM_VIDEO_FORMAT[] = "cam_video_param_v2";

    // Wake: session open/keepalive frames go to 0xF0, the wake itself to 0x1C
    constexpr uint8_t ADDR_SESSION        = 0xF0;
    constexpr uint8_t ADDR_WAKE           = 0x1C;
    const uint8_t     SESSION_OPEN[]      = {0x04, 0x00};
    const uint8_t     SESSION_KEEPALIVE[] = {0x01, 0x01};

    // A just-woken camera reports a shooting mode before it can record cleanly; recording right
    // away can leave a broken file
    constexpr uint32_t kWakeRecordSettleMs = 1000;

    inline uint16_t le16(const uint8_t* p) {
        return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
    }
    inline uint32_t le32(const uint8_t* p) {
        return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
               ((uint32_t)p[3] << 24);
    }
}  // namespace

class DjiOsmoCamera::ClientCB : public NimBLEClientCallbacks {
   public:
    explicit ClientCB(DjiOsmoCamera* owner) : owner_(owner) {
    }
    void onDisconnect(NimBLEClient*, int reason) override {
        owner_->connected_ = false;
        owner_->waking_    = false;
        owner_->chWrite_   = nullptr;
        owner_->chNotify_  = nullptr;
        owner_->status_    = CameraStatus{};

        // Pending record work dies with the link
        owner_->deferredRecAtMs_ = 0;
        Serial.printf("[dji] disconnected (reason 0x%02x)\n", reason);
    }

   private:
    DjiOsmoCamera* owner_;
};

DjiOsmoCamera::DjiOsmoCamera(const char* macAddress, const char* namePrefix)
    : mac_(macAddress ? macAddress : ""), namePrefix_(namePrefix ? namePrefix : "") {
}

bool DjiOsmoCamera::begin() {
    NimBLEDevice::init("ShutterBridge");
    applyBleTxPower();
    cb_ = new ClientCB(this);
    if (g_settings.autoWake)
        wake_.start();
    return attempt();
}

bool DjiOsmoCamera::attempt() {
    if (!haveAddr_) {
        if (!resolveAddress())
            return false;
        haveAddr_ = true;
    }
    // A powered-off camera keeps advertising and still accepts a connection, then drops it a few
    // seconds later. Its manufacturer data ends with a state byte: 0x02 on, 0x03 off
    camOff_ = false;
    AdvertInfo adv;
    if (probeAdvert(mac_, "", 1500, adv)) {
        const std::string& m     = adv.mfr;
        const bool         known = m.size() >= 12 && (uint8_t)m[0] == 0xAA && (uint8_t)m[1] == 0x08;
        camOff_                  = known && ((uint8_t)m[11] & 0x01);
        advMisses_               = 0;
        visible_                 = true;
    } else if (advMisses_ < 255 && ++advMisses_ >= 2 && visible_) {
        // Two misses in a row: not advertising (out of range, battery out) - can't be woken
        visible_ = false;
        Serial.println("[dji] camera not advertising - switch it on by hand");
    }
    if (camOff_ != lastCamOff_) {
        Serial.println(camOff_ ? "[dji] camera powered off" : "[dji] camera powered on");
        lastCamOff_ = camOff_;
    }
    if (camOff_) {
        if (!wake_.active())
            return false;
        Serial.println("[dji] waking camera");
        waking_ = true;
    }
    const bool ok = connect();
    if (!ok)
        waking_ = false;
    return ok;
}

bool DjiOsmoCamera::resolveAddress() {
    if (mac_.empty())
        return false;
    addr_ = NimBLEAddress(mac_, BLE_ADDR_PUBLIC);
    Serial.printf("[dji] bound MAC %s\n", addr_.toString().c_str());
    return true;
}

bool DjiOsmoCamera::connect() {
    Serial.printf("[dji] connecting to %s ...\n", addr_.toString().c_str());
    if (!client_)
        client_ = NimBLEDevice::createClient();
    client_->setClientCallbacks(cb_, /*deleteCallbacks=*/false);
    client_->setConnectTimeout(g_apHasClient ? 2000 : 3000);

    if (!client_->connect(addr_)) {
        Serial.println("[dji] connect failed");
        return false;
    }

    NimBLERemoteService* svc = client_->getService(NimBLEUUID(UUID_SERVICE));
    if (!svc) {
        Serial.println("[dji] service fff0 not found");
        client_->disconnect();
        return false;
    }
    chNotify_ = svc->getCharacteristic(NimBLEUUID(UUID_NOTIFY));
    chWrite_  = svc->getCharacteristic(NimBLEUUID(UUID_WRITE));
    if (!chNotify_ || !chWrite_) {
        Serial.println("[dji] fff4/fff5 not found");
        client_->disconnect();
        return false;
    }

    scanner_.reset();
    status_ = CameraStatus{};
    chNotify_->subscribe(
        true, [this](NimBLERemoteCharacteristic*, uint8_t* d, size_t n, bool) { onNotify(d, n); });

    connected_        = true;
    status_.connected = true;
    connectedAtMs_    = millis();
    wakeAccepted_     = false;
    readySinceMs_     = 0;
    Serial.println("[dji] connected - sending identify");
    doHandshake();
    return true;
}

void DjiOsmoCamera::poll() {
    const uint32_t now = millis();

    // Drop the link when telemetry stalls: BLE supervision timeout is slow, and a reconnect
    // can "succeed" onto a dead link
    if (connected_) {
        const uint32_t firstTelemetryMs = waking_ ? 10000 : 4000;  // a waking camera is slower
        const bool     stale = status_.lastUpdateMs != 0 && (now - status_.lastUpdateMs) > 4000;
        const bool     noTelemetry =
            status_.lastUpdateMs == 0 && (now - connectedAtMs_) > firstTelemetryMs;
        if (stale || noTelemetry) {
            Serial.printf("[dji] link dead (%s) - dropping\n", stale ? "stale" : "no telemetry");
            if (client_)
                client_->disconnect();
            connected_ = false;
            waking_    = false;
            status_    = CameraStatus{};
        }
    }

    if (connected_ && waking_ && now - lastKeepAliveMs_ >= 1000) {
        lastKeepAliveMs_ = now;
        writeCmd(0x00, 0x2b, SESSION_KEEPALIVE, sizeof(SESSION_KEEPALIVE), ADDR_SESSION);
    }
    updateBootWake(now);

    // Reconnect at exponential backoff, but throttle while someone is on the Web UI; retry at
    // once while waking the camera
    const uint32_t kApRetryMs = 8000;
    uint32_t       interval = (g_apHasClient && backoffMs_ < kApRetryMs) ? kApRetryMs : backoffMs_;
    if (wake_.active())
        interval = 500;
    if (!connected_ && (now - lastAttemptMs_ > interval)) {
        lastAttemptMs_ = now;
        // A camera seen powered off is cheap to re-check, so keep polling it at the short interval
        if (attempt() || camOff_) {
            backoffMs_ = kBackoffMinMs;
        } else {
            backoffMs_ = backoffMs_ < kBackoffMaxMs ? backoffMs_ * 2 : kBackoffMaxMs;
            if (backoffMs_ > kBackoffMaxMs)
                backoffMs_ = kBackoffMaxMs;
        }
    }
}

// The boot wake window closes once the camera is up: reporting a shooting mode, and if this link
// woke it, having accepted the wake (an off camera reports like a live one until it drops)
void DjiOsmoCamera::updateBootWake(uint32_t now) {
    if (!wake_.active())
        return;
    if (wake_.expired()) {
        wake_.finish();
        wakeRecord_ = false;
        Serial.println("[dji] wake timed out - camera never came up");
        return;
    }
    const bool fresh = status_.lastUpdateMs != 0 && now - status_.lastUpdateMs < 1500;
    if (connected_ && status_.ready && fresh && (!waking_ || wakeAccepted_)) {
        const uint32_t since = readySinceMs_;
        if (wakeRecord_ && (since == 0 || now - since < kWakeRecordSettleMs))
            return;  // keep the wake window open until the camera has settled
        wake_.finish();
        Serial.printf("[dji] camera up %lu ms after wake\n", (unsigned long)wake_.ageMs());
        if (wakeRecord_) {
            wakeRecord_ = false;
            Serial.println("[dji] starting deferred record");
            const uint8_t p = 0x01;
            if (writeCmd(0x02, 0x02, &p, 1))
                deferredRecAtMs_ = millis() | 1;  // never 0
        }
    }
}

void DjiOsmoCamera::doHandshake() {
    if (waking_)
        writeCmd(0x00, 0x2b, SESSION_OPEN, sizeof(SESSION_OPEN), ADDR_SESSION);
    writeRaw(IDENTIFY, sizeof(IDENTIFY));
    delay(300);
    if (waking_) {
        writeCmd(0x00, 0x2b, SESSION_KEEPALIVE, sizeof(SESSION_KEEPALIVE), ADDR_SESSION);
        lastKeepAliveMs_ = millis();
    }
    const uint8_t p_init[]  = {0x00, 0x00, 0x00, 0x00};
    const uint8_t p_info[]  = {0x31, 0x31, 0x00, 0x00, 0x00};
    const uint8_t p_cap[]   = {0x00, 0x01, 0x1c, 0x00};
    const uint8_t p_name[]  = {0xa0};
    const uint8_t p_token[] = {0xb3};
    writeCmd(0x53, 0x10, p_init, sizeof(p_init), waking_ ? ADDR_WAKE : duml::ADDR_CAM);
    writeCmd(0x00, 0x32, p_info, sizeof(p_info));
    writeCmd(0x02, 0x8e, p_cap, sizeof(p_cap));
    writeCmd(0x07, 0x07, p_name, sizeof(p_name));
    writeCmd(0x07, 0x0e, p_token, sizeof(p_token));
    writeCmd(0x07, 0x0c, nullptr, 0);
    subscribeParam(PARAM_VIDEO_FORMAT);
}

// Parameter subscription: the camera acks, then pushes the current value and every change as
// cs00/99 frames from the parameter module
bool DjiOsmoCamera::subscribeParam(const char* name) {
    const size_t nameLen = strlen(name);
    uint8_t      pl[64];
    if (15 + nameLen + 4 > sizeof(pl))
        return false;
    size_t i          = 0;
    pl[i++]           = 0x02;
    pl[i++]           = 0x02;  // verb: subscribe
    pl[i++]           = 0x00;
    pl[i++]           = 0x00;
    const uint32_t id = subId_++;
    for (int b = 0; b < 4; ++b)
        pl[i++] = (id >> (8 * b)) & 0xFF;
    pl[i++] = 0x00;
    pl[i++] = 0x00;
    pl[i++] = 0x00;
    pl[i++] = (nameLen + 6) & 0xFF;
    pl[i++] = (nameLen + 6) >> 8;
    pl[i++] = nameLen & 0xFF;
    pl[i++] = nameLen >> 8;
    memcpy(pl + i, name, nameLen);
    i += nameLen;
    memset(pl + i, 0, 4);
    i += 4;
    return writeCmd(0x00, 0x99, pl, i, duml::ADDR_PARAM);
}

bool DjiOsmoCamera::writeRaw(const uint8_t* data, size_t len) {
    if (!connected_ || !chWrite_)
        return false;
    return chWrite_->writeValue(data, len, /*response=*/false);
}

bool DjiOsmoCamera::writeCmd(uint8_t cmdSet, uint8_t cmdId, const uint8_t* payload,
                             size_t payloadLen, uint8_t receiver) {
    auto frame = duml::buildFrame(duml::ADDR_APP, receiver, cmdSet, cmdId, payload, payloadLen,
                                  duml::FLAG_CMD, seq_++);
    return writeRaw(frame.data(), frame.size());
}

bool DjiOsmoCamera::wake() {
    if (connected_ && status_.ready)
        return true;  // already on
    if (!visible_)
        return false;  // not advertising: only the camera's own button can turn it on
    if (!wake_.active())
        wake_.start();
    lastAttemptMs_ = 0;  // connect (and wake) on the next poll
    Serial.println("[dji] wake requested");
    return true;
}

bool DjiOsmoCamera::startRecord() {
    // Powered off (and waking on record is enabled) or still waking: wake it, record once up
    const bool up = connected_ && status_.ready;
    if (!up && ((lastCamOff_ && g_settings.wakeOnRecord) || wake_.active())) {
        if (!wakeRecord_) {
            wakeRecord_ = true;
            Serial.println("[dji] record requested while asleep - waking");
        }
        return wake() || wake_.active();
    }
    if (!status_.ready) {  // asleep/standby: commanding it now wakes it erratically
        Serial.println("[dji] startRecord ignored - camera not in a shooting mode");
        return false;
    }
    const uint8_t p = 0x01;
    return writeCmd(0x02, 0x02, &p, 1);
}
bool DjiOsmoCamera::stopRecord() {
    if (wakeRecord_) {
        wakeRecord_ = false;
        Serial.println("[dji] deferred record cancelled");
        return true;
    }
    const uint8_t p = 0x00;
    return writeCmd(0x02, 0x02, &p, 1);
}
bool DjiOsmoCamera::takePhoto() {
    if (!status_.ready)
        return false;
    const uint8_t p = 0x01;
    return writeCmd(0x02, 0x01, &p, 1);  // captures only while the camera is in photo mode
}
bool DjiOsmoCamera::setMode(CamMode mode) {
    if (!status_.ready) {
        Serial.println("[dji] setMode ignored - camera not in a shooting mode");
        return false;
    }
    const uint8_t p = (mode == CamMode::Photo) ? 0x05 : 0x01;
    Serial.printf("[dji] setMode -> %s (0x%02x)\n", mode == CamMode::Photo ? "PHOTO" : "VIDEO", p);
    return writeCmd(0x02, 0xE1, &p, 1);
}

void DjiOsmoCamera::onNotify(const uint8_t* data, size_t len) {
    scanner_.feed(data, len, [this](const duml::Frame& f) { handleFrame(f); });
}

void DjiOsmoCamera::handleFrame(const duml::Frame& f) {
    const uint8_t* p = f.payload;
    const size_t   n = f.payloadLen;

    if (f.cmdSet == 0x02 && f.cmdId == 0x80 && n >= 33) {  // camera state
        const uint32_t masked   = le32(p + 0);
        const uint8_t  workMode = p[4];  // 0 photo, 1 video, else playback/sleep/standby
        if (workMode != lastWorkMode_) {
            Serial.printf("[dji] work_mode=%u%s\n", workMode,
                          workMode > 1 ? " (not shooting)" : "");
            lastWorkMode_ = workMode;
        }
        status_.ready = (workMode <= 1);  // only photo/video are awake shooting states
        if (!status_.ready)
            readySinceMs_ = 0;
        else if (readySinceMs_ == 0)
            readySinceMs_ = millis() | 1;  // never 0
        status_.mode         = (workMode == 0)   ? CamMode::Photo
                               : (workMode == 1) ? CamMode::Video
                                                 : CamMode::Unknown;
        status_.recState     = static_cast<RecState>((masked >> 6) & 0x3);
        status_.sdFreeMB     = le32(p + 9);
        status_.recLeftS     = le32(p + 17);
        status_.recElapsedS  = le32(p + 29);
        status_.lastUpdateMs = millis();
        if (status_.recState == RecState::Recording)
            deferredRecAtMs_ = 0;  // the wake-triggered record kicked in
        return;
    }
    if (f.cmdSet == 0x0d && f.cmdId == 0x02 && n >= 21) {  // battery
        status_.batteryMv  = le16(p + 1);
        status_.batteryPct = p[20];
        return;
    }
    if (f.cmdSet == 0x00 && f.cmdId == 0x99 && f.sender == duml::ADDR_PARAM) {
        if (!(f.flags & 0x80))  // skip the subscription acks
            handleParam(p, n);
        return;
    }
    if (f.cmdSet == 0x53 && f.cmdId == 0x10 && f.sender == ADDR_WAKE && n >= 1) {
        wakeAccepted_ = p[0] == 0x01;
        Serial.printf("[dji] wake %s\n", wakeAccepted_ ? "accepted" : "rejected");
        return;
    }
    if (f.cmdSet == 0x07 && f.cmdId == 0x45 && n >= 2) {
        Serial.printf("[dji] identify ACK %02x%02x %s\n", p[0], p[1],
                      (p[0] == 0x00 && p[1] == 0x01) ? "OK" : "?");
        return;
    }
}

void DjiOsmoCamera::handleParam(const uint8_t* p, size_t n) {
    if (n < 15 || p[1] != 0x06)
        return;
    const size_t nameLen = le16(p + 13);
    const size_t vOff    = 15 + nameLen + 6;
    if (vOff + 2 > n)
        return;
    const size_t vLen = le16(p + vOff);
    if (vOff + 2 + vLen > n)
        return;
    const uint8_t* v = p + vOff + 2;

    if (nameLen == sizeof(PARAM_VIDEO_FORMAT) - 1 &&
        memcmp(p + 15, PARAM_VIDEO_FORMAT, nameLen) == 0 && vLen >= 2) {
        const char*    res = dji::resolutionName(v[0]);
        const uint16_t fps = dji::fpsValue(v[1]);
        strncpy(status_.resolution, res, sizeof(status_.resolution) - 1);
        status_.resolution[sizeof(status_.resolution) - 1] = '\0';
        status_.fps                                        = fps;
    }
}
