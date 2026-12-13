#include "control/PresetSwitch.h"

#include <Arduino.h>

namespace {
    constexpr uint32_t DEBOUNCE_MS     = 150;
    constexpr uint32_t STARTUP_WAIT_MS = 2500;  // let the camera settle after connecting
    constexpr uint32_t FLASH_MS        = 2000;
}  // namespace

void PresetSwitch::reset() {
    zone_     = -1;
    candZone_ = -1;
}

int PresetSwitch::zoneOf(uint16_t us) const {
    if (s_.psMode == 1 && s_.psPositions == 6) {
        // Typical 6POS values: 1000, 1200, 1400, 1600, 1800, 2000
        if (us < 1100) return 0;
        if (us < 1300) return 1;
        if (us < 1500) return 2;
        if (us < 1700) return 3;
        if (us < 1900) return 4;
        return 5;
    }
    if (us < 1300) return 0;  // low
    if (us > 1700) return 2;  // high
    return 1;                 // center
}

int PresetSwitch::activeIndex(const CameraStatus& st) const {
    if (st.presetKnown) {
        for (int i = 0; i < s_.presetCount; i++)
            if (s_.presets[i].id == st.presetId)
                return i;
        return -1;
    }
    return (curIdx_ >= 0 && curIdx_ < s_.presetCount) ? curIdx_ : -1;
}

const char* PresetSwitch::flashName() const {
    if (flashIdx_ < 0 || flashIdx_ >= s_.presetCount || !s_.osdPresetFlash)
        return "";
    if (millis() - flashAtMs_ > FLASH_MS)
        return "";
    return s_.presets[flashIdx_].name;
}

bool PresetSwitch::load(Camera& cam, int i, const char* why) {
    if (i < 0 || i >= s_.presetCount)
        return false;
    if (!cam.supportsPresets() || !cam.isConnected()) {
        Serial.printf("[preset] %s: camera offline, ignored\n", why);
        return false;
    }
    if (cam.status().isRecording()) {
        Serial.printf("[preset] %s: recording, \"%s\" ignored\n", why, s_.presets[i].name);
        return false;
    }
    Serial.printf("[preset] %s -> %d \"%s\" (%lu)\n", why, i, s_.presets[i].name,
                  (unsigned long)s_.presets[i].id);
    const bool ok = cam.loadPreset(s_.presets[i].id);
    if (ok) {
        curIdx_    = i;
        flashIdx_  = i;
        flashAtMs_ = millis();
    }
    return ok;
}

void PresetSwitch::stepBy(Camera& cam, int dir) {
    const int n = s_.presetCount;
    if (n <= 0)
        return;
    const int cur = activeIndex(cam.status());
    int       next;
    if (cur < 0) {
        next = dir > 0 ? 0 : n - 1;  // camera is on a preset outside the list
    } else if (s_.psWrap) {
        next = (cur + dir + n) % n;
    } else {
        next = cur + dir;
        if (next < 0 || next >= n)
            return;  // at the end of the list, no wrap
    }
    load(cam, next, dir > 0 ? "next" : "previous");
}

void PresetSwitch::update(const RcState& rc, Camera& cam, bool camOnline) {
    const uint32_t now = millis();

    // Startup preset, once per connection
    if (camOnline && !wasOnline_) {
        onlineAtMs_  = now;
        startupDone_ = false;
    }
    wasOnline_ = camOnline;
    if (camOnline && !startupDone_ && now - onlineAtMs_ >= STARTUP_WAIT_MS) {
        startupDone_ = true;
        if (s_.startupPreset >= 0 && s_.startupPreset < s_.presetCount &&
            !cam.status().isRecording())
            load(cam, s_.startupPreset, "startup");
    }

    if (s_.psAux == 0 || !rc.valid)
        return;

    const uint16_t v = rc.aux(s_.psAux);
    if (v < 800 || v > 2200)
        return;  // no / bogus value
    const int z = zoneOf(v);

    // Debounce: a zone must hold for DEBOUNCE_MS before it counts
    if (z != candZone_) {
        candZone_    = z;
        candSinceMs_ = now;
        return;
    }
    if (now - candSinceMs_ < DEBOUNCE_MS || z == zone_)
        return;

    const bool first = zone_ < 0;  // boot / reconfigure: learn the position, don't fire
    zone_            = z;
    if (first)
        return;

    if (s_.psMode == 0) {
        const uint8_t act = (z >= 0 && z < 3) ? s_.psStep[z] : 0;
        if (act == 1)
            stepBy(cam, +1);
        else if (act == 2)
            stepBy(cam, -1);
    } else {
        const int idx = (z >= 0 && z < 6) ? s_.psFixed[z] : -1;
        if (idx >= 0)
            load(cam, idx, "fixed");
    }
}
