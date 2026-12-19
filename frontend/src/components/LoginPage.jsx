import { useState } from "react";
import { API_BASE, setAuthToken } from "../config";

function LoginPage({ backendOnline, onLoginSuccess }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Login failed.");
        return;
      }

      setAuthToken(data.token);
      onLoginSuccess(data.admin);
    } catch {
      setError("Could not reach Flask backend. Make sure app.py is running.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <h1>Smart Attendance System</h1>
          <p>Admin Sign In</p>
          <span className={`status-pill ${backendOnline ? "online" : "offline"}`}>
            {backendOnline ? "Backend Connected" : "Backend Offline"}
          </span>
        </div>

        {error && <div className="alert error">{error}</div>}

        <form className="student-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter admin password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div className="login-hint">
          Default starter login: <code>admin</code> / <code>admin123</code>{" "}
          (you can change this password after signing in on the Account tab).
        </div>
      </div>
    </div>
  );
}

export default LoginPage;

