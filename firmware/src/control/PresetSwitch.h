// RC channel -> GoPro preset switching (v0.3.2)
// Step mode: each switch position (low/mid/high) = next, previous or nothing, fired on a
// position change. Fixed mode: each position (3 or 6) loads one preset from the list.
// Also loads the startup preset once after the camera connects.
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

    // Index of the camera's active preset in the list, -1 if unknown / not in the list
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
    int             curIdx_      = -1;  // last preset we loaded (fallback when status 97 is unknown)
    bool            wasOnline_   = false;
    uint32_t        onlineAtMs_  = 0;
    bool            startupDone_ = false;
    int             flashIdx_    = -1;
    uint32_t        flashAtMs_   = 0;
};
