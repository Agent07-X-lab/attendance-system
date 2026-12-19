import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../config";

function DashboardTab({ onNavigate, onUnauthorized }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/dashboard/stats", {}, onUnauthorized);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load dashboard stats.");
        return;
      }
      setStats(data);
    } catch {
      setError("Could not connect to Flask backend.");
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    let cancelled = false;

    async function fetchInitialStats() {
      try {
        const res = await apiFetch("/dashboard/stats", {}, onUnauthorized);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error || "Failed to load dashboard stats.");
        } else {
          setStats(data);
        }
      } catch {
        if (!cancelled) setError("Could not connect to Flask backend.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchInitialStats();
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  if (loading) {
    return (
      <main className="page-container">
        <div className="card empty-state">Loading dashboard statistics...</div>
      </main>
    );
  }

  if (error || !stats) {
    return (
      <main className="page-container">
        <div className="card">
          <div className="alert error">{error || "Unavailable"}</div>
          <button className="btn btn-primary" onClick={loadStats}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  const maxTrend = Math.max(
    stats.total_students || 1,
    ...stats.recent_trend.map((d) => d.present + d.late + d.absent),
    1
  );

  return (
    <main className="page-container">
      {/* Top KPI Cards */}
      <section className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total Students</div>
          <div className="stat-value">{stats.total_students}</div>
          <div className="stat-sub">
            {stats.enrolled_faces} face(s) enrolled
          </div>
        </div>

        <div className="stat-card green">
          <div className="stat-label">Present Today ({stats.today_date})</div>
          <div className="stat-value">{stats.present_today}</div>
          <div className="stat-sub">
            Late: {stats.late_today} | Absent: {stats.absent_today}
          </div>
        </div>

        <div className="stat-card purple">
          <div className="stat-label">Today&apos;s Attendance Rate</div>
          <div className="stat-value">{stats.attendance_rate}%</div>
          <div className="stat-sub">Includes Present &amp; Late</div>
        </div>

        <div className="stat-card amber">
          <div className="stat-label">Marking Method Today</div>
          <div className="stat-value">
            {stats.auto_today} / {stats.manual_today}
          </div>
          <div className="stat-sub">Auto (Face) / Manual</div>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="card">
        <div className="table-header">
          <h2>Quick Actions</h2>
          <button className="btn-sm btn-edit" onClick={loadStats}>
            Refresh Stats
          </button>
        </div>
        <div className="quick-actions">
          <button
            className="btn btn-success"
            onClick={() => onNavigate("attendance")}
          >
            Start Webcam Attendance
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onNavigate("students")}
          >
            Register / Manage Students
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => onNavigate("enroll")}
          >
            Enroll Student Face
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => onNavigate("manual")}
          >
            Manual Attendance Fallback
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => onNavigate("reports")}
          >
            View History &amp; Reports
          </button>
        </div>
      </section>

      {/* 7-Day Trend + Department Breakdown */}
      <section className="two-col-equal">
        <div className="card">
          <h2>Last 7 Days Attendance Trend</h2>
          <div className="trend-chart">
            {stats.recent_trend.map((day) => {
              const total = day.present + day.late + day.absent;
              const pHeight = (day.present / maxTrend) * 100;
              const lHeight = (day.late / maxTrend) * 100;
              const aHeight = (day.absent / maxTrend) * 100;
              return (
                <div className="trend-col" key={day.date}>
                  <span className="trend-count">{total}</span>
                  <div
                    className="trend-bars"
                    title={`${day.date}: Present ${day.present}, Late ${day.late}, Absent ${day.absent}`}
                  >
                    <div
                      className="bar-present"
                      style={{ height: `${pHeight}%` }}
                    />
                    <div
                      className="bar-late"
                      style={{ height: `${lHeight}%` }}
                    />
                    <div
                      className="bar-absent"
                      style={{ height: `${aHeight}%` }}
                    />
                  </div>
                  <span className="trend-date">{day.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
          <p className="helper-text">
            Green = Present, Amber = Late, Red = Absent.
          </p>
        </div>

        <div className="card">
          <h2>Department Breakdown (Today)</h2>
          <div className="table-wrapper">
            {stats.department_breakdown.length === 0 ? (
              <div className="empty-state">No departments yet.</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Students</th>
                    <th>Attended</th>
                    <th>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.department_breakdown.map((dept) => {
                    const attended = dept.attended_today || 0;
                    const rate =
                      dept.total_students > 0
                        ? Math.round((attended / dept.total_students) * 100)
                        : 0;
                    return (
                      <tr key={dept.department}>
                        <td>{dept.department}</td>
                        <td>{dept.total_students}</td>
                        <td>{attended}</td>
                        <td>{rate}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>

      {/* Recent Activity */}
      <section className="card">
        <h2>Recent Attendance Activity</h2>
        <div className="table-wrapper">
          {stats.recent_activity.length === 0 ? (
            <div className="empty-state">
              No attendance records yet. Mark attendance using Webcam or Manual
              tab!
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Department</th>
                  <th>Method</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent_activity.map((item) => (
                  <tr key={item.id}>
                    <td>{item.date}</td>
                    <td>{item.time}</td>
                    <td>{item.student_id}</td>
                    <td>{item.name}</td>
                    <td>{item.department}</td>
                    <td>
                      <span
                        className={`badge ${
                          item.method === "Auto" ? "badge-auto" : "badge-manual"
                        }`}
                      >
                        {item.method}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge badge-${item.status.toLowerCase()}`}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </main>
  );
}

export default DashboardTab;

