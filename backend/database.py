from datetime import datetime
import os
import sqlite3
from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INSTANCE_DIR = os.path.join(BASE_DIR, "instance")
DB_PATH = os.path.join(INSTANCE_DIR, "attendance.db")


def get_db_connection():
    """Create and return a connection to the SQLite database."""
    os.makedirs(INSTANCE_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    """Create database tables and apply safe schema upgrades if needed."""
    conn = get_db_connection()
    try:
        cursor = conn.cursor()

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS students (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                department TEXT NOT NULL,
                face_enrolled INTEGER NOT NULL DEFAULT 0,
                face_embedding TEXT,
                embedding_model TEXT,
                created_at TEXT NOT NULL
            )
        """)

        columns = [
            row["name"]
            for row in cursor.execute("PRAGMA table_info(students)").fetchall()
        ]
        if "face_embedding" not in columns:
            cursor.execute("ALTER TABLE students ADD COLUMN face_embedding TEXT")
        if "embedding_model" not in columns:
            cursor.execute("ALTER TABLE students ADD COLUMN embedding_model TEXT")

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS attendance (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                date TEXT NOT NULL,
                time TEXT NOT NULL,
                status TEXT NOT NULL,
                method TEXT NOT NULL,
                FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
                UNIQUE (student_id, date)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)

        # Seed a default admin account on first setup if none exists
        admin_count = cursor.execute("SELECT COUNT(*) FROM admins").fetchone()[0]
        if admin_count == 0:
            cursor.execute(
                """
                INSERT INTO admins (username, password_hash, created_at)
                VALUES (?, ?, ?)
                """,
                (
                    "admin",
                    generate_password_hash("admin123"),
                    datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                ),
            )

        conn.commit()
    finally:
        conn.close()

