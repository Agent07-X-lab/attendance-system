import csv
from datetime import datetime, timedelta
from functools import wraps
import io
import json
import os
import secrets
import sqlite3
from flask import Flask, Response, jsonify, request, send_file
from flask_cors import CORS
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

import database
from database import get_db_connection, init_db
from face_utils import (
    MODEL_NAME,
    enroll_student_face,
    get_student_face_path,
    start_background_warmup,
)

app = Flask(__name__)
cors_origins_env = os.environ.get(
    "CORS_ORIGINS",
    "http://localhost:5174,http://127.0.0.1:5174,http://localhost:5173,http://127.0.0.1:5173",
)
cors_origins = [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]
CORS(app, origins=cors_origins)


@app.after_request
def add_security_headers(response):
    """Attach standard security headers to every API response."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

init_db()

STUDENT_COLUMNS = "id, student_id, name, email, department, face_enrolled, embedding_model, created_at"
VALID_ATTENDANCE_STATUSES = {"Present", "Late", "Absent"}
TOKEN_MAX_AGE_SECONDS = 60 * 60 * 12  # 12 hours


def get_serializer():
    """Return a token serializer backed by a persistent secret key."""
    secret_key = os.environ.get("FLASK_SECRET_KEY")
    if not secret_key:
        os.makedirs(database.INSTANCE_DIR, exist_ok=True)
        secret_path = os.path.join(database.INSTANCE_DIR, "secret.key")
        if os.path.exists(secret_path):
            with open(secret_path, "r", encoding="utf-8") as f:
                secret_key = f.read().strip()
        if not secret_key:
            secret_key = secrets.token_hex(32)
            with open(secret_path, "w", encoding="utf-8") as f:
                f.write(secret_key)
    return URLSafeTimedSerializer(secret_key, salt="smart-attendance-auth")


def generate_auth_token(admin_row):
    return get_serializer().dumps({
        "admin_id": admin_row["id"],
        "username": admin_row["username"],
    })


def verify_auth_token(token):
    if not token:
        return None
    try:
        return get_serializer().loads(token, max_age=TOKEN_MAX_AGE_SECONDS)
    except (BadSignature, SignatureExpired):
        return None


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        token = ""
        if auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1].strip()
        if not token:
            token = request.args.get("token", "").strip()

        admin_data = verify_auth_token(token)
        if not admin_data:
            return jsonify({"error": "Authentication required. Please log in."}), 401

        request.admin = admin_data
        return fn(*args, **kwargs)

    return wrapper


def build_history_query(args):
    """Build parameterized SQL WHERE clause and params for attendance history/reports."""
    conditions = []
    params = []

    exact_date = args.get("date", "").strip()
    start_date = args.get("start_date", "").strip()
    end_date = args.get("end_date", "").strip()
    department = args.get("department", "").strip()
    status = args.get("status", "").strip()
    search = args.get("search", "").strip()

    if exact_date:
        conditions.append("a.date = ?")
        params.append(exact_date)
    else:
        if start_date:
            conditions.append("a.date >= ?")
            params.append(start_date)
        if end_date:
            conditions.append("a.date <= ?")
            params.append(end_date)

    if department:
        conditions.append("s.department = ?")
        params.append(department)

    if status in VALID_ATTENDANCE_STATUSES:
        conditions.append("a.status = ?")
        params.append(status)

    if search:
        like_q = f"%{search}%"
        conditions.append("(s.student_id LIKE ? OR s.name LIKE ? OR s.department LIKE ?)")
        params.extend([like_q, like_q, like_q])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    return where_sql, params


@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({
        "status": "ok",
        "message": "Smart Attendance System backend is running!"
    })


# -------------------- ADMIN AUTHENTICATION --------------------

@app.route("/api/auth/login", methods=["POST"])
def login_admin():
    data = request.get_json() or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    if not username or not password:
        return jsonify({"error": "Username and password are required."}), 400

    conn = get_db_connection()
    try:
        admin = conn.execute(
            "SELECT id, username, password_hash FROM admins WHERE username = ?",
            (username,),
        ).fetchone()

        if not admin or not check_password_hash(admin["password_hash"], password):
            return jsonify({"error": "Invalid username or password."}), 401

        token = generate_auth_token(admin)
        return jsonify({
            "token": token,
            "admin": {"id": admin["id"], "username": admin["username"]},
        }), 200
    finally:
        conn.close()


@app.route("/api/auth/me", methods=["GET"])
@require_admin
def get_current_admin():
    return jsonify({
        "admin": {
            "id": request.admin["admin_id"],
            "username": request.admin["username"],
        }
    }), 200


@app.route("/api/auth/change-password", methods=["POST"])
@require_admin
def change_admin_password():
    data = request.get_json() or {}
    current_password = str(data.get("current_password", ""))
    new_password = str(data.get("new_password", ""))

    if not current_password or not new_password:
        return jsonify({"error": "Current and new passwords are required."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters."}), 400

    conn = get_db_connection()
    try:
        admin = conn.execute(
            "SELECT id, password_hash FROM admins WHERE id = ?",
            (request.admin["admin_id"],),
        ).fetchone()
        if not admin or not check_password_hash(admin["password_hash"], current_password):
            return jsonify({"error": "Current password is incorrect."}), 400

        conn.execute(
            "UPDATE admins SET password_hash = ? WHERE id = ?",
            (generate_password_hash(new_password), admin["id"]),
        )
        conn.commit()
        return jsonify({"message": "Password updated successfully!"}), 200
    finally:
        conn.close()


@app.route("/api/admins", methods=["GET"])
@require_admin
def list_admins():
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT id, username, created_at FROM admins ORDER BY id ASC"
        ).fetchall()
        return jsonify({"admins": [dict(row) for row in rows]}), 200
    finally:
        conn.close()


@app.route("/api/admins", methods=["POST"])
@require_admin
def create_admin():
    data = request.get_json() or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    if len(username) < 3:
        return jsonify({"error": "Username must be at least 3 characters."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400

    created_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_db_connection()
    try:
        cursor = conn.execute(
            """
            INSERT INTO admins (username, password_hash, created_at)
            VALUES (?, ?, ?)
            """,
            (username, generate_password_hash(password), created_at),
        )
        conn.commit()

        new_admin = conn.execute(
            "SELECT id, username, created_at FROM admins WHERE id = ?",
            (cursor.lastrowid,),
        ).fetchone()
        return jsonify({
            "message": f"Admin account '{username}' created successfully!",
            "admin": dict(new_admin),
        }), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "An admin with that username already exists."}), 409
    finally:
        conn.close()


@app.route("/api/admins/<int:admin_id>", methods=["DELETE"])
@require_admin
def delete_admin(admin_id):
    if admin_id == request.admin["admin_id"]:
        return jsonify({"error": "You cannot delete your own currently signed-in account."}), 400

    conn = get_db_connection()
    try:
        target = conn.execute(
            "SELECT id FROM admins WHERE id = ?", (admin_id,)
        ).fetchone()
        if not target:
            return jsonify({"error": "Admin account not found."}), 404

        total_admins = conn.execute("SELECT COUNT(*) FROM admins").fetchone()[0]
        if total_admins <= 1:
            return jsonify({"error": "Cannot delete the last remaining admin account."}), 400

        conn.execute("DELETE FROM admins WHERE id = ?", (admin_id,))
        conn.commit()
        return jsonify({"message": "Admin account deleted successfully!"}), 200
    finally:
        conn.close()


# -------------------- STUDENT MANAGEMENT --------------------

@app.route("/api/students", methods=["GET"])
@require_admin
def get_students():
    search = request.args.get("search", "").strip()
    conn = get_db_connection()
    try:
        if search:
            like_query = f"%{search}%"
            rows = conn.execute(
                f"""
                SELECT {STUDENT_COLUMNS} FROM students
                WHERE student_id LIKE ? OR name LIKE ? OR email LIKE ? OR department LIKE ?
                ORDER BY id DESC
                """,
                (like_query, like_query, like_query, like_query),
            ).fetchall()
        else:
            rows = conn.execute(
                f"SELECT {STUDENT_COLUMNS} FROM students ORDER BY id DESC"
            ).fetchall()

        return jsonify({"students": [dict(row) for row in rows]}), 200
    finally:
        conn.close()


@app.route("/api/students", methods=["POST"])
@require_admin
def create_student():
    data = request.get_json() or {}

    student_id = str(data.get("student_id", "")).strip()
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip()
    department = str(data.get("department", "")).strip()

    if not all([student_id, name, email, department]):
        return jsonify({
            "error": "All fields (Student ID, Name, Email, Department) are required."
        }), 400

    created_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_db_connection()
    try:
        cursor = conn.execute(
            """
            INSERT INTO students (student_id, name, email, department, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (student_id, name, email, department, created_at),
        )
        conn.commit()

        new_student = conn.execute(
            f"SELECT {STUDENT_COLUMNS} FROM students WHERE id = ?",
            (cursor.lastrowid,),
        ).fetchone()
        return jsonify({
            "message": "Student registered successfully!",
            "student": dict(new_student),
        }), 201
    except sqlite3.IntegrityError:
        return jsonify({
            "error": "A student with that Student ID or Email already exists."
        }), 409
    finally:
        conn.close()


@app.route("/api/students/<int:id>", methods=["PUT"])
@require_admin
def update_student(id):
    data = request.get_json() or {}

    student_id = str(data.get("student_id", "")).strip()
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip()
    department = str(data.get("department", "")).strip()

    if not all([student_id, name, email, department]):
        return jsonify({
            "error": "All fields (Student ID, Name, Email, Department) are required."
        }), 400

    conn = get_db_connection()
    try:
        existing = conn.execute(
            f"SELECT {STUDENT_COLUMNS} FROM students WHERE id = ?", (id,)
        ).fetchone()
        if not existing:
            return jsonify({"error": "Student not found."}), 404

        conn.execute(
            """
            UPDATE students
            SET student_id = ?, name = ?, email = ?, department = ?
            WHERE id = ?
            """,
            (student_id, name, email, department, id),
        )
        conn.commit()

        updated = conn.execute(
            f"SELECT {STUDENT_COLUMNS} FROM students WHERE id = ?", (id,)
        ).fetchone()
        return jsonify({
            "message": "Student updated successfully!",
            "student": dict(updated),
        }), 200
    except sqlite3.IntegrityError:
        return jsonify({
            "error": "Another student already uses that Student ID or Email."
        }), 409
    finally:
        conn.close()


@app.route("/api/students/<int:id>", methods=["DELETE"])
@require_admin
def delete_student(id):
    conn = get_db_connection()
    try:
        cursor = conn.execute("DELETE FROM students WHERE id = ?", (id,))
        conn.commit()

        if cursor.rowcount == 0:
            return jsonify({"error": "Student not found."}), 404

        face_path = get_student_face_path(id)
        if os.path.exists(face_path):
            os.remove(face_path)

        return jsonify({"message": "Student deleted successfully!"}), 200
    finally:
        conn.close()


# -------------------- FACE ENROLLMENT --------------------

@app.route("/api/students/<int:id>/enroll-face", methods=["POST"])
@require_admin
def enroll_face(id):
    data = request.get_json() or {}
    image_data = data.get("image")

    conn = get_db_connection()
    try:
        student = conn.execute(
            f"SELECT {STUDENT_COLUMNS} FROM students WHERE id = ?", (id,)
        ).fetchone()
        if not student:
            return jsonify({"error": "Student not found."}), 404

        embedding = enroll_student_face(image_data, id)

        conn.execute(
            """
            UPDATE students
            SET face_enrolled = 1, face_embedding = ?, embedding_model = ?
            WHERE id = ?
            """,
            (json.dumps(embedding), MODEL_NAME, id),
        )
        conn.commit()

        updated = conn.execute(
            f"SELECT {STUDENT_COLUMNS} FROM students WHERE id = ?", (id,)
        ).fetchone()
        return jsonify({
            "message": f"Face enrolled successfully for {updated['name']}!",
            "student": dict(updated),
        }), 200
    except ValueError as err:
        return jsonify({"error": str(err)}), 400
    finally:
        conn.close()


@app.route("/api/students/<int:id>/face-image", methods=["GET"])
@require_admin
def get_face_image(id):
    face_path = get_student_face_path(id)
    if not os.path.exists(face_path):
        return jsonify({"error": "No enrolled face image found."}), 404
    return send_file(face_path, mimetype="image/jpeg")


# -------------------- AUTOMATIC ATTENDANCE --------------------

@app.route("/api/attendance/recognize", methods=["POST"])
@require_admin
def recognize_attendance():
    data = request.get_json() or {}
    image_data = data.get("image")

    conn = get_db_connection()
    try:
        enrolled_rows = conn.execute(
            """
            SELECT id, student_id, name, department, face_embedding, embedding_model
            FROM students
            WHERE face_enrolled = 1 AND face_embedding IS NOT NULL
            """
        ).fetchall()

        if not enrolled_rows:
            return jsonify({
                "error": "No enrolled students found. Please enroll at least one student's face first."
            }), 400

        compatible_rows = [
            row for row in enrolled_rows
            if row["embedding_model"] in (None, MODEL_NAME)
        ]
        if not compatible_rows:
            return jsonify({
                "error": f"Enrolled faces were saved with an older model. Please re-enroll students using {MODEL_NAME}."
            }), 400

        enrolled_students = [dict(row) for row in compatible_rows]
        result = recognize_faces_from_image(image_data, enrolled_students)

        today_str = datetime.now().strftime("%Y-%m-%d")
        time_str = datetime.now().strftime("%H:%M:%S")

        marked_results = []
        for match in result["matches"]:
            existing = conn.execute(
                """
                SELECT id, time, status, method
                FROM attendance
                WHERE student_id = ? AND date = ?
                """,
                (match["id"], today_str),
            ).fetchone()

            if existing:
                marked_results.append({
                    **match,
                    "already_marked": True,
                    "marked_time": existing["time"],
                    "status": existing["status"],
                })
            else:
                conn.execute(
                    """
                    INSERT INTO attendance (student_id, date, time, status, method)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (match["id"], today_str, time_str, "Present", "Auto"),
                )
                conn.commit()
                marked_results.append({
                    **match,
                    "already_marked": False,
                    "marked_time": time_str,
                    "status": "Present",
                })

        return jsonify({
            "date": today_str,
            "faces_detected": result["faces_detected"],
            "recognized": marked_results,
            "unmatched_count": result["unmatched_count"],
            "unknown_boxes": result.get("unknown_boxes", []),
            "frame_size": result.get("frame_size"),
        }), 200
    except ValueError as err:
        return jsonify({"error": str(err)}), 400
    finally:
        conn.close()


@app.route("/api/attendance/today", methods=["GET"])
@require_admin
def get_today_attendance():
    today_str = datetime.now().strftime("%Y-%m-%d")
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT
                a.id,
                s.id AS student_db_id,
                s.student_id,
                s.name,
                s.department,
                a.date,
                a.time,
                a.status,
                a.method
            FROM attendance a
            INNER JOIN students s ON a.student_id = s.id
            WHERE a.date = ?
            ORDER BY a.id DESC
            """,
            (today_str,),
        ).fetchall()

        return jsonify({
            "date": today_str,
            "records": [dict(row) for row in rows],
        }), 200
    finally:
        conn.close()


# -------------------- MANUAL ATTENDANCE FALLBACK --------------------

@app.route("/api/attendance/by-date", methods=["GET"])
@require_admin
def get_attendance_by_date():
    date_str = request.args.get("date", "").strip() or datetime.now().strftime("%Y-%m-%d")
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD."}), 400

    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT
                s.id AS student_db_id,
                s.student_id,
                s.name,
                s.department,
                s.face_enrolled,
                a.id AS attendance_id,
                a.time,
                a.status,
                a.method
            FROM students s
            LEFT JOIN attendance a
                ON s.id = a.student_id AND a.date = ?
            ORDER BY s.name ASC
            """,
            (date_str,),
        ).fetchall()

        return jsonify({
            "date": date_str,
            "students": [dict(row) for row in rows],
        }), 200
    finally:
        conn.close()


@app.route("/api/attendance/manual", methods=["POST"])
@require_admin
def mark_manual_attendance():
    data = request.get_json() or {}
    student_db_id = data.get("student_db_id")
    date_str = str(data.get("date", "")).strip() or datetime.now().strftime("%Y-%m-%d")
    status = str(data.get("status", "")).strip()

    if not student_db_id:
        return jsonify({"error": "student_db_id is required."}), 400
    if status not in VALID_ATTENDANCE_STATUSES:
        return jsonify({"error": "Status must be Present, Late, or Absent."}), 400

    try:
        datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD."}), 400

    time_str = datetime.now().strftime("%H:%M:%S")
    conn = get_db_connection()
    try:
        student = conn.execute(
            "SELECT id, student_id, name FROM students WHERE id = ?",
            (student_db_id,),
        ).fetchone()
        if not student:
            return jsonify({"error": "Student not found."}), 404

        conn.execute(
            """
            INSERT INTO attendance (student_id, date, time, status, method)
            VALUES (?, ?, ?, ?, 'Manual')
            ON CONFLICT(student_id, date) DO UPDATE SET
                status = excluded.status,
                time = excluded.time,
                method = 'Manual'
            """,
            (student_db_id, date_str, time_str, status),
        )
        conn.commit()

        return jsonify({
            "message": f"Marked {student['name']} as {status} for {date_str}."
        }), 200
    finally:
        conn.close()


@app.route("/api/attendance/mark-remaining-absent", methods=["POST"])
@require_admin
def mark_remaining_absent():
    data = request.get_json() or {}
    date_str = str(data.get("date", "")).strip() or datetime.now().strftime("%Y-%m-%d")

    try:
        datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD."}), 400

    time_str = datetime.now().strftime("%H:%M:%S")
    conn = get_db_connection()
    try:
        unmarked = conn.execute(
            """
            SELECT id FROM students
            WHERE id NOT IN (
                SELECT student_id FROM attendance WHERE date = ?
            )
            """,
            (date_str,),
        ).fetchall()

        if not unmarked:
            return jsonify({
                "message": f"All students are already marked for {date_str}.",
                "count": 0,
            }), 200

        conn.executemany(
            """
            INSERT INTO attendance (student_id, date, time, status, method)
            VALUES (?, ?, ?, 'Absent', 'Manual')
            """,
            [(row["id"], date_str, time_str) for row in unmarked],
        )
        conn.commit()

        return jsonify({
            "message": f"Marked {len(unmarked)} remaining student(s) as Absent for {date_str}.",
            "count": len(unmarked),
        }), 200
    finally:
        conn.close()


@app.route("/api/attendance/<int:attendance_id>", methods=["DELETE"])
@require_admin
def delete_attendance_record(attendance_id):
    conn = get_db_connection()
    try:
        cursor = conn.execute(
            "DELETE FROM attendance WHERE id = ?", (attendance_id,)
        )
        conn.commit()
        if cursor.rowcount == 0:
            return jsonify({"error": "Attendance record not found."}), 404
        return jsonify({"message": "Attendance record cleared."}), 200
    finally:
        conn.close()


# -------------------- DASHBOARD & HISTORY REPORTS --------------------

@app.route("/api/dashboard/stats", methods=["GET"])
@require_admin
def get_dashboard_stats():
    today_str = datetime.now().strftime("%Y-%m-%d")
    conn = get_db_connection()
    try:
        total_students = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
        enrolled_faces = conn.execute(
            "SELECT COUNT(*) FROM students WHERE face_enrolled = 1"
        ).fetchone()[0]

        today_counts = conn.execute(
            """
            SELECT
                SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_count,
                SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) AS late_count,
                SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
                SUM(CASE WHEN method = 'Auto' THEN 1 ELSE 0 END) AS auto_count,
                SUM(CASE WHEN method = 'Manual' THEN 1 ELSE 0 END) AS manual_count
            FROM attendance
            WHERE date = ?
            """,
            (today_str,),
        ).fetchone()

        present_today = today_counts["present_count"] or 0
        late_today = today_counts["late_count"] or 0
        absent_today = today_counts["absent_count"] or 0
        auto_today = today_counts["auto_count"] or 0
        manual_today = today_counts["manual_count"] or 0

        attended_today = present_today + late_today
        attendance_rate = (
            round((attended_today / total_students) * 100, 1)
            if total_students > 0
            else 0.0
        )

        # Department breakdown for today
        dept_rows = conn.execute(
            """
            SELECT
                s.department,
                COUNT(s.id) AS total_students,
                SUM(CASE WHEN a.status IN ('Present', 'Late') THEN 1 ELSE 0 END) AS attended_today
            FROM students s
            LEFT JOIN attendance a
                ON s.id = a.student_id AND a.date = ?
            GROUP BY s.department
            ORDER BY total_students DESC
            """,
            (today_str,),
        ).fetchall()

        # Last 7 days attendance trend
        recent_trend = []
        today_dt = datetime.now().date()
        for offset in range(6, -1, -1):
            day = (today_dt - timedelta(days=offset)).strftime("%Y-%m-%d")
            day_row = conn.execute(
                """
                SELECT
                    SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_count,
                    SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END) AS late_count,
                    SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_count
                FROM attendance
                WHERE date = ?
                """,
                (day,),
            ).fetchone()
            recent_trend.append({
                "date": day,
                "present": day_row["present_count"] or 0,
                "late": day_row["late_count"] or 0,
                "absent": day_row["absent_count"] or 0,
            })

        recent_activity = conn.execute(
            """
            SELECT
                a.id,
                s.student_id,
                s.name,
                s.department,
                a.date,
                a.time,
                a.status,
                a.method
            FROM attendance a
            INNER JOIN students s ON a.student_id = s.id
            ORDER BY a.date DESC, a.time DESC, a.id DESC
            LIMIT 8
            """
        ).fetchall()

        return jsonify({
            "today_date": today_str,
            "total_students": total_students,
            "enrolled_faces": enrolled_faces,
            "present_today": present_today,
            "late_today": late_today,
            "absent_today": absent_today,
            "auto_today": auto_today,
            "manual_today": manual_today,
            "attendance_rate": attendance_rate,
            "department_breakdown": [dict(row) for row in dept_rows],
            "recent_trend": recent_trend,
            "recent_activity": [dict(row) for row in recent_activity],
        }), 200
    finally:
        conn.close()


@app.route("/api/attendance/history", methods=["GET"])
@require_admin
def get_attendance_history():
    where_sql, params = build_history_query(request.args)
    conn = get_db_connection()
    try:
        rows = conn.execute(
            f"""
            SELECT
                a.id,
                s.student_id,
                s.name,
                s.department,
                a.date,
                a.time,
                a.status,
                a.method
            FROM attendance a
            INNER JOIN students s ON a.student_id = s.id
            {where_sql}
            ORDER BY a.date DESC, a.time DESC, a.id DESC
            """,
            params,
        ).fetchall()

        records = [dict(row) for row in rows]
        summary = {
            "total": len(records),
            "present": sum(1 for r in records if r["status"] == "Present"),
            "late": sum(1 for r in records if r["status"] == "Late"),
            "absent": sum(1 for r in records if r["status"] == "Absent"),
            "auto": sum(1 for r in records if r["method"] == "Auto"),
            "manual": sum(1 for r in records if r["method"] == "Manual"),
        }

        departments = [
            row["department"]
            for row in conn.execute(
                "SELECT DISTINCT department FROM students ORDER BY department ASC"
            ).fetchall()
        ]

        return jsonify({
            "records": records,
            "summary": summary,
            "departments": departments,
        }), 200
    finally:
        conn.close()


@app.route("/api/attendance/export", methods=["GET"])
@require_admin
def export_attendance_csv():
    where_sql, params = build_history_query(request.args)
    conn = get_db_connection()
    try:
        rows = conn.execute(
            f"""
            SELECT
                a.date,
                a.time,
                s.student_id,
                s.name,
                s.department,
                a.status,
                a.method
            FROM attendance a
            INNER JOIN students s ON a.student_id = s.id
            {where_sql}
            ORDER BY a.date DESC, a.time DESC
            """,
            params,
        ).fetchall()

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["Date", "Time", "Student ID", "Name", "Department", "Status", "Method"])
        for row in rows:
            writer.writerow([
                row["date"],
                row["time"],
                row["student_id"],
                row["name"],
                row["department"],
                row["status"],
                row["method"],
            ])

        csv_data = output.getvalue()
        return Response(
            csv_data,
            mimetype="text/csv",
            headers={
                "Content-Disposition": "attachment; filename=attendance_report.csv"
            },
        )
    finally:
        conn.close()


@app.route("/api/attendance/student-summary", methods=["GET"])
@require_admin
def get_student_attendance_summary():
    exact_date = request.args.get("date", "").strip()
    start_date = request.args.get("start_date", "").strip()
    end_date = request.args.get("end_date", "").strip()
    department = request.args.get("department", "").strip()
    search = request.args.get("search", "").strip()

    join_conditions = ["s.id = a.student_id"]
    join_params = []
    if exact_date:
        join_conditions.append("a.date = ?")
        join_params.append(exact_date)
    else:
        if start_date:
            join_conditions.append("a.date >= ?")
            join_params.append(start_date)
        if end_date:
            join_conditions.append("a.date <= ?")
            join_params.append(end_date)

    where_conditions = []
    where_params = []
    if department:
        where_conditions.append("s.department = ?")
        where_params.append(department)
    if search:
        like_q = f"%{search}%"
        where_conditions.append("(s.student_id LIKE ? OR s.name LIKE ? OR s.department LIKE ?)")
        where_params.extend([like_q, like_q, like_q])

    where_sql = f"WHERE {' AND '.join(where_conditions)}" if where_conditions else ""
    join_sql = " AND ".join(join_conditions)

    conn = get_db_connection()
    try:
        rows = conn.execute(
            f"""
            SELECT
                s.id,
                s.student_id,
                s.name,
                s.department,
                s.face_enrolled,
                SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
                SUM(CASE WHEN a.status = 'Late' THEN 1 ELSE 0 END) AS late_count,
                SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
                COUNT(a.id) AS total_marked
            FROM students s
            LEFT JOIN attendance a ON {join_sql}
            {where_sql}
            GROUP BY s.id
            ORDER BY s.name ASC
            """,
            join_params + where_params,
        ).fetchall()

        summary_rows = []
        for row in rows:
            present_count = row["present_count"] or 0
            late_count = row["late_count"] or 0
            absent_count = row["absent_count"] or 0
            total_marked = row["total_marked"] or 0
            attendance_rate = (
                round(((present_count + late_count) / total_marked) * 100, 1)
                if total_marked > 0
                else 0.0
            )
            summary_rows.append({
                "id": row["id"],
                "student_id": row["student_id"],
                "name": row["name"],
                "department": row["department"],
                "face_enrolled": row["face_enrolled"],
                "present_count": present_count,
                "late_count": late_count,
                "absent_count": absent_count,
                "total_marked": total_marked,
                "attendance_rate": attendance_rate,
            })

        return jsonify({"students": summary_rows}), 200
    finally:
        conn.close()


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"

    if not debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true":
        start_background_warmup()
    app.run(host=host, port=port, debug=debug, use_reloader=debug)

