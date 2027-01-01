// YLPro for jinsb - runs inside Zalo (vn.com.vng.zingalo).
// Floating bar: translate / clear / settings. Clipboard auto-translate. State kept in a JSON file.

const BASE = "https://ysh88.cn/ime";
const UA = "YueLiao/202611240045 CFNetwork/1408.0.4 Darwin/22.5.0";
const PRESETS = {
  coupleF: { other: "em", self: "anh", label: "对方女 / 我男" },
  coupleM: { other: "anh", self: "em", label: "对方男 / 我女" },
  father:  { other: "ba",  self: "con", label: "长辈·爸爸" },
  mother:  { other: "ba",  self: "con", label: "长辈·妈妈(同ba)" },
  friend:  { other: "em",  self: "anh", label: "朋友(同em/anh)" },
};
const ALLOWED = ["anh", "em", "ba", "con"];

let state = { iid: "", ent: "", entT: 0, entX: 0, token: "", tokenLeft: -1, fab: null, lastPb: 0, lastText: "", lastAt: 0, guardUntil: 0 };
let busy = false;
let session = null;
let delegate = null;
let panel = null, btnT = null, btnC = null, btnS = null, spinner = null, sheet = null;
let pendingTranslate = null;
let httpWaiters = [];
let refreshTimer = null;
let pbTimer = null;

// ---------- tiny helpers ----------
const nowMs = () => Date.now();
const N = cls("NSString"), D = cls("NSDictionary"), A = cls("NSMutableArray"), M = cls("NSMutableDictionary"), NSData = cls("NSData"), Err = cls("NSError");
function str(o) { return o == null ? "" : String(o); }
function nsJsonParse(text) {
  try { const o = cls("NSJSONSerialization").JSONObjectWithData_options_error_(text.dataUsingEncoding_(4), 0, null);
    if (o == null) return null; return objToJs(o); } catch (e) { return null; }
}
function objToJs(o) {
  if (o == null) return null;
  try { if (o.isKindOfClass_(cls("NSString"))) return str(o); } catch (e) {}
  try { if (o.isKindOfClass_(cls("NSNumber"))) return Number(o.doubleValue()); } catch (e) {}
  try { if (o.isKindOfClass_(cls("NSDictionary"))) { const out = {}; const keys = o.allKeys(); const n = Number(keys.count());
    for (let i = 0; i < n; i++) { const k = keys.objectAtIndex_(i); out[str(k)] = objToJs(o.objectForKey_(k)); } return out; } } catch (e) {}
  try { if (o.isKindOfClass_(cls("NSArray"))) { const out = []; const n = Number(o.count()); for (let i = 0; i < n; i++) out.push(objToJs(o.objectAtIndex_(i))); return out; } } catch (e) {}
  return null;
}
function jsonToNs(v) {
  const s = cls("NSString").stringWithUTF8String_(JSON.stringify(v));
  const d = cls("NSJSONSerialization").dataWithJSONObject_options_error_ ? null : null;
  return s;
}
function b64urlDecode(part) {
  let p = part.replace(/-/g, "+").replace(/_/g, "/");
  while (p.length % 4) p += "=";
  const d = cls("NSData").alloc().initWithBase64EncodedString_options_(p, 0);
  if (d == null || Number(d.length()) === 0) return null;
  const s = cls("NSString").alloc().initWithData_encoding_(d, 4);
  return nsJsonParse(s);
}
function claim(ent, key) {
  if (!ent || ent.length < 16) return 0;
  const parts = ent.split(".");
  if (parts.length < 2) return 0;
  const j = b64urlDecode(parts[0]);
  return j && typeof j[key] === "number" ? j[key] : 0;
}
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.floor(Math.random() * 16), v = c === "x" ? r : (r & 3) | 8; return v.toString(16).toUpperCase(); });
}
function containsCJK(s) { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0x4E00 && c <= 0x9FFF) return true; } return false; }
function hasLatin(s) { return /[A-Za-zÀ-Ỹà-ỹ]/.test(s); }
function shouldAuto(s) {
  if (!s || s.length > 1000) return false;
  if (/(https?:\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(s)) return false;
  if (/^[\d\s+\-()#*.,:;]+$/.test(s)) return false;
  return containsCJK(s) || hasLatin(s);
}
function trimLine(s) { return (s || "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim(); }

// ---------- persistent state ----------
function stateFile() {
  const fm = cls("NSFileManager").defaultManager();
  const urls = fm.URLsForDirectory_inDomains_(14, 1);
  const dir = urls.lastObject().path().stringByAppendingPathComponent_("ylpro");
  fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null);
  return dir.stringByAppendingPathComponent_("state.json");
}
function loadState() {
  try {
    const d = cls("NSData").dataWithContentsOfFile_(stateFile());
    if (d == null || Number(d.length()) === 0) return;
    const s = cls("NSString").alloc().initWithData_encoding_(d, 4);
    const o = nsJsonParse(s);
    if (o && typeof o === "object") for (const k of ["iid", "ent", "entT", "entX", "token", "tokenLeft", "fab"]) if (k in o) state[k] = o[k];
  } catch (e) { log("load", e); }
}
function saveState() {
  try {
    const copy = { iid: state.iid, ent: state.ent, entT: state.entT, entX: state.entX, token: state.token, tokenLeft: state.tokenLeft, fab: state.fab };
    const s = cls("NSString").stringWithUTF8String_(JSON.stringify(copy));
    const d = s.dataUsingEncoding_(4);
    d.writeToFile_atomically_(stateFile(), true);
  } catch (e) { log("save", e); }
}

// ---------- settings from package.json prefs ----------
function cfg() {
  const p = pref("preset") || "coupleF";
  let other, self;
  if (p === "custom") {
    other = String(pref("pronoun") || "em").trim(); self = String(pref("self") || "anh").trim();
    if (!ALLOWED.includes(other)) other = "em";
    if (!ALLOWED.includes(self)) self = "anh";
  } else {
    const pr = PRESETS[p] || PRESETS.coupleF;
    other = ALLOWED.includes(pr.other) ? pr.other : "em";
    self = ALLOWED.includes(pr.self) ? pr.self : "anh";
  }
  let region = pref("region") === "north" ? "north" : "south";
  let tone = ["friendly", "formal", "business"].includes(pref("tone")) ? pref("tone") : "friendly";
  const dir = pref("direction") || "auto";
  return { other, self, region, tone, dir, auto: pref("auto") !== false };
}
function directionFor(text) {
  const d = cfg().dir;
  if (d === "zh-vi" || d === "vi-zh") return d;
  return containsCJK(text) ? "zh-vi" : "vi-zh";
}

// ---------- HTTP without blocks: NSURLSession delegate made with newClass ----------
function ensureSession() {
  if (session) return session;
  const Delegate = newClass("YLProDelegate", "NSObject", {
    "URLSession:dataTask:didReceiveData:": ["v@:@@", (self, orig, s, task, data) => {
      const key = str(task.taskDescription());
      const rec = pendingTranslate && pendingTranslate.key === key ? pendingTranslate : httpWaiters.find(w => w.key === key);
      if (!rec) return;
      rec.chunks.push(str(cls("NSString").alloc().initWithData_encoding_(data, 4)));
    }],
    "URLSession:task:didCompleteWithError:": ["v@:@@", (self, orig, s, task, err) => {
      const key = str(task.taskDescription());
      const rec = pendingTranslate && pendingTranslate.key === key ? pendingTranslate : httpWaiters.find(w => w.key === key);
      if (!rec) return;
      rec.raw = rec.chunks.join("");
      rec.status = err == null ? 200 : (Number(err.code()) === -1011 ? 0 : -Number(err.code()));
      rec.done = true;
      if (rec.onDone) rec.onDone();
    }],
  });
  delegate = cls("YLProDelegate").alloc().init();
  const conf = cls("NSURLSessionConfiguration").ephemeralSessionConfiguration();
  conf.HTTPMaximumConnectionsPerHost = 6;
  session = cls("NSURLSession").sessionWithConfiguration_delegate_delegateQueue_(conf, delegate, cls("NSOperationQueue").mainQueue());
  return session;
}
function httpPost(path, bodyObj, headers, onDone) {
  ensureSession();
  const url = cls("NSURL").URLWithString_(BASE + path);
  const req = cls("NSMutableURLRequest").requestWithURL_cachePolicy_timeoutInterval_(url, 0, 60);
  req.setHTTPMethod_("POST");
  req.setValue_forHTTPHeaderField_("application/json", "Content-Type");
  req.setValue_forHTTPHeaderField_(UA, "User-Agent");
  for (const k in headers) req.setValue_forHTTPHeaderField_(headers[k], k);
  const bodyStr = cls("NSString").stringWithUTF8String_(JSON.stringify(bodyObj));
  req.setHTTPBody_(bodyStr.dataUsingEncoding_(4));
  const key = "k" + nowMs() + Math.floor(Math.random() * 1e6);
  const rec = { key, chunks: [], raw: "", status: 0, done: false, onDone };
  httpWaiters.push(rec);
  const task = session.dataTaskWithRequest_(req);
  task.setTaskDescription_(key);
  task.resume();
  return rec;
}
function parseSse(raw) {
  let ev = "", out = "", done = null;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("event:")) ev = line.slice(6).trim();
    else if (line.startsWith("data:")) {
      const payload = line.slice(5).trim();
      if (!payload) continue;
      const obj = nsJsonParse(cls("NSString").stringWithUTF8String_(payload));
      if (!obj) continue;
      if (ev === "delta") out += obj.text || "";
      else if (ev === "done") done = obj;
    }
  }
  return { text: out, done };
}
function pump(q) { for (let i = 0; i < q.length; i++) { const w = q[i]; if (w.done) { q.splice(i--, 1); try { if (w.onDone) w.onDone(w); } catch (e) { log("cb", e); } } } }
every(0.25, () => pump(httpWaiters));

// ---------- credentials ----------
function needRefresh() {
  const t = nowMs();
  if (!state.ent) return true;
  if (state.entT && state.entT < t) return true;
  if (state.entX && state.entX < t + 2 * 3600 * 1000) return true;
  return false;
}
function refreshCredentials(newAccount, onDone) {
  if (busy) { if (onDone) onDone(false); return; }
  busy = true;
  if (newAccount || !state.iid) state.iid = uuid();
  httpPost("/account/hello", { installId: state.iid, platform: "ios" }, {}, w => {
    const j = nsJsonParse(cls("NSString").stringWithUTF8String_(w.raw));
    const ent = j && j.entitlement;
    const acc = j && j.account;
    const trial = acc ? Number(acc.trialUntil || 0) : 0;
    if (!ent || ent.length < 16) { busy = false; setBusy(false); setStatus("hello 失败 " + w.status); if (onDone) onDone(false); return; }
    if (trial && trial < nowMs() + 3600 * 1000) {
      busy = false;
      state.iid = uuid(); saveState();
      after(0.1, () => refreshCredentials(false, onDone));
      return;
    }
    state.ent = ent; state.entT = claim(ent, "t"); state.entX = claim(ent, "x"); saveState();
    ensureToken(() => { busy = false; setStatus(); if (onDone) onDone(true); });
  });
}
function ensureToken(onDone) {
  if (state.token) { if (onDone) onDone(true); return; }
  httpPost("/device", {}, {}, w => {
    const j = nsJsonParse(cls("NSString").stringWithUTF8String_(w.raw));
    state.token = j && j.token || "";
    if (state.token) state.tokenLeft = -1;
    saveState();
    if (onDone) onDone(!!state.token);
  });
}
function ensureCredentials(onDone) {
  if (!needRefresh()) { ensureToken(onDone); return; }
  refreshCredentials(false, onDone);
}

// ---------- translate ----------
function translate(text, cb) {
  const direction = directionFor(text);
  const c = cfg();
  const body = { text, direction, tone: c.tone, region: c.region, pronoun: c.other, self_pronoun: c.self };
  ensureCredentials(ok => {
    const headers = { Authorization: "Bearer " + state.token };
    if (state.ent) headers["x-yueliao-entitlement"] = state.ent;
    setBusy(true);
    pendingTranslate = { key: "t" + nowMs(), chunks: [], status: 0, done: false, onDone: () => {
      setBusy(false);
      const rec = pendingTranslate; pendingTranslate = null;
      const r = parseSse(rec.raw);
      if (!r.text) { setStatus("翻译失败 " + rec.status); flash(btnT); if (cb) cb(null); return; }
      if (r.done && typeof r.done.ai_free_left === "number") { state.tokenLeft = r.done.ai_free_left; if (r.done.ai_free_left === 0) { state.token = ""; } saveState(); }
      setStatus();
      if (cb) cb(r.text);
    } };
    const rec = pendingTranslate;
    const req = cls("NSMutableURLRequest").requestWithURL_cachePolicy_timeoutInterval_(cls("NSURL").URLWithString_(BASE + "/translate"), 0, 60);
    req.setHTTPMethod_("POST");
    req.setValue_forHTTPHeaderField_("application/json", "Content-Type");
    req.setValue_forHTTPHeaderField_(UA, "User-Agent");
    for (const k in headers) req.setValue_forHTTPHeaderField_(headers[k], k);
    req.setHTTPBody_(cls("NSString").stringWithUTF8String_(JSON.stringify(body)).dataUsingEncoding_(4));
    const task = ensureSession().dataTaskWithRequest_(req);
    task.setTaskDescription_(rec.key);
    task.resume();
  });
}

// ---------- find the input and write back ----------
function visible(v) { try { return v && Number(v.alpha()) > 0.01 && v.window() != null && !v.isHidden(); } catch (e) { return false; } }
function className(v) { try { return str(v.class().description()); } catch (e) { return ""; } }
function writable(v) {
  if (!v) return false;
  const cn = className(v);
  if (cn === "HPTextViewInternal") return true;
  if (cn === "UITextView" || cn === "UITextField") return true;
  if (/Text|Input|Composer/.test(cn) && v.respondsToSelector_("replaceRange:withText:")) return true;
  return false;
}
function findInputs() {
  const out = [];
  for (const v of views("HPTextViewInternal")) if (visible(v)) out.push(v);
  for (const v of views("UITextView")) if (visible(v) && writable(v)) out.push(v);
  for (const v of views("UITextField")) if (visible(v) && writable(v)) out.push(v);
  return out;
}
function chooseInput() {
  const list = findInputs();
  for (const v of list) { try { if (v.isFirstResponder()) return v; } catch (e) {} }
  return list.length ? list[list.length - 1] : null;
}
function inputText(v) { try { return trimLine(str(v.text())); } catch (e) { return ""; } }
function writeText(v, text) {
  if (!v) return false;
  try { v.becomeFirstResponder(); } catch (e) {}
  let ok = false;
  try { const b = v.beginningOfDocument(), e = v.endOfDocument(); v.replaceRange_withText_(v.textRangeFromPosition_toPosition_(b, e), text); ok = true; } catch (e) {}
  if (!ok) { try { v.setText_(text); ok = true; } catch (e) {} }
  if (ok) {
    try { const e2 = v.endOfDocument(); v.setSelectedTextRange_(v.textRangeFromPosition_toPosition_(e2, e2)); } catch (e) {}
    try { cls("NSNotificationCenter").defaultCenter().postNotificationName_object_("UITextViewTextDidChangeNotification", v); } catch (e) {}
    try { v.delegate() && v.delegate().respondsToSelector_("textViewDidChange:") && v.delegate().textViewDidChange_(v); } catch (e) {}
    try { v.setNeedsLayout(); v.layoutIfNeeded(); } catch (e) {}
  }
  state.guardUntil = nowMs() + 800;
  return ok;
}
function doTranslate() {
  if (busy) return;
  const v = chooseInput();
  const src = inputText(v);
  if (!v || !src || src.length > 1000) { flash(btnT); return; }
  translate(src, out => {
    if (!out) return;
    const cur = inputText(v);
    if (cur !== src || !visible(v)) return;
    writeText(v, out);
  });
}
function doClear() {
  const v = chooseInput();
  if (!v || !inputText(v)) { flash(btnC); return; }
  writeText(v, "");
}
function autoFromClipboard() {
  if (!cfg().auto || busy) return;
  const pb = cls("UIPasteboard").generalPasteboard();
  const cc = Number(pb.changeCount());
  const t = nowMs();
  if (t < state.guardUntil) { state.lastPb = cc; return; }
  if (cc === state.lastPb) return;
  state.lastPb = cc;
  const s = trimLine(str(pb.string()));
  if (!shouldAuto(s)) return;
  if (s === state.lastText && t - state.lastAt < 700) return;
  state.lastText = s; state.lastAt = t;
  const v = chooseInput();
  if (!v) return;
  if (directionFor(s) !== "zh-vi") return;
  translate(s, out => {
    if (!out) return;
    if (inputText(v) !== s && inputText(v) !== "") return;
    writeText(v, out);
  });
}
every(2, autoFromClipboard);

// ---------- floating bar ----------
function mainWindow() {
  for (const w of views("UIWindow")) { try { if (Number(w.windowLevel()) === 0 && !w.isHidden() && w.rootViewController() != null) return w; } catch (e) {} }
  return null;
}
function makeButton(sym, y, title) {
  const b = cls("UIButton").buttonWithType_(1);
  b.frame_([0, y, 48, 48]);
  const cfgSym = cls("UIImageSymbolConfiguration").configurationWithPointSize_weight_(20, 6);
  b.setImage_forState_(cls("UIImage").systemImageNamed_withConfiguration_(sym, cfgSym), 0);
  b.tintColor_(cls("UIColor").whiteColor());
  b.setTitleColor_forState_(cls("UIColor").whiteColor(), 0);
  b.accessibilityLabel_(title);
  return b;
}
function symbolName(b, sym) {
  const cfgSym = cls("UIImageSymbolConfiguration").configurationWithPointSize_weight_(20, 6);
  b.setImage_forState_(cls("UIImage").systemImageNamed_withConfiguration_(sym, cfgSym), 0);
}
function ensureBar() {
  const w = mainWindow();
  if (!w) return;
  if (!panel) {
    panel = cls("UIView").alloc().initWithFrame_([0, 0, 48, 144]);
    panel.backgroundColor_(cls("UIColor").colorWithRed_green_blue_alpha_(0.09, 0.17, 0.30, 0.94));
    panel.layer().setCornerRadius_(24);
    panel.layer().setBorderWidth_(1);
    panel.layer().setBorderColor_(cls("UIColor").colorWithWhite_alpha_(1, 0.22).CGColor());
    panel.layer().setShadowOpacity_(0.2);
    panel.layer().setShadowRadius_(9);
    btnT = makeButton("arrow.left.arrow.right", 0, "翻译");
    btnC = makeButton("trash", 48, "清空");
    btnS = makeButton("person.crop.circle", 96, "设置");
    for (const [b, sel] of [[btnT, "translateTapped:"], [btnC, "clearTapped:"], [btnS, "settingsTapped:"]]) {
      const Target = newClass("YLProTarget" + sel.slice(0, 4), "NSObject", { [sel]: ["v@:@@", (self, orig, sender) => {
        if (sel === "translateTapped:") doTranslate();
        else if (sel === "clearTapped:") doClear();
        else toggleSheet();
      }] });
      b.addTarget_action_forControlEvents_(cls(Target).alloc().init(), sel, 1 << 6);
    }
    spinner = cls("UIActivityIndicatorView").alloc().initWithActivityIndicatorStyle_(-2);
    spinner.color_(cls("UIColor").whiteColor());
    spinner.frame_([14, 14, 20, 20]);
    spinner.stopAnimating();
    btnT.addSubview_(spinner);
    w.addSubview_(panel);
  }
  if (panel.superview() !== w) { w.addSubview_(panel); }
  const wb = w.bounds();
  let c = state.fab || [wb[2] - 40, wb[3] * 0.5];
  c = [Math.min(Math.max(c[0], 32), wb[2] - 32), Math.min(Math.max(c[1], 120), wb[3] - 120)];
  panel.center_(c);
  w.bringSubviewToFront_(panel);
}
every(3, ensureBar);

function setBusy(b) {
  if (b) spinner.startAnimating(); else spinner.stopAnimating();
  btnT.enabled_(!b); btnC.enabled_(!b);
  btnT.alpha_(b ? 0.4 : 1);
}
function flash(b) { try { b.tintColor_(cls("UIColor").redColor()); after(1.2, () => b.tintColor_(cls("UIColor").whiteColor())); } catch (e) {} }
function statusText() {
  const t = nowMs();
  if (!state.ent) return "无凭据";
  const days = state.entT ? Math.max(0, (state.entT - t) / 86400000).toFixed(1) : "?";
  const hrs = state.entX ? Math.max(0, (state.entX - t) / 3600000).toFixed(1) : "?";
  return "试用 " + days + " 天 · 凭据 " + hrs + " 小时" + (state.tokenLeft >= 0 ? " · 免费 " + state.tokenLeft : "");
}
let statusLabel = null, presetLabels = [];
function toggleSheet() {
  if (sheet) { closeSheet(); return; }
  const w = mainWindow();
  if (!w) return;
  sheet = cls("UIView").alloc().initWithFrame_([16, 120, Number(w.bounds()[2]) - 32, 300]);
  sheet.backgroundColor_(cls("UIColor").colorWithWhite_alpha_(0.12, 0.97));
  sheet.layer().setCornerRadius_(18);
  statusLabel = cls("UILabel").alloc().initWithFrame_([16, 14, Number(sheet.frame()[2]) - 32, 22]);
  statusLabel.textColor_(cls("UIColor").whiteColor());
  statusLabel.font_(cls("UIFont").systemFontOfSize_weight_(14, 0));
  statusLabel.text_(statusText());
  sheet.addSubview_(statusLabel);
  const keys = Object.keys(PRESETS);
  presetLabels = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i], p = PRESETS[k];
    const b = cls("UIButton").buttonWithType_(0);
    b.frame_([16, 44 + i * 36, Number(sheet.frame()[2]) - 32, 32]);
    b.setTitle_forState_(p.label + "  (" + p.other + " / " + p.self + ")", 0);
    b.setTitleColor_forState_(cls("UIColor").whiteColor(), 0);
    b.titleLabel().setTextAlignment_(0);
    b.contentHorizontalAlignment_(0);
    b.backgroundColor_(pref("preset") === k ? cls("UIColor").colorWithWhite_alpha_(0.25, 1) : cls("UIColor").clearColor());
    const Key = "YLProPreset" + i;
    const PresetTarget = newClass(Key, "NSObject", { "picked:": ["v@:@@", (self, orig, sender) => { setPref("preset", k); closeSheet(); after(0.3, toggleSheet); }] });
    b.addTarget_action_forControlEvents_(cls(PresetTarget).alloc().init(), "picked:", 1 << 6);
    sheet.addSubview_(b);
    presetLabels.push(b);
  }
  const y = 44 + keys.length * 36 + 6;
  const r1 = makeButton("arrow.clockwise", y, "续期");
  const R1 = newClass("YLProRefresh", "NSObject", { "go:": ["v@:@@", (self, orig, sender) => { setStatus("续期中…"); refreshCredentials(false, ok => { setStatus(); }); }] });
  r1.addTarget_action_forControlEvents_(cls(R1).alloc().init(), "go:", 1 << 6);
  r1.setTitle_forState_("续期", 0);
  sheet.addSubview_(r1);
  const r2 = makeButton("person.badge.plus", y + 44, "换新号");
  const R2 = newClass("YLProNewAccount", "NSObject", { "go:": ["v@:@@", (self, orig, sender) => { state.iid = ""; setStatus("换号中…"); refreshCredentials(true, ok => setStatus()); }] });
  r2.addTarget_action_forControlEvents_(cls(R2).alloc().init(), "go:", 1 << 6);
  r2.setTitle_forState_("换新号", 0);
  sheet.addSubview_(r2);
  sheet.frame_([16, 120, Number(w.bounds()[2]) - 32, y + 100]);
  w.addSubview_(sheet);
}
function closeSheet() { if (sheet) { try { sheet.removeFromSuperview(); } catch (e) {} sheet = null; } }
function setStatus(msg) { if (statusLabel) { try { statusLabel.text_(msg || statusText()); } catch (e) {} } }
onPrefs(() => { setStatus(); });
onSwitch(on => { if (!on) { closeSheet(); if (panel) panel.hidden_(true); } else if (panel) panel.hidden_(false); });

// ---------- drag (pan target made with newClass) ----------
function clampCenter(p, wb) {
  return [Math.min(Math.max(Number(p[0]), 32), wb[2] - 32), Math.min(Math.max(Number(p[1]), 120), wb[3] - 120)];
}
const DragTarget = newClass("YLProDrag", "NSObject", { "pan:": ["v@:@@", (self, orig, gr) => {
  if (!panel) return;
  const sv = panel.superview(); if (!sv) return;
  const p = gr.locationInView_(sv);
  const c = clampCenter(p, sv.bounds());
  panel.center_(c); state.fab = c; saveState();
}] });
function attachPan() {
  if (panel && !panAttached) {
    const gr = cls("UIPanGestureRecognizer").alloc().initWithTarget_action_(cls(DragTarget).alloc().init(), "pan:");
    panel.addGestureRecognizer_(gr);
    panAttached = true;
  }
}
let panAttached = false;

// ---------- start ----------
loadState();
ensureBar();
after(0.5, attachPan);
after(1, () => ensureBar());
if (needRefresh()) refreshCredentials(false, () => {});
else ensureToken(() => {});
log("YLPro started", state.ent ? "ent ok" : "no ent");
