#pragma once

#include <NimBLEDevice.h>

#include <string>

#include "camera/Camera.h"
#include "camera/BootWake.h"
#include "duml.h"

class DjiOsmoCamera : public Camera {
   public:
    explicit DjiOsmoCamera(const char* macAddress, const char* namePrefix = "OsmoNano");

    bool                begin() override;
    void                poll() override;
    bool                startRecord() override;
    bool                stopRecord() override;
    bool                takePhoto() override;
    bool                setMode(CamMode mode) override;
    const CameraStatus& status() const override {
        return status_;
    }
    bool isConnected() const override {
        return connected_;
    }

    // Power: the advertisement says on/off, so state and wake work like GoPro. There's no known
    // command to put it to sleep, so no sleep()
    bool isAsleep() const override {
        return !connected_ && lastCamOff_;
    }
    bool isVisible() const override {
        return connected_ || visible_;
    }
    bool isWaking() const override {
        const uint32_t at = deferredRecAtMs_;
        return wake_.active() || (at != 0 && millis() - at < 5000);
    }
    bool powerAware() const override {
        return true;
    }
    bool wake() override;

   private:
    bool attempt();         // resolve address (once) then connect
    bool resolveAddress();  // pinned MAC, or scan by name
    bool connect();
    void doHandshake();
    bool writeRaw(const uint8_t* data, size_t len);
    bool writeCmd(uint8_t cmdSet, uint8_t cmdId, const uint8_t* payload, size_t payloadLen,
                  uint8_t receiver = duml::ADDR_CAM);
    bool subscribeParam(const char* name);
    void updateBootWake(uint32_t now);
    void onNotify(const uint8_t* data, size_t len);
    void handleFrame(const duml::Frame& f);
    void handleParam(const uint8_t* p, size_t n);

    class ClientCB;

    std::string                 mac_;
    std::string                 namePrefix_;
    NimBLEAddress               addr_;
    bool                        haveAddr_ = false;
    NimBLEClient*               client_   = nullptr;
    NimBLERemoteCharacteristic* chWrite_  = nullptr;  // fff5 (write-no-response)
    NimBLERemoteCharacteristic* chNotify_ = nullptr;  // fff4 (notify)
    ClientCB*                   cb_       = nullptr;

    duml::FrameScanner        scanner_;
    CameraStatus              status_;
    volatile bool             connected_     = false;
    uint16_t                  seq_           = 0x9000;
    uint32_t                  subId_         = 0x6A00;
    uint32_t                  lastAttemptMs_ = 0;
    uint32_t                  connectedAtMs_ = 0;
    uint8_t                   lastWorkMode_  = 0xFF;   // for logging work-mode changes
    bool                      camOff_        = false;  // last advert said powered off
    bool                      lastCamOff_    = false;
    BootWake                  wake_;
    volatile bool             waking_          = false;  // this link was opened to wake the camera
    bool                      wakeAccepted_    = false;
    volatile uint32_t         readySinceMs_    = 0;  // in a shooting mode since; 0 = not ready
    uint32_t                  lastKeepAliveMs_ = 0;
    static constexpr uint32_t kBackoffMinMs    = 3000;
    static constexpr uint32_t kBackoffMaxMs    = 30000;
    uint32_t                  backoffMs_       = kBackoffMinMs;

    // Power control (visibility, wake-triggered record)
    volatile bool     visible_         = false;  // advertisement seen recently
    uint8_t           advMisses_       = 0;      // consecutive probes without one
    bool              wakeRecord_      = false;  // start recording once the wake completes
    volatile uint32_t deferredRecAtMs_ = 0;      // deferred record sent; 0 = none
};
