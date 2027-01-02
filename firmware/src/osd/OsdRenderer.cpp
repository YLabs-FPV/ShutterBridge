#include "osd/OsdRenderer.h"

#include <Arduino.h>
#include <stdio.h>
#include <ctype.h>
#include <string.h>

namespace {
    void upperCopy(char* out, size_t n, const char* in) {
        size_t i = 0;
        for (; in[i] && i + 1 < n; i++)
            out[i] = (char)toupper((unsigned char)in[i]);
        out[i] = '\0';
    }
}  // namespace

void OsdRenderer::formatField(OsdField f, const CameraStatus& st, bool online, char* out,
                              size_t n) {
    out[0] = '\0';
    if (!online) {
        if (f == OsdField::RecStatus)
            snprintf(out, n, "CAM OFF");
        return;
    }
    switch (f) {
        case OsdField::RecStatus:
            if (!st.ready)
                snprintf(out, n, "CAM NOT READY");  // not in a photo/video shooting mode
            else if (s_.opMode == (uint8_t)OpMode::RecordOnArm && st.mode == CamMode::Photo)
                snprintf(out, n, "PHOTO NO-REC!");  // record-on-arm can't record in photo mode
            else if (st.isRecording())
                snprintf(out, n, "REC %u:%02u", (unsigned)(st.recElapsedS / 60),
                         (unsigned)(st.recElapsedS % 60));
            else
                snprintf(out, n, "NOT REC");
            break;
        case OsdField::Battery:
            snprintf(out, n, "CAM %u%%", (unsigned)st.batteryPct);
            break;
        case OsdField::Mode: {
            // v0.3.2: the active preset's name when it is in the list, else PHOTO / VIDEO
            const int i = (ps_ && s_.osdModeName) ? ps_->activeIndex(st) : -1;
            if (i >= 0 && s_.presets[i].name[0])
                upperCopy(out, n, s_.presets[i].name);
            else
                snprintf(out, n, "%s", st.mode == CamMode::Photo ? "PHOTO" : "VIDEO");
            break;
        }
        case OsdField::SdFree:
            snprintf(out, n, "%uG", (unsigned)((st.sdFreeMB + 512) / 1024));
            break;
        case OsdField::TimeLeft:
            if (st.recLeftS < 3600)
                snprintf(out, n, "%u:%02u", (unsigned)(st.recLeftS / 60),
                         (unsigned)(st.recLeftS % 60));
            else
                snprintf(out, n, "%uH%02u", (unsigned)(st.recLeftS / 3600),
                         (unsigned)(st.recLeftS / 60 % 60));
            break;
        case OsdField::Resolution:
            // Blank (cleared slot) when unreported
            snprintf(out, n, "%s", st.resolution);
            break;
        case OsdField::Fps:
            if (st.fps)
                snprintf(out, n, "%uFPS", (unsigned)st.fps);
            break;
        case OsdField::PresetName:
            if (ps_) {
                const int i = ps_->activeIndex(st);
                if (i >= 0)
                    upperCopy(out, n, s_.presets[i].name);
            }
            break;
        case OsdField::Off:
        default:
            break;
    }
}

void OsdRenderer::update(const CameraStatus& st, bool online) {
    const uint32_t now = millis();
    if (now - lastMs_ < updateMs_)
        return;
    lastMs_ = now;

    // The FC/goggle OSD retains the last strings we drew, and we normally only re-send a slot
    // when its text changes. If an early write is lost (e.g. FC still booting), a stale frame
    // would linger forever. Periodically re-send every slot so the display always converges.
    bool forceAll = false;
    if (now - lastRefreshMs_ >= refreshMs_) {
        lastRefreshMs_ = now;
        forceAll       = true;
    }

    // Preset flash: for ~2 s after a switch, the Mode slot (else the first used slot that
    // isn't already a Preset name slot) shows the new preset name
    int         flashSlot = -1;
    const char* flash     = (ps_ && online) ? ps_->flashName() : "";
    if (flash[0]) {
        bool hasNameSlot = false;
        for (uint8_t i = 0; i < 4; i++)
            if (s_.osdSlot[i] == OsdField::PresetName)
                hasNameSlot = true;
        if (!hasNameSlot) {
            for (uint8_t i = 0; i < 4 && flashSlot < 0; i++)
                if (s_.osdSlot[i] == OsdField::Mode)
                    flashSlot = i;
            for (uint8_t i = 0; i < 4 && flashSlot < 0; i++)
                if (s_.osdSlot[i] != OsdField::Off && s_.osdSlot[i] != OsdField::RecStatus)
                    flashSlot = i;
        }
    }

    for (uint8_t slot = 0; slot < 4; slot++) {
        char buf[32];
        if (slot == flashSlot) {
            char name[20];
            upperCopy(name, sizeof(name), flash);
            snprintf(buf, sizeof(buf), ">%s<", name);
        } else {
            formatField(s_.osdSlot[slot], st, online, buf, sizeof(buf));
        }
        if (buf[0] == '\0') {
            buf[0] = ' ';
            buf[1] = '\0';
        }
        if (forceAll || strncmp(buf, last_[slot], sizeof(buf)) != 0) {
            strncpy(last_[slot], buf, sizeof(last_[slot]));
            fc_.setOsdMessage(slot, buf);  // empty string clears the element
        }
    }
}
