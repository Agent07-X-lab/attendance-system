# Smart Attendance System

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)

A full-stack, open-source **Smart Attendance System** built with **React**, **Vite**, **Python Flask**, **SQLite**, **OpenCV**, and **DeepFace (SFace ONNX)**.

## Features
- **Admin Authentication & Multi-Admin Management:** Token-based admin login (12-hour signed tokens), in-app password change, and staff/admin account creation & deletion.
- **Admin Dashboard:** Real-time KPI cards, today's attendance rate, Auto vs. Manual counts, 7-day trend chart, department breakdown, and recent activity feed.
- **Student Registration & Management:** Create, search, edit, and delete students with duplicate ID/email protection.
- **Face Enrollment:** Live browser webcam capture (or photo upload fallback), OpenCV single-face validation, and SFace 128-D embeddings stored in SQLite with model version tracking.
- **Automatic Webcam Attendance:** Single-click scan or 3-second Auto-Scan mode, cosine distance matching (`<= 0.593`), aligned live bounding-box overlay, optional audio chime, and duplicate-per-day prevention.
- **Manual Attendance Fallback:** Date-wise roster to mark/override `Present`, `Late`, or `Absent`, clear individual records, or bulk-mark remaining unmarked students as `Absent`.
- **Reports & History:** Filter by exact date, date range, department, status, or student search; switch between **Detailed Logs** and **Student Percentage Summary**; **Print / Save PDF**; and **Export CSV**.
- **Modern Responsive UI:** Light / Dark theme toggle persisted in `localStorage`.

## Folder Structure
```text
Smart Attendance System/
├── .github/workflows/ci.yml   # GitHub Actions CI (frontend lint/build + backend syntax)
├── backend/
│   ├── face_data/             # Enrolled student photos (gitignored)
│   ├── instance/              # SQLite DB & secret key (gitignored)
│   ├── tests/test_api.py      # Automated unittest API suite
│   ├── .env.example           # Backend environment variable template
│   ├── app.py                 # Flask REST API server
│   ├── database.py            # SQLite connection, migrations & default admin seed
│   ├── face_utils.py          # OpenCV + DeepFace (SFace) enrollment & recognition
│   ├── requirements.txt       # Python dependencies
│   └── wsgi.py                # Production WSGI entrypoint (Gunicorn / Waitress)
├── frontend/
│   ├── src/
│   │   ├── components/        # Dashboard, Students, Enroll, Attendance, Manual, Reports, Account, Login
│   │   ├── App.css
│   │   ├── App.jsx
│   │   ├── config.js          # API base URL (VITE_API_BASE_URL) & auth fetch helper
│   │   ├── index.css          # Theme variables (light & dark mode)
│   │   └── main.jsx
│   ├── .env.example           # Frontend environment variable template
│   ├── index.html
│   ├── package.json
│   └── vite.config.js         # Dev server configured on port 5174
├── .gitignore
├── CONTRIBUTING.md
├── LICENSE                    # MIT License
├── README.md
└── start_app.bat              # One-click Windows launcher
```

## Quick Start (Local Development)

### Prerequisites
- Python 3.11+ (tested on Python 3.13)
- Node.js 20+ and npm

### 1. Backend Setup
**Windows (PowerShell):**
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python app.py
```
The Flask API runs at `http://127.0.0.1:5000`.
*(On first startup, DeepFace caches the ~39 MB `SFace` ONNX weights in `~/.deepface/weights`.)*

### 2. Frontend Setup
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open **`http://localhost:5174`** in your browser.

**Windows Shortcut:** Double-click `start_app.bat` to launch both servers and open the browser automatically.

### Default Login
- **Username:** `admin`
- **Password:** `admin123`

> **Security Note:** Change the default password immediately under the **Account** tab (and set `FLASK_SECRET_KEY` and `CORS_ORIGINS` before deploying publicly).

## Environment Variables
Copy `.env.example` to `.env` in `backend/` and/or `frontend/` to customize settings:

| Side | Variable | Default | Purpose |
| --- | --- | --- | --- |
| Backend | `HOST` | `127.0.0.1` | Bind address |
| Backend | `PORT` | `5000` | Server port |
| Backend | `FLASK_DEBUG` | `false` | Enable Flask debug reloader |
| Backend | `FLASK_SECRET_KEY` | *(auto-generated)* | Secret key for signing auth tokens |
| Backend | `CORS_ORIGINS` | `http://localhost:5174,...` | Comma-separated allowed frontend origins |
| Frontend | `VITE_API_BASE_URL` | `http://127.0.0.1:5000/api` | Backend API base URL |

## Production Deployment
- **Frontend:** Build static assets with `cd frontend && npm run build` and serve `frontend/dist/` via Nginx, Vercel, Netlify, or any static host.
- **Backend:** Serve `wsgi:app` using a production WSGI server instead of Flask's dev server:
  - **Linux / macOS:** `pip install gunicorn && gunicorn -w 1 -b 0.0.0.0:5000 wsgi:app`
  - **Windows:** `pip install waitress && waitress-serve --listen=0.0.0.0:5000 wsgi:app`
  - *(Use 1 worker or a shared DB if scaling beyond SQLite.)*

## API Reference
| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Backend health check |
| `POST /api/auth/login` | Public | Sign in and receive signed token |
| `GET /api/auth/me` | Admin | Verify active session |
| `POST /api/auth/change-password` | Admin | Update current admin's password |
| `GET / POST /api/admins` | Admin | List or create admin/staff accounts |
| `DELETE /api/admins/<id>` | Admin | Delete an admin/staff account |
| `GET / POST /api/students` | Admin | List/search or register students |
| `PUT / DELETE /api/students/<id>` | Admin | Update or delete a student |
| `POST /api/students/<id>/enroll-face` | Admin | Enroll/re-enroll face photo & embedding |
| `GET /api/students/<id>/face-image` | Admin | Serve enrolled face photo preview |
| `POST /api/attendance/recognize` | Admin | Recognize face(s) and mark `Present` (`Auto`) |
| `GET /api/attendance/today` | Admin | Today's attendance log |
| `GET /api/attendance/by-date` | Admin | All students + status for a specific date |
| `POST /api/attendance/manual` | Admin | Mark/override `Present`, `Late`, or `Absent` |
| `POST /api/attendance/mark-remaining-absent` | Admin | Bulk-mark unmarked students `Absent` |
| `DELETE /api/attendance/<id>` | Admin | Clear a single attendance record |
| `GET /api/dashboard/stats` | Admin | KPIs, 7-day trend, department breakdown |
| `GET /api/attendance/history` | Admin | Filtered attendance logs |
| `GET /api/attendance/student-summary` | Admin | Per-student attendance percentages |
| `GET /api/attendance/export` | Admin | Download filtered CSV report |

## Testing & Linting
```bash
# Backend API unit tests (isolated temp SQLite DB)
cd backend
python -m unittest discover -s tests -v

# Frontend lint & production build
cd frontend
npm run lint
npm run build
```

## Contributing & License
Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md).
Licensed under the [MIT License](LICENSE).
