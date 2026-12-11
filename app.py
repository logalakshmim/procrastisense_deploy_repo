import json
import os
import secrets
import shutil
import uuid
from datetime import datetime
from flask import Flask, request, jsonify, render_template, redirect, url_for, session
from flask_wtf.csrf import CSRFProtect, generate_csrf
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
app.secret_key = os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE=os.environ.get("SESSION_COOKIE_SAMESITE", "Lax"),
    SESSION_COOKIE_SECURE=os.environ.get("SESSION_COOKIE_SECURE", "false").lower() == "true",
)
csrf = CSRFProtect(app)
TASK_NOT_FOUND_ERROR = "Task not found"
# ─── Data file paths ────────────────────────────────────────────────────────
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_DIR = os.environ.get("DATA_DIR", DEFAULT_DATA_DIR)
os.makedirs(DATA_DIR, exist_ok=True)
for data_filename in (
    "tasks.json",
    "procrastination_log.json",
    "motivation_messages.json",
    "users.json",
):
    data_path = os.path.join(DATA_DIR, data_filename)
    if not os.path.exists(data_path):
        shutil.copyfile(os.path.join(DEFAULT_DATA_DIR, data_filename), data_path)
TASKS_FILE = os.path.join(DATA_DIR, "tasks.json")
LOG_FILE = os.path.join(DATA_DIR, "procrastination_log.json")
MOTIVATION_FILE = os.path.join(DATA_DIR, "motivation_messages.json")
USERS_FILE = os.path.join(DATA_DIR, "users.json")


# ─── File helpers ────────────────────────────────────────────────────────────
def read_json(path):
    with open(path, "r") as f:
        return json.load(f)

def write_json(path, data):
    with open(path, "w") as f:
        json.dump(data, f, indent=2)

def read_users():
    if not os.path.exists(USERS_FILE):
        write_json(USERS_FILE, [])
        return []
    return read_json(USERS_FILE)


# ─── Smart Reminder Logic ─────────────────────────────────────────────────────
def analyze_reminder_type(task):
    """Return 'friendly', 'firm', or 'strict' based on delay count & priority."""
    delay_count = task.get("delay_count", 0)
    priority = task.get("priority", "low")

    # Priority weight
    priority_weight = {"low": 0, "medium": 1, "high": 2}
    weight = priority_weight.get(priority, 0)

    effective_score = delay_count + weight

    if effective_score == 0:
        return "friendly"
    elif effective_score <= 2:
        return "firm"
    else:
        return "strict"


def get_reminder_message(task):
    """Generate reminder message based on reminder type."""
    rtype = analyze_reminder_type(task)
    title = task["title"]
    delay = task.get("delay_count", 0)
    due = task.get("due_date", "N/A")

    messages = {
        "friendly": f"👋 Hey! Just a gentle nudge — '{title}' is waiting for you. Due: {due}. You've got this!",
        "firm": f"⚠️ Attention needed! '{title}' has been delayed {delay} time(s). Due: {due}. Please prioritize this task.",
        "strict": f"🔴 URGENT! '{title}' has been delayed {delay} time(s) and is overdue! Due: {due}. Act NOW — no more postponing!"
    }
    return messages[rtype]


# ─── Dynamic Motivation Engine ────────────────────────────────────────────────
def get_dynamic_motivation():
    """Return a non-repetitive motivation message based on user activity level."""
    data = read_json(MOTIVATION_FILE)

    # Choose category based on activity
    tasks = read_json(TASKS_FILE)
    pending = [t for t in tasks if t["status"] == "pending"]
    delayed = [t for t in tasks if t["status"] == "delayed"]
    completed = [t for t in tasks if t["status"] == "completed"]

    # Determine tone
    if len(delayed) > len(pending):
        category = "stern"
    elif len(completed) > len(delayed):
        category = "energetic"
    else:
        category = "calm"

    # Avoid last shown category unless only one available
    last_cat = data.get("last_category", "calm")
    if category == last_cat:
        categories = ["energetic", "calm", "stern"]
        categories.remove(category)
        category = categories[len(completed) % 2]

    messages = data[category]
    last_idx = data.get("last_index", 0)
    idx = (last_idx + 1) % len(messages)
    message = messages[idx]

    # Save state
    data["last_category"] = category
    data["last_index"] = idx
    write_json(MOTIVATION_FILE, data)

    return {"message": message, "tone": category}


# ─── Behavior Insights Engine ─────────────────────────────────────────────────
def count_log_hours(log):
    hour_counts = {}
    for entry in log:
        hour = entry.get("hour_of_day", 12)
        hour_counts[str(hour)] = hour_counts.get(str(hour), 0) + 1
    return hour_counts


def get_peak_hour(hour_counts):
    if not hour_counts:
        return None
    peak = max(hour_counts, key=hour_counts.get)
    return int(peak)


def get_top_reasons(log):
    reason_counts = {}
    for entry in log:
        reason = entry.get("reason", "Unspecified")
        reason_counts[reason] = reason_counts.get(reason, 0) + 1
    top_reasons = sorted(reason_counts.items(), key=lambda x: x[1], reverse=True)[:5]
    return [{"reason": reason, "count": count} for reason, count in top_reasons]


def get_priority_breakdown(delayed):
    priority_breakdown = {"high": 0, "medium": 0, "low": 0}
    for t in delayed:
        p = t.get("priority", "low")
        priority_breakdown[p] = priority_breakdown.get(p, 0) + 1
    return priority_breakdown


def get_completion_streak(completed):
    streak = 0
    if completed:
        sorted_completed = sorted(completed, key=lambda t: t.get("completed_at") or "", reverse=True)
        today = datetime.now().date()
        for t in sorted_completed:
            if t.get("completed_at"):
                try:
                    d = datetime.fromisoformat(t["completed_at"]).date()
                    diff = (today - d).days
                    if diff <= streak + 1:
                        streak = max(streak, diff + 1)
                except (TypeError, ValueError):
                    continue
    return streak


def generate_insights():
    """Analyse procrastination log and return behavioral insights."""
    log = read_json(LOG_FILE)
    tasks = read_json(TASKS_FILE)

    total_tasks = len(tasks)
    completed = [t for t in tasks if t["status"] == "completed"]
    delayed = [t for t in tasks if t["status"] == "delayed"]
    pending = [t for t in tasks if t["status"] == "pending"]
    completion_rate = round((len(completed) / total_tasks * 100) if total_tasks else 0, 1)
    hour_counts = count_log_hours(log)

    return {
        "total_tasks": total_tasks,
        "completed": len(completed),
        "delayed": len(delayed),
        "pending": len(pending),
        "completion_rate": completion_rate,
        "total_delays_logged": len(log),
        "peak_procrastination_hour": get_peak_hour(hour_counts),
        "top_reasons": get_top_reasons(log),
        "priority_delay_breakdown": get_priority_breakdown(delayed),
        "completion_streak": get_completion_streak(completed),
        "hour_distribution": hour_counts
    }


# ─── Priority Alert Level ─────────────────────────────────────────────────────
def priority_alert_level(task):
    priority = task.get("priority", "low")
    delay_count = task.get("delay_count", 0)
    if priority == "high" and delay_count >= 2:
        return "critical"
    elif priority == "high" or delay_count >= 3:
        return "high"
    elif priority == "medium" and delay_count >= 1:
        return "medium"
    return "normal"


# ─── API Routes ───────────────────────────────────────────────────────────────

@app.before_request
def require_login_for_api():
    public_api_paths = {
        "/api/auth/csrf",
        "/api/auth/login",
        "/api/auth/session",
        "/api/auth/signup",
    }
    if request.path.startswith("/api/") and request.path not in public_api_paths and not session.get("user"):
        return jsonify({"error": "Authentication required"}), 401


@app.route("/healthz", methods=["GET"])
def health_check():
    return jsonify({"status": "ok"})


@app.route("/api/auth/csrf", methods=["GET"])
def get_csrf_token():
    return jsonify({"csrf_token": generate_csrf()})


@app.route("/api/auth/session", methods=["GET"])
def get_auth_session():
    return jsonify({"user": session.get("user")})


@app.route("/api/auth/login", methods=["POST"])
def api_login():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not username or not password:
        return jsonify({"error": "Please enter both username and password."}), 400

    users = read_users()
    user = next((u for u in users if u.get("username", "").lower() == username.lower()), None)
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Invalid username or password."}), 401

    session["user"] = user["username"]
    session["user_id"] = user["id"]
    return jsonify({"user": user["username"]})


@app.route("/api/auth/signup", methods=["POST"])
def api_signup():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    confirm_password = data.get("confirm_password") or ""

    if len(username) < 3:
        return jsonify({"error": "Username must be at least 3 characters."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400
    if password != confirm_password:
        return jsonify({"error": "Passwords do not match."}), 400

    users = read_users()
    if any(u.get("username", "").lower() == username.lower() for u in users):
        return jsonify({"error": "Username already exists. Please sign in or choose another."}), 409

    users.append({
        "id": str(uuid.uuid4()),
        "username": username,
        "password_hash": generate_password_hash(password),
        "created_at": datetime.now().isoformat()
    })
    write_json(USERS_FILE, users)
    return jsonify({"message": "Account created successfully."}), 201


@app.route("/api/auth/logout", methods=["POST"])
def api_logout():
    session.pop("user", None)
    session.pop("user_id", None)
    return jsonify({"message": "Logged out successfully."})


@app.route("/", methods=["GET"])
def index():
    if not session.get("user"):
        return redirect(url_for("login"))
    return render_template("index.html")


# GET /api/tasks — list all tasks
@app.route("/api/tasks", methods=["GET"])
def get_tasks():
    tasks = read_json(TASKS_FILE)
    status_filter = request.args.get("status")
    priority_filter = request.args.get("priority")
    if status_filter:
        tasks = [t for t in tasks if t["status"] == status_filter]
    if priority_filter:
        tasks = [t for t in tasks if t["priority"] == priority_filter]

    # Enrich each task with reminder info
    enriched = []
    for t in tasks:
        t["reminder_type"] = analyze_reminder_type(t)
        t["reminder_message"] = get_reminder_message(t)
        t["alert_level"] = priority_alert_level(t)
        enriched.append(t)

    # Sort: high priority first, then by due date
    priority_order = {"high": 0, "medium": 1, "low": 2}
    enriched.sort(key=lambda x: (priority_order.get(x["priority"], 2), x.get("due_date", "")))
    return jsonify(enriched)


# POST /api/tasks — create a new task
@app.route("/api/tasks", methods=["POST"])
def create_task():
    data = request.get_json()
    start_time = data.get("start_time", "")
    end_time = data.get("end_time", "")
    if start_time:
        try:
            datetime.fromisoformat(start_time)
        except ValueError:
            return jsonify({"error": "Invalid start time"}), 400
    if end_time:
        try:
            end_datetime = datetime.fromisoformat(end_time)
            if start_time and end_datetime <= datetime.fromisoformat(start_time):
                return jsonify({"error": "End time must be after start time"}), 400
        except ValueError:
            return jsonify({"error": "Invalid end time"}), 400
    tasks = read_json(TASKS_FILE)
    new_task = {
        "id": str(uuid.uuid4()),
        "title": data.get("title", "Untitled Task"),
        "description": data.get("description", ""),
        "due_date": data.get("due_date", ""),
        "start_time": start_time,
        "end_time": end_time,
        "priority": data.get("priority", "medium"),
        "status": "pending",
        "created_at": datetime.now().isoformat(),
        "completed_at": None,
        "delay_count": 0
    }
    tasks.append(new_task)
    write_json(TASKS_FILE, tasks)
    return jsonify(new_task), 201


# PUT /api/tasks/<id> — update task (complete, delay, edit)
@app.route("/api/tasks/<task_id>", methods=["PUT"])
def update_task(task_id):
    data = request.get_json()
    tasks = read_json(TASKS_FILE)
    for task in tasks:
        if task["id"] == task_id:
            update_task_record(task, data)
            write_json(TASKS_FILE, tasks)
            task["reminder_type"] = analyze_reminder_type(task)
            task["alert_level"] = priority_alert_level(task)
            return jsonify(task)
    return jsonify({"error": TASK_NOT_FOUND_ERROR}), 404


def update_task_record(task, data):
    action = data.get("action")
    if action == "complete":
        task["status"] = "completed"
        task["completed_at"] = datetime.now().isoformat()
    elif action == "delay":
        task["status"] = "delayed"
        task["delay_count"] = task.get("delay_count", 0) + 1
    else:
        fields = ["title", "description", "due_date", "start_time", "end_time", "priority", "status"]
        for field in fields:
            if field in data:
                task[field] = data[field]


# DELETE /api/tasks/<id>
@app.route("/api/tasks/<task_id>", methods=["DELETE"])
def delete_task(task_id):
    tasks = read_json(TASKS_FILE)
    original_len = len(tasks)
    tasks = [t for t in tasks if t["id"] != task_id]
    if len(tasks) == original_len:
        return jsonify({"error": TASK_NOT_FOUND_ERROR}), 404
    write_json(TASKS_FILE, tasks)
    return jsonify({"message": "Task deleted successfully"})


# POST /api/delay — log a procrastination event
@app.route("/api/delay", methods=["POST"])
def log_delay():
    data = request.get_json()
    task_id = data.get("task_id")
    reason = data.get("reason", "No reason provided")

    # Find task
    tasks = read_json(TASKS_FILE)
    task = next((t for t in tasks if t["id"] == task_id), None)
    if not task:
        return jsonify({"error": TASK_NOT_FOUND_ERROR}), 404

    # Update task status
    task["status"] = "delayed"
    task["delay_count"] = task.get("delay_count", 0) + 1
    write_json(TASKS_FILE, tasks)

    # Log the event
    log = read_json(LOG_FILE)
    now = datetime.now()
    log_entry = {
        "id": str(uuid.uuid4()),
        "task_id": task_id,
        "task_title": task["title"],
        "reason": reason,
        "timestamp": now.isoformat(),
        "hour_of_day": now.hour,
        "delay_number": task["delay_count"]
    }
    log.append(log_entry)
    write_json(LOG_FILE, log)

    return jsonify({
        "message": "Delay logged successfully",
        "log_entry": log_entry,
        "new_reminder_type": analyze_reminder_type(task),
        "new_reminder_message": get_reminder_message(task),
        "new_alert_level": priority_alert_level(task)
    }), 201


# GET /api/insights — behavior analytics
@app.route("/api/insights", methods=["GET"])
def get_insights():
    return jsonify(generate_insights())


# GET /api/reminder/<id> — smart reminder for a specific task
@app.route("/api/reminder/<task_id>", methods=["GET"])
def get_reminder(task_id):
    tasks = read_json(TASKS_FILE)
    task = next((t for t in tasks if t["id"] == task_id), None)
    if not task:
        return jsonify({"error": TASK_NOT_FOUND_ERROR}), 404
    return jsonify({
        "task_id": task_id,
        "reminder_type": analyze_reminder_type(task),
        "reminder_message": get_reminder_message(task),
        "alert_level": priority_alert_level(task)
    })


# GET /api/motivation — dynamic motivation message
@app.route("/api/motivation", methods=["GET"])
def get_motivation():
    return jsonify(get_dynamic_motivation())


# GET /api/log — view procrastination log
@app.route("/api/log", methods=["GET"])
def get_log():
    log = read_json(LOG_FILE)
    log_sorted = sorted(log, key=lambda x: x.get("timestamp", ""), reverse=True)
    return jsonify(log_sorted[:50])  # Last 50 entries


# ─── Run ──────────────────────────────────────────────────────────────────────
@app.route("/signup", methods=["GET", "POST"])
def signup():
    if session.get("user"):
        return redirect(url_for("index"))
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        confirm_password = request.form.get("confirm_password") or ""

        if len(username) < 3:
            return render_template("signup.html", error="Username must be at least 3 characters.", username=username), 400
        if len(password) < 6:
            return render_template("signup.html", error="Password must be at least 6 characters.", username=username), 400
        if password != confirm_password:
            return render_template("signup.html", error="Passwords do not match.", username=username), 400

        users = read_users()
        if any(u.get("username", "").lower() == username.lower() for u in users):
            return render_template("signup.html", error="Username already exists. Please sign in or choose another.", username=username), 409

        users.append({
            "id": str(uuid.uuid4()),
            "username": username,
            "password_hash": generate_password_hash(password),
            "created_at": datetime.now().isoformat()
        })
        write_json(USERS_FILE, users)
        return redirect(url_for("login", created=1))

    return render_template("signup.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if session.get("user"):
        return redirect(url_for("index"))
    created = bool(request.args.get("created"))
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        if not username or not password:
            return render_template("login.html", error="Please enter both username and password.", username=username), 401

        users = read_users()
        user = next((u for u in users if u.get("username", "").lower() == username.lower()), None)
        if not user or not check_password_hash(user["password_hash"], password):
            return render_template("login.html", error="Invalid username or password.", username=username), 401

        session["user"] = user["username"]
        session["user_id"] = user["id"]
        return redirect(url_for("index"))
    return render_template("login.html", created=created)

@app.route("/logout", methods=["GET"])
def logout():
    session.pop("user", None)
    session.pop("user_id", None)
    return redirect(url_for("login"))

if __name__ == "__main__":
    app.run(debug=False, port=5000)
