import { useEffect, useState } from "react";
import { API_BASE, apiFetch, getAuthToken } from "../config";

function ReportsTab({ onUnauthorized }) {
  const [viewMode, setViewMode] = useState("logs"); // "logs" | "summary"
  const [date, setDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");

  const [records, setRecords] = useState([]);
  const [studentSummaries, setStudentSummaries] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    present: 0,
    late: 0,
    absent: 0,
    auto: 0,
    manual: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const buildQueryString = () => {
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    if (department) params.set("department", department);
    if (status) params.set("status", status);
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  };

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const params = new URLSearchParams();
      if (date) params.set("date", date);
      if (startDate) params.set("start_date", startDate);
      if (endDate) params.set("end_date", endDate);
      if (department) params.set("department", department);
      if (status) params.set("status", status);
      if (search.trim()) params.set("search", search.trim());
      const qs = params.toString();

      try {
        const historyPath = qs
          ? `/attendance/history?${qs}`
          : "/attendance/history";
        const summaryPath = qs
          ? `/attendance/student-summary?${qs}`
          : "/attendance/student-summary";

        const [histRes, sumRes] = await Promise.all([
          apiFetch(historyPath, {}, onUnauthorized),
          apiFetch(summaryPath, {}, onUnauthorized),
        ]);

        const histData = await histRes.json();
        const sumData = await sumRes.json();
        if (cancelled) return;

        if (!histRes.ok) {
          setError(histData.error || "Failed to load attendance history.");
          return;
        }
        if (!sumRes.ok) {
          setError(sumData.error || "Failed to load student summary.");
          return;
        }

        setError(null);
        setRecords(histData.records || []);
        setSummary(
          histData.summary || {
            total: 0,
            present: 0,
            late: 0,
            absent: 0,
            auto: 0,
            manual: 0,
          }
        );
        setDepartments(histData.departments || []);
        setStudentSummaries(sumData.students || []);
      } catch {
        if (!cancelled) setError("Could not reach Flask backend.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [date, startDate, endDate, department, status, search, onUnauthorized]);

  const handleReset = () => {
    setDate("");
    setStartDate("");
    setEndDate("");
    setDepartment("");
    setStatus("");
    setSearch("");
  };

  const exportUrl = (() => {
    const params = new URLSearchParams(buildQueryString());
    const token = getAuthToken();
    if (token) params.set("token", token);
    const qs = params.toString();
    return qs
      ? `${API_BASE}/attendance/export?${qs}`
      : `${API_BASE}/attendance/export`;
  })();

  return (
    <main className="page-container">
      <section className="card">
        <div className="table-header">
          <div>
            <h2>Attendance History &amp; Date-Wise Reports</h2>
            <div className="view-toggle no-print" style={{ marginTop: "10px" }}>
              <button
                type="button"
                className={`btn-sm ${
                  viewMode === "logs" ? "btn-primary" : "btn-secondary"
                }`}
                onClick={() => setViewMode("logs")}
              >
                Detailed Logs
              </button>
              <button
                type="button"
                className={`btn-sm ${
                  viewMode === "summary" ? "btn-primary" : "btn-secondary"
                }`}
                onClick={() => setViewMode("summary")}
              >
                Student Percentage Summary
              </button>
            </div>
          </div>

          <div className="controls-row no-print">
            <button className="btn btn-secondary" onClick={handleReset}>
              Reset Filters
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.print()}
            >
              Print / Save PDF
            </button>
            <a className="btn btn-success" href={exportUrl} download>
              Export CSV Report
            </a>
          </div>
        </div>

        {error && <div className="alert error">{error}</div>}

        <div className="filters-bar no-print">
          <div className="form-group">
            <label htmlFor="exact-date">Exact Date</label>
            <input
              id="exact-date"
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                if (e.target.value) {
                  setStartDate("");
                  setEndDate("");
                }
              }}
            />
          </div>

          <div className="form-group">
            <label htmlFor="start-date">From Date</label>
            <input
              id="start-date"
              type="date"
              value={startDate}
              disabled={Boolean(date)}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="end-date">To Date</label>
            <input
              id="end-date"
              type="date"
              value={endDate}
              disabled={Boolean(date)}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="dept-filter">Department</label>
            <select
              id="dept-filter"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="status-filter">Status</label>
            <select
              id="status-filter"
              value={status}
              disabled={viewMode === "summary"}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Late">Late</option>
              <option value="Absent">Absent</option>
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="history-search">Search Student</label>
            <input
              id="history-search"
              type="text"
              placeholder="Name or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="summary-strip">
          <span className="summary-chip">Total: {summary.total}</span>
          <span className="summary-chip">Present: {summary.present}</span>
          <span className="summary-chip">Late: {summary.late}</span>
          <span className="summary-chip">Absent: {summary.absent}</span>
          <span className="summary-chip">Auto: {summary.auto}</span>
          <span className="summary-chip">Manual: {summary.manual}</span>
        </div>

        <div className="table-wrapper">
          {loading ? (
            <div className="empty-state">Loading attendance report...</div>
          ) : viewMode === "logs" ? (
            records.length === 0 ? (
              <div className="empty-state">
                No attendance records match your selected filters.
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
                  {records.map((rec) => (
                    <tr key={rec.id}>
                      <td>{rec.date}</td>
                      <td>{rec.time}</td>
                      <td>{rec.student_id}</td>
                      <td>{rec.name}</td>
                      <td>{rec.department}</td>
                      <td>
                        <span
                          className={`badge ${
                            rec.method === "Auto" ? "badge-auto" : "badge-manual"
                          }`}
                        >
                          {rec.method}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`badge badge-${rec.status.toLowerCase()}`}
                        >
                          {rec.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : studentSummaries.length === 0 ? (
            <div className="empty-state">
              No students match your selected filters.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Department</th>
                  <th>Present</th>
                  <th>Late</th>
                  <th>Absent</th>
                  <th>Total Days</th>
                  <th>Attendance %</th>
                </tr>
              </thead>
              <tbody>
                {studentSummaries.map((stu) => {
                  const rateClass =
                    stu.total_marked === 0
                      ? "badge-unmarked"
                      : stu.attendance_rate >= 75
                      ? "badge-present"
                      : "badge-absent";
                  return (
                    <tr key={stu.id}>
                      <td>{stu.student_id}</td>
                      <td>{stu.name}</td>
                      <td>{stu.department}</td>
                      <td>{stu.present_count}</td>
                      <td>{stu.late_count}</td>
                      <td>{stu.absent_count}</td>
                      <td>{stu.total_marked}</td>
                      <td>
                        <span className={`badge ${rateClass}`}>
                          {stu.attendance_rate}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </main>
  );
}

export default ReportsTab;
