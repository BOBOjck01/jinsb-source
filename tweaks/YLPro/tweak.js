// YLPro — jinsb app script (cls / hook / views / after / every / pref; no blocks, no newClass).
// Floating bar over Zalo: 译 = translate input, 清 = clear input, 设 = presets / renew / new account.

const BASE = "https://ysh88.cn/ime";
const BASE_ALT = "https://yht88.cn/ime";
const UA = "YueLiao/202611240045 CFNetwork/1408.0.4 Darwin/22.5.0";
const ALLOWED = ["anh", "em", "ba", "con"];

const PRESETS = [
  { key: "情侣(对方女/我男)", other: "em", self: "anh" },
  { key: "情侣(对方男/我女)", other: "anh", self: "em" },
  { key: "长辈(爸爸)", other: "ba", self: "con" },
  { key: "长辈(妈妈)", other: "ba", self: "con" },
  { key: "朋友", other: "em", self: "anh" }
];
const CUSTOM = "自定义";
const MENU_KEYS = PRESETS.map(function (p) { return p.key; }).concat([CUSTOM]);
const TAG_PANEL = 20122991;
const TAG_SHEET = 20122992;
const TAG_SCRIM = 20122993;
// Visual constants. Only APIs already proven on device are used here:
// initWithFrame_ / setBackgroundColor_ / setUserInteractionEnabled_ / setTag_ / addSubview_ /
// layer() + setCornerRadius_ + setBorderWidth_ + setBorderColor_ + setShadowOpacity_ + setShadowRadius_ /
// setText_ / setTextColor_ / setFont_ / setTextAlignment_ / CGColor / setCenter_ / setAlpha_ / setHidden_ / setFrame_.
// 6 + 40 + 6 + 40 + 6 + 40 + 6 = 144: three circles in one pill, even margins and even gaps.
const BAR_W = 52, BAR_H = 144, BAR_R = 26;
const CHIP_S = 40, CHIP_X = 6, CHIP_Y = [6, 52, 98];
const BAND_TR = 52, BAND_CL = 98;
const ACCENT = [0.0, 0.45, 1.0];
const PANEL_BG = [0.06, 0.10, 0.18, 0.92];
// One type size and one corner radius for every pill in the sheet (list rows and footer buttons alike).
const ROW_FONT = 14.5, ROW_R = 12;

let state = { iid: "", ent: "", entT: 0, entX: 0, token: "", tokenLeft: -1, fab: null, lastPb: -1, lastText: "", lastAt: 0, guardUntil: 0, lastErr: "", lastErrAt: 0 };
let busy = false;
let panel = null, lblT = null, lblC = null, lblS = null;
let sheet = null, statusLabel = null, sheetLayout = null, scrim = null;
let barDrag = null;
let pbInit = false;
let switchOn = true;          // the tweak switch in jinsb's Tweaks tab
let barBaseText = "译";      // label text when idle, so the busy state can be restored
let barHintTimer = 0;
let lastTapAt = 0;
const TAP_GAP_MS = 1200;     // ignore a second tap while a translate is still in flight

function N(x) { return Number(x); }
function str(o) { return o == null ? "" : String(o); }
function clampV(v, a, b) { return Math.min(Math.max(v, a), b); }
function parseJson(text) {
  if (typeof text !== "string" || !text.length) return null;
  try { const o = JSON.parse(text); return o && typeof o === "object" ? o : null; } catch (e) { return null; }
}
function trimLine(s) { return (s || "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim(); }
function containsCJK(s) { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0x4E00 && c <= 0x9FFF) return true; } return false; }
function hasLatin(s) { return /[A-Za-zÀ-Ỹà-ỹ]/.test(s); }
function shouldAuto(s) {
  if (!s || s.length > 1000) return false;
  if (/(https?:\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(s)) return false;
  if (/^[\d\s+\-()#*.,:;]+$/.test(s)) return false;
  return containsCJK(s) || hasLatin(s);
}
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = Math.floor(Math.random() * 16), v = c === "x" ? r : (r & 3) | 8;
    return v.toString(16).toUpperCase();
  });
}

// ---------- base64 (JS string -> NSData without objc calls on JS strings) ----------
function b64enc(s) {
  const enc = unescape(encodeURIComponent(s));
  const tab = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < enc.length; i += 3) {
    const a = enc.charCodeAt(i), b = i + 1 < enc.length ? enc.charCodeAt(i + 1) : 0, c = i + 2 < enc.length ? enc.charCodeAt(i + 2) : 0;
    out += tab.charAt(a >> 2) + tab.charAt(((a & 3) << 4) | (b >> 4));
    out += i + 1 < enc.length ? tab.charAt(((b & 15) << 2) | (c >> 6)) : "=";
    out += i + 2 < enc.length ? tab.charAt(c & 63) : "=";
  }
  return out;
}
function nsDataFromString(s) {
  try { return cls("NSData").alloc().initWithBase64EncodedString_options_(b64enc(s), 0); } catch (e) { log("b64", e); return null; }
}
function b64urlJson(part) {
  try {
    let p = part.replace(/-/g, "+").replace(/_/g, "/");
    while (p.length % 4) p += "=";
    const d = cls("NSData").alloc().initWithBase64EncodedString_options_(p, 0);
    if (d == null || N(d.length()) === 0) return null;
    const s = cls("NSString").alloc().initWithData_encoding_(d, 4);
    return parseJson(str(s));
  } catch (e) { return null; }
}
function claim(ent, key) {
  if (!ent || typeof ent !== "string" || ent.length < 16) return 0;
  const parts = ent.split(".");
  if (parts.length < 2) return 0;
  const j = b64urlJson(parts[0]);
  return j && typeof j[key] === "number" ? j[key] : 0;
}

// ---------- persistent state (file, survives Zalo restarts) ----------
function statePath() {
  try {
    const fm = cls("NSFileManager").defaultManager();
    const urls = fm.URLsForDirectory_inDomains_(14, 1);
    if (!urls || !urls.length) return null;
    const base = str(urls[urls.length - 1].path());
    if (!base) return null;
    const dir = base + "/ylpro";
    try { fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null); } catch (e) {}
    return dir + "/state.json";
  } catch (e) { log("statePath", e); return null; }
}
function loadState() {
  try {
    const p = statePath(); if (!p) return;
    const d = cls("NSData").dataWithContentsOfFile_(p);
    if (d == null || N(d.length()) === 0) return;
    const s = cls("NSString").alloc().initWithData_encoding_(d, 4);
    const o = parseJson(str(s));
    if (o && typeof o === "object") {
      for (const k of ["iid", "ent", "entT", "entX", "token", "tokenLeft", "fab", "lastErr", "lastErrAt"]) if (k in o) state[k] = o[k];
    }
  } catch (e) { log("load", e); }
}
function saveState() {
  try {
    const p = statePath(); if (!p) return;
    const copy = { iid: state.iid, ent: state.ent, entT: state.entT, entX: state.entX, token: state.token, tokenLeft: state.tokenLeft, fab: state.fab, lastErr: state.lastErr, lastErrAt: state.lastErrAt };
    const d = nsDataFromString(JSON.stringify(copy));
    if (d != null) d.writeToFile_atomically_(p, true);
  } catch (e) { log("save", e); }
}

// ---------- prefs (Chinese values; legacy English values still accepted) ----------
function presetKey() {
  const p = str(pref("preset") || "");
  for (let i = 0; i < PRESETS.length; i++) if (PRESETS[i].key === p) return p;
  if (p === CUSTOM || p === "custom") return CUSTOM;
  if (p === "coupleM") return PRESETS[1].key;
  if (p === "father" || p === "mother") return PRESETS[2].key;
  if (p === "friend") return PRESETS[4].key;
  return PRESETS[0].key;
}
function cfg() {
  const p = presetKey();
  let other, self;
  if (p === CUSTOM) {
    other = str(pref("pronoun") || "em").trim();
    self = str(pref("self") || "anh").trim();
  } else {
    let it = PRESETS[0];
    for (let i = 0; i < PRESETS.length; i++) if (PRESETS[i].key === p) it = PRESETS[i];
    other = it.other; self = it.self;
  }
  if (ALLOWED.indexOf(other) < 0) other = "em";
  if (ALLOWED.indexOf(self) < 0) self = "anh";
  const rv = str(pref("region") || "");
  const region = (rv === "北方口音" || rv === "north") ? "north" : "south";
  const tv = str(pref("tone") || "");
  const tone = (tv === "正式" || tv === "formal") ? "formal" : (tv === "商务" || tv === "business") ? "business" : "friendly";
  const dv = str(pref("direction") || "");
  const dir = (dv === "中→越" || dv === "zh-vi") ? "zh-vi" : (dv === "越→中" || dv === "vi-zh") ? "vi-zh" : "auto";
  return { other, self, region, tone, dir, auto: pref("auto") !== false };
}
function directionFor(text) {
  const d = cfg().dir;
  if (d === "zh-vi" || d === "vi-zh") return d;
  return containsCJK(text) ? "zh-vi" : "vi-zh";
}

// ---------- HTTP: synchronous NSURLConnection on the tweak queue (no blocks needed) ----------
function postOnce(base, path, bodyJson, headers, timeout) {
  const url = cls("NSURL").URLWithString_(base + path);
  const req = cls("NSMutableURLRequest").requestWithURL_cachePolicy_timeoutInterval_(url, 0, timeout);
  req.setHTTPMethod_("POST");
  req.setValue_forHTTPHeaderField_("application/json", "Content-Type");
  req.setValue_forHTTPHeaderField_(UA, "User-Agent");
  for (const k in headers) req.setValue_forHTTPHeaderField_(headers[k], k);
  const body = nsDataFromString(bodyJson);
  if (body != null) req.setHTTPBody_(body);
  const data = cls("NSURLConnection").sendSynchronousRequest_returningResponse_error_(req, null, null);
  if (data == null) return null;
  const text = cls("NSString").alloc().initWithData_encoding_(data, 4);
  return typeof text === "string" ? text : null;
}
function syncPost(path, bodyObj, headers, timeout) {
  const bodyJson = JSON.stringify(bodyObj);
  let raw = null;
  try { raw = postOnce(BASE, path, bodyJson, headers, timeout); } catch (e) { log("http1", e); }
  if (raw == null) { try { raw = postOnce(BASE_ALT, path, bodyJson, headers, timeout); } catch (e) { log("http2", e); } }
  return raw == null ? "" : raw;
}
function parseSse(raw) {
  let ev = "", out = "", done = null;
  if (typeof raw !== "string" || !raw.length) return { text: "", done: null };
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.indexOf("event:") === 0) ev = line.slice(6).trim();
    else if (line.indexOf("data:") === 0) {
      const payload = line.slice(5).trim();
      if (!payload) continue;
      const obj = parseJson(payload);
      if (!obj) continue;
      if (ev === "delta") out += str(obj.text || "");
      else if (ev === "done") done = obj;
    }
  }
  if (!out && done && typeof done.translation === "string") out = done.translation;
  return { text: out, done: done };
}

// ---------- credentials ----------
function needRefresh() {
  const t = Date.now();
  if (!state.ent) return true;
  if (state.entT && state.entT < t) return true;
  if (state.entX && state.entX < t + 2 * 3600 * 1000) return true;
  return false;
}
function helloOnce() {
  if (!state.iid) state.iid = uuid();
  const raw = syncPost("/account/hello", { installId: state.iid, platform: "ios" }, {}, 20);
  const j = parseJson(raw);
  if (!j || typeof j.entitlement !== "string" || j.entitlement.length < 16) return null;
  return j;
}
function refreshCredentials(newAccount) {
  if (newAccount || !state.iid) state.iid = uuid();
  let j = helloOnce();
  if (!j) return !!fail("凭据获取失败：服务器没返回 entitle");
  const trial = j.account && typeof j.account.trialUntil === "number" ? j.account.trialUntil : 0;
  if (trial && trial < Date.now() + 3600 * 1000) {
    state.iid = uuid();
    saveState();
    j = helloOnce();
    if (!j) return !!fail("凭据获取失败：换号后仍无 entitle");
  }
  state.ent = j.entitlement;
  state.entT = claim(state.ent, "t");
  state.entX = claim(state.ent, "x");
  saveState();
  return ensureTokenSync();
}
function ensureTokenSync() {
  if (state.token) return true;
  const raw = syncPost("/device", {}, {}, 20);
  const j = parseJson(raw);
  const tok = j && typeof j.token === "string" ? j.token : "";
  state.token = tok;
  if (tok) state.tokenLeft = -1;
  saveState();
  return !!tok;
}
function ensureCredentialsSync() {
  if (!needRefresh()) return ensureTokenSync();
  return refreshCredentials(false);
}

// ---------- translate ----------
function translateSync(text) {
  const c = cfg();
  const direction = directionFor(text);
  if (!ensureCredentialsSync()) return fail("凭据失败：拿不到 token");
  const headers = { Authorization: "Bearer " + state.token };
  if (state.ent) headers["x-yueliao-entitlement"] = state.ent;
  const raw = syncPost("/translate", { text: text, direction: direction, tone: c.tone, region: c.region, pronoun: c.other, self_pronoun: c.self }, headers, 45);
  const r = parseSse(raw);
  if (!r.text) return fail("翻译失败：返回没有内容");
  if (r.done && typeof r.done.ai_free_left === "number") {
    state.tokenLeft = r.done.ai_free_left;
    if (r.done.ai_free_left === 0) state.token = "";
    saveState();
  }
  state.lastErr = "";
  setStatus();
  return r.text;
}

// ---------- find the input and write back ----------
function visible(v) {
  try { return v != null && N(v.alpha()) > 0.01 && v.window() != null && !v.isHidden(); } catch (e) { return false; }
}
function className(v) {
  try { const c = v.class(); return c ? str(c.description()) : ""; } catch (e) { return ""; }
}
function responds(v, sel) {
  try { return N(v.respondsToSelector_(sel)) === 1; } catch (e) { return false; }
}
function writable(v) {
  if (!v) return false;
  const cn = className(v);
  if (cn === "HPTextViewInternal") return true;
  if (cn === "UITextView" || cn === "UITextField") return true;
  if (/Text|Input|Composer/.test(cn) && responds(v, "replaceRange:withText:")) return true;
  return false;
}
function findInputs() {
  const out = [];
  try {
    const hp = views("HPTextViewInternal");
    for (let i = 0; i < hp.length; i++) if (visible(hp[i])) out.push(hp[i]);
    const tv = views("UITextView");
    for (let i = 0; i < tv.length; i++) if (visible(tv[i]) && writable(tv[i])) out.push(tv[i]);
    const tf = views("UITextField");
    for (let i = 0; i < tf.length; i++) if (visible(tf[i]) && writable(tf[i])) out.push(tf[i]);
  } catch (e) {}
  return out;
}
function hpResponder() {
  try {
    const hp = cls("HPTextViewInternal");
    if (hp == null) return null;
    try { const t = hp.firstResponder(); if (t != null && visible(t)) return t; } catch (e) {}
    try { const t = hp._globalFirstResponder(); if (t != null && visible(t)) return t; } catch (e) {}
  } catch (e) {}
  return null;
}
function chooseInput() {
  const hp = hpResponder();
  if (hp) return hp;
  const list = findInputs();
  for (let i = 0; i < list.length; i++) { try { if (list[i].isFirstResponder()) return list[i]; } catch (e) {} }
  return list.length ? list[list.length - 1] : null;
}
function inputText(v) { try { return trimLine(str(v.text())); } catch (e) { return ""; } }
function writeText(v, text) {
  if (!v) return false;
  try { v.becomeFirstResponder(); } catch (e) {}
  let ok = false;
  try {
    const b = v.beginningOfDocument(), e = v.endOfDocument();
    v.replaceRange_withText_(v.textRangeFromPosition_toPosition_(b, e), text);
    ok = true;
  } catch (e) {}
  if (!ok) { try { v.setText_(text); ok = true; } catch (e) {} }
  if (ok) {
    try { const e2 = v.endOfDocument(); v.setSelectedTextRange_(v.textRangeFromPosition_toPosition_(e2, e2)); } catch (e) {}
    try { cls("NSNotificationCenter").defaultCenter().postNotificationName_object_("UITextViewTextDidChangeNotification", v); } catch (e) {}
    try { const d = v.delegate(); if (d != null && responds(d, "textViewDidChange:")) d.textViewDidChange_(v); } catch (e) {}
    try { v.setNeedsLayout(); v.layoutIfNeeded(); } catch (e) {}
  }
  state.guardUntil = Date.now() + 800;
  return ok;
}
function doTranslate() {
  const t = Date.now();
  if (t - lastTapAt < TAP_GAP_MS) return;      // one tap per request: the call blocks 1.2-1.4 s
  const v = chooseInput();
  const src = inputText(v);
  if (!v) { hintBar("?", 1200, cls("UIColor").systemRedColor()); return; }
  if (!src) { hintBar("?", 1200, cls("UIColor").systemRedColor()); return; }
  if (src.length > 1000) { fail("原文太长（上限 1000 字）"); return; }
  lastTapAt = t;
  setBusyUi(true);
  let out = null, err = null;
  try { out = translateSync(src); } catch (e) { err = e; log("tr", e); }
  setBusyUi(false);
  if (err) { fail("翻译异常：" + str(err && err.message ? err.message : err)); return; }
  if (!out) { flashBar(); return; }
  const cur = inputText(v);
  if (cur !== src || !visible(v)) { hintBar("!", 1200, cls("UIColor").systemRedColor()); return; }
  const ok = writeText(v, out);
  hintBar(ok ? "✓" : "!", ok ? 900 : 1200, ok ? null : cls("UIColor").systemRedColor());
}
function doClear() {
  const v = chooseInput();
  if (!v || !inputText(v)) { flashBar(); return; }
  writeText(v, "");
}
function autoClipboard() {
  if (busy) return;
  if (!cfg().auto) return;
  try {
    const app = cls("UIApplication").sharedApplication();
    if (app != null && N(app.applicationState()) !== 0) return;
    const pb = cls("UIPasteboard").generalPasteboard();
    const cc = N(pb.changeCount());
    const t = Date.now();
    if (!pbInit) { pbInit = true; state.lastPb = cc; return; }
    if (t < state.guardUntil) { state.lastPb = cc; return; }
    if (cc === state.lastPb) return;
    state.lastPb = cc;
    const s = trimLine(str(pb.string()));
    if (!shouldAuto(s)) return;
    if (directionFor(s) !== "zh-vi") return;
    if (s === state.lastText && t - state.lastAt < 700) return;
    state.lastText = s; state.lastAt = t;
    const v = chooseInput();
    if (!v) return;
    runTask(function () {
      const out = translateSync(s);
      if (!out) return;
      const cur = inputText(v);
      if (cur !== s && cur !== "") return;
      if (!visible(v)) return;
      writeText(v, out);
    });
  } catch (e) { log("clip", e); }
}
function runTask(fn) {
  if (busy) return;
  busy = true;
  try { fn(); } catch (e) { log("task", e); }
  busy = false;
}

// ---------- floating bar + sheet views ----------
function chip(l, bg, radius) {
  l.setBackgroundColor_(bg);
  const L = l.layer();
  if (L != null) L.setCornerRadius_(radius);
  return l;
}
// A pill button: rounded to half its height, with a thin hairline border so it reads as an action
// rather than a block of colour.
function pill(l, bg, radius, borderA) {
  chip(l, bg, radius);
  try {
    const L = l.layer();
    if (L != null && borderA != null) {
      L.setBorderWidth_(1);
      L.setBorderColor_(whiteColor(borderA).CGColor());
    }
  } catch (e) {}
  return l;
}
function accentColor(a) { return cls("UIColor").colorWithRed_green_blue_alpha_(ACCENT[0], ACCENT[1], ACCENT[2], a); }
function whiteColor(a) { return cls("UIColor").colorWithWhite_alpha_(1, a); }
function uiColor(r, g, b, a) { return cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a); }
function mkLabel(text, frame, size, weight, align) {
  const l = cls("UILabel").alloc().initWithFrame_(frame);
  l.setText_(text);
  l.setTextColor_(cls("UIColor").whiteColor());
  l.setFont_(cls("UIFont").systemFontOfSize_weight_(size, weight == null ? 0.23 : weight));
  l.setTextAlignment_(align == null ? 1 : align);
  l.setUserInteractionEnabled_(false);
  l.setBackgroundColor_(cls("UIColor").clearColor());
  return l;
}
// A thin 1pt separator drawn as a plain view (no gradients, no layer tricks).
function mkHairline(frame, alpha) {
  const v = cls("UIImageView").alloc().initWithFrame_(frame);
  v.setBackgroundColor_(whiteColor(alpha == null ? 0.1 : alpha));
  v.setUserInteractionEnabled_(false);
  return v;
}
function buildBar() {
  if (panel) return;
  panel = cls("UIImageView").alloc().initWithFrame_([0, 0, BAR_W, BAR_H]);
  panel.setBackgroundColor_(uiColor(PANEL_BG[0], PANEL_BG[1], PANEL_BG[2], PANEL_BG[3]));
  panel.setUserInteractionEnabled_(true);
  panel.setTag_(TAG_PANEL);
  const L = panel.layer();
  if (L != null) {
    L.setCornerRadius_(BAR_R);
    L.setBorderWidth_(1);
    L.setBorderColor_(whiteColor(0.18).CGColor());
    L.setShadowOpacity_(0.25);
    L.setShadowRadius_(10);
  }
  // Round buttons (radius = half the side) instead of square chips: they match the pill shape of the bar.
  lblT = chip(mkLabel("译", [CHIP_X, CHIP_Y[0], CHIP_S, CHIP_S], 18, 0.4), accentColor(0.95), CHIP_S / 2);
  lblC = chip(mkLabel("清", [CHIP_X, CHIP_Y[1], CHIP_S, CHIP_S], 15, 0.3), whiteColor(0.12), CHIP_S / 2);
  lblS = chip(mkLabel("设", [CHIP_X, CHIP_Y[2], CHIP_S, CHIP_S], 15, 0.3), whiteColor(0.12), CHIP_S / 2);
  panel.addSubview_(lblT);
  panel.addSubview_(lblC);
  panel.addSubview_(lblS);
}
function safeArea(w) {
  try { const s = w.safeAreaInsets(); return [N(s[0]) || 0, N(s[2]) || 0]; } catch (e) { return [0, 0]; }
}
function mainWindow() {
  let best = null;
  try {
    const wins = views("UIWindow");
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i];
      try {
        if (w.isHidden()) continue;
        if (N(w.alpha()) <= 0.01) continue;
        if (N(w.windowLevel()) !== 0) continue;
        if (w.rootViewController() == null) continue;
        if (w.isKeyWindow()) return w;
        if (!best) best = w;
      } catch (e) {}
    }
  } catch (e) {}
  return best;
}
function clampCenter(c, w) {
  try {
    const b = w.bounds(), ww = N(b[2]), wh = N(b[3]);
    const safe = safeArea(w);
    const minX = 32, maxX = Math.max(minX, ww - 32);
    const minY = safe[0] + 80, maxY = Math.max(minY, wh - safe[1] - 80);
    return [clampV(N(c[0]), minX, maxX), clampV(N(c[1]), minY, maxY)];
  } catch (e) { return c; }
}
function isSame(a, b) {
  try { return a != null && b != null && N(a.isEqual_(b)) === 1; } catch (e) { return false; }
}
function ensureBar() {
  const w = mainWindow();
  if (!w) return;
  if (!panel) {
    try { buildBar(); } catch (e) { log("buildBar", e); panel = null; }
  }
  if (!panel) return;
  try {
    const sv = panel.superview();
    if (sv == null || !isSame(sv, w)) w.addSubview_(panel);
    const b = w.bounds();
    const c = clampCenter(state.fab && state.fab.length === 2 ? state.fab : [N(b[2]) - 44, N(b[3]) * 0.5], w);
    panel.setCenter_(c);
    // The sheet is modal: while it is open the bar stays below it and is not raised again,
    // or the 2 s ensureBar tick would keep covering the sheet with the bar.
    if (sheet) {
      const scv = scrim ? scrim.superview() : null;
      if (scrim && (scv == null || !isSame(scv, w))) { w.addSubview_(scrim); }
      const ssv = sheet.superview();
      if (ssv == null || !isSame(ssv, w)) w.addSubview_(sheet);
      w.bringSubviewToFront_(sheet);
    } else {
      w.bringSubviewToFront_(panel);
    }
    syncBarVisible();
  } catch (e) { log("bar", e); }
}
function statusText() {
  const t = Date.now();
  if (!state.ent) return "无凭据";
  const days = state.entT ? Math.max(0, (state.entT - t) / 86400000).toFixed(1) : "?";
  const hrs = state.entX ? Math.max(0, (state.entX - t) / 3600000).toFixed(1) : "?";
  // Short forms: the full wording needed ~214 pt, the line only has ~236 pt at 11 pt on a 272 pt sheet.
  return "试用 " + days + "天 · 凭据 " + hrs + "h" + (state.tokenLeft >= 0 ? " · 余 " + state.tokenLeft : "");
}
// The header keeps a fixed two-line block whether or not a second line is needed, so the list below
// never shifts; the status line is one centred line of small text under the title.
function headerHeight() { return 24 + 16; }
function setStatus(msg) {
  if (statusLabel) { try { statusLabel.setText_(msg || statusText()); } catch (e) {} }
}
// One place for every failure: keep it in state (so the sheet can show it later) and surface it on the bar.
function fail(reason, glyph) {
  state.lastErr = reason || "未知错误";
  state.lastErrAt = Date.now();
  try { saveState(); } catch (e) {}
  try { log("fail:", state.lastErr); } catch (e) {}
  setStatus(state.lastErr);
  hintBar(glyph || "!", 1400, cls("UIColor").systemRedColor());
  return null;
}
function setBusyUi(b) {
  try {
    if (lblT) { lblT.setAlpha_(b ? 0.55 : 1); lblT.setText_(b ? "…" : barBaseText); }
    if (lblC) lblC.setAlpha_(b ? 0.35 : 1);
    if (lblS) lblS.setAlpha_(b ? 0.35 : 1);
  } catch (e) {}
}
function flashBar() {
  try {
    if (!lblT) return;
    lblT.setText_(barBaseText);
    lblT.setTextColor_(cls("UIColor").systemRedColor());
    after(0.8, function () { try { if (lblT) lblT.setTextColor_(cls("UIColor").whiteColor()); } catch (e) {} });
  } catch (e) {}
}
// A short result hint on the bar (✓ / !) that always restores the button label.
function hintBar(glyph, ms, color) {
  try {
    if (!lblT) return;
    barHintTimer++;
    const my = barHintTimer;
    lblT.setText_(glyph);
    if (color) lblT.setTextColor_(color);
    after(ms / 1000, function () {
      if (my !== barHintTimer) return;
      try {
        if (!lblT) return;
        lblT.setText_(barBaseText);
        lblT.setTextColor_(cls("UIColor").whiteColor());
      } catch (e) {}
    });
  } catch (e) {}
}
function syncBarVisible() {
  try { if (panel) panel.setHidden_(!!sheet || !switchOn); } catch (e) {}
}
function closeSheet() {
  if (sheet) { try { sheet.removeFromSuperview(); } catch (e) {} }
  if (scrim) { try { scrim.removeFromSuperview(); } catch (e) {} }
  sheet = null; sheetLayout = null; statusLabel = null; scrim = null;
  syncBarVisible();
}
function openSheet() {
  const w = mainWindow();
  if (!w) return;
  try {
    const wb = w.bounds(), ww = N(wb[2]), wh = N(wb[3]);
    const sw = Math.min(300, ww - 40);
    const sx = (ww - sw) / 2;
    const pad = 18;
    let y = 16;
    // A transparent full-screen catcher: a tap outside closes the sheet and stops it reaching the chat.
    const sc = cls("UIImageView").alloc().initWithFrame_([0, 0, ww, wh]);
    sc.setBackgroundColor_(cls("UIColor").clearColor());
    sc.setUserInteractionEnabled_(true);
    sc.setTag_(TAG_SCRIM);
    scrim = sc;
    const box = cls("UIImageView").alloc().initWithFrame_([0, 0, sw, 10]);
    box.setBackgroundColor_(uiColor(PANEL_BG[0], PANEL_BG[1], PANEL_BG[2], 0.96));
    box.setUserInteractionEnabled_(true);
    box.setTag_(TAG_SHEET);
    const BL = box.layer();
    if (BL != null) {
      BL.setCornerRadius_(22);
      BL.setBorderWidth_(1);
      BL.setBorderColor_(whiteColor(0.18).CGColor());
      BL.setShadowOpacity_(0.3);
      BL.setShadowRadius_(14);
    }
    // Header: title left, short status right — one compact row, no full-width strip.
    box.addSubview_(mkLabel("越聊翻译", [pad, y, 76, 22], 16, 0.4, 0));
    statusLabel = mkLabel(statusText(), [pad + 76, y, sw - pad * 2 - 76, 22], 11, 0.0, 2);
    statusLabel.setTextColor_(whiteColor(0.55));
    box.addSubview_(statusLabel);
    y += 22 + 14;
    box.addSubview_(mkHairline([pad, y, sw - pad * 2, 1], 0.1));
    y += 12;
    // Last failure, if any: the reason a tap did nothing, kept until it is fixed or cleared.
    if (state.lastErr) {
      const errLine = mkLabel("上次：" + state.lastErr, [pad, y, sw - pad * 2, 18], 11, 0.0, 0);
      errLine.setTextColor_(cls("UIColor").systemRedColor());
      box.addSubview_(errLine);
      y += 20;
      box.addSubview_(mkHairline([pad, y, sw - pad * 2, 1], 0.1));
      y += 12;
    }
    // Rows are plain list items; only the active one gets a pill behind it.
    sheetLayout = { rows: [], refresh: null, newacc: null, pad: pad, sw: sw };
    const cur = presetKey();
    const rowH = 40, rowGap = 4;
    for (let i = 0; i < MENU_KEYS.length; i++) {
      const key = MENU_KEYS[i];
      const isCur = key === cur;
      const r = mkLabel(isCur ? "✓  " + key : key, [pad, y, sw - pad * 2, rowH], ROW_FONT, isCur ? 0.4 : 0.23, 0);
      if (isCur) chip(r, accentColor(0.9), rowH / 2);
      if (!isCur) r.setTextColor_(whiteColor(0.9));
      box.addSubview_(r);
      sheetLayout.rows.push({ y0: y, y1: y + rowH, key: key, label: r });
      y += rowH + rowGap;
    }
    y += 6;
    box.addSubview_(mkHairline([pad, y, sw - pad * 2, 1], 0.1));
    y += 14;
    // Footer actions: pills with a hairline border — buttons, not blocks.
    const BH = 36, BW = (sw - pad * 2 - 10) / 2;
    const b1 = pill(mkLabel("续期", [pad, y, BW, BH], 13.5, 0.3), whiteColor(0.10), BH / 2, 0.22);
    box.addSubview_(b1);
    sheetLayout.refresh = { x0: pad, y0: y, x1: pad + BW, y1: y + BH };
    const x2 = pad + BW + 10;
    const b2 = pill(mkLabel("换新号", [x2, y, BW, BH], 13.5, 0.3), whiteColor(0.10), BH / 2, 0.22);
    box.addSubview_(b2);
    sheetLayout.newacc = { x0: x2, y0: y, x1: x2 + BW, y1: y + BH };
    y += BH + pad;
    const top = Math.max(70, (wh - y) / 2);
    box.setFrame_([sx, top, sw, y]);
    sheet = box;
    w.addSubview_(sc);
    w.addSubview_(box);
    w.bringSubviewToFront_(box);
    // The bar steps aside while the sheet is open — otherwise it peeks out from behind the card.
    syncBarVisible();
  } catch (e) { log("sheet", e); }
}
function pickPreset(key) {
  setPref("preset", key);
  if (sheet) { closeSheet(); openSheet(); }
}
function toggleSheet() {
  if (sheet) { closeSheet(); return; }
  openSheet();
}
function sheetTap(x, y) {
  if (!sheetLayout) return;
  const pad = sheetLayout.pad, sw = sheetLayout.sw;
  if (x >= pad && x <= sw - pad) {
    for (let i = 0; i < sheetLayout.rows.length; i++) {
      const r = sheetLayout.rows[i];
      if (y >= r.y0 && y <= r.y1) { pickPreset(r.key); return; }
    }
  }
  const rf = sheetLayout.refresh, na = sheetLayout.newacc;
  if (rf && x >= rf.x0 && x <= rf.x1 && y >= rf.y0 && y <= rf.y1) {
    setStatus("续期中…");
    after(0.05, function () { runTask(function () { refreshCredentials(false); setStatus(); }); });
    return;
  }
  if (na && x >= na.x0 && x <= na.x1 && y >= na.y0 && y <= na.y1) {
    setStatus("换号中…");
    after(0.05, function () { runTask(function () { state.iid = ""; refreshCredentials(true); setStatus(); }); });
  }
}

// ---------- touch handling: hook UIImageView (our bar/sheet are interaction-enabled UIImageViews) ----------
function frameOf(v) {
  const f = v.frame();
  return [N(f[0]), N(f[1]), N(f[2]), N(f[3])];
}
function locInWindow(t) {
  const p = t.locationInView_(null);
  return [N(p[0]), N(p[1])];
}
function onTouch(phase, self, touches) {
  let tag = 0;
  try { tag = N(self.tag()); } catch (e) { return; }
  if (tag === TAG_SCRIM) {
    if (phase === "ended") { try { closeSheet(); } catch (e) {} }
    return;
  }
  if (tag !== TAG_PANEL && tag !== TAG_SHEET) return;
  if (tag === TAG_PANEL) {
    if (phase === "began") {
      try {
        const t = touches.anyObject(); if (t == null || !panel) return;
        const p = locInWindow(t), f = frameOf(panel);
        barDrag = { sx: p[0], sy: p[1], cx: f[0] + f[2] / 2, cy: f[1] + f[3] / 2, moved: false };
      } catch (e) {}
    } else if (phase === "moved") {
      if (!barDrag || !panel) return;
      try {
        const t = touches.anyObject(); const sv = panel.superview(); if (t == null || sv == null) return;
        const p = locInWindow(t);
        const dx = p[0] - barDrag.sx, dy = p[1] - barDrag.sy;
        if (!barDrag.moved && dx * dx + dy * dy < 64) return;
        barDrag.moved = true;
        const c = clampCenter([barDrag.cx + dx, barDrag.cy + dy], sv);
        panel.setCenter_(c);
        state.fab = c;
      } catch (e) {}
    } else if (phase === "ended") {
      const d = barDrag; barDrag = null;
      if (!d || !panel) return;
      if (d.moved) { saveState(); return; }
      try {
        const t = touches.anyObject(); const p = locInWindow(t); const f = frameOf(panel);
        const lx = p[0] - f[0], ly = p[1] - f[1];
        if (lx < 0 || lx > f[2] || ly < 0 || ly > f[3]) return;
        if (ly < BAND_TR) after(0.02, function () { runTask(doTranslate); });
        else if (ly < BAND_CL) after(0.02, function () { runTask(doClear); });
        else toggleSheet();
      } catch (e) {}
    } else if (phase === "cancelled") {
      barDrag = null;
    }
  } else if (tag === TAG_SHEET) {
    if (phase === "ended") {
      try {
        const t = touches.anyObject(); if (t == null || !sheet) return;
        const p = locInWindow(t), f = frameOf(sheet);
        sheetTap(p[0] - f[0], p[1] - f[1]);
      } catch (e) {}
    }
  }
}
hook("UIImageView", "touchesBegan:withEvent:", function (self, orig, touches) {
  try { onTouch("began", self, touches); } catch (e) {}
  return orig();
});
hook("UIImageView", "touchesMoved:withEvent:", function (self, orig, touches) {
  try { onTouch("moved", self, touches); } catch (e) {}
  return orig();
});
hook("UIImageView", "touchesEnded:withEvent:", function (self, orig, touches) {
  try { onTouch("ended", self, touches); } catch (e) {}
  return orig();
});
hook("UIImageView", "touchesCancelled:withEvent:", function (self, orig, touches) {
  try { onTouch("cancelled", self, touches); } catch (e) {}
  return orig();
});

onPrefs(function () { setStatus(); });
onSwitch(function (on) {
  try {
    switchOn = !!on;
    if (!on) closeSheet();
    syncBarVisible();
  } catch (e) {}
});

// ---------- start ----------
// Each step is isolated: a throw in one must not stop the timers from being registered,
// or the bar would never be retried after a failure.
function boot() {
  try { loadState(); } catch (e) { log("boot.load", e); }
  try { ensureBar(); } catch (e) { log("boot.bar", e); }
  try { after(0.5, ensureBar); } catch (e) { log("boot.t1", e); }
  try { after(1.2, ensureBar); } catch (e) { log("boot.t2", e); }
  try { every(2, ensureBar); } catch (e) { log("boot.t3", e); }
  try { every(2, autoClipboard); } catch (e) { log("boot.t4", e); }
  try {
    after(0.8, function () {
      runTask(function () {
        if (needRefresh()) refreshCredentials(false);
        else ensureTokenSync();
        setStatus();
      });
    });
  } catch (e) { log("boot.cred", e); }
  try { log("YLPro started", state.ent ? "ent ok" : "no ent"); } catch (e) {}
}
try { boot(); } catch (e) { log("boot", e); }
