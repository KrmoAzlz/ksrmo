require("dotenv").config();
const fs = require("fs");
const path = require("path");
const express = require("express");
const session = require("express-session");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const { marked } = require("marked");

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_FILE = path.join(__dirname, "data", "content.json");
const UPLOADS_DIR = path.join(__dirname, "uploads");

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ---------- تحميل/حفظ البيانات (بديل عن قاعدة بيانات) ----------
function loadContent() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
}
function saveContent(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
}

// ---------- إعدادات عامة ----------
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(
  session({
    secret: process.env.SESSION_SECRET || "insecure-default-secret",
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 6 }, // 6 ساعات
  })
);

function requireAuth(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.redirect("/admin/login");
}

// ===================== الصفحات العامة =====================

app.get("/", (req, res) => {
  const content = loadContent();
  res.render("public/index", { content });
});

app.get("/download", (req, res) => {
  const content = loadContent();
  res.render("public/download", { content });
});

app.get("/instructions", (req, res) => {
  const content = loadContent();
  const instructionsHtml = marked.parse(content.instructions || "");
  res.render("public/instructions", { content, instructionsHtml });
});

// تحميل فعلي لكل ملف (الزر بالواجهة يستدعي هذا الرابط 3 مرات)
app.get("/file/:slot", (req, res) => {
  const slot = req.params.slot; // file1 | file2 | file3
  const content = loadContent();
  const entry = content.files[slot];
  if (!entry || !entry.storedName) {
    return res.status(404).send("الملف غير موجود حالياً، تواصل مع إدارة الموقع.");
  }
  const filePath = path.join(UPLOADS_DIR, entry.storedName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send("الملف غير موجود على السيرفر.");
  }
  res.download(filePath, entry.originalName || entry.storedName);
});

// ===================== تسجيل دخول الأدمن =====================

app.get("/admin/login", (req, res) => {
  res.render("admin/login", { error: null });
});

app.post("/admin/login", (req, res) => {
  const { username, password } = req.body;
  const adminUser = process.env.ADMIN_USER || "admin";
  const hash = process.env.ADMIN_PASS_HASH || "";

  if (!hash) {
    return res.render("admin/login", {
      error: "لم يتم ضبط كلمة مرور الأدمن بعد. شغّل: npm run hash",
    });
  }

  const okUser = username === adminUser;
  const okPass = bcrypt.compareSync(password || "", hash);

  if (okUser && okPass) {
    req.session.isAdmin = true;
    return res.redirect("/admin");
  }
  return res.render("admin/login", { error: "بيانات الدخول غير صحيحة" });
});

app.post("/admin/logout", requireAuth, (req, res) => {
  req.session.destroy(() => res.redirect("/admin/login"));
});

// ===================== لوحة التحكم =====================

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const slot = req.params.slot;
    const ext = path.extname(file.originalname);
    cb(null, `${slot}_${Date.now()}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 1024 * 1024 * 1024 * 5 } }); // حتى 5GB للملف

app.get("/admin", requireAuth, (req, res) => {
  const content = loadContent();
  res.render("admin/dashboard", { content, message: req.query.msg || null });
});

// رفع/استبدال ملف في خانة معيّنة (file1, file2, file3)
app.post("/admin/upload/:slot", requireAuth, upload.single("gamefile"), (req, res) => {
  const slot = req.params.slot;
  const content = loadContent();
  if (!content.files[slot]) {
    return res.redirect("/admin?msg=" + encodeURIComponent("خانة غير صحيحة"));
  }
  if (!req.file) {
    return res.redirect("/admin?msg=" + encodeURIComponent("لم يتم اختيار ملف"));
  }

  // احذف الملف القديم بهذه الخانة إذا موجود
  const old = content.files[slot];
  if (old.storedName) {
    const oldPath = path.join(UPLOADS_DIR, old.storedName);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }

  content.files[slot].storedName = req.file.filename;
  content.files[slot].originalName = req.file.originalname;
  if (req.body.label) content.files[slot].label = req.body.label;

  saveContent(content);
  res.redirect("/admin?msg=" + encodeURIComponent("تم رفع الملف بنجاح"));
});

// حذف ملف من خانة
app.post("/admin/delete/:slot", requireAuth, (req, res) => {
  const slot = req.params.slot;
  const content = loadContent();
  const entry = content.files[slot];
  if (entry && entry.storedName) {
    const p = path.join(UPLOADS_DIR, entry.storedName);
    if (fs.existsSync(p)) fs.unlinkSync(p);
    entry.storedName = null;
    entry.originalName = null;
    saveContent(content);
  }
  res.redirect("/admin?msg=" + encodeURIComponent("تم حذف الملف"));
});

// تعديل محتوى الموقع (العنوان، المقدمة، الشرح)
app.post("/admin/content", requireAuth, (req, res) => {
  const content = loadContent();
  content.siteName = req.body.siteName || content.siteName;
  content.tagline = req.body.tagline || content.tagline;
  content.homeIntro = req.body.homeIntro || content.homeIntro;
  content.instructions = req.body.instructions ?? content.instructions;
  saveContent(content);
  res.redirect("/admin?msg=" + encodeURIComponent("تم حفظ التعديلات"));
});

app.listen(PORT, () => {
  console.log(`✅ السيرفر شغال على http://localhost:${PORT}`);
});
