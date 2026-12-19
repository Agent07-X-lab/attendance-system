import { useCallback, useEffect, useState } from "react";
import { apiFetch, getLocalTodayDate } from "../config";

function ManualTab({ onUnauthorized }) {
  const [selectedDate, setSelectedDate] = useState(getLocalTodayDate());
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [alert, setAlert] = useState(null);

  const loadByDate = useCallback(
    async (dateStr) => {
      setLoading(true);
      try {
        const res = await apiFetch(
          `/attendance/by-date?date=${encodeURIComponent(dateStr)}`,
          {},
          onUnauthorized
        );
        const data = await res.json();
        if (res.ok) {
          setStudents(data.students || []);
        } else {
          setAlert({ type: "error", text: data.error || "Failed to load list." });
        }
      } catch {
        setAlert({ type: "error", text: "Could not reach Flask backend." });
      } finally {
        setLoading(false);
      }
    },
    [onUnauthorized]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await apiFetch(
          `/attendance/by-date?date=${encodeURIComponent(selectedDate)}`,
          {},
          onUnauthorized
        );
        const data = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setStudents(data.students || []);
        } else {
          setAlert({ type: "error", text: data.error || "Failed to load list." });
        }
      } catch {
        if (!cancelled) {
          setAlert({ type: "error", text: "Could not reach Flask backend." });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, onUnauthorized]);

  const markManual = async (studentDbId, status) => {
    setBusyId(`mark-${studentDbId}`);
    setAlert(null);
    try {
      const res = await apiFetch(
        "/attendance/manual",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            student_db_id: studentDbId,
            date: selectedDate,
            status,
          }),
        },
        onUnauthorized
      );
      const data = await res.json();
      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Update failed." });
        return;
      }
      setAlert({ type: "success", text: data.message });
      loadByDate(selectedDate);
    } catch {
      setAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setBusyId(null);
    }
  };

  const clearAttendance = async (attendanceId, studentName) => {
    setBusyId(`clear-${attendanceId}`);
    setAlert(null);
    try {
      const res = await apiFetch(
        `/attendance/${attendanceId}`,
        { method: "DELETE" },
        onUnauthorized
      );
      const data = await res.json();
      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Clear failed." });
        return;
      }
      setAlert({ type: "success", text: `Cleared attendance for ${studentName}.` });
      loadByDate(selectedDate);
    } catch {
      setAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setBusyId(null);
    }
  };

  const markRemainingAbsent = async () => {
    const unmarkedCount = students.filter((s) => !s.status).length;
    if (unmarkedCount === 0) return;

    const confirmed = window.confirm(
      `Mark ${unmarkedCount} unmarked student(s) as Absent for ${selectedDate}?`
    );
    if (!confirmed) return;

    setBulkBusy(true);
    setAlert(null);
    try {
      const res = await apiFetch(
        "/attendance/mark-remaining-absent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: selectedDate }),
        },
        onUnauthorized
      );
      const data = await res.json();
      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Bulk update failed." });
        return;
      }
      setAlert({ type: "success", text: data.message });
      loadByDate(selectedDate);
    } catch {
      setAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setBulkBusy(false);
    }
  };

  const unmarkedTotal = students.filter((s) => !s.status).length;

  const filtered = students.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.student_id.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.department.toLowerCase().includes(q)
    );
  });

  return (
    <main className="page-container">
      <section className="card">
        <div className="table-header">
          <h2>Manual Attendance Fallback</h2>
          <div className="controls-row">
            <input
              type="date"
              className="search-input"
              style={{ minWidth: "160px" }}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
            <input
              type="text"
              className="search-input"
              placeholder="Search student or department..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={bulkBusy || unmarkedTotal === 0}
              onClick={markRemainingAbsent}
            >
              {bulkBusy
                ? "Marking..."
                : `Mark Remaining Absent (${unmarkedTotal})`}
            </button>
          </div>
        </div>

        {alert && <div className={`alert ${alert.type}`}>{alert.text}</div>}

        <div className="table-wrapper">
          {loading ? (
            <div className="empty-state">Loading student roster...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              No students found. Register students first on the Students tab.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Department</th>
                  <th>Time</th>
                  <th>Method</th>
                  <th>Current Status</th>
                  <th>Mark / Override</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const statusLabel = s.status || "Unmarked";
                  const badgeClass = s.status
                    ? `badge-${s.status.toLowerCase()}`
                    : "badge-unmarked";

                  return (
                    <tr key={s.student_db_id}>
                      <td>{s.student_id}</td>
                      <td>{s.name}</td>
                      <td>{s.department}</td>
                      <td>{s.time || "—"}</td>
                      <td>
                        {s.method ? (
                          <span
                            className={`badge ${
                              s.method === "Auto"
                                ? "badge-auto"
                                : "badge-manual"
                            }`}
                          >
                            {s.method}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <span className={`badge ${badgeClass}`}>
                          {statusLabel}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="btn-sm btn-mark-present"
                            disabled={busyId === `mark-${s.student_db_id}`}
                            onClick={() => markManual(s.student_db_id, "Present")}
                          >
                            Present
                          </button>
                          <button
                            className="btn-sm btn-mark-late"
                            disabled={busyId === `mark-${s.student_db_id}`}
                            onClick={() => markManual(s.student_db_id, "Late")}
                          >
                            Late
                          </button>
                          <button
                            className="btn-sm btn-mark-absent"
                            disabled={busyId === `mark-${s.student_db_id}`}
                            onClick={() => markManual(s.student_db_id, "Absent")}
                          >
                            Absent
                          </button>
                          {s.attendance_id && (
                            <button
                              className="btn-sm btn-secondary"
                              disabled={busyId === `clear-${s.attendance_id}`}
                              onClick={() =>
                                clearAttendance(s.attendance_id, s.name)
                              }
                            >
                              Clear
                            </button>
                          )}
                        </div>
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

export default ManualTab;

