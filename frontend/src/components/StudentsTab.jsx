import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../config";

const EMPTY_FORM = {
  student_id: "",
  name: "",
  email: "",
  department: "",
};

function StudentsTab({ onStudentsChanged, onGoEnroll, onUnauthorized }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);

  const fetchStudents = useCallback(
    async (searchText = "") => {
      setLoading(true);
      try {
        const path = searchText
          ? `/students?search=${encodeURIComponent(searchText)}`
          : "/students";
        const res = await apiFetch(path, {}, onUnauthorized);
        const data = await res.json();
        if (res.ok) {
          setStudents(data.students || []);
        }
      } catch {
        setAlert({ type: "error", text: "Failed to load students from backend." });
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
        const path = search
          ? `/students?search=${encodeURIComponent(search)}`
          : "/students";
        const res = await apiFetch(path, {}, onUnauthorized);
        const data = await res.json();
        if (!cancelled && res.ok) {
          setStudents(data.students || []);
        }
      } catch {
        if (!cancelled) {
          setAlert({
            type: "error",
            text: "Failed to load students from backend.",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [search, onUnauthorized]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAlert(null);
    setSubmitting(true);

    const isEditing = editingId !== null;
    const path = isEditing ? `/students/${editingId}` : "/students";
    const method = isEditing ? "PUT" : "POST";

    try {
      const res = await apiFetch(
        path,
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(formData),
        },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Something went wrong." });
        return;
      }

      setAlert({ type: "success", text: data.message });
      setFormData(EMPTY_FORM);
      setEditingId(null);
      fetchStudents(search);
      onStudentsChanged();
    } catch {
      setAlert({ type: "error", text: "Could not reach the Flask backend." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (student) => {
    setAlert(null);
    setEditingId(student.id);
    setFormData({
      student_id: student.student_id,
      name: student.name,
      email: student.email,
      department: student.department,
    });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setAlert(null);
  };

  const handleDelete = async (student) => {
    const confirmed = window.confirm(
      `Delete ${student.name} (${student.student_id})? This will also delete their attendance records.`
    );
    if (!confirmed) return;

    setAlert(null);
    try {
      const res = await apiFetch(
        `/students/${student.id}`,
        { method: "DELETE" },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Failed to delete student." });
        return;
      }

      if (editingId === student.id) handleCancelEdit();
      setAlert({ type: "success", text: data.message });
      fetchStudents(search);
      onStudentsChanged();
    } catch {
      setAlert({ type: "error", text: "Could not reach the Flask backend." });
    }
  };

  return (
    <main className="page-container">
      <div className="two-col-left-form">
        <section className="card">
          <h2>{editingId ? "Edit Student" : "Register New Student"}</h2>
          {alert && <div className={`alert ${alert.type}`}>{alert.text}</div>}

          <form className="student-form" onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="student_id">Student ID</label>
              <input
                id="student_id"
                name="student_id"
                type="text"
                placeholder="e.g. STU001"
                value={formData.student_id}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="name">Full Name</label>
              <input
                id="name"
                name="name"
                type="text"
                placeholder="e.g. Aarav Sharma"
                value={formData.name}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="email">Email Address</label>
              <input
                id="email"
                name="email"
                type="email"
                placeholder="e.g. aarav@example.com"
                value={formData.email}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="department">Department</label>
              <input
                id="department"
                name="department"
                type="text"
                placeholder="e.g. Computer Science"
                value={formData.department}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={submitting}
              >
                {submitting
                  ? "Saving..."
                  : editingId
                  ? "Update Student"
                  : "Register Student"}
              </button>
              {editingId && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleCancelEdit}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="card">
          <div className="table-header">
            <h2>Registered Students ({students.length})</h2>
            <input
              type="text"
              className="search-input"
              placeholder="Search by ID, name, or department..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="table-wrapper">
            {loading ? (
              <div className="empty-state">Loading students...</div>
            ) : students.length === 0 ? (
              <div className="empty-state">
                No students found. Register your first student on the left!
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Student ID</th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Department</th>
                    <th>Face Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((student) => (
                    <tr key={student.id}>
                      <td>{student.student_id}</td>
                      <td>{student.name}</td>
                      <td>{student.email}</td>
                      <td>{student.department}</td>
                      <td>
                        <span
                          className={`badge ${
                            student.face_enrolled ? "badge-ready" : "badge-pending"
                          }`}
                        >
                          {student.face_enrolled ? "Enrolled" : "Not Enrolled"}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="btn-sm btn-enroll"
                            onClick={() => onGoEnroll(student.id)}
                          >
                            {student.face_enrolled ? "Re-Enroll" : "Enroll Face"}
                          </button>
                          <button
                            className="btn-sm btn-edit"
                            onClick={() => handleEdit(student)}
                          >
                            Edit
                          </button>
                          <button
                            className="btn-sm btn-delete"
                            onClick={() => handleDelete(student)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

export default StudentsTab;

