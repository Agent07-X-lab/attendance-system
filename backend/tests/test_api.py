import base64
import os
import shutil
import sys
import tempfile
import unittest
import cv2
import numpy as np

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import database  # noqa: E402
import face_utils  # noqa: E402
import app as flask_app  # noqa: E402


class SmartAttendanceApiTests(unittest.TestCase):
    """End-to-end API tests running against an isolated temporary SQLite database."""

    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.orig_instance_dir = database.INSTANCE_DIR
        self.orig_db_path = database.DB_PATH
        self.orig_face_dir = face_utils.FACE_DATA_DIR

        database.INSTANCE_DIR = os.path.join(self.temp_dir, "instance")
        database.DB_PATH = os.path.join(database.INSTANCE_DIR, "test_attendance.db")
        face_utils.FACE_DATA_DIR = os.path.join(self.temp_dir, "face_data")

        database.init_db()
        self.client = flask_app.app.test_client()

    def tearDown(self):
        database.INSTANCE_DIR = self.orig_instance_dir
        database.DB_PATH = self.orig_db_path
        face_utils.FACE_DATA_DIR = self.orig_face_dir
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _login_headers(self, username="admin", password="admin123"):
        res = self.client.post(
            "/api/auth/login",
            json={"username": username, "password": password},
        )
        self.assertEqual(res.status_code, 200, res.get_json())
        token = res.get_json()["token"]
        return {"Authorization": f"Bearer {token}"}, token

    def test_health_and_auth_protection(self):
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.get_json()["status"], "ok")

        unauth = self.client.get("/api/students")
        self.assertEqual(unauth.status_code, 401)

        bad_login = self.client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "wrong"},
        )
        self.assertEqual(bad_login.status_code, 401)

        headers, _ = self._login_headers()
        me = self.client.get("/api/auth/me", headers=headers)
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.get_json()["admin"]["username"], "admin")

    def test_student_crud_and_duplicate_conflict(self):
        headers, _ = self._login_headers()

        create = self.client.post(
            "/api/students",
            headers=headers,
            json={
                "student_id": "STU001",
                "name": "Aarav Sharma",
                "email": "aarav@example.com",
                "department": "Computer Science",
            },
        )
        self.assertEqual(create.status_code, 201)
        student_db_id = create.get_json()["student"]["id"]

        dup = self.client.post(
            "/api/students",
            headers=headers,
            json={
                "student_id": "STU001",
                "name": "Duplicate",
                "email": "aarav@example.com",
                "department": "CS",
            },
        )
        self.assertEqual(dup.status_code, 409)

        search = self.client.get("/api/students?search=STU001", headers=headers)
        self.assertEqual(search.status_code, 200)
        self.assertEqual(len(search.get_json()["students"]), 1)

        update = self.client.put(
            f"/api/students/{student_db_id}",
            headers=headers,
            json={
                "student_id": "STU001",
                "name": "Aarav Sharma",
                "email": "aarav@example.com",
                "department": "AI Engineering",
            },
        )
        self.assertEqual(update.status_code, 200)
        self.assertEqual(update.get_json()["student"]["department"], "AI Engineering")

        delete = self.client.delete(f"/api/students/{student_db_id}", headers=headers)
        self.assertEqual(delete.status_code, 200)

    def test_blank_face_rejected(self):
        headers, _ = self._login_headers()
        create = self.client.post(
            "/api/students",
            headers=headers,
            json={
                "student_id": "STU002",
                "name": "Priya Verma",
                "email": "priya@example.com",
                "department": "IT",
            },
        )
        student_db_id = create.get_json()["student"]["id"]

        blank = np.zeros((200, 200, 3), dtype=np.uint8)
        ok, buf = cv2.imencode(".jpg", blank)
        self.assertTrue(ok)
        b64_blank = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

        enroll = self.client.post(
            f"/api/students/{student_db_id}/enroll-face",
            headers=headers,
            json={"image": b64_blank},
        )
        self.assertEqual(enroll.status_code, 400)
        self.assertIn("No face detected", enroll.get_json()["error"])

    def test_manual_bulk_clear_reports_and_password_change(self):
        headers, token = self._login_headers()
        create = self.client.post(
            "/api/students",
            headers=headers,
            json={
                "student_id": "STU003",
                "name": "Rohan Patel",
                "email": "rohan@example.com",
                "department": "ECE",
            },
        )
        student_db_id = create.get_json()["student"]["id"]

        mark = self.client.post(
            "/api/attendance/manual",
            headers=headers,
            json={"student_db_id": student_db_id, "date": "2026-12-18", "status": "Present"},
        )
        self.assertEqual(mark.status_code, 200)

        by_date = self.client.get("/api/attendance/by-date?date=2026-12-18", headers=headers)
        self.assertEqual(by_date.status_code, 200)
        row = by_date.get_json()["students"][0]
        self.assertEqual(row["status"], "Present")
        self.assertEqual(row["method"], "Manual")

        stats = self.client.get("/api/dashboard/stats", headers=headers)
        self.assertEqual(stats.status_code, 200)
        self.assertEqual(stats.get_json()["total_students"], 1)

        summary = self.client.get(
            "/api/attendance/student-summary?date=2026-12-18", headers=headers
        )
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.get_json()["students"][0]["attendance_rate"], 100.0)

        csv_res = self.client.get(
            f"/api/attendance/export?date=2026-12-18&token={token}"
        )
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("STU003", csv_res.get_data(as_text=True))

        clear = self.client.delete(f"/api/attendance/{row['attendance_id']}", headers=headers)
        self.assertEqual(clear.status_code, 200)

        bulk = self.client.post(
            "/api/attendance/mark-remaining-absent",
            headers=headers,
            json={"date": "2026-12-18"},
        )
        self.assertEqual(bulk.status_code, 200)
        self.assertEqual(bulk.get_json()["count"], 1)

        pw = self.client.post(
            "/api/auth/change-password",
            headers=headers,
            json={"current_password": "admin123", "new_password": "newpass123"},
        )
        self.assertEqual(pw.status_code, 200)
        self._login_headers(password="newpass123")

    def test_multi_admin_management(self):
        headers, _ = self._login_headers()

        # Initially only seeded admin exists
        listed = self.client.get("/api/admins", headers=headers)
        self.assertEqual(listed.status_code, 200)
        admins = listed.get_json()["admins"]
        self.assertEqual(len(admins), 1)
        primary_id = admins[0]["id"]

        # Validation: short username / short password
        self.assertEqual(
            self.client.post(
                "/api/admins", headers=headers, json={"username": "ab", "password": "password1"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/admins", headers=headers, json={"username": "teacher1", "password": "123"}
            ).status_code,
            400,
        )

        # Create second admin
        created = self.client.post(
            "/api/admins",
            headers=headers,
            json={"username": "teacher1", "password": "password123"},
        )
        self.assertEqual(created.status_code, 201)
        second_id = created.get_json()["admin"]["id"]

        # Duplicate username rejected with 409
        dup = self.client.post(
            "/api/admins",
            headers=headers,
            json={"username": "teacher1", "password": "password123"},
        )
        self.assertEqual(dup.status_code, 409)

        # Second admin can log in
        self._login_headers(username="teacher1", password="password123")

        # Cannot delete self
        self_del = self.client.delete(f"/api/admins/{primary_id}", headers=headers)
        self.assertEqual(self_del.status_code, 400)

        # Can delete second admin
        del_res = self.client.delete(f"/api/admins/{second_id}", headers=headers)
        self.assertEqual(del_res.status_code, 200)

        # Deleting missing admin returns 404
        missing_del = self.client.delete(f"/api/admins/{second_id}", headers=headers)
        self.assertEqual(missing_del.status_code, 404)


if __name__ == "__main__":
    unittest.main()

