// Cat doodles: a new doodle every day, in order, never repeating.
//
// File names in the doodles folder:
//   014.png        doodle for day 14
//   014-1800.png   a second doodle for day 14, shown from 18:00
//   sleeping.png   shown when the next day's doodle isn't drawn yet
const REPO = "blackivony/cat-doodles";
const FOLDER = "doodles";
// Hour (0-23) of the notification for a day's first doodle.
const NOTIFY_HOUR = 9;

const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), "cat-doodles");
if (!fm.fileExists(dir)) fm.createDirectory(dir);
const statePath = fm.joinPath(dir, "state.json");

const df = new DateFormatter();
df.dateFormat = "yyyy-MM-dd";
const now = new Date();
const today = df.string(now);
const hhmm = now.getHours() * 100 + now.getMinutes();

let state = { n: 0, date: "", files: [], notified: [] };
if (fm.fileExists(statePath)) state = JSON.parse(fm.readString(statePath));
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
    const m = /^(\d{3})(?:-([0-2]\d[0-5]\d))?\.(png|jpe?g)$/i.exec(it.name);
    if (m && Number(m[1]) === n) out.push({ name: it.name, time: Number(m[2] || 0), url: it.download_url });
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

// iOS shows a blank widget when a picture has too many pixels, so shrink big ones.
function shrink(img) {
  const MAX = 800;
  const k = Math.min(1, MAX / Math.max(img.size.width, img.size.height));
  if (k === 1) return img;
  const dc = new DrawContext();
  dc.size = new Size(Math.round(img.size.width * k), Math.round(img.size.height * k));
  dc.respectScreenScale = false;
  dc.opaque = false;
  dc.drawImageInRect(img, new Rect(0, 0, dc.size.width, dc.size.height));
  return dc.getImage();
}

function at(time) {
  const d = new Date();
  d.setHours(Math.floor(time / 100), time % 100, 0, 0);
  return d;
}

// One notification per doodle, at the time it appears. Doodles whose time has
// already passed don't notify, except the one on screen right now.
async function notifyNew(current) {
  for (const f of state.files) {
    if (state.notified.includes(f.name)) continue;
    state.notified.push(f.name);
    const when = at(f.time || NOTIFY_HOUR * 100);
    if (when <= now && f.name !== current.name) continue;
    try {
      const note = new Notification();
      note.identifier = "cat-doodle-" + f.name;
      note.title = "New cat doodle";
      note.body = "Doodle #" + state.n + " is waiting for you.";
      note.openURL = URLScheme.forRunningScript();
      if (when > now) note.setTriggerDate(when);
      await note.schedule();
    } catch (e) {}
  }
  save();
}

const items = await listFolder();
let asleep = false;

if (state.date !== today) {
  // New day: move to the next number, if it has been drawn yet.
  const next = items ? doodlesFor(items, state.n + 1) : [];
  if (next.length && (await fetchFile(next[0].name, next[0].url))) {
    state = { n: state.n + 1, date: today, files: next, notified: [] };
    save();
  } else {
    asleep = true;
  }
} else if (items) {
  // Same day: pick up anything added for today since the last look.
  const again = doodlesFor(items, state.n);
  if (again.length) state.files = again;
}

let img = null;
let nextSlot = null;

if (!asleep) {
  // Latest doodle whose time has come; the first one if none has.
  let current = state.files[0];
  for (const f of state.files) {
    if (f.time <= hhmm) current = f;
    else if (!nextSlot) nextSlot = f;
  }
  if (!(await fetchFile(current.name, current.url))) current = state.files[0];
  img = fm.readImage(fm.joinPath(dir, current.name));
  for (const f of state.files) await fetchFile(f.name, f.url);
  await notifyNew(current);
} else {
  const s = items && items.find((it) => it.name === "sleeping.png");
  if (s) await fetchFile("sleeping.png", s.download_url);
  const path = fm.joinPath(dir, "sleeping.png");
  if (fm.fileExists(path)) img = fm.readImage(path);
}

const w = new ListWidget();
w.setPadding(0, 0, 0, 0);
if (img) {
  w.backgroundImage = config.runsInWidget ? shrink(img) : img;
} else {
  w.backgroundColor = new Color("#fdf6ec");
  w.addSpacer();
  const t = w.addText("The cats are asleep.\nNew doodle soon.");
  t.font = Font.mediumRoundedSystemFont(14);
  t.textColor = new Color("#5b4636");
  t.centerAlignText();
  w.addSpacer();
}

// When iOS should look again: the next doodle of today, else just after
// midnight, else in an hour if we're waiting for one to be drawn.
let refresh = new Date();
if (asleep) {
  refresh.setHours(refresh.getHours() + 1);
} else if (nextSlot) {
  refresh = at(nextSlot.time);
} else {
  refresh.setDate(refresh.getDate() + 1);
  refresh.setHours(0, 5, 0, 0);
}
w.refreshAfterDate = refresh;

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentLarge();
}
Script.complete();
