/* ──────────────────────────────────────────────────────────
   ProcrastiSense – Frontend Application Logic
   ────────────────────────────────────────────────────────── */

/* ── State ─────────────────────────────────────────────── */
let selectedReason = "";
let currentDelayTaskId = null;
let apiCsrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";

/* ── Init ──────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", () => {
    const userLogout = document.getElementById("userLogout");
    if (userLogout) {
        void apiFetch("/api/auth/session")
            .then(data => {
                if (data.user) {
                    setText("currentUser", data.user);
                    userLogout.hidden = false;
                }
            })
            .catch(error => console.error("Error loading session:", error));
    }
    void loadDashboard();
    // Auto-refresh motivation every 30 seconds
    setInterval(() => { void loadMotivation(); }, 30000);
    document.querySelectorAll(".modal-overlay").forEach(modal => {
        modal.addEventListener("click", event => {
            if (event.target === modal) closeModal(modal.id);
        });
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            document.querySelectorAll("dialog.modal-overlay[open]").forEach(modal => closeModal(modal.id));
        }
    });
    // Set default due date to tomorrow
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const el = document.getElementById("taskDueDate");
    if (el) el.value = tomorrow.toISOString().split("T")[0];
});

/* ── Tab Navigation ────────────────────────────────────── */
function switchTab(tabName) {
    // Update nav buttons
    document.querySelectorAll(".nav-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    // Update tab sections
    document.querySelectorAll(".tab-section").forEach(section => {
        section.classList.toggle("active", section.id === `tab-${tabName}`);
    });
    // Load data for the tab
    if (tabName === "dashboard") void loadDashboard();
    else if (tabName === "tasks") void loadTasks();
    else if (tabName === "insights") void loadInsights();
    else if (tabName === "log") void loadLog();
}

/* ── Dashboard ─────────────────────────────────────────── */
async function loadDashboard() {
    await Promise.all([loadMotivation(), loadInsights(), loadDashboardTasks()]);
}

async function loadDashboardTasks() {
    try {
        const tasks = await apiFetch("/api/tasks");
        updateStatCards(tasks);
        renderReminders(tasks);
        renderQuickList(tasks);
    } catch (e) { console.error("Error loading dashboard tasks:", e); }
}

function updateStatCards(tasks) {
    const total = tasks.length;
    const pending = tasks.filter(t => t.status === "pending").length;
    const delayed = tasks.filter(t => t.status === "delayed").length;
    const completed = tasks.filter(t => t.status === "completed").length;
    const rate = total ? Math.round(completed / total * 100) : 0;

    setText("statTotal", total);
    setText("statPending", pending);
    setText("statDelayed", delayed);
    setText("statCompleted", completed);
    setText("statRate", `${rate}%`);
}

function renderReminders(tasks) {
    const el = document.getElementById("remindersList");
    const activeTasks = tasks.filter(t => t.status !== "completed").slice(0, 6);
    if (!activeTasks.length) {
        el.innerHTML = `<div class="empty-state">No active reminders. Great job! 🎉</div>`;
        return;
    }
    el.innerHTML = activeTasks.map(t => `
    <div class="reminder-item reminder-${t.reminder_type}">
      <div class="reminder-msg">${escHtml(t.reminder_message)}</div>
      <span class="reminder-badge badge-${t.reminder_type}">${t.reminder_type}</span>
    </div>
  `).join("");
}

function renderQuickList(tasks) {
    const el = document.getElementById("quickTaskList");
    if (!tasks.length) {
        el.innerHTML = `<div class="empty-state">No tasks yet. Add your first task! 🚀</div>`;
        return;
    }
    const shown = tasks.slice(0, 6);
    el.innerHTML = shown.map(t => {
        let icon = "⏳";
        if (t.status === "completed") icon = "✅";
        else if (t.status === "delayed") icon = "⚠️";
        const dueStr = t.due_date ? `📅 ${t.due_date}` : "";
        const scheduleStr = t.start_time && t.end_time
            ? `🕒 ${formatDateTime(t.start_time)} – ${formatDateTime(t.end_time)}`
            : "";
        return `
      <div class="quick-task-item">
        <span>${icon}</span>
        <span class="task-name">${escHtml(t.title)}</span>
        <span class="task-due">${dueStr}</span>
        ${scheduleStr ? `<span class="task-due">${scheduleStr}</span>` : ""}
        <span class="priority-badge priority-${t.priority}">${t.priority}</span>
      </div>`;
    }).join("");
}

/* ── Motivation ────────────────────────────────────────── */
async function loadMotivation() {
    try {
        const data = await apiFetch("/api/motivation");
        setText("motivationText", data.message);
        const toneEl = document.getElementById("motivationTone");
        toneEl.textContent = data.tone.charAt(0).toUpperCase() + data.tone.slice(1);
        toneEl.className = `motivation-tone tone-${data.tone}`;
    } catch (e) { console.error("Motivation load error:", e); }
}

/* ── Tasks Tab ─────────────────────────────────────────── */
async function loadTasks() {
    const status = document.getElementById("filterStatus")?.value || "";
    const priority = document.getElementById("filterPriority")?.value || "";
    let url = "/api/tasks";
    const params = [];
    if (status) params.push(`status=${status}`);
    if (priority) params.push(`priority=${priority}`);
    if (params.length) url += "?" + params.join("&");

    try {
        const tasks = await apiFetch(url);
        renderTaskCards(tasks);
    } catch (e) { console.error("Tasks load error:", e); }
}

function renderTaskCards(tasks) {
    const el = document.getElementById("tasksList");
    if (!tasks.length) {
        el.innerHTML = `
      <div class="empty-state-full">
        <div class="empty-icon">🗂️</div>
        <p>No tasks found. Click <strong>+ Add Task</strong> to get started!</p>
      </div>`;
        return;
    }
    el.innerHTML = tasks.map(t => buildTaskCard(t)).join("");
}

function buildTaskCard(t) {
    const dueStr = t.due_date ? `📅 ${t.due_date}` : "";
    const scheduleStr = t.start_time && t.end_time
        ? `🕒 ${formatDateTime(t.start_time)} – ${formatDateTime(t.end_time)}`
        : "";
    const delayStr = t.delay_count > 0 ? `⏱️ Delayed ${t.delay_count}×` : "";
    const createdShort = t.created_at ? t.created_at.slice(0, 10) : "";

    const reminderBanner = t.status !== "completed" ? `
    <div class="task-reminder-banner rem-${t.reminder_type}">
      ${escHtml(t.reminder_message)}
    </div>` : "";

    const actions = buildTaskActions(t);

    return `
  <div class="task-card status-${t.status}" id="card-${t.id}">
    <div class="alert-strip alert-${t.alert_level}"></div>
    <div class="task-card-top">
      <div class="task-card-title">${escHtml(t.title)}</div>
      <span class="priority-badge priority-${t.priority}">${t.priority}</span>
    </div>
    ${t.description ? `<div class="task-description">${escHtml(t.description)}</div>` : ""}
    <div class="task-meta">
      ${dueStr ? `<span class="task-meta-item">${dueStr}</span>` : ""}
      ${scheduleStr ? `<span class="task-meta-item">${scheduleStr}</span>` : ""}
      ${delayStr ? `<span class="task-meta-item task-delay">${delayStr}</span>` : ""}
      <span class="task-meta-item">📌 Created ${createdShort}</span>
      <span class="task-meta-item">Status: <strong>${t.status}</strong></span>
    </div>
    ${reminderBanner}
    <div class="task-actions">${actions}</div>
  </div>`;
}

function buildTaskActions(t) {
    if (t.status === "completed") {
        return `<button class="btn-secondary btn-icon" onclick="deleteTask('${t.id}')" title="Delete">🗑️ Delete</button>`;
    }
    return `
    <button class="btn-success" onclick="completeTask('${t.id}')">✅ Complete</button>
    <button class="btn-danger"  onclick="openDelayModal('${t.id}', '${escAttr(t.title)}')">⏸️ Delay</button>
    <button class="btn-secondary btn-icon" onclick="deleteTask('${t.id}')" title="Delete">🗑️</button>`;
}

/* ── Task Actions ──────────────────────────────────────── */
async function completeTask(id) {
    try {
        await apiFetch(`/api/tasks/${id}`, "PUT", { action: "complete" });
        showToast("🏆 Task completed! Great work!");
        void loadTasks();
        updateStatCards(await apiFetch("/api/tasks"));
    } catch (e) { showRequestError("Error completing task", e); }
}

async function deleteTask(id) {
    if (!confirm("Delete this task? This cannot be undone.")) return;
    try {
        await apiFetch(`/api/tasks/${id}`, "DELETE");
        showToast("🗑️ Task removed.");
        void loadTasks();
    } catch (e) { showRequestError("Error deleting task", e); }
}

/* ── Add Task Modal ────────────────────────────────────── */
function openAddTaskModal() {
    document.getElementById("addTaskForm").reset();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    document.getElementById("taskDueDate").value = tomorrow.toISOString().split("T")[0];
    document.getElementById("taskStartTime").value = `${tomorrow.toISOString().split("T")[0]}T09:00`;
    document.getElementById("taskEndTime").value = `${tomorrow.toISOString().split("T")[0]}T10:00`;
    openModal("addTaskModal");
}

async function submitAddTask(e) {
    e.preventDefault();
    const title = document.getElementById("taskTitle").value.trim();
    const desc = document.getElementById("taskDesc").value.trim();
    const dueDate = document.getElementById("taskDueDate").value;
    const startTime = document.getElementById("taskStartTime").value;
    const endTime = document.getElementById("taskEndTime").value;
    const priority = document.getElementById("taskPriority").value;
    if (!title) return;
    if (!startTime || !endTime) {
        showToast("❌ Please select start and end time", true);
        return;
    }
    if (new Date(endTime) <= new Date(startTime)) {
        showToast("❌ End time must be after start time", true);
        return;
    }

    try {
        await apiFetch("/api/tasks", "POST", {
            title,
            description: desc,
            due_date: dueDate,
            start_time: startTime,
            end_time: endTime,
            priority
        });
        closeModal("addTaskModal");
        showToast("✅ Task created successfully!");
        void loadTasks();
        void loadDashboard();
    } catch (e) { showRequestError("Error creating task", e); }
}

/* ── Delay Modal ───────────────────────────────────────── */
function openDelayModal(taskId, taskTitle) {
    currentDelayTaskId = taskId;
    selectedReason = "";
    document.getElementById("delayTaskId").value = taskId;
    document.getElementById("delayTaskTitle").textContent = `📋 ${taskTitle}`;
    document.getElementById("customReason").value = "";
    document.querySelectorAll(".chip").forEach(c => c.classList.remove("selected"));
    openModal("delayModal");
}

function selectChip(el, reason) {
    document.querySelectorAll(".chip").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
    selectedReason = reason;
    document.getElementById("customReason").value = "";
}

async function submitDelay(e) {
    e.preventDefault();
    const customReason = document.getElementById("customReason").value.trim();
    const reason = customReason || selectedReason || "No reason specified";
    const taskId = document.getElementById("delayTaskId").value;

    try {
        const result = await apiFetch("/api/delay", "POST", { task_id: taskId, reason });
        closeModal("delayModal");
        showToast(`⏸️ Delay logged. Reminder: ${result.new_reminder_type.toUpperCase()}`);
        void loadTasks();
        void loadDashboard();
    } catch (e) { showRequestError("Error logging delay", e); }
}

/* ── Insights Tab ──────────────────────────────────────── */
async function loadInsights() {
    try {
        const data = await apiFetch("/api/insights");
        renderInsights(data);
    } catch (e) { console.error("Insights load error:", e); }
}

function renderInsights(data) {
    // Stat highlights
    const ph = data.peak_procrastination_hour;
    setText("peakHour", ph !== null ? formatHour(ph) : "No data yet");
    setText("peakHourSub", ph !== null ? `You procrastinate most around ${formatHour(ph)}` : "Log delays to see your pattern");
    setText("completionStreak", data.completion_streak || 0);
    setText("totalDelays", data.total_delays_logged || 0);

    // Top reasons
    renderTopReasons(data.top_reasons || []);

    // Priority breakdown
    const pb = data.priority_delay_breakdown || { high: 0, medium: 0, low: 0 };
    const maxP = Math.max(pb.high, pb.medium, pb.low, 1);
    setWidth("barHigh", (pb.high / maxP * 100));
    setWidth("barMedium", (pb.medium / maxP * 100));
    setWidth("barLow", (pb.low / maxP * 100));
    setText("countHigh", pb.high);
    setText("countMedium", pb.medium);
    setText("countLow", pb.low);

    // Hour distribution chart
    renderHourChart(data.hour_distribution || {});
}

function renderTopReasons(reasons) {
    const el = document.getElementById("topReasonsList");
    if (!reasons.length) {
        el.innerHTML = `<div class="empty-state">No delay data yet. Start logging!</div>`;
        return;
    }
    const maxCount = Math.max(...reasons.map(r => r.count), 1);
    el.innerHTML = reasons.map(r => {
        const pct = Math.round(r.count / maxCount * 100);
        const countLabel = r.count === 1 ? "time" : "times";
        return `
      <div class="reason-row">
        <div class="reason-header">
          <span class="reason-text">${escHtml(r.reason)}</span>
          <span class="reason-count">${r.count} ${countLabel}</span>
        </div>
        <div class="reason-bar-track">
          <div class="reason-bar-fill" data-fill="${pct}"></div>
        </div>
      </div>`;
    }).join("");
    el.querySelectorAll(".reason-bar-fill").forEach(bar => {
        bar.style.inlineSize = `${bar.dataset.fill}%`;
    });
}

function renderHourChart(hourDist) {
    const el = document.getElementById("hourChart");
    const maxVal = Math.max(...Object.values(hourDist), 1);

    // Show all 24 hours
    let html = "";
    for (let h = 0; h < 24; h++) {
        const count = hourDist[String(h)] || 0;
        const heightPct = Math.max((count / maxVal) * 100, count > 0 ? 8 : 2);
        let label = "";
        if (h % 3 === 0) {
            if (h === 0) label = "12am";
            else if (h < 12) label = `${h}am`;
            else if (h === 12) label = "12pm";
            else label = `${h - 12}pm`;
        }
        html += `
      <div class="hour-bar-col" title="${count} delay(s) at ${formatHour(h)}">
        <div class="hour-bar" data-fill="${heightPct}"></div>
        <span class="hour-label">${label}</span>
      </div>`;
    }
    el.innerHTML = html;
    el.querySelectorAll(".hour-bar").forEach(bar => {
        bar.style.blockSize = `${bar.dataset.fill}%`;
    });
}

/* ── Activity Log Tab ──────────────────────────────────── */
async function loadLog() {
    try {
        const log = await apiFetch("/api/log");
        renderLog(log);
    } catch (e) { console.error("Log load error:", e); }
}

function renderLog(entries) {
    const el = document.getElementById("activityLog");
    if (!entries.length) {
        el.innerHTML = `
      <div class="empty-state-full">
        <div class="empty-icon">📋</div>
        <p>No activity recorded yet. Start logging delays!</p>
      </div>`;
        return;
    }
    el.innerHTML = entries.map(e => {
        const time = formatDateTime(e.timestamp);
        return `
      <div class="log-item">
        <div class="log-dot"></div>
        <div class="log-content">
          <div class="log-title">📋 ${escHtml(e.task_title)}</div>
          <div class="log-reason">Reason: <span>${escHtml(e.reason)}</span></div>
          <div class="log-time">⏰ ${time}</div>
        </div>
        <span class="log-delay-num">Delay #${e.delay_number}</span>
      </div>`;
    }).join("");
}

/* ── Modals ────────────────────────────────────────────── */
function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal.open) modal.showModal();
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal.open) modal.close();
}

/* ── Toast ─────────────────────────────────────────────── */
function showToast(msg, isError = false) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.style.borderColor = isError ? "var(--danger)" : "var(--accent1)";
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3200);
}

/* ── API Helper ────────────────────────────────────────── */
async function apiFetch(url, method = "GET", body = null) {
    if (method !== "GET" && !apiCsrfToken) {
        const tokenResponse = await fetch("/api/auth/csrf", { credentials: "same-origin" });
        const tokenData = await tokenResponse.json();
        if (!tokenResponse.ok || !tokenData.csrf_token) {
            throw new Error("Unable to start a secure session.");
        }
        apiCsrfToken = tokenData.csrf_token;
    }
    const opts = {
        method,
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            ...(apiCsrfToken ? { "X-CSRF-Token": apiCsrfToken } : {})
        }
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    if (res.status === 401) {
        window.location.href = "/login";
        throw new Error("Authentication required");
    }
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json();
}

async function logout() {
    try {
        await apiFetch("/api/auth/logout", "POST", {});
        window.location.href = "/login";
    } catch (error) {
        showRequestError("Error logging out", error);
    }
}

/* ── Utility Helpers ───────────────────────────────────── */
function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}

function setWidth(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.inlineSize = `${Math.max(pct, 0)}%`;
}

function escHtml(str) {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(str || ""));
    return div.innerHTML;
}

function escAttr(str) {
    return (str || "").replaceAll("'", String.raw`\x27`).replaceAll('"', "&quot;");
}

function showRequestError(action, error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`${action}:`, error);
    showToast(`❌ ${action}: ${detail}`, true);
}

function formatHour(h) {
    if (h === 0) return "12:00 AM";
    if (h < 12) return `${h}:00 AM`;
    if (h === 12) return "12:00 PM";
    return `${h - 12}:00 PM`;
}

function formatDateTime(iso) {
    if (!iso) return "—";
    try {
        const d = new Date(iso);
        return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    } catch { return iso; }
}
