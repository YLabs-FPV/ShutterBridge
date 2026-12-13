const OSD_FIELDS = [
  "Off",
  "Rec status",
  "Battery %",
  "Mode (preset name)",
  "SD free",
  "Time left",
  "Resolution",
  "FPS",
  "Preset name",
];

const CAM_TYPE_NAMES = ["DJI Osmo (Nano)", "DJI Action / 360", "GoPro"];
const BOARD_NAMES = {
  "esp32s3-zero": "ESP32-S3-Zero",
  "m5stamp-s3a": "M5Stack Stamp-S3A",
};

const GOPRO_TYPE = 2;

// The website's USB page swaps this for a cable hint
const RECONNECT_HINT =
  window.sbReconnectHint ||
  "Reconnect to the ShutterBridge Wi-Fi, then tap Refresh.";

const CH_MIN = 900,
  CH_MAX = 2100,
  STEP = 25,
  GAP = 25;

const PIPS = [900, 1000, 1200, 1500, 1800, 2000, 2100];

const $ = (id) => document.getElementById(id);
const pct = (v) => ((v - CH_MIN) / (CH_MAX - CH_MIN)) * 100;
const clampCh = (v) => Math.max(CH_MIN, Math.min(CH_MAX, v));
const snap = (v) => clampCh(Math.round(v / STEP) * STEP);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const auxOptions = (cur) => {
  let o = `<option value="0"${cur === 0 ? " selected" : ""}>Disabled</option>`;
  o += `<option value="auto">Auto detect</option>`;
  for (let a = 1; a <= 14; a++)
    o += `<option value="${a}"${cur === a ? " selected" : ""}>AUX ${a}</option>`;
  return o;
};

// Auto-detect: while listening, watch for an AUX channel that moves and assign it.
let autoDetect = null;
function startAuto(i) {
  if (!chVals.length) {
    toast("No RC signal", true);
    $("m" + i + "aux").value = String(cfg.modes[i].aux);
    return;
  }
  autoDetect = { i, sel: $("m" + i + "aux"), base: chVals.slice() };
  toast("Flip a switch to assign");
}

let cfg = null;
let RENDERED = [];
let chVals = [];
let boundMac = "";
let boundType = 0;

// ---- Tabs ----
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    document
      .querySelectorAll(".tab")
      .forEach((x) => x.classList.toggle("active", x === t));
    document
      .querySelectorAll(".panel")
      .forEach((p) => (p.hidden = p.id !== "tab-" + t.dataset.tab));
  }),
);

// ---- Loading overlay ----
let statusLoaded = false;
function showLoading(text) {
  $("loadingText").textContent = text;
  $("loading").hidden = false;
}
function hideLoadingIfReady() {
  if (cfg && statusLoaded) $("loading").hidden = true;
}

async function loadConfig() {
  for (;;) {
    try {
      cfg = await (await fetch("/config.json")).json();
      break;
    } catch (e) {
      await sleep(1000);
    }
  }
  boundMac = cfg.mac || "";
  boundType = +cfg.ctype || 0;
  $("ver").textContent = cfg.fw ? "v" + cfg.fw : "";

  $("osd").innerHTML = [0, 1, 2, 3]
    .map(
      (i) =>
        `<div class="row"><label>Custom Msg ${i}</label><div class="ctl">` +
        `<select id="s${i}">` +
        OSD_FIELDS.map(
          (o, k) =>
            `<option value="${k}"${k === cfg.osd[i] ? " selected" : ""}>${o}</option>`,
        ).join("") +
        `</select></div></div>`,
    )
    .join("");

  const svm = +cfg.svm || 0;
  const shutterExtra = (name) =>
    name !== "Shutter"
      ? ""
      : `<div class="mode-vals" style="margin-top:8px">Video trigger
       <select id="svm">
         <option value="0"${svm === 0 ? " selected" : ""}>Momentary (toggle record)</option>
         <option value="1"${svm === 1 ? " selected" : ""}>2-position (hold to record)</option>
       </select></div>
     <p class="hint">Photo mode takes one photo per flick. Video mode: momentary toggles
       recording, 2-position records while the switch is held.</p>`;

  const msm = +cfg.msm || 0;
  const modeExtra = (name) =>
    name !== "Camera Mode"
      ? ""
      : `<div class="mode-vals" style="margin-top:8px">Mode switch
       <select id="msm">
         <option value="0"${msm === 0 ? " selected" : ""}>Momentary (toggle photo/video)</option>
         <option value="1"${msm === 1 ? " selected" : ""}>2-position (in Photo, out Video)</option>
       </select></div>
     <p class="hint">Momentary toggles photo/video each flick. 2-position sets
       Photo in range, Video out. Action and GoPro only.</p>`;

  const modeHtml = (m, i) =>
    `<div class="ch mode" id="mode${i}">
       <div class="chhead"${i === 0 ? ' hidden' : ""}>
         <span class="name">${m.name === "Camera Mode" ? "Camera mode" : m.name}</span>
         <select id="m${i}aux">${auxOptions(m.aux)}</select>
       </div>
       ${i === 0 ? `<div class="mode-vals">Record while the channel is in the range</div>` : ""}
       <div class="sl" id="sl${i}">
         <div class="sl-track"></div>
         <div class="sl-range"></div>
         <div class="sl-thumb" data-h="min"></div>
         <div class="sl-thumb" data-h="max"></div>
         <div class="sl-marker"></div>
       </div>
       <div class="sl-pips">${PIPS.map((p) => `<span style="left:${pct(p)}%">${p}</span>`).join("")}</div>
       <div class="mode-vals">Range <b id="m${i}min">${m.min}</b> to <b id="m${i}max">${m.max}</b> us</div>
       ${shutterExtra(m.name)}${modeExtra(m.name)}
     </div>`;
  // v0.3.2 layout (mockup v6): Shutter lives in the Recording channel, Camera mode is its own
  // channel; the GoPro preset-group channels are no longer shown (their saved values are kept)
  RENDERED = [0, 1];
  $("shutterslot").innerHTML = modeHtml(cfg.modes[0], 0);
  $("modes").innerHTML = modeHtml(cfg.modes[1], 1);
  RENDERED.forEach((i) => wireSlider(i));

  $("ssid").value = cfg.ssid;
  $("pass").value = cfg.pass;
  $("hssid").value = cfg.hssid || "";
  $("hpass").value = cfg.hpass || "";
  $("dis").checked = !!cfg.dis;
  $("ble").value = cfg.ble != null ? cfg.ble : 0;
  $("clk").checked = cfg.clk !== 0;
  $("wake").checked = !!cfg.wake;
  $("boardctl").hidden = cfg.bvar == null;
  if (cfg.bvar != null) {
    $("bvar").value = cfg.bvar;
    $("boardhint").textContent =
      "Running as " +
      (BOARD_NAMES[cfg.board] || cfg.board) +
      ". Changing it reboots the bridge";
  }
  renderUartPins();
  $("tz").value = (+cfg.tz || 0) / 60;
  // Recording source: ARM (record on arm), Off, or AUX n (= the Shutter channel)
  let ro = '<option value="arm">ARM (record while armed)</option><option value="0">Off</option>';
  for (let a = 1; a <= 14; a++) ro += `<option value="${a}">AUX ${a}</option>`;
  $("rsrc").innerHTML = ro;
  $("rsrc").value = +cfg.op === 1 ? "arm" : String(cfg.modes[0].aux || 0);
  $("rsrc").addEventListener("change", () => {
    const v = $("rsrc").value;
    if (v !== "arm") {
      $("m0aux").value = v;
      $("m0aux").dispatchEvent(new Event("change"));
    }
    applyOpMode();
  });
  $("rdly").value = +cfg.rdly || 0;
  $("sdly").value = +cfg.sdly || 0;
  loadPresetConfig();
  renderBound();
  applyOpMode();
  setDirty(false);
  hideLoadingIfReady();
}

// ===== v0.3.2: presets + preset switch =====
// P = preset list [{n, id}]; startup and fixed positions point at list entries (objects),
// so reordering or deleting keeps them right. Converted to indices on save
let P = [];
let pStart = null;
let pFixed = [null, null, null, null, null, null];
let pActive = -1; // index of the camera's active preset (from /status.json)
const STEP_OPTS = ["Nothing", "Next preset ▶", "◀ Previous preset"];
const hex = (n) => "0x" + (n >>> 0).toString(16).toUpperCase().padStart(8, "0");
const esc = (t) =>
  String(t)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
const parseId = (v) => {
  v = String(v).trim();
  const n = /^0x/i.test(v) ? parseInt(v, 16) : parseInt(v, 10);
  return isNaN(n) || n < 0 || n > 0xffffffff ? null : n;
};

function loadPresetConfig() {
  P = (cfg.presets || []).map((p) => ({ n: p.n, id: p.id >>> 0 }));
  pStart = cfg.pst >= 0 ? P[cfg.pst] || null : null;
  pFixed = (cfg.psf || [-1, -1, -1, -1, -1, -1]).map((i) =>
    i >= 0 ? P[i] || null : null,
  );
  const psa = $("psa");
  psa.innerHTML = auxOptions(+cfg.psa || 0).replace(">Disabled<", ">Off<");
  psa.addEventListener("change", () => {
    if (psa.value === "auto") {
      if (!chVals.length) {
        toast("No RC signal", true);
        psa.value = "0";
        return;
      }
      autoDetect = { i: -1, sel: psa, base: chVals.slice() };
      toast("Flip a switch to assign");
    }
    renderZones();
  });
  for (let k = 0; k < 3; k++) {
    const sel = $("pss" + k);
    sel.innerHTML = STEP_OPTS.map(
      (o, v) => `<option value="${v}">${o}</option>`,
    ).join("");
    sel.value = cfg.pss ? cfg.pss[k] : [2, 0, 1][k];
  }
  $("psm").value = +cfg.psm || 0;
  $("psw").checked = cfg.psw !== 0;
  $("psp").value = cfg.psp === 6 ? 6 : 3;
  $("opf").checked = cfg.opf !== 0;
  $("omn").checked = cfg.omn !== 0;
  $("omn").addEventListener("change", renderOsdPreview);
  $("curpadd").addEventListener("click", () => {
    if (curPid == null) return;
    if (P.length >= (cfg.pmax || 8)) {
      toast("Max " + (cfg.pmax || 8) + " presets", true);
      return;
    }
    P.push({ n: "Preset " + (P.length + 1), id: curPid });
    setDirty(true);
    renderPresets();
    renderCurPreset();
    toast("Added - name it under Channels > Presets, then Save");
  });
  $("psm").addEventListener("change", renderPresets);
  ["psa", "rsrc", "m1aux"].forEach((id) =>
    $(id).addEventListener("change", updateConflictUi),
  );
  updateConflictUi();
  $("psp").addEventListener("change", renderPresets);
  $("padd").addEventListener("click", () => {
    if (P.length >= (cfg.pmax || 8)) {
      toast("Max " + (cfg.pmax || 8) + " presets", true);
      return;
    }
    P.push({ n: "New preset", id: 0 });
    setDirty(true);
    renderPresets();
  });

  // Firmware update card
  const board = BOARD_NAMES[cfg.board] || cfg.board || "?";
  $("fwinfo").textContent =
    "Installed: v" + (cfg.fw || "?") + " · Board: " + board;
  $("fwctl").hidden = !cfg.ota;
  if (!cfg.ota)
    $("fwmsg").textContent =
      "Not available with this flash layout. Update over USB instead.";
  renderPresets();
}

function presetIdxOf(o) {
  const i = P.indexOf(o);
  return i;
}

function renderPresets() {
  // List
  const ul = $("plist");
  ul.innerHTML = "";
  P.forEach((p, i) => {
    const li = document.createElement("li");
    li.className = "prow" + (p === pStart ? " isstart" : "");
    li.dataset.i = i;
    li.innerHTML =
      `<span class="grip" title="Drag">⠿</span><span class="num">${i + 1}</span>` +
      `<input class="pn" maxlength="15" value="${esc(p.n)}" aria-label="Name">` +
      `<input class="pi" value="${hex(p.id)}" title="${p.id}" aria-label="Preset ID">` +
      `<label class="sck"><input type="checkbox"${p === pStart ? " checked" : ""}>startup</label>` +
      `<button type="button" class="tst">Test</button>` +
      `<button type="button" class="del" aria-label="Delete">✕</button>`;
    li.querySelector(".pn").addEventListener("input", (e) => {
      p.n = e.target.value;
      renderPresetViews();
    });
    li.querySelector(".pi").addEventListener("change", (e) => {
      const n = parseId(e.target.value);
      if (n === null) toast("Invalid ID", true);
      else p.id = n;
      e.target.value = hex(p.id);
      e.target.title = p.id;
    });
    li.querySelector(".sck input").addEventListener("change", (e) => {
      pStart = e.target.checked ? p : null;
      setDirty(true);
      renderPresets();
    });
    li.querySelector(".tst").addEventListener("click", () => {
      if (dirty) toast("Save first, then test", true);
      else sendPreset("idx=" + i);
    });
    li.querySelector(".del").addEventListener("click", () => {
      P.splice(i, 1);
      if (pStart === p) pStart = null;
      pFixed = pFixed.map((f) => (f === p ? null : f));
      setDirty(true);
      renderPresets();
    });
    li.querySelector(".grip").addEventListener("pointerdown", (e) =>
      startDrag(e, li),
    );
    ul.appendChild(li);
  });
  $("padd").disabled = P.length >= (cfg.pmax || 8);

  // Startup box
  const sb = $("startbox");
  sb.classList.toggle("filled", !!pStart);
  if (pStart) {
    sb.innerHTML = `<span class="lbl">Startup preset</span><span class="spill">${esc(pStart.n)}</span><button type="button" id="pclr">✕ Clear</button>`;
    $("pclr").addEventListener("click", () => {
      pStart = null;
      setDirty(true);
      renderPresets();
    });
  } else {
    sb.innerHTML = `<span class="lbl">Startup preset</span><span class="empty">Drag a preset here (⠿) or tick "startup". Empty = keep what the camera had</span>`;
  }

  // Preset switch: step / fixed
  const fixed = +$("psm").value === 1;
  $("psstep").hidden = fixed;
  $("psfixed").hidden = !fixed;
  const nPos = fixed ? +$("psp").value : 3;
  const names =
    nPos === 6
      ? ["Pos 1", "Pos 2", "Pos 3", "Pos 4", "Pos 5", "Pos 6"]
      : ["Low", "Center", "High"];
  $("psfmap").innerHTML = names
    .map(
      (n, k) =>
        `<span>${n}</span><select data-k="${k}"><option value="-1">Nothing</option>` +
        P.map(
          (p, i) =>
            `<option value="${i}"${pFixed[k] === p ? " selected" : ""}>${esc(p.n)}</option>`,
        ).join("") +
        `</select>`,
    )
    .join("");
  $("psfmap")
    .querySelectorAll("select")
    .forEach((sel) =>
      sel.addEventListener("change", () => {
        pFixed[+sel.dataset.k] = +sel.value >= 0 ? P[+sel.value] : null;
      }),
    );
  renderZones();
  renderPresetViews();
}

// Views that follow names and the active preset (no input fields rebuilt)
function renderPresetViews() {
  const act = pActive >= 0 && P[pActive] ? P[pActive].n : "";
  $("actpn").textContent = act || "-";
  $("pschips").innerHTML = P.length
    ? '<span class="arrow">◀</span>' +
      P.map(
        (p, i) =>
          `<span class="chip${i === pActive ? " on" : ""}">${esc(p.n)}</span>`,
      ).join("") +
      '<span class="arrow">▶</span>' 
    : '<span class="hint">No presets yet - add them in the Presets card below</span>';
  const bt = $("pbtns");
  bt.innerHTML = "";
  P.forEach((p, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = p.n;
    if (i === pActive) b.className = "sel";
    b.addEventListener("click", () => {
      if (dirty) toast("Save first, then load", true);
      else sendPreset("idx=" + i);
    });
    bt.appendChild(b);
  });
  if (!P.length)
    bt.innerHTML =
      '<span class="hint">No presets - add them under Channels</span>';
}

function psZoneNames() {
  const fixed = +$("psm").value === 1;
  if (fixed && +$("psp").value === 6) return ["1", "2", "3", "4", "5", "6"];
  return ["LOW ◀", "CENTER", "HIGH ▶"];
}
function psZoneOf(v) {
  const six = +$("psm").value === 1 && +$("psp").value === 6;
  if (six) return [1100, 1300, 1500, 1700, 1900].filter((b) => v >= b).length;
  return v < 1300 ? 0 : v > 1700 ? 2 : 1;
}
function renderZones() {
  $("pszones").innerHTML =
    psZoneNames()
      .map((n) => `<div class="z">${n}</div>`)
      .join("") + '<div class="mk" id="psmk"></div>';
}
function updateZones() {
  const aux = +$("psa").value || 0;
  const v = aux > 0 ? chVals[4 + aux - 1] : 0;
  const mk = $("psmk");
  if (!mk) return;
  const zs = $("pszones").querySelectorAll(".z");
  if (aux > 0 && v) {
    mk.style.display = "block";
    mk.style.left = pct(clampCh(v)) + "%";
    const z = psZoneOf(v);
    zs.forEach((el, k) => el.classList.toggle("hit", k === z));
  } else {
    mk.style.display = "none";
    zs.forEach((el) => el.classList.remove("hit"));
  }
}

// Drag a preset row to reorder, or onto the startup box
function startDrag(e, li) {
  e.preventDefault();
  const ul = $("plist"),
    from = +li.dataset.i,
    r = li.getBoundingClientRect(),
    off = e.clientY - r.top;
  const ph = document.createElement("li");
  ph.className = "prow ph";
  ph.style.height = r.height + "px";
  li.classList.add("drag");
  li.style.width = r.width + "px";
  li.style.position = "fixed";
  li.style.left = r.left + "px";
  li.style.top = r.top + "px";
  ul.insertBefore(ph, li.nextSibling);
  const box = $("startbox");
  let over = false;
  const inBox = (ev) => {
    const b = box.getBoundingClientRect();
    return (
      ev.clientX >= b.left &&
      ev.clientX <= b.right &&
      ev.clientY >= b.top &&
      ev.clientY <= b.bottom
    );
  };
  const move = (ev) => {
    li.style.top = ev.clientY - off + "px";
    over = inBox(ev);
    box.classList.toggle("over", over);
    if (over) return;
    const sibs = [...ul.children].filter((x) => x !== li && x !== ph);
    let before = null;
    for (const s of sibs) {
      const b = s.getBoundingClientRect();
      if (ev.clientY < b.top + b.height / 2) {
        before = s;
        break;
      }
    }
    ul.insertBefore(ph, before);
  };
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    box.classList.remove("over");
    if (over) {
      pStart = P[from];
    } else {
      const to = [...ul.children].filter((x) => x !== li).indexOf(ph);
      const [it] = P.splice(from, 1);
      P.splice(to, 0, it);
    }
    setDirty(true);
    renderPresets();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
}

// Firmware upload with progress (XHR: fetch has no upload progress)
function uploadFirmware() {
  const f = $("fwfile").files[0];
  if (!f) {
    $("fwmsg").textContent = "Choose a .bin file first.";
    return;
  }
  if (!confirm("Upload " + f.name + " and reboot the bridge?")) return;
  const fd = new FormData();
  fd.append("update", f, f.name);
  const x = new XMLHttpRequest();
  x.open("POST", "/update");
  x.upload.onprogress = (e) => {
    if (e.lengthComputable)
      $("fwbar").style.width = Math.round((e.loaded / e.total) * 100) + "%";
  };
  x.onload = () => {
    if (x.status === 200) {
      $("fwmsg").textContent = "Done. Rebooting into the new version.";
      rebootFlow(false);
    } else {
      $("fwmsg").textContent = "Update failed: " + x.responseText;
      $("fwbar").style.width = "0";
    }
  };
  x.onerror = () => {
    $("fwmsg").textContent = "Upload failed (connection lost).";
  };
  $("fwmsg").textContent = "Uploading " + f.name + " …";
  x.send(fd);
}

function renderUartPins() {
  $("uartcard").hidden = !cfg.pins;
  if (!cfg.pins) return;
  const opts = (def) =>
    `<option value="-1">Default (GPIO${def})</option>` +
    cfg.pins.map((p) => `<option value="${p}">GPIO${p}</option>`).join("");
  $("rxpin").innerHTML = opts(cfg.rxd);
  $("txpin").innerHTML = opts(cfg.txd);
  $("rxpin").value = cfg.rx;
  $("txpin").value = cfg.tx;
}

// Resolved GPIO for a pin select (-1 = the board default)
function uartPin(id, def) {
  const v = +$(id).value;
  return v < 0 ? def : v;
}

function applyOpMode() {
  const v = $("rsrc").value;
  $("rauxbox").hidden = v === "arm" || v === "0";
  $("ophint").textContent =
    v === "arm"
      ? "Recording starts on arm and stops on disarm, after the delays. The other channels keep working."
      : v === "0"
        ? "No recording channel. Use the Controls on the Camera tab."
        : "Records while the channel is in the range. In photo mode one flick takes a photo.";
}

function renderBound() {
  $("boundModel").textContent = boundMac
    ? CAM_TYPE_NAMES[boundType] || "Camera"
    : "No camera";
  $("bound").textContent = boundMac || "not bound";

  // Controls: shutter (start/stop/photo) and mode switch on every backend, presets for GoPro only
  $("controlscard").hidden = !boundMac;
  $("modectl").hidden = !boundMac;
  $("presetctl").hidden = boundType !== GOPRO_TYPE;
  $("pscard").hidden = boundType !== GOPRO_TYPE;
  $("plistcard").hidden = boundType !== GOPRO_TYPE;
  $("actp").hidden = boundType !== GOPRO_TYPE;
  $("clockcard").hidden = boundType !== GOPRO_TYPE; // GPS clock sync is GoPro-only

  // Channels: hide functions the bound camera can't do.
  if (cfg)
    cfg.modes.forEach((m, i) => {
      if (m.name.startsWith("Preset") && $("mode" + i))
        $("mode" + i).hidden = boundType !== GOPRO_TYPE;
    });
}

// ---- Binding wizard ----
let wizType = 0;

function wizShow(step) {
  ["wizType", "wizScan", "wizDone"].forEach(
    (id) => ($(id).hidden = id !== step),
  );
}
function openWizard() {
  $("wizard").hidden = false;
  wizShow("wizType");
}
function closeWizard() {
  $("wizard").hidden = true;
}

async function wizScan() {
  wizShow("wizScan");
  $("wizList").innerHTML =
    '<div class="scanning"><div class="spinner"></div><span>Scanning for cameras</span></div>';
  let list = null;
  for (let i = 0; i < 20 && list === null; i++) {
    try {
      const j = await (await fetch("/scan")).json();
      if (Array.isArray(j)) list = j;
      else await sleep(500);
    } catch (e) {
      await sleep(500);
    }
  }
  list = (list || []).filter((d) => d.type === wizType);
  if (!list.length) {
    $("wizList").innerHTML =
      `<p class="hint">No matching camera found. Power it on, disconnect any phone app, then <a href="#" id="wizRetry">scan again</a>.</p>`;
    $("wizRetry").addEventListener("click", (e) => {
      e.preventDefault();
      wizScan();
    });
    return;
  }
  $("wizList").innerHTML = list
    .map(
      (d) =>
        `<div class="scan-item" data-mac="${d.mac}">
       <div class="scan-info">
         <div class="scan-model">${d.model || "Camera"}</div>
         <div class="scan-name">${d.name || "(no name)"}</div>
       </div>
       <span class="mac">${d.mac}</span>
     </div>`,
    )
    .join("");
  document
    .querySelectorAll("#wizList .scan-item")
    .forEach((el) =>
      el.addEventListener("click", () => wizBind(el.dataset.mac)),
    );
}

function wizBind(mac) {
  boundMac = mac;
  boundType = wizType;
  renderBound();
  wizShow("wizDone");
  // Gate the reboot on the save finishing; the countdown runs in parallel
  const saved = postSave()
    .then((body) => body)
    .catch(() => null);
  let n = 3;
  $("wizCount").textContent = n;
  const t = setInterval(async () => {
    n--;
    $("wizCount").textContent = Math.max(n, 0);
    if (n <= 0) {
      clearInterval(t);
      const res = await saved;
      if (res === null) {
        toast("Save failed - not rebooting", true);
        return;
      }
      closeWizard();
      rebootFlow(res !== "reboot");
    }
  }, 1000);
}

// ---- Save ----
function collectConfig() {
  const b = new URLSearchParams();
  for (let i = 0; i < 4; i++) b.set("s" + i, $("s" + i).value);
  cfg.modes.forEach((m, i) => {
    const sel = $("m" + i + "aux");
    // Channels not shown in v0.3.2 (GoPro preset groups) are switched off, so they can't
    // fire unseen; the preset switch replaces them
    b.set("m" + i + "aux", sel ? (sel.value !== "auto" ? sel.value : m.aux) : 0);
    b.set("m" + i + "min", m.min);
    b.set("m" + i + "max", m.max);
  });
  b.set("ctype", boundType);
  b.set("op", $("rsrc").value === "arm" ? 1 : 0);
  if ($("svm")) b.set("svm", $("svm").value);
  if ($("msm")) b.set("msm", $("msm").value);
  b.set("rdly", $("rdly").value || 0);
  b.set("sdly", $("sdly").value || 0);
  b.set("mac", boundMac);
  b.set("ssid", $("ssid").value);
  b.set("pass", $("pass").value);
  b.set("hssid", $("hssid").value.trim());
  b.set("hpass", $("hpass").value);
  if ($("dis").checked) b.set("dis", "1");
  b.set("ble", $("ble").value);
  if ($("clk").checked) b.set("clk", "1");
  if ($("wake").checked) b.set("wake", "1");
  if (cfg.bvar != null) b.set("bvar", $("bvar").value);
  if (cfg.pins) {
    b.set("rx", $("rxpin").value);
    b.set("tx", $("txpin").value);
  }
  b.set("tz", Math.round((parseFloat($("tz").value) || 0) * 60));
  // v0.3.2 presets
  b.set("pc", P.length);
  P.forEach((p, i) => {
    b.set("pn" + i, p.n.slice(0, 15));
    b.set("pi" + i, String(p.id >>> 0));
  });
  b.set("pst", pStart ? P.indexOf(pStart) : -1);
  b.set("psa", $("psa").value === "auto" ? 0 : $("psa").value);
  b.set("psm", $("psm").value);
  for (let k = 0; k < 3; k++) b.set("pss" + k, $("pss" + k).value);
  if ($("psw").checked) b.set("psw", "1");
  b.set("psp", $("psp").value);
  pFixed.forEach((p, k) => b.set("psf" + k, p ? P.indexOf(p) : -1));
  if ($("opf").checked) b.set("opf", "1");
  if ($("omn").checked) b.set("omn", "1");
  return b;
}

async function postSave() {
  const r = await fetch("/save", { method: "POST", body: collectConfig() });
  if (!r.ok) throw new Error((await r.text()) || "HTTP " + r.status);
  return (await r.text()).trim(); // "ok" or "reboot"
}

// Two preset functions on one AUX can't work: the second load overrides the first
function presetConflict() {
  if (boundType !== GOPRO_TYPE) return "";
  const psa = +$("psa").value || 0;
  const cm = $("m1aux") ? +$("m1aux").value || 0 : 0;
  if (psa && psa === cm)
    return (
      "Preset switch and Camera mode both use AUX " +
      psa +
      ". Both load a preset, so pick another AUX for one of them."
    );
  return "";
}
function presetShareInfo() {
  const psa = +$("psa").value || 0;
  const rs = $("rsrc").value;
  if (psa && rs !== "arm" && +rs === psa)
    return "Recording uses the same AUX: the switch position in its record range starts/stops recording and does not change the preset.";
  return "";
}
function updateConflictUi() {
  const c = presetConflict();
  const el = $("psconflict");
  el.textContent = c || presetShareInfo();
  el.className = "hint" + (c ? " err" : "");
  el.hidden = !el.textContent;
  $("pscard").classList.toggle("conflict", !!c);
}

async function onSave() {
  const conflict = presetConflict();
  if (conflict) {
    toast("Not saved: 2 presets on one AUX", true);
    updateConflictUi();
    $("pscard").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (cfg.pins && uartPin("rxpin", cfg.rxd) === uartPin("txpin", cfg.txd)) {
    toast("RX and TX need different pins", true);
    return;
  }
  const btn = $("save");
  btn.disabled = true;
  try {
    const res = await postSave();
    if (res === "reboot") return rebootFlow(false); // device reboots itself after the write
    cfg.mac = boundMac;
    cfg.ctype = boundType;
    cfg.ssid = $("ssid").value;
    cfg.pass = $("pass").value;
    setDirty(false);
    toast("Saved");
  } catch (e) {
    toast(String(e.message || "Save failed").slice(0, 90), true);
  } finally {
    btn.disabled = false;
  }
}

// trigger=false for saves (device reboots itself); the manual button passes true
async function rebootFlow(trigger = true) {
  $("rebooting").hidden = false;
  $("rebootRefresh").hidden = true;
  if (trigger) fetch("/reboot").catch(() => {});
  await sleep(3000);
  for (let tries = 0; ; tries++) {
    await sleep(2000);
    try {
      // Right after the reboot the client's Wi-Fi stack may not yet know the AP
      // dropped, so a request can hang well past the sleep interval
      const r = await fetch("/status.json", {
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });
      if (r.ok) {
        location.reload();
        return;
      }
    } catch (e) {
      /* AP still down (or attempt timed out), keep waiting */
    }
    if (tries === 6) {
      // ~15s: auto-detect may have failed, offer a manual refresh
      $("rebootText").textContent = RECONNECT_HINT;
      $("rebootRefresh").hidden = false;
    }
  }
}

// ---- Live controls ----
async function sendShutter(a) {
  try {
    const r = await fetch("/shutter?a=" + a);
    toast(r.ok ? "OK" : "Failed (" + r.status + ")", !r.ok);
  } catch (e) {
    toast("Failed", true);
  }
}
async function setMode(m) {
  try {
    const r = await fetch("/mode?m=" + m);
    toast(r.ok ? "Mode " + m : "Mode failed (" + r.status + ")", !r.ok);
  } catch (e) {
    toast("Mode failed", true);
  }
}
async function sendPreset(params) {
  try {
    const r = await fetch("/preset?" + params);
    toast(r.ok ? "Preset loaded" : "Preset failed (" + r.status + ")", !r.ok);
  } catch (e) {
    toast("Preset failed", true);
  }
}

// ---- Range slider ----
function wireSlider(i) {
  const m = cfg.modes[i];
  const el = $("sl" + i);
  const rangeEl = el.querySelector(".sl-range");
  const thumbMin = el.querySelector('[data-h="min"]');
  const thumbMax = el.querySelector('[data-h="max"]');

  const render = () => {
    thumbMin.style.left = pct(m.min) + "%";
    thumbMax.style.left = pct(m.max) + "%";
    rangeEl.style.left = pct(m.min) + "%";
    rangeEl.style.width = pct(m.max) - pct(m.min) + "%";
    $("m" + i + "min").textContent = m.min;
    $("m" + i + "max").textContent = m.max;
    $("mode" + i).classList.toggle("off", +$("m" + i + "aux").value === 0);
  };
  $("m" + i + "aux").addEventListener("change", (e) => {
    if (e.target.value === "auto") {
      startAuto(i);
    } else {
      if (autoDetect && autoDetect.i === i) autoDetect = null;
      render();
    }
  });

  const valAt = (clientX) => {
    const r = el.getBoundingClientRect();
    return snap(CH_MIN + ((clientX - r.left) / r.width) * (CH_MAX - CH_MIN));
  };
  const dragThumb = (which) => (e) => {
    e.preventDefault();
    const move = (ev) => {
      const v = valAt(ev.clientX);
      if (which === "min") m.min = Math.min(v, m.max - GAP);
      else m.max = Math.max(v, m.min + GAP);
      render();
      setDirty(true);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  thumbMin.addEventListener("pointerdown", dragThumb("min"));
  thumbMax.addEventListener("pointerdown", dragThumb("max"));
  rangeEl.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const startX = e.clientX,
      s0 = m.min,
      w = m.max - m.min;
    const move = (ev) => {
      const r = el.getBoundingClientRect();
      // Round the *delta* to STEP (not snap(), which would clamp it to the 900-2100 range).
      const raw = ((ev.clientX - startX) / r.width) * (CH_MAX - CH_MIN);
      const delta = Math.round(raw / STEP) * STEP;
      let ns = Math.max(CH_MIN, Math.min(CH_MAX - w, s0 + delta));
      m.min = ns;
      m.max = ns + w;
      render();
      setDirty(true);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  });
  render();
}

// ---- Unsaved-changes state ----
let dirty = false;
function setDirty(v) {
  dirty = v;
  const btn = $("save");
  btn.classList.toggle("clean", !v);
  btn.textContent = v ? "Save" : "Saved";
}

function toast(msg, err) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.toggle("err", !!err);
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1600);
}

// ---- Status poll ----
const fmt = (s) => {
  s = s || 0;
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

const fmtLeft = (s) => {
  s = s || 0;
  if (s < 3600) return fmt(s);
  return (
    Math.floor(s / 3600) +
    "h" +
    String(Math.floor(s / 60) % 60).padStart(2, "0")
  );
};
async function tick() {
  try {
    const r = await fetch("/status.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    const s = await r.json();
    if (s.bridge) {
      showBridgeUi();
      return;
    }
    chVals = s.ch || [];
    if (!statusLoaded) {
      statusLoaded = true;
      hideLoadingIfReady();
    }

    // Auto-detect: assign the first AUX channel (index >= 4) that moved from its baseline.
    if (autoDetect) {
      const { i, base } = autoDetect;
      for (let idx = 4; idx < chVals.length; idx++) {
        if (Math.abs((chVals[idx] || 0) - (base[idx] || 0)) > 100) {
          const auxNum = idx - 3; // ch[4] = AUX1
          const sel = autoDetect.sel || $("m" + i + "aux");
          autoDetect = null;
          sel.value = String(auxNum);
          sel.dispatchEvent(new Event("change"));
          toast("Assigned AUX " + auxNum);
          break;
        }
      }
    }

    const c = $("conn");
    const pairing = s.online && s.paired === 0;
    c.textContent = pairing
      ? "Accept PIN on camera"
      : s.online
        ? "Camera online"
        : "Camera offline";
    c.className = "pill " + (pairing ? "warn" : s.online ? "ok" : "bad");
    $("rec").style.display = s.recording ? "inline-flex" : "none";
    $("elapsed").textContent = s.online ? fmt(s.elapsed) : "--:--";
    $("mode").textContent = s.online ? (s.mode || "-").toUpperCase() : "-";
    $("recstart").hidden = s.mode === "photo";
    $("recstop").hidden = s.mode === "photo";
    $("takephoto").hidden = s.mode === "video";
    const format = [s.res, s.fps ? s.fps + "fps" : ""]
      .filter(Boolean)
      .join(" ");
    $("fmt").textContent = s.online && format ? format : "-";
    $("batt").textContent = s.online ? s.batt + "%" : "--";
    $("battbar").style.width = (s.online ? s.batt : 0) + "%";
    $("sd").textContent = s.online ? (s.sd / 1024).toFixed(1) + "G" : "--";
    $("left").textContent = s.online ? fmtLeft(s.left) : "--:--";

    if (cfg) {
      const pa = s.online && s.pidx != null ? s.pidx : -1;
      if (pa !== pActive) {
        pActive = pa;
        renderPresetViews();
      }
      updateZones();
    }
    if (cfg) {
      // Header pills + OSD preview
      const hc = $("hconn");
      hc.textContent = $("conn").textContent;
      hc.className = $("conn").className;
      const rp = $("recpill");
      rp.innerHTML = s.recording ? '<span class="recdot"></span>Recording' : "Not recording";
      rp.className = "pill" + (s.recording ? " bad" : "");
      lastStatus = s;
      $("homestat").innerHTML = !s.home
        ? "Off. Changing it reboots the bridge."
        : s.home === "connecting"
          ? "Connecting… (check name/password; 2.4 GHz only)"
          : `Connected: <b>http://shutterbridge.local</b> or <b>http://${esc(s.home)}</b>`;
      curPid = s.online && s.pid != null ? s.pid >>> 0 : null;
      renderCurPreset();
      renderOsdPreview();
    }
    if (cfg)
      RENDERED.forEach((i) => {
        const aux = +$("m" + i + "aux").value;
        const mk = $("sl" + i).querySelector(".sl-marker");
        const v = aux > 0 ? chVals[4 + aux - 1] : 0;
        if (aux > 0 && v) {
          mk.style.display = "block";
          mk.style.left = pct(clampCh(v)) + "%";
        } else mk.style.display = "none";
      });
  } catch (e) {}
}

// ---- Wire up ----
$("save").addEventListener("click", onSave);
$("bind").addEventListener("click", openWizard);

// Any edit to a config field flags unsaved changes (programmatic loads don't fire these)
const wrap = document.querySelector(".wrap");
wrap.addEventListener("input", () => setDirty(true));
wrap.addEventListener("change", () => setDirty(true));

$("passtog").addEventListener("click", () => {
  const p = $("pass"),
    show = p.type === "password";
  p.type = show ? "text" : "password";
  const tog = $("passtog");
  tog.textContent = show ? "Hide" : "Show";
  tog.setAttribute("aria-label", show ? "Hide password" : "Show password");
});
document.querySelectorAll("#wizType .wiz-types button").forEach((b) =>
  b.addEventListener("click", () => {
    wizType = +b.dataset.type;
    wizScan();
  }),
);
document
  .querySelectorAll(".wiz-cancel")
  .forEach((b) => b.addEventListener("click", closeWizard));
$("reboot").addEventListener("click", () => {
  if (confirm("Reboot the bridge?")) rebootFlow();
});

function showBridgeUi() {
  pollStopped = true;
  $("loading").hidden = true;
  $("bridging").hidden = false;
}

$("bfbridge").addEventListener("click", async () => {
  if (
    !confirm(
      "Enter Betaflight bridge mode? Camera features stop until you reboot.",
    )
  )
    return;
  showLoading("Starting bridge");
  try {
    await fetch("/bridge"); // device tears down BLE and starts the MSP bridge
    showBridgeUi();
  } catch (e) {
    $("loading").hidden = true;
    toast("Bridge failed", true);
  }
});
$("bridgeReboot").addEventListener("click", rebootFlow);
$("rebootRefresh").addEventListener("click", () => location.reload());
$("recstart").addEventListener("click", () => sendShutter("start"));
$("recstop").addEventListener("click", () => sendShutter("stop"));
$("takephoto").addEventListener("click", () => sendShutter("photo"));
$("modevideo").addEventListener("click", () => setMode("video"));
$("modephoto").addEventListener("click", () => setMode("photo"));
document
  .querySelectorAll(".preset[data-group]")
  .forEach((b) =>
    b.addEventListener("click", () => sendPreset("group=" + b.dataset.group)),
  );
$("fwgo").addEventListener("click", uploadFirmware);
$("hpasstog").addEventListener("click", () => {
  const p = $("hpass"),
    show = p.type === "password";
  p.type = show ? "text" : "password";
  $("hpasstog").textContent = show ? "Hide" : "Show";
});
$("presetload").addEventListener("click", () => {
  const id = $("presetid").value.trim();
  if (id) sendPreset("id=" + encodeURIComponent(id));
});
loadConfig();
let pollStopped = false;
async function pollStatus() {
  const started = Date.now();
  await tick();
  if (!pollStopped)
    setTimeout(pollStatus, Math.max(0, 500 - (Date.now() - started)));
}
pollStatus();

// ---- OSD preview (OSD tab): the 4 Custom Msg slots in the corners, flash in the middle ----
let lastStatus = null;
function osdText(k, st) {
  if (!st || !st.online) return k === 1 ? "CAM OFF" : "";
  switch (k) {
    case 1:
      return st.recording ? "REC " + fmt(st.elapsed) : "NOT REC";
    case 2:
      return "CAM " + st.batt + "%";
    case 3:
      return $("omn").checked && pActive >= 0 && P[pActive]
        ? P[pActive].n.toUpperCase()
        : (st.mode || "").toUpperCase();
    case 4:
      return Math.round(st.sd / 1024) + "G";
    case 5:
      return fmtLeft(st.left).toUpperCase();
    case 6:
      return st.res || "";
    case 7:
      return st.fps ? st.fps + "FPS" : "";
    case 8:
      return pActive >= 0 && P[pActive] ? P[pActive].n.toUpperCase() : "";
    default:
      return "";
  }
}
function renderOsdPreview() {
  const el = $("osdprev");
  if (!el || $("tab-osd").hidden) return;
  const pos = [
    "top:10px;left:12px",
    "top:10px;right:12px",
    "bottom:10px;left:12px",
    "bottom:10px;right:12px",
  ];
  let h = "";
  for (let i = 0; i < 4; i++) {
    const sel = $("s" + i);
    const t = sel ? osdText(+sel.value, lastStatus) : "";
    if (t) h += `<span style="${pos[i]}">${esc(t)}</span>`;
  }
  el.innerHTML = h;
}
document.addEventListener("change", (e) => {
  if (e.target && /^s[0-3]$/.test(e.target.id)) renderOsdPreview();
});

// ---- Current preset ID (Camera tab): read from the camera, so nobody needs a script ----
let curPid = null;
function renderCurPreset() {
  const idEl = $("curpid");
  if (!idEl) return;
  if (curPid == null) {
    idEl.textContent = "-";
    $("curpname").textContent = "camera offline or no preset reported";
    $("curpadd").hidden = true;
    return;
  }
  idEl.textContent = hex(curPid) + "  (" + curPid + ")";
  const known = P.find((p) => p.id === curPid);
  $("curpname").textContent = known ? "= " + known.n : "not in your list";
  $("curpadd").hidden = !!known;
}
