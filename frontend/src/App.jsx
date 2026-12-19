import { useCallback, useEffect, useState } from "react";
import "./App.css";
import { API_BASE, apiFetch, clearAuthToken, getAuthToken } from "./config";
import LoginPage from "./components/LoginPage";
import DashboardTab from "./components/DashboardTab";
import StudentsTab from "./components/StudentsTab";
import EnrollTab from "./components/EnrollTab";
import AttendanceTab from "./components/AttendanceTab";
import ManualTab from "./components/ManualTab";
import ReportsTab from "./components/ReportsTab";
import AccountTab from "./components/AccountTab";

const TABS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "attendance", label: "Take Attendance" },
  { id: "manual", label: "Manual Attendance" },
  { id: "students", label: "Students" },
  { id: "enroll", label: "Face Enrollment" },
  { id: "reports", label: "Reports & History" },
  { id: "account", label: "Account" },
];

function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [theme, setTheme] = useState(
    () => localStorage.getItem("smart_attendance_theme") || "light"
  );
  const [backendOnline, setBackendOnline] = useState(false);
  const [admin, setAdmin] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [students, setStudents] = useState([]);
  const [selectedEnrollId, setSelectedEnrollId] = useState("");

  const handleLogout = useCallback(() => {
    clearAuthToken();
    setAdmin(null);
    setStudents([]);
    setSelectedEnrollId("");
    setActiveTab("dashboard");
  }, []);

  const refreshStudents = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const res = await apiFetch("/students", {}, handleLogout);
      const data = await res.json();
      if (res.ok) {
        const list = data.students || [];
        setStudents(list);
        setSelectedEnrollId((prev) =>
          !prev && list.length > 0 ? String(list[0].id) : prev
        );
      }
    } catch {
      // Handled by status pill
    }
  }, [handleLogout]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("smart_attendance_theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  useEffect(() => {
    let cancelled = false;

    async function initApp() {
      try {
        const healthRes = await fetch(`${API_BASE}/health`);
        if (!cancelled) setBackendOnline(healthRes.ok);
      } catch {
        if (!cancelled) setBackendOnline(false);
      }

      const token = getAuthToken();
      if (!token) {
        if (!cancelled) setCheckingAuth(false);
        return;
      }

      try {
        const res = await apiFetch("/auth/me", {}, handleLogout);
        if (!cancelled && res.ok) {
          const data = await res.json();
          setAdmin(data.admin);
        }
      } catch {
        // Keep user on login if backend is offline
      } finally {
        if (!cancelled) setCheckingAuth(false);
      }
    }

    initApp();
    return () => {
      cancelled = true;
    };
  }, [handleLogout]);

  useEffect(() => {
    if (!admin) return;
    let cancelled = false;

    async function loadInitialStudents() {
      try {
        const res = await apiFetch("/students", {}, handleLogout);
        const data = await res.json();
        if (!cancelled && res.ok) {
          const list = data.students || [];
          setStudents(list);
          setSelectedEnrollId((prev) =>
            !prev && list.length > 0 ? String(list[0].id) : prev
          );
        }
      } catch {
        // Handled by status pill
      }
    }

    loadInitialStudents();
    return () => {
      cancelled = true;
    };
  }, [admin, handleLogout]);

  const handleGoEnroll = (studentDbId) => {
    setSelectedEnrollId(String(studentDbId));
    setActiveTab("enroll");
  };

  if (checkingAuth) {
    return (
      <div className="login-page">
        <div className="login-card empty-state">Checking session...</div>
      </div>
    );
  }

  if (!admin) {
    return (
      <LoginPage
        backendOnline={backendOnline}
        onLoginSuccess={(loggedInAdmin) => {
          setAdmin(loggedInAdmin);
          setBackendOnline(true);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="navbar">
        <div className="brand">
          <h1>Smart Attendance System</h1>
          <p>OpenCV + DeepFace + Flask + React + SQLite</p>
        </div>

        <div className="nav-right">
          <nav className="nav-tabs">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                className={`nav-tab ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <span className={`status-pill ${backendOnline ? "online" : "offline"}`}>
            {backendOnline ? "Backend Connected" : "Backend Offline"}
          </span>

          <button type="button" className="theme-toggle" onClick={toggleTheme}>
            {theme === "light" ? "Dark Mode" : "Light Mode"}
          </button>

          <button type="button" className="btn-logout" onClick={handleLogout}>
            Logout ({admin.username})
          </button>
        </div>
      </header>

      {activeTab === "dashboard" && (
        <DashboardTab onNavigate={setActiveTab} onUnauthorized={handleLogout} />
      )}

      {activeTab === "students" && (
        <StudentsTab
          onStudentsChanged={refreshStudents}
          onGoEnroll={handleGoEnroll}
          onUnauthorized={handleLogout}
        />
      )}

      {activeTab === "enroll" && (
        <EnrollTab
          students={students}
          selectedStudentId={selectedEnrollId}
          setSelectedStudentId={setSelectedEnrollId}
          onEnrollmentSuccess={refreshStudents}
          onUnauthorized={handleLogout}
        />
      )}

      {activeTab === "attendance" && (
        <AttendanceTab onUnauthorized={handleLogout} />
      )}

      {activeTab === "manual" && <ManualTab onUnauthorized={handleLogout} />}

      {activeTab === "reports" && <ReportsTab onUnauthorized={handleLogout} />}

      {activeTab === "account" && (
        <AccountTab
          admin={admin}
          onUnauthorized={handleLogout}
          onLogout={handleLogout}
        />
      )}
    </div>
  );
}

export default App;
