// Cat doodles: a new doodle every day, in order, never repeating.
// The widget shows today's doodle in a retro browser window.
// Tapping it opens a calendar of every doodle shown so far.
//
// File names in the doodles folder:
//   014 Butter thief.jpg        doodle for day 14, called "Butter thief"
//   014-1800 Evening loaf.jpg   a second doodle for day 14, shown from 18:00
//   014.jpg                     no name: it is called "Doodle #14"
//   sleeping.png                shown when the next day's doodle isn't drawn yet
// The number sets the order. The name is what the title bar shows.
const REPO = "blackivony/cat-doodles";
const FOLDER = "doodles";
// Hour (0-23) of the notification for a day's first doodle.
const NOTIFY_HOUR = 9;
// Words on the browser window. {name} is the doodle's name, {date} is today's
// date and {n} is the doodle number.
const TITLE = "{name} - {date}";
const ADDRESS = "http://www.tittens.com/doodle/{n}";
const GALLERY_TITLE = "Doodle archive";
// How big the window's title bar, buttons and text are. 1 is tiny, 1.5 is chunky.
const CHROME = 1.3;
// Teal showing around the window, in points. If the top and bottom come out
// thinner or thicker than the sides, nudge EXTRA_TOP_BOTTOM up or down.
const MARGIN = 10;
const EXTRA_TOP_BOTTOM = 0;
// The day changes at midnight in this time zone, wherever the phone is.
const TIMEZONE = "America/Los_Angeles";
// For testing only: true makes the script forget everything and start again at
// doodle 1 each time you tap play in Scriptable. The home screen widget ignores
// it. Leave it false on the phone the gift is for.
const RESET = false;
// For testing only: "small", "medium" or "large" makes a tap on play show the
// widget itself inside Scriptable, not today's doodle. "" turns it off.
const PREVIEW = "";

const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), "cat-doodles");
if (!fm.fileExists(dir)) fm.createDirectory(dir);
const statePath = fm.joinPath(dir, "state.json");

// The date and time on a clock in TIMEZONE right now.
const now = new Date();
const W = {};
for (const x of new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now)) W[x.type] = Number(x.value);
W.hour = W.hour % 24;
const two = (n) => String(n).padStart(2, "0");
const today = W.year + "-" + two(W.month) + "-" + two(W.day);
const hhmm = W.hour * 100 + W.minute;
// How far TIMEZONE's clock is from UTC, in milliseconds.
const offset = Date.UTC(W.year, W.month - 1, W.day, W.hour, W.minute) - Math.floor(now.getTime() / 60000) * 60000;

if (RESET && !config.runsInWidget && fm.fileExists(statePath)) fm.remove(statePath);
let state = { n: 0, date: "", files: [], notified: [] };
if (fm.fileExists(statePath)) state = JSON.parse(fm.readString(statePath));
// history: one entry for every day a doodle was shown, oldest first.
if (!state.history) state.history = state.date ? [{ date: state.date, n: state.n, files: state.files }] : [];
const save = () => fm.writeString(statePath, JSON.stringify(state));

// Everything in the folder, or null if GitHub can't be reached.
async function listFolder() {
  try {
    const req = new Request("https://api.github.com/repos/" + REPO + "/contents/" + FOLDER);
    const items = await req.loadJSON();
    return Array.isArray(items) ? items : null;
  } catch (e) {
    return null;
  }
}

// The doodles for day n, earliest first. time is HHMM as a number; 0 for the plain file.
function doodlesFor(items, n) {
  const out = [];
  for (const it of items) {
    const m = /^(\d{3})(?:-([0-2]\d[0-5]\d))?(?:[ _-]+(.+?))?\.(png|jpe?g)$/i.exec(it.name);
    if (!m || Number(m[1]) !== n) continue;
    // "butter-thief" and "butter_thief" read as "butter thief"; a name with spaces is kept as written.
    let title = m[3] || "";
    if (title && !title.includes(" ")) title = title.replace(/[_-]+/g, " ");
    out.push({ name: it.name, time: Number(m[2] || 0), url: it.download_url, title: title });
  }
  return out.sort((a, b) => a.time - b.time);
}

// Download into the local folder unless it's already there. True if it is there afterwards.
async function fetchFile(name, url) {
  const path = fm.joinPath(dir, name);
  if (fm.fileExists(path)) return true;
  try {
    const req = new Request(url);
    const data = await req.load();
    if (req.response.statusCode !== 200 || !Image.fromData(data)) return false;
    fm.write(path, data);
    return true;
  } catch (e) {
    return false;
  }
}

// The moment a TIMEZONE clock shows this HHMM time today (or some days later).
function at(time, daysLater) {
  return new Date(Date.UTC(W.year, W.month - 1, W.day + (daysLater || 0), Math.floor(time / 100), time % 100) - offset);
}

// One notification each time the picture changes: once for the day's doodle,
// and once for a timed extra at the time it appears. Renaming a file doesn't
// count as a change. Doodles whose time has already passed don't notify,
// except the one on screen right now.
async function notifyNew(current) {
  for (const f of state.files) {
    const key = state.n + "@" + f.time;
    if (state.notified.includes(key) || state.notified.includes(f.name)) continue;
    state.notified.push(key);
    const when = at(f.time || NOTIFY_HOUR * 100);
    if (when <= now && f.name !== current.name) continue;
    try {
      const note = new Notification();
      note.identifier = "cat-doodle-" + key;
      note.title = "New cat doodle";
      note.body = "Doodle #" + state.n + " is waiting for you.";
      note.openURL = URLScheme.forRunningScript();
      if (when > now) note.setTriggerDate(when);
      await note.schedule();
    } catch (e) {}
  }
  save();
}

// ---------- The widget: a retro browser window ----------

// Widget size in points for this device. Slightly small is safe; too big gets cut off.
function widgetSize(family) {
  const s = Device.screenSize();
  const sw = Math.min(s.width, s.height);
  let k;
  if (Device.isPad()) {
    // On an iPad the large widget is a square.
    k = sw >= 1000 ? [170, 378, 378] : sw >= 820 ? [155, 342, 342] : [141, 305, 305];
  } else {
    const known = { 430: [170, 364, 382], 428: [170, 364, 382], 414: [169, 360, 379], 393: [158, 338, 354], 390: [158, 338, 354], 375: [155, 329, 345] };
    k = known[sw] || [Math.round(sw * 0.39), Math.round(sw * 0.84), Math.round(sw * 0.88)];
  }
  if (family === "small") return new Size(k[0], k[0]);
  if (family === "medium") return new Size(k[1], k[0]);
  return new Size(k[1], k[2]);
}

// The whole window is painted as one picture, then used as the widget's background.
function buildWidget(img, asleep, family, doodleName) {
  const size = widgetSize(family);
  const small = family === "small";
  const W = size.width;
  const H = size.height;
  // Paint at 2-3 pixels per point, but stay under the pixel limit iOS puts on widgets.
  const k = Math.min(3, Math.sqrt(600000 / (W * H)));
  const dc = new DrawContext();
  dc.size = new Size(Math.round(W * k), Math.round(H * k));
  dc.respectScreenScale = false;
  dc.opaque = true;

  const R = (x, y, w, h) => new Rect(x * k, y * k, w * k, h * k);
  const fill = (c, x, y, w, h) => {
    dc.setFillColor(new Color(c));
    dc.fillRect(R(x, y, w, h));
  };
  // One line of text, vertically centred in a box h tall.
  const text = (str, x, y, w, h, pt, c, bold, align) => {
    dc.setFont(new Font(bold ? "Verdana-Bold" : "Verdana", pt * k));
    dc.setTextColor(new Color(c));
    if (align === "right") dc.setTextAlignedRight();
    else if (align === "center") dc.setTextAlignedCenter();
    else dc.setTextAlignedLeft();
    dc.drawTextInRect(str, R(x, y + (h - pt * 1.25) / 2, w, pt * 1.4));
  };
  // Raised: light on the top and left, dark on the bottom and right.
  const raised = (x, y, w, h) => {
    fill("#000000", x, y, w, h);
    fill("#ffffff", x, y, w - 1, h - 1);
    fill("#808080", x + 1, y + 1, w - 2, h - 2);
    fill("#c0c0c0", x + 1, y + 1, w - 3, h - 3);
  };
  // Sunken: the other way round, with a white inside.
  const sunken = (x, y, w, h, inside) => {
    fill("#808080", x, y, w, h);
    fill("#ffffff", x + 1, y + 1, w - 1, h - 1);
    fill(inside || "#ffffff", x + 1, y + 1, w - 2, h - 2);
  };

  // Desktop, then the window.
  fill("#008080", 0, 0, W, H);
  // Teal desktop showing around the window, in points.
  const PAD = MARGIN;
  const PADY = MARGIN + EXTRA_TOP_BOTTOM;
  raised(PAD, PADY, W - PAD * 2, H - PADY * 2);
  const ix = PAD + 3;
  const iw = W - PAD * 2 - 6;
  let y = PADY + 3;
  const bottom = H - PADY - 3;

  // Sizes of the window's bars and buttons, in points, scaled by CHROME.
  const u = small ? CHROME * 0.85 : CHROME;
  const barH = 18 * u;
  const btnW = 14 * u;
  const btnH = 12 * u;
  const rowH = 16 * u;
  const statusH = 13 * u;

  // Title bar: dark blue fading to light blue, painted as thin strips.
  const STRIPS = 40;
  for (let i = 0; i < STRIPS; i++) {
    const t = i / (STRIPS - 1);
    const mix = (a, b) => Math.round(a + (b - a) * t).toString(16).padStart(2, "0");
    fill("#" + mix(0x00, 0x10) + mix(0x00, 0x84) + mix(0x80, 0xd0), ix + (iw * i) / STRIPS, y, iw / STRIPS + 0.5, barH);
  }
  const buttons = small ? 1 : 3;
  const date = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, day: "numeric", month: "short", year: "numeric" }).format(now);
  const title = TITLE.replace("{name}", doodleName || "Doodle #" + state.n).replace("{date}", date).replace("{n}", state.n);
  // The small widget only has room for the first part of the title.
  const shown = asleep ? "404 - cats asleep" : small ? title.split(" - ")[0] : title;
  // Shrink the title's letters if it would run into the buttons.
  const room = iw - 8 - buttons * (btnW + 2);
  const titlePt = Math.min(8.5 * u, room / (shown.length * 0.7));
  text(shown, ix + 4, y, room, barH, titlePt, "#ffffff", true);
  for (let i = 0; i < buttons; i++) {
    const bx = ix + iw - 2 - btnW - i * (btnW + 2);
    const by = y + (barH - btnH) / 2;
    raised(bx, by, btnW, btnH);
    // Close: a cross. Maximise: a box with a thick top. Minimise: a bar at the bottom.
    if (i === 0) text("×", bx, by - 0.5 * u, btnW - 1, btnH, 9 * u, "#000000", true, "center");
    if (i === 1) {
      fill("#000000", bx + 3 * u, by + 2 * u, btnW - 7 * u, btnH - 5 * u);
      fill("#c0c0c0", bx + 4 * u, by + 4 * u, btnW - 9 * u, btnH - 8 * u);
    }
    if (i === 2) fill("#000000", bx + 3 * u, by + btnH - 4 * u, btnW - 8 * u, 2 * u);
  }
  y += barH + 2;

  // Address bar (left out of the small widget, where there's no room).
  if (!small) {
    const lab = 44 * u;
    text("Address", ix + 2, y, lab, rowH, 8 * u, "#000000");
    sunken(ix + lab, y + 1, iw - lab, rowH - 2);
    text(ADDRESS.replace("{n}", String(state.n).padStart(3, "0")), ix + lab + 4, y + 1, iw - lab - 8, rowH - 2, 8 * u, "#000000");
    y += rowH + 2;
  }

  // The page: the doodle on white.
  const ph = bottom - y - (small ? 0 : statusH + 2);
  sunken(ix, y, iw, ph);
  if (img) {
    const side = Math.min(iw, ph) - 6;
    dc.drawImageInRect(img, R(ix + (iw - side) / 2, y + (ph - side) / 2, side, side));
  } else {
    text("The cats are asleep.", ix, y + ph / 2 - 14, iw, 14, 10, "#000000", false, "center");
    text("New doodle soon.", ix, y + ph / 2, iw, 14, 10, "#000000", false, "center");
  }
  y += ph + 2;

  // Status bar.
  if (!small) {
    sunken(ix, y, iw, statusH, "#c0c0c0");
    text(asleep ? "Waiting for cats..." : "Done", ix + 4, y, iw / 2, statusH, 8 * u, "#000000");
    if (!asleep) text("Doodle #" + state.n, ix + iw / 2, y, iw / 2 - 4, statusH, 8 * u, "#000000", false, "right");
  }

  const w = new ListWidget();
  w.setPadding(0, 0, 0, 0);
  w.backgroundColor = new Color("#008080");
  // Clear and tinted icon styles strip this; the widget needs Default or Dark.
  w.backgroundImage = dc.getImage();
  w.url = URLScheme.forRunningScript();
  return w;
}

// ---------- The gallery: a calendar of every doodle shown so far ----------

function galleryHTML(days, todayStr, title) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:#008080;font:12px Verdana,Geneva,sans-serif;color:#000;padding:calc(env(safe-area-inset-top) + 10px) 8px calc(env(safe-area-inset-bottom) + 10px);-webkit-text-size-adjust:100%}
.win{background:#c0c0c0;border:2px solid;border-color:#fff #000 #000 #fff;box-shadow:inset -1px -1px #808080;padding:3px;max-width:520px;margin:0 auto}
.bar{background:linear-gradient(90deg,#000080,#1084d0);color:#fff;font-weight:bold;padding:4px 4px 4px 6px;display:flex;align-items:center;gap:4px}
.bar span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
button{font:bold 12px Verdana,sans-serif;background:#c0c0c0;color:#000;border:2px solid;border-color:#fff #000 #000 #fff;padding:3px 9px;min-width:30px}
button:active{border-color:#000 #fff #fff #000}
button:disabled{color:#808080}
.nav{display:flex;align-items:center;gap:6px;padding:6px 2px}
.nav b{flex:1;text-align:center;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;background:#fff;border:2px solid;border-color:#808080 #fff #fff #808080;padding:2px}
.dow{text-align:center;font-weight:bold;font-size:10px;padding:3px 0;background:#c0c0c0}
.cell{position:relative;aspect-ratio:1;background:#efefef;overflow:hidden}
.cell.out{background:transparent}
.cell i{position:absolute;top:1px;left:3px;font-style:normal;font-size:9px;z-index:1;color:#606060}
.cell.has{background:#fff;cursor:pointer}
.cell.has i{color:#000;background:rgba(255,255,255,.8);padding:0 2px;left:1px}
.cell img{width:100%;height:100%;object-fit:cover;display:block}
.cell em{position:absolute;right:1px;bottom:1px;font-style:normal;font-size:9px;font-weight:bold;background:#000080;color:#fff;padding:0 3px}
.cell.today{outline:3px solid #ff0000;outline-offset:-3px;background:#ffff99}
.cell.today i{color:#ff0000;font-weight:bold}
.status{display:flex;gap:6px;padding:5px 3px 2px;font-size:10px}
.status span{flex:1}
#view{position:fixed;inset:0;z-index:10;background:rgba(0,64,64,.85);display:none;padding:calc(env(safe-area-inset-top) + 10px) 8px 10px;overflow:auto}
#view.on{display:block}
#view img{display:block;width:100%;background:#fff;border:2px solid;border-color:#808080 #fff #fff #808080;margin-top:3px}
</style></head><body>
<div class="win">
  <div class="bar"><span>${title}</span></div>
  <div class="nav"><button id="prev">&#9668;</button><b id="month"></b><button id="next">&#9658;</button></div>
  <div class="grid" id="grid"></div>
  <div class="status"><span id="count"></span><span style="text-align:right;color:#ff0000;font-weight:bold">&#9632; today</span></div>
</div>
<div id="view"><div class="win"><div class="bar"><span id="vtitle"></span><button id="close">Calendar</button></div><div id="vimgs"></div></div></div>
<script>
const DAYS = ${JSON.stringify(days)};
const TODAY = "${todayStr}";
const byDate = {}; DAYS.forEach(d => byDate[d.date] = d);
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const first = DAYS.length ? DAYS[0].date : TODAY;
const minM = +first.slice(0,4) * 12 + (+first.slice(5,7) - 1);
const maxM = +TODAY.slice(0,4) * 12 + (+TODAY.slice(5,7) - 1);
let cur = maxM;
const pad = n => String(n).padStart(2, "0");
const $ = id => document.getElementById(id);
function draw() {
  const y = Math.floor(cur / 12), m = cur % 12;
  $("month").textContent = MONTHS[m] + " " + y;
  $("prev").disabled = cur <= minM; $("next").disabled = cur >= maxM;
  let h = ["S","M","T","W","T","F","S"].map(d => '<div class="dow">' + d + '</div>').join("");
  const lead = new Date(y, m, 1).getDay(), len = new Date(y, m + 1, 0).getDate();
  for (let i = 0; i < lead; i++) h += '<div class="cell out"></div>';
  for (let d = 1; d <= len; d++) {
    const key = y + "-" + pad(m + 1) + "-" + pad(d), e = byDate[key];
    h += '<div class="cell' + (e ? " has" : "") + (key === TODAY ? " today" : "") + '"' + (e ? ' data-d="' + key + '"' : "") + '><i>' + d + '</i>' +
      (e ? '<img loading="lazy" src="' + e.imgs[0] + '">' + (e.imgs.length > 1 ? '<em>' + e.imgs.length + '</em>' : "") : "") + '</div>';
  }
  $("grid").innerHTML = h;
  $("count").textContent = DAYS.length + (DAYS.length === 1 ? " doodle day" : " doodle days") + " so far";
}
function show(key) {
  const e = byDate[key]; if (!e) return;
  const dt = new Date(+key.slice(0,4), +key.slice(5,7) - 1, +key.slice(8,10));
  $("vtitle").textContent = (e.name || "Doodle #" + e.n) + " - " + dt.getDate() + " " + MONTHS[dt.getMonth()] + " " + dt.getFullYear();
  $("vimgs").innerHTML = e.imgs.map(u => '<img src="' + u + '">').join("");
  $("view").classList.add("on");
}
$("grid").addEventListener("click", ev => { const c = ev.target.closest("[data-d]"); if (c) show(c.dataset.d); });
$("close").addEventListener("click", () => $("view").classList.remove("on"));
$("prev").addEventListener("click", () => { if (cur > minM) { cur--; draw(); } });
$("next").addEventListener("click", () => { if (cur < maxM) { cur++; draw(); } });
draw();
show(TODAY);
</script></body></html>`;
}

// ---------- Run ----------

const items = await listFolder();
let asleep = false;

if (state.date !== today) {
  // New day: move to the next number, if it has been drawn yet.
  const next = items ? doodlesFor(items, state.n + 1) : [];
  if (next.length && (await fetchFile(next[0].name, next[0].url))) {
    state = { n: state.n + 1, date: today, files: next, notified: [], history: state.history };
    state.history.push({ date: today, n: state.n, files: next });
    save();
  } else {
    asleep = true;
  }
} else if (items) {
  // Same day: pick up anything added for today since the last look.
  const again = doodlesFor(items, state.n);
  if (again.length) {
    state.files = again;
    const last = state.history[state.history.length - 1];
    if (last && last.date === today) last.files = again;
  }
}

let img = null;
let nextSlot = null;
let doodleName = "";

if (!asleep) {
  // Latest doodle whose time has come; the first one if none has.
  let current = state.files[0];
  for (const f of state.files) {
    if (f.time <= hhmm) current = f;
    else if (!nextSlot) nextSlot = f;
  }
  if (!(await fetchFile(current.name, current.url))) current = state.files[0];
  img = fm.readImage(fm.joinPath(dir, current.name));
  doodleName = current.title || "";
  for (const f of state.files) await fetchFile(f.name, f.url);
  await notifyNew(current);
} else {
  const s = items && items.find((it) => it.name === "sleeping.png");
  if (s) await fetchFile("sleeping.png", s.download_url);
  const path = fm.joinPath(dir, "sleeping.png");
  if (fm.fileExists(path)) img = fm.readImage(path);
}

if (!config.runsInWidget && ["small", "medium", "large"].includes(PREVIEW)) {
  const w = buildWidget(img, asleep, PREVIEW, doodleName);
  if (PREVIEW === "small") await w.presentSmall();
  else if (PREVIEW === "medium") await w.presentMedium();
  else await w.presentLarge();
} else if (config.runsInWidget) {
  const w = buildWidget(img, asleep, config.widgetFamily || "large", doodleName);
  // When iOS should look again: the next doodle of today, else just after
  // midnight, else in an hour if we're waiting for one to be drawn.
  let refresh = new Date();
  if (asleep) {
    refresh.setHours(refresh.getHours() + 1);
  } else if (nextSlot) {
    refresh = at(nextSlot.time);
  } else {
    refresh = at(5, 1);
  }
  w.refreshAfterDate = refresh;
  Script.setWidget(w);
} else {
  // Opened in the app (a tap on the widget or the notification): show today's
  // doodle large, with the calendar of earlier ones behind it.
  // Today's later doodles stay hidden until their time comes.
  const days = state.history.map((d) => {
    const files = d.date === today ? d.files.filter((f, i) => i === 0 || f.time <= hhmm) : d.files;
    const named = files.filter((f) => f.title);
    return { date: d.date, n: d.n, imgs: files.map((f) => f.url), name: named.length ? named[named.length - 1].title : "" };
  });
  const wv = new WebView();
  await wv.loadHTML(galleryHTML(days, today, GALLERY_TITLE));
  await wv.present(true);
}
Script.complete();
