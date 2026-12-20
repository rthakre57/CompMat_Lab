// ==================== CONFIGURATION ====================
// Paste your deployed Google Apps Script Web App URL (ending in /exec)
const GAS_URL = "https://script.google.com/macros/s/AKfycbycqF1828J70BXRLr5HR6JMzgDO-9TIN1OF64aK3DOaOtGSJpwkARtOo0zSZw9hC2Bh/exec";

// Optional: Paste Google OAuth Web Client ID for 1-click Google Sign-In
const GOOGLE_CLIENT_ID = "";

// ==================== APPLICATION STATE ====================
let STATE = {
  token: localStorage.getItem("cl_token") || "",
  user: JSON.parse(localStorage.getItem("cl_user") || "null"),
  data: null,
  activeTab: "",
  selectedEvalCol: null,
  selectedAttCol: null,
  evalFilter: ""
};

// ==================== API CLIENT ====================
async function apiPost(action, payload = {}) {
  if (!GAS_URL || GAS_URL.includes("PASTE_YOUR_GAS")) {
    throw new Error("GAS_URL is not configured in app.js.");
  }
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" }, // prevents CORS preflight
    body: JSON.stringify({ action, token: STATE.token, ...payload })
  });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "API request failed");
  return json;
}

// ==================== INITIALIZATION & AUTH ====================
window.addEventListener("DOMContentLoaded", () => {
  initGoogleSignIn();
  document.getElementById("loginForm").addEventListener("submit", onPasscodeLogin);
  document.getElementById("logoutBtn").addEventListener("click", onLogout);
  document.getElementById("refreshBtn").addEventListener("click", loadBootstrap);
  document.getElementById("modalClose").addEventListener("click", closeModal);
  document.getElementById("modalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  if (STATE.token && STATE.user) {
    showApp();
    loadBootstrap();
  }
});

function initGoogleSignIn() {
  if (!GOOGLE_CLIENT_ID || !window.google?.accounts) return;
  document.getElementById("googleBtnWrap").classList.remove("hidden");
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: async (resp) => {
      try {
        const res = await apiPost("loginWithGoogle", { idToken: resp.credential });
        saveSession(res.token, res.user);
      } catch (err) {
        document.getElementById("loginError").textContent = err.message;
      }
    }
  });
  google.accounts.id.renderButton(document.getElementById("gSignInBtn"), {
    theme: "outline",
    size: "large",
    width: 360
  });
}

async function onPasscodeLogin(e) {
  e.preventDefault();
  const btn = document.getElementById("loginBtn");
  const errEl = document.getElementById("loginError");
  errEl.textContent = "";
  btn.disabled = true;
  btn.textContent = "Signing in...";

  try {
    const email = document.getElementById("loginEmail").value.trim();
    const passcode = document.getElementById("loginPasscode").value.trim();
    const res = await apiPost("loginWithPasscode", { email, passcode });
    saveSession(res.token, res.user);
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "Enter Classroom";
  }
}

function saveSession(token, user) {
  STATE.token = token;
  STATE.user = user;
  localStorage.setItem("cl_token", token);
  localStorage.setItem("cl_user", JSON.stringify(user));
  showApp();
  loadBootstrap();
}

async function onLogout() {
  try {
    if (STATE.token) await apiPost("logout");
  } catch (_) {}
  localStorage.removeItem("cl_token");
  localStorage.removeItem("cl_user");
  STATE = {
    token: "",
    user: null,
    data: null,
    activeTab: "",
    selectedEvalCol: null,
    selectedAttCol: null,
    evalFilter: ""
  };
  document.getElementById("appView").classList.add("hidden");
  document.getElementById("loginView").classList.remove("hidden");
  document.getElementById("loginPasscode").value = "";
}

function showApp() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  document.getElementById("userInfo").innerHTML =
    `<strong>${esc(STATE.user.name)}</strong><br>${esc(STATE.user.rollNo)} · ${esc(STATE.user.role.toUpperCase())}`;
  buildSidebar();
}

async function loadBootstrap() {
  const area = document.getElementById("contentArea");
  const syncEl = document.getElementById("syncStatus");
  syncEl.textContent = "Syncing...";
  area.innerHTML = `<div class="card">Loading classroom data...</div>`;

  try {
    STATE.data = await apiPost("getBootstrap");
    syncEl.textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    renderActiveTab();
  } catch (err) {
    syncEl.textContent = "";
    if (/session expired/i.test(err.message)) return onLogout();
    area.innerHTML = `<div class="card error-text">${esc(err.message)}</div>`;
  }
}

// ==================== SIDEBAR & ROUTER ====================
function buildSidebar() {
  const role = STATE.user.role;
  const tabs = role === "student"
    ? [
        { id: "stu-overview", label: "Overview" },
        { id: "stu-submissions", label: "Submissions & PDFs" },
        { id: "stu-marks", label: "Marks & Breakdown" },
        { id: "stu-attendance", label: "Attendance" },
        { id: "notices", label: "Announcements" }
      ]
    : [
        { id: "fac-overview", label: "Class Overview" },
        { id: "fac-eval", label: "Submissions & Grading" },
        { id: "fac-attendance", label: "Mark Attendance" },
        { id: "notices", label: "Announcements" },
        ...(role === "admin" ? [{ id: "adm-manage", label: "Admin & Locks" }] : [])
      ];

  STATE.activeTab = tabs[0].id;
  const nav = document.getElementById("sidebarNav");
  nav.innerHTML = tabs.map(t =>
    `<button class="nav-btn ${t.id === STATE.activeTab ? "active" : ""}" data-tab="${t.id}">${t.label}</button>`
  ).join("");

  nav.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      STATE.activeTab = btn.dataset.tab;
      nav.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("viewTitle").textContent = btn.textContent;
      renderActiveTab();
    });
  });
  document.getElementById("viewTitle").textContent = tabs[0].label;
}

function renderActiveTab() {
  if (!STATE.data) return;
  const area = document.getElementById("contentArea");
  const tab = STATE.activeTab;

  if (tab === "stu-overview") area.innerHTML = viewStudentOverview();
  else if (tab === "stu-submissions") area.innerHTML = viewStudentSubmissions();
  else if (tab === "stu-marks") area.innerHTML = viewStudentMarks();
  else if (tab === "stu-attendance") area.innerHTML = viewStudentAttendance();
  else if (tab === "fac-overview") area.innerHTML = viewFacultyOverview();
  else if (tab === "fac-eval") area.innerHTML = viewFacultyEvaluation();
  else if (tab === "fac-attendance") area.innerHTML = viewFacultyAttendance();
  else if (tab === "notices") area.innerHTML = viewAnnouncements();
  else if (tab === "adm-manage") area.innerHTML = viewAdminManage();
}

// ==================== STUDENT VIEWS ====================
function viewStudentOverview() {
  const s = STATE.data.studentData;
  const attSummary = s.attendance.student?.summary || {};
  const attPct = attSummary["Attendance %"] || attSummary["Percentage"] || attSummary["Attendance"] || "—";

  const mRow = s.marks.row?.values || [];
  const totalIdx = s.marks.headers.findIndex(h => /^total$/i.test(h));
  const internalIdx = s.marks.headers.findIndex(h => /^internal$/i.test(h));
  const totalVal = totalIdx >= 0 ? (mRow[totalIdx] || "0") : "—";
  const internalVal = internalIdx >= 0 ? (mRow[internalIdx] || "0") : "—";

  return `
    <div class="grid-kpi">
      <div class="card"><div class="kpi-label">Submitted PDFs</div><div class="kpi-value">${s.summary.submitted} / ${s.summary.total}</div></div>
      <div class="card"><div class="kpi-label">Pending Tasks</div><div class="kpi-value">${s.summary.pending}</div></div>
      <div class="card"><div class="kpi-label">Attendance</div><div class="kpi-value">${esc(attPct)}</div></div>
      <div class="card"><div class="kpi-label">Internal / Total</div><div class="kpi-value">${esc(internalVal)} / ${esc(totalVal)}</div></div>
    </div>
    <div class="card">
      <h3>Latest Announcements</h3>
      ${renderNoticeList(STATE.data.announcements.slice(0, 3))}
    </div>
  `;
}

function viewStudentSubmissions() {
  const subs = STATE.data.studentData.submissions;
  return `
    <div class="grid-cards">
      ${subs.map(item => `
        <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:12px;">
            <strong>${esc(item.name)}</strong>
            <span class="badge ${item.isSubmitted ? "badge-green" : "badge-red"}">${esc(item.status)}</span>
          </div>
          ${item.isSubmitted
            ? `<button class="btn btn-outline full" onclick="previewPdf('${escAttr(item.url)}', '${escAttr(item.name)}')">View Submitted PDF</button>`
            : `<button class="btn btn-primary full" onclick="openUploadModal(${item.row}, ${item.col}, '${escAttr(item.name)}')">Upload PDF</button>`
          }
        </div>
      `).join("")}
    </div>
  `;
}

function viewStudentMarks() {
  const { headers, maxMarks, row } = STATE.data.studentData.marks;
  const breakdown = STATE.data.studentData.breakdown;
  if (!row) return `<div class="card">No marks recorded yet.</div>`;

  const cols = headers.map((h, i) => ({ h, max: maxMarks[i], val: row.values[i] }))
    .filter((x, i) => i >= 3 && (x.h || x.max));

  return `
    <div class="table-wrap" style="margin-bottom:20px;">
      <table>
        <thead><tr><th>Assessment / Criterion</th><th>Max Marks</th><th>Obtained</th></tr></thead>
        <tbody>
          ${cols.map(c => `
            <tr>
              <td>${esc(c.h || c.max)}</td>
              <td>${esc(c.max || "—")}</td>
              <td><strong>${esc(c.val || "—")}</strong></td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>
    ${breakdown ? `
      <div class="card">
        <h3>Marks Breakdown &amp; Instructor Remarks</h3>
        ${breakdown.map(b => `<p style="margin:8px 0;"><strong>${esc(b.label)}:</strong> ${esc(b.value)}</p>`).join("")}
      </div>` : ""}
  `;
}

function viewStudentAttendance() {
  const { sessions, summaryCols, student } = STATE.data.studentData.attendance;
  if (!student) return `<div class="card">No attendance record found.</div>`;

  return `
    <div class="grid-kpi">
      ${summaryCols.map(c => `<div class="card"><div class="kpi-label">${esc(c.name)}</div><div class="kpi-value">${esc(student.summary[c.name] || "—")}</div></div>`).join("")}
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Session Date</th><th>Status</th></tr></thead>
        <tbody>
          ${sessions.map(s => {
            const st = student.marks[s.col] || "—";
            const cls = st === "P" ? "badge-green" : st === "A" ? "badge-red" : "badge-amber";
            return `<tr><td>${esc(s.name)}</td><td><span class="badge ${cls}">${esc(st)}</span></td></tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==================== FACULTY VIEWS ====================
function viewFacultyOverview() {
  const f = STATE.data.facultyData;
  const totalStudents = f.students.length;
  const totalSlots = totalStudents * f.assessments.length;
  let submittedSlots = 0;
  f.students.forEach(st => f.assessments.forEach(a => { if (st.subs[a.col]?.isSubmitted) submittedSlots++; }));

  return `
    <div class="grid-kpi">
      <div class="card"><div class="kpi-label">Enrolled Students</div><div class="kpi-value">${totalStudents}</div></div>
      <div class="card"><div class="kpi-label">Assessments</div><div class="kpi-value">${f.assessments.length}</div></div>
      <div class="card"><div class="kpi-label">PDFs Received</div><div class="kpi-value">${submittedSlots} / ${totalSlots}</div></div>
      <div class="card"><div class="kpi-label">Completion Rate</div><div class="kpi-value">${totalSlots ? Math.round((submittedSlots / totalSlots) * 100) : 0}%</div></div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Roll No</th><th>Student Name</th><th>Email</th><th>Submitted</th></tr></thead>
        <tbody>
          ${f.students.map(st => {
            const cnt = f.assessments.filter(a => st.subs[a.col]?.isSubmitted).length;
            const rate = f.assessments.length ? Math.round((cnt / f.assessments.length) * 100) : 0;
            return `
              <tr>
                <td><strong>${esc(st.rollNo)}</strong></td>
                <td>${esc(st.name)}</td>
                <td class="muted">${esc(st.email)}</td>
                <td><span class="badge ${cnt === f.assessments.length ? "badge-green" : "badge-amber"}">${cnt} / ${f.assessments.length} (${rate}%)</span></td>
              </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function viewFacultyEvaluation() {
  const f = STATE.data.facultyData;
  const selCol = STATE.selectedEvalCol || f.assessments[0]?.col;
  STATE.selectedEvalCol = selCol;
  const q = (STATE.evalFilter || "").toLowerCase();

  const filtered = f.students.filter(st =>
    !q || st.rollNo.toLowerCase().includes(q) || st.name.toLowerCase().includes(q)
  );

  return `
    <div class="form-row">
      <label for="evalAssSelect"><strong>Assessment:</strong></label>
      <select id="evalAssSelect" onchange="STATE.selectedEvalCol=Number(this.value); renderActiveTab();">
        ${f.assessments.map(a => `<option value="${a.col}" ${a.col === selCol ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
      </select>
      <input type="text" placeholder="Search roll no or name..." value="${escAttr(STATE.evalFilter)}"
        oninput="STATE.evalFilter=this.value; renderActiveTab();" style="min-width:220px;" />
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Roll No</th><th>Student</th><th>PDF Submission</th><th>Marks / Grade</th><th>Action</th></tr></thead>
        <tbody>
          ${filtered.map(st => {
            const sub = st.subs[selCol] || {};
            const evalRow = f.evaluation.rows.find(r =>
              (st.rollNo && String(r.colB).toLowerCase() === st.rollNo.toLowerCase()) ||
              (st.name && String(r.colC).toLowerCase() === st.name.toLowerCase())
            );
            const currVal = evalRow ? (evalRow.values[selCol] || "") : "";
            return `
              <tr>
                <td><strong>${esc(st.rollNo)}</strong></td>
                <td>${esc(st.name)}</td>
                <td>
                  ${sub.isSubmitted
                    ? `<button class="btn btn-outline btn-sm" onclick="previewPdf('${escAttr(sub.url)}', '${escAttr(st.name + " (" + st.rollNo + ")")}')">View PDF</button>`
                    : `<span class="badge badge-red">Not submitted</span>`}
                </td>
                <td><input type="text" id="eval_${st.row}_${selCol}" value="${escAttr(currVal)}" style="width:95px" placeholder="e.g. 2 or A" /></td>
                <td><button class="btn btn-primary btn-sm" id="saveBtn_${st.row}_${selCol}" onclick="saveEval(${st.row}, ${selCol})">Save</button></td>
              </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function saveEval(subRow, subCol) {
  const val = document.getElementById(`eval_${subRow}_${subCol}`).value.trim();
  const btn = document.getElementById(`saveBtn_${subRow}_${subCol}`);
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    await apiPost("saveEvaluationValue", { subRow, subCol, value: val });
    btn.textContent = "Saved ✓";
    setTimeout(() => loadBootstrap(), 600);
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Save";
    alert(err.message);
  }
}

function viewFacultyAttendance() {
  const att = STATE.data.facultyData.attendance;
  if (!att.sessions.length) return `<div class="card">No attendance session columns found.</div>`;
  const selCol = STATE.selectedAttCol || att.sessions[0].col;
  STATE.selectedAttCol = selCol;

  return `
    <div class="form-row">
      <label><strong>Session Date:</strong></label>
      <select onchange="STATE.selectedAttCol=Number(this.value); renderActiveTab();">
        ${att.sessions.map(s => `<option value="${s.col}" ${s.col === selCol ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
      </select>
      <button id="saveAttBtn" class="btn btn-primary" onclick="saveAttendanceAll(${selCol})">Save Session Attendance</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Roll No</th><th>Student</th><th>Status (P / A / E / L)</th></tr></thead>
        <tbody>
          ${att.rows.map(r => {
            const cur = r.marks[selCol] || "";
            return `
              <tr>
                <td><strong>${esc(r.rollNo)}</strong></td>
                <td>${esc(r.name)}</td>
                <td>
                  <select class="att-input" data-row="${r.row}">
                    ${["", "P", "A", "E", "L"].map(o => `<option value="${o}" ${cur === o ? "selected" : ""}>${o || "—"}</option>`).join("")}
                  </select>
                </td>
              </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function saveAttendanceAll(col) {
  const btn = document.getElementById("saveAttBtn");
  const entries = [...document.querySelectorAll(".att-input")].map(el => ({
    row: Number(el.dataset.row),
    status: el.value
  }));
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    await apiPost("saveAttendanceBatch", { col, entries });
    loadBootstrap();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Save Session Attendance";
    alert(err.message);
  }
}

// ==================== ANNOUNCEMENTS & ADMIN ====================
function viewAnnouncements() {
  const canPost = STATE.user.role !== "student";
  return `
    ${canPost ? `
      <div class="card" style="margin-bottom:20px;">
        <h3>Post New Announcement</h3>
        <div class="form-row">
          <input type="text" id="annTitle" placeholder="Subject / Title" style="flex:1;min-width:220px;" />
          <input type="text" id="annUrl" placeholder="Optional PDF / Google Drive Link" style="flex:1;min-width:220px;" />
        </div>
        <textarea id="annMsg" rows="3" placeholder="Write announcement message..." style="width:100%;margin-bottom:10px;"></textarea>
        <button id="postAnnBtn" class="btn btn-primary" onclick="postNotice()">Publish Notice</button>
      </div>` : ""}
    <div class="card">${renderNoticeList(STATE.data.announcements)}</div>
  `;
}

function renderNoticeList(list) {
  if (!list.length) return `<p class="muted">No announcements posted yet.</p>`;
  return list.map(n => `
    <div style="border-bottom:1px solid var(--border);padding:12px 0;">
      <div style="display:flex;justify-content:space-between;gap:10px;">
        <strong>${esc(n.title)}</strong>
        <span class="muted">${esc(n.date)}</span>
      </div>
      <p style="margin:6px 0;">${esc(n.message)}</p>
      <div class="muted">Posted by ${esc(n.postedBy)} ${n.attachment ? `· <a href="${escAttr(n.attachment)}" target="_blank" rel="noopener">View Attachment</a>` : ""}</div>
    </div>
  `).join("");
}

async function postNotice() {
  const btn = document.getElementById("postAnnBtn");
  btn.disabled = true;
  btn.textContent = "Publishing...";
  try {
    await apiPost("postAnnouncement", {
      title: document.getElementById("annTitle").value,
      message: document.getElementById("annMsg").value,
      attachmentUrl: document.getElementById("annUrl").value
    });
    loadBootstrap();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Publish Notice";
    alert(err.message);
  }
}

function viewAdminManage() {
  return `
    <div class="card" style="margin-bottom:20px;">
      <h3>Add Student to Roster</h3>
      <p class="muted">Adds student to Submissions, initializes their passcode to their Roll No, and applies row locks.</p>
      <div class="form-row">
        <input type="text" id="newRoll" placeholder="Roll No (e.g. STU-125)" />
        <input type="text" id="newName" placeholder="Full Name" />
        <input type="text" id="newEmail" placeholder="Email ID" />
        <button id="addStuBtn" class="btn btn-primary" onclick="addStudent()">Add &amp; Lock Row</button>
      </div>
    </div>
    <div class="card">
      <h3>Workbook Maintenance</h3>
      <p class="muted">Run server-side Google Sheet protection and green color sync remotely.</p>
      <div class="form-row">
        <button class="btn btn-outline" onclick="runMaint('applyLocks')">Apply Sheet &amp; Row Locks</button>
        <button class="btn btn-outline" onclick="runMaint('syncColors')">Sync Submitted Green Colors</button>
      </div>
    </div>
  `;
}

async function addStudent() {
  const btn = document.getElementById("addStuBtn");
  btn.disabled = true;
  try {
    await apiPost("addOrUpdateStudent", {
      rollNo: document.getElementById("newRoll").value,
      name: document.getElementById("newName").value,
      email: document.getElementById("newEmail").value
    });
    alert("Student added and row locked! Initial passcode = Roll No.");
    loadBootstrap();
  } catch (err) {
    btn.disabled = false;
    alert(err.message);
  }
}

async function runMaint(task) {
  try {
    const res = await apiPost("runMaintenance", { task });
    alert(res.message);
  } catch (err) {
    alert(err.message);
  }
}

// ==================== PDF UPLOAD & PREVIEW MODAL ====================
function openUploadModal(row, col, title) {
  document.getElementById("modalTitle").textContent = "Upload PDF — " + title;
  document.getElementById("modalBody").innerHTML = `
    <p class="muted">Select a PDF file (max 25 MB). After upload, your cell updates to <strong>View PDF</strong> and locks automatically.</p>
    <input type="file" id="pdfInput" accept="application/pdf,.pdf" style="margin:12px 0;width:100%;" />
    <button id="uploadSubmitBtn" class="btn btn-primary full" onclick="submitPdfUpload(${row}, ${col})">Upload &amp; Submit PDF</button>
    <p id="uploadMsg" class="muted" style="margin-top:10px;"></p>
  `;
  document.getElementById("modalBackdrop").classList.remove("hidden");
}

function submitPdfUpload(row, col) {
  const file = document.getElementById("pdfInput").files[0];
  const msg = document.getElementById("uploadMsg");
  const btn = document.getElementById("uploadSubmitBtn");

  if (!file || (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf")) {
    msg.textContent = "Please choose a valid .pdf file.";
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    msg.textContent = "PDF exceeds 25 MB limit.";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Uploading...";
  msg.textContent = "Uploading PDF to Google Drive...";

  const reader = new FileReader();
  reader.onload = async (evt) => {
    try {
      const base64Data = evt.target.result.split(",")[1];
      await apiPost("uploadStudentPdf", { row, col, fileName: file.name, base64Data });
      closeModal();
      loadBootstrap();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Upload & Submit PDF";
      msg.textContent = "Error: " + err.message;
    }
  };
  reader.readAsDataURL(file);
}

function previewPdf(url, title) {
  const previewUrl = String(url).replace(/\/view(\?.*)?$/i, "/preview");
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = `<iframe class="pdf-frame" src="${escAttr(previewUrl)}"></iframe>`;
  document.getElementById("modalBackdrop").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modalBackdrop").classList.add("hidden");
  document.getElementById("modalBody").innerHTML = "";
}

// ==================== ESCAPE HELPERS ====================
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}
function escAttr(s) { return esc(s); }
