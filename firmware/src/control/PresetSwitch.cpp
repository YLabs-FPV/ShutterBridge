#include "control/PresetSwitch.h"

#include <Arduino.h>

namespace {
    constexpr uint32_t DEBOUNCE_MS      = 150;
    constexpr uint32_t STARTUP_WAIT_MS  = 2500;   // let the camera settle after connecting
    constexpr uint32_t OFFLINE_RESET_MS = 30000;  // shorter drops are link hiccups, not a power-off
    constexpr uint32_t PENDING_MS       = 2500;   // wait this long for status 97 to confirm a load
    constexpr uint32_t FLASH_MS         = 2000;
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
    // Just switched from here and the camera hasn't confirmed yet: report the target so a
    // quick second flick steps on from it instead of from the old preset
    if (pendingIdx_ >= 0 && pendingIdx_ < s_.presetCount && millis() - pendingAtMs_ < PENDING_MS &&
        !(st.presetKnown && st.presetId == s_.presets[pendingIdx_].id))
        return pendingIdx_;
    if (!st.presetKnown)
        return -1;  // camera doesn't report its preset: don't guess (a button press may have changed it)
    for (int i = 0; i < s_.presetCount; i++)
        if (s_.presets[i].id == st.presetId)
            return i;
    return -1;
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
        pendingIdx_  = i;
        pendingAtMs_ = millis();
        flashIdx_    = i;
        flashAtMs_   = millis();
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
        next = dir > 0 ? 0 : n - 1;  // camera is on a preset outside the list (or unknown)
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
    const CameraStatus& st = cam.status();

    // --- Startup preset: once per camera power-on ---
    if (camOnline) {
        if (!wasOnline_) {
            // A real (re)connect after the camera was off, or the first one since boot. Short
            // drops (camera busy switching modes, BLE hiccup) must not re-apply it
            if (!everOnline_ || now - lastOnlineMs_ > OFFLINE_RESET_MS) {
                startupPending_ = true;
                onlineAtMs_     = now;
                havePid_        = false;
            }
            everOnline_ = true;
        }
        lastOnlineMs_ = now;
    }
    wasOnline_ = camOnline;
    if (startupPending_ && camOnline && now - onlineAtMs_ >= STARTUP_WAIT_MS) {
        startupPending_ = false;
        if (s_.startupPreset >= 0 && s_.startupPreset < s_.presetCount && !st.isRecording())
            load(cam, s_.startupPreset, "startup");
    }

    // --- Follow the camera: a preset picked with the GoPro's buttons ---
    if (camOnline && st.presetKnown) {
        if (havePid_ && st.presetId != lastPid_) {
            const bool ours = pendingIdx_ >= 0 && pendingIdx_ < s_.presetCount &&
                              s_.presets[pendingIdx_].id == st.presetId;
            if (!ours) {
                // Changed on the camera itself: adopt it, cancel anything we had pending
                pendingIdx_ = -1;
                int idx     = -1;
                for (int i = 0; i < s_.presetCount; i++)
                    if (s_.presets[i].id == st.presetId)
                        idx = i;
                Serial.printf("[preset] camera switched itself to %lu (%s)\n",
                              (unsigned long)st.presetId, idx >= 0 ? s_.presets[idx].name : "not in list");
                if (idx >= 0) {
                    flashIdx_  = idx;
                    flashAtMs_ = now;
                }
            }
        }
        if (pendingIdx_ >= 0 && pendingIdx_ < s_.presetCount &&
            s_.presets[pendingIdx_].id == st.presetId)
            pendingIdx_ = -1;  // confirmed
        lastPid_ = st.presetId;
        havePid_ = true;
    }

    // --- RC switch ---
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

    // Recording on the same AUX (allowed): a move into its record range starts/stops recording,
    // so it must not also load a preset at the same moment
    const ModeRange& sh = s_.modes[(int)Func::Shutter];
    if (s_.opMode == (uint8_t)OpMode::Manual && sh.aux == s_.psAux && v >= sh.rangeMin &&
        v <= sh.rangeMax) {
        Serial.println("[preset] position is the Recording range on this AUX - no preset");
        return;
    }

    // Only a switch MOVE sends a preset; a switch left in a position never re-sends it, so
    // whatever is chosen on the camera's own buttons stays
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
