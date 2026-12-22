// User-editable config, persisted in NVS (edited via the Web UI)
#pragma once

#include <cstdint>

#include "control/Modes.h"

// What a given OSD "Custom Msg" slot displays
enum class OsdField : uint8_t {
    Off = 0,
    RecStatus,
    Battery,
    Mode,
    SdFree,
    TimeLeft,
    Resolution,
    Fps,
    PresetName,
    _Count,
};

const char* osdFieldName(OsdField f);

struct Settings {
    // Bump on any layout change; old layouts need a COMPAT entry or they reset to defaults
    static constexpr uint16_t SCHEMA = 21;

    uint32_t magic   = 0x53425247;  // 'SBRG'
    uint16_t version = SCHEMA;

    uint8_t opMode = (uint8_t)OpMode::RecordOnArm;

    // --- Wi-Fi config AP ---
    char    apSsid[32]        = "ShutterBridge";
    char    apPass[32]        = "shutterbridge";
    uint8_t webuiDisarmedOnly = 1;

    // BLE transmit power: 0 = low, 1 = medium, 2 = high (max)
    uint8_t bleTxPower = 0;

    // --- Camera selection ---
    uint8_t camType           = 0;   // 0 = DJI Osmo Series, 1 = DJI Action Series, 2 = GoPro
    char    camMac[18]        = "";  // bound via Web UI scan; "" falls back to name scan
    char    camNamePrefix[16] = "OsmoNano";

    // --- OSD: which field each of the 4 Custom Msg slots shows ---
    OsdField osdSlot[4] = {OsdField::RecStatus, OsdField::Battery, OsdField::Mode,
                           OsdField::SdFree};

    // --- Camera modes: AUX channel + active range per function (Modes.h) ---
    ModeRange modes[FUNC_COUNT] = {};

    // How the Shutter behaves in video mode (0 = Momentary/toggle, 1 = 2-position/hold)
    uint8_t shutterVideoMode = (uint8_t)ShutterVideoMode::TwoPos;

    // How the Camera Mode switch behaves
    uint8_t modeSwitchStyle = (uint8_t)ShutterVideoMode::TwoPos;

    // Delays (ms) applied to the Shutter's record commands
    uint16_t recordStartDelayMs = 0;
    uint16_t recordStopDelayMs  = 2000;

    // Sync the camera clock from FC GPS time (1 = on)
    uint8_t clockSync   = 1;
    int16_t tzOffsetMin = 0;

    // Wake a powered-off camera when the bridge boots (1 = on)
    uint8_t autoWake = 0;

    // Board variant (BoardVariant in Board.h): 0 = auto-detect from the chip
    uint8_t boardVariant = 0;

    // FC UART GPIOs; -1 = the board's default pin
    int8_t fcRxPin = -1;
    int8_t fcTxPin = -1;

    // --- v0.3.2: preset list + preset switch (GoPro) ---
    static constexpr int MAX_PRESETS = 8;
    struct Preset {
        char     name[16] = "";
        uint32_t id       = 0;
    };
    uint8_t presetCount   = 0;
    int8_t  startupPreset = -1;  // index into presets, -1 = off
    Preset  presets[MAX_PRESETS];

    uint8_t psAux       = 0;  // 0 = off, else AUX 1..14
    uint8_t psMode      = 0;  // 0 = step (next/previous), 1 = fixed (position = preset)
    uint8_t psStep[3]   = {2, 0, 1};  // low/mid/high: 0 = nothing, 1 = next, 2 = previous
    uint8_t psWrap      = 1;
    uint8_t psPositions = 3;  // fixed mode: 3- or 6-position switch
    int8_t  psFixed[6]  = {-1, -1, -1, -1, -1, -1};  // preset index per position, -1 = nothing
    uint8_t osdPresetFlash = 1;  // show the preset name ~2 s after switching
    uint8_t osdModeName    = 1;  // OSD "Mode" field shows the active preset name, not VIDEO

    // Optional home Wi-Fi (station) next to the config AP: reach the Web UI from your own
    // network at http://shutterbridge.local. "" = off
    char staSsid[33] = "";
    char staPass[64] = "";

    void setDefaults();
    void load();  // from NVS (falls back to defaults if missing/incompatible)
    void save();  // to NVS
};

extern Settings g_settings;
