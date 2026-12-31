export const SITE_TITLE = "ShutterBridge";
export const AUTHOR = "YarosFPV";

// English fallback description. Per-locale copy lives in src/i18n/locales/*.json
// (site.description) and is what the pages actually render.
export const SITE_DESCRIPTION =
  "ESP32-S3 / ESP32-C3 firmware linking Betaflight to DJI Osmo, DJI Action and GoPro cameras - live camera status on your FPV OSD, RC switches mapped to record, photo and mode.";

export const GITHUB_URL = "https://github.com/YLabs-FPV/ShutterBridge";
export const YOUTUBE_URL = "https://youtube.com/@yarosfpv";

export interface BoardMeta {
  name: string;
  chip: string;
  image?: string;
}

// Boards the firmware targets - id must match the PlatformIO env name (see
// firmware/platformio.ini and site/src/components/flasher/Flasher.svelte's BOARDS).
export const BOARDS: Record<string, BoardMeta> = {
  "esp32s3-zero": {
    name: "Waveshare ESP32-S3-Zero",
    chip: "ESP32-S3FH4R2: 4 MB flash, 2 MB PSRAM, native USB",
    image: "/docs/hardware/esp32-s3.webp",
  },
  "esp32c3-supermini": {
    name: "ESP32-C3 Super Mini",
    chip: "ESP32-C3FH4: 4 MB flash, no PSRAM, USB-Serial/JTAG",
    image: "/docs/hardware/esp32-c3.webp",
  },
};

export type Support = "yes" | "no" | "partial" | "untested";

// Brand / structural data for each camera card. The human-readable notes are
// translated per locale (compat.cameraNotes), aligned to this order.
export interface CameraMeta {
  name: string;
  tag: string;
  tested: boolean;
}

export const CAMERAS: CameraMeta[] = [
  { name: "DJI Osmo (Nano)", tag: "DUML", tested: true },
  { name: "DJI Action (3+) / Osmo 360", tag: "DJI R-SDK", tested: true },
  { name: "GoPro (HERO9+)", tag: "Open GoPro", tested: true },
];

// Support matrix, aligned to the translated feature labels (compat.featureLabels).
export interface FeatureSupport {
  osmoNano: Support;
  action: Support;
  gopro: Support;
}

export const FEATURE_SUPPORT: FeatureSupport[] = [
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // Connect + auto-reconnect
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // OSD telemetry
  { osmoNano: "yes", action: "yes", gopro: "no" }, // Mode readout
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // Photo / video mode switch
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // Resolution / FPS readout
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // Start / stop recording
  { osmoNano: "yes", action: "yes", gopro: "yes" }, // Take photo
  { osmoNano: "no", action: "no", gopro: "yes" }, // Preset switching
  { osmoNano: "no", action: "no", gopro: "untested" }, // Clock sync from FC GPS time
];

export type TestResult = "worksLimited" | "worksFull" | "worksPartial";
export type TestedBy = "maintainer" | "community";

export interface TestedCamera {
  camera: string;
  backend: string;
  result: TestResult;
  by: TestedBy;
}

export const TESTED_ON: TestedCamera[] = [
  {
    camera: "DJI Osmo Nano",
    backend: "Osmo (Nano)",
    result: "worksFull",
    by: "maintainer",
  },
  {
    camera: "DJI Osmo Action 4",
    backend: "Action / 360",
    result: "worksFull",
    by: "maintainer",
  },
  {
    camera: "GoPro (HERO 12 Black)",
    backend: "GoPro",
    result: "worksPartial",
    by: "community",
  },
  {
    camera: "GoPro (HERO 13 Black)",
    backend: "GoPro",
    result: "worksLimited",
    by: "community",
  },
];
