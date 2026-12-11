# ProcrastiSense – Setup & Run Guide

## Prerequisites
- **Python 3.8+** installed ([Download here](https://www.python.org/downloads/))
- During install, check ✅ **"Add Python to PATH"**

## Quick Start

### 1. Install dependencies
Open a terminal in the project folder and run:
```powershell
pip install -r requirements.txt
```
Or if pip is not found:
```powershell
python -m pip install -r requirements.txt
```

### 2. Start the server
```powershell
python app.py
```

### 3. Open in browser
Navigate to: **http://127.0.0.1:5000**

---

## Project Structure
```
procrastination-analyzer/
├── app.py                          # Flask backend server
├── requirements.txt                # Dependencies
├── render.yaml                     # Render backend configuration
├── frontend/                       # Static Vercel frontend
├── data/
│   ├── users.json                  # Account storage
│   ├── tasks.json                  # Task storage
│   ├── procrastination_log.json    # Delay event log
│   └── motivation_messages.json    # Quote pool
├── static/
│   ├── css/style.css               # Styling
│   └── js/app.js                   # Frontend logic
└── templates/
    ├── index.html                  # Flask-rendered dashboard
    ├── login.html
    └── signup.html
```

## Features
| Feature | Description |
|---|---|
| **Task Management** | Create tasks with title, description, due date & priority |
| **Delay Logging** | Pick a reason when postponing a task |
| **Smart Reminders** | Friendly → Firm → Strict based on delay count & priority |
| **Dynamic Motivation** | Tone shifts based on your activity (energetic/calm/stern) |
| **Behaviour Insights** | Peak procrastination hour, top reasons, priority breakdown |
| **Activity Log** | Full history of all delay events |

## Deployment preparation

The Flask application remains the backend and continues to serve the original Jinja pages locally. The separate `frontend/` directory contains static copies of the existing screens for Vercel. Its login/signup flows call Flask's API authentication endpoints; the existing server-rendered login/signup routes remain available.

### Render backend

The root `render.yaml` configures the Flask app with Gunicorn and exposes `/healthz` for health checks. Render generates `FLASK_SECRET_KEY`; do not replace it with a committed value. The session cookie is configured as secure for HTTPS.

The app currently stores accounts, tasks, and activity logs in JSON files under `data/`. The Render blueprint configures a 1 GB persistent disk mounted at `/var/data` and uses the `starter` plan; Render may charge for these resources. On first startup, missing files on the disk are seeded from the bundled `data/` files without overwriting existing disk data. Back up the JSON files before deployment and review Render's current pricing before creating the service.

The current task and activity JSON files are shared by all authenticated accounts; login does not isolate a user's records. This is existing application behavior. Do not expose the app to public signups until you decide whether shared records are acceptable or approve a per-user data change.

### Vercel frontend

Create a Vercel project using `frontend/` as its Root Directory and no build command. After the Render service is deployed, replace `REPLACE_WITH_RENDER_SERVICE` in `frontend/vercel.json` with the Render service hostname, then deploy Vercel. The rewrite proxies `/api/*` through the Vercel origin, so the browser uses same-origin requests and CORS is not needed for this setup. Do not point the rewrite directly at a user-supplied URL.

### GitHub and data safety

The source folder must be in its own Git repository before connecting either service. This local checkout currently resolves Git to an enclosing home-directory repository, not a dedicated project repository; do not connect it. Use a private GitHub repository, review the staged files, and never commit `.env` files, API keys, or other credentials. The existing JSON files include application account/task data; keep the repository private and make a separate backup before deployment.

### Deployment order

1. Create a dedicated private GitHub repository containing this project and its existing `data/` JSON files so the disk can be seeded on first startup.
2. Connect that repository to Render and deploy the backend using `render.yaml`.
3. Confirm the Render `/healthz` endpoint responds successfully.
4. Update the Vercel rewrite with the actual Render hostname.
5. Connect the same repository to Vercel with Root Directory `frontend/`, then deploy.
6. Test signup/login, dashboard loading, task create/update/delete, delay logging, insights, motivation, and logout.

Do not expose a Render or Vercel secret in frontend code. If you later choose direct cross-origin API calls instead of the Vercel rewrite, credentialed CORS and additional cookie/CSRF configuration will be required.
