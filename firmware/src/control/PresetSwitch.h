// RC channel -> GoPro preset switching (v0.3.2)
// Step mode: each switch position (low/mid/high) = next, previous or nothing, fired on a
// position change. Fixed mode: each position (3 or 6) loads one preset from the list.
// The camera is the source of truth: its active preset (status 97) is followed, so presets
// picked with the GoPro's own buttons are shown and stepped from, never overridden.
// The startup preset is loaded once per camera power-on, not on every short link drop.
#pragma once

#include <cstdint>

#include "camera/Camera.h"
#include "config/Settings.h"
#include "fc/FlightController.h"

class PresetSwitch {
   public:
    explicit PresetSwitch(const Settings& s) : s_(s) {
    }

    void reset();  // after a settings change
    void update(const RcState& rc, Camera& cam, bool camOnline);

    // Load list entry i now (Web UI buttons go through here too). False if refused
    bool load(Camera& cam, int i, const char* why);

    // Index of the camera's active preset in the list (as the camera reports it),
    // -1 if unknown / not in the list. Used for the OSD, Web UI and stepping
    int activeIndex(const CameraStatus& st) const;

    // Name to flash on the OSD after a switch ("" when the flash window is over)
    const char* flashName() const;

   private:
    int  zoneOf(uint16_t us) const;
    void stepBy(Camera& cam, int dir);

    const Settings& s_;
    int             zone_        = -1;  // last stable zone
    int             candZone_    = -1;  // debounce candidate
    uint32_t        candSinceMs_ = 0;

    // What we asked the camera for, until it confirms it (status 97 lags ~1 s)
    int      pendingIdx_    = -1;
    uint32_t pendingAtMs_   = 0;

    // Startup preset: once per camera power-on (offline > OFFLINE_RESET_MS counts as off)
    bool     everOnline_     = false;
    bool     wasOnline_      = false;
    uint32_t lastOnlineMs_   = 0;
    uint32_t onlineAtMs_     = 0;
    bool     startupPending_ = false;

    // Follow changes made on the camera itself (buttons) for the OSD flash
    bool     havePid_  = false;
    uint32_t lastPid_  = 0;
    int      flashIdx_ = -1;
    uint32_t flashAtMs_ = 0;
};
