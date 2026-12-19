import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../config";

function AccountTab({ admin, onUnauthorized, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState(null);

  const [admins, setAdmins] = useState([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [newAdminConfirm, setNewAdminConfirm] = useState("");
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [deletingAdminId, setDeletingAdminId] = useState(null);
  const [adminAlert, setAdminAlert] = useState(null);

  const reloadAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    try {
      const res = await apiFetch("/admins", {}, onUnauthorized);
      const data = await res.json();
      if (res.ok) {
        setAdmins(data.admins || []);
      }
    } catch {
      setAdminAlert({ type: "error", text: "Could not load admin accounts." });
    } finally {
      setLoadingAdmins(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialAdmins() {
      try {
        const res = await apiFetch("/admins", {}, onUnauthorized);
        const data = await res.json();
        if (!cancelled && res.ok) {
          setAdmins(data.admins || []);
        }
      } catch {
        if (!cancelled) {
          setAdminAlert({
            type: "error",
            text: "Could not load admin accounts.",
          });
        }
      } finally {
        if (!cancelled) setLoadingAdmins(false);
      }
    }

    loadInitialAdmins();
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setAlert(null);

    if (newPassword !== confirmPassword) {
      setAlert({ type: "error", text: "New passwords do not match." });
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch(
        "/auth/change-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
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
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    setAdminAlert(null);

    if (newAdminPassword !== newAdminConfirm) {
      setAdminAlert({ type: "error", text: "Passwords do not match." });
      return;
    }

    setCreatingAdmin(true);
    try {
      const res = await apiFetch(
        "/admins",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: newAdminUsername,
            password: newAdminPassword,
          }),
        },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setAdminAlert({
          type: "error",
          text: data.error || "Failed to create admin account.",
        });
        return;
      }

      setAdminAlert({ type: "success", text: data.message });
      setNewAdminUsername("");
      setNewAdminPassword("");
      setNewAdminConfirm("");
      reloadAdmins();
    } catch {
      setAdminAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleDeleteAdmin = async (targetAdmin) => {
    const confirmed = window.confirm(
      `Delete admin account '${targetAdmin.username}'? This cannot be undone.`
    );
    if (!confirmed) return;

    setAdminAlert(null);
    setDeletingAdminId(targetAdmin.id);
    try {
      const res = await apiFetch(
        `/admins/${targetAdmin.id}`,
        { method: "DELETE" },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setAdminAlert({
          type: "error",
          text: data.error || "Failed to delete admin account.",
        });
        return;
      }

      setAdminAlert({ type: "success", text: data.message });
      reloadAdmins();
    } catch {
      setAdminAlert({ type: "error", text: "Could not reach Flask backend." });
    } finally {
      setDeletingAdminId(null);
    }
  };

  return (
    <main className="page-container">
      <div className="two-col-equal">
        <section className="card">
          <h2>Signed-In Admin</h2>
          <p style={{ marginBottom: "12px" }}>
            <strong>Username:</strong> {admin?.username || "admin"}
          </p>
          <p className="helper-text" style={{ marginBottom: "18px" }}>
            All student management, webcam recognition, and report APIs are
            protected by your admin session token.
          </p>
          <button type="button" className="btn btn-secondary" onClick={onLogout}>
            Sign Out
          </button>
        </section>

        <section className="card">
          <h2>Change Admin Password</h2>
          {alert && <div className={`alert ${alert.type}`}>{alert.text}</div>}

          <form className="student-form" onSubmit={handleChangePassword}>
            <div className="form-group">
              <label htmlFor="current-pw">Current Password</label>
              <input
                id="current-pw"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="new-pw">New Password (min 6 chars)</label>
              <input
                id="new-pw"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="confirm-pw">Confirm New Password</label>
              <input
                id="confirm-pw"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? "Updating..." : "Update Password"}
            </button>
          </form>
        </section>
      </div>

      <div className="two-col-left-form">
        <section className="card">
          <h2>Add Admin / Staff Account</h2>
          {adminAlert && (
            <div className={`alert ${adminAlert.type}`}>{adminAlert.text}</div>
          )}

          <form className="student-form" onSubmit={handleCreateAdmin}>
            <div className="form-group">
              <label htmlFor="new-admin-username">Username (min 3 chars)</label>
              <input
                id="new-admin-username"
                type="text"
                autoComplete="off"
                placeholder="e.g. teacher1"
                value={newAdminUsername}
                onChange={(e) => setNewAdminUsername(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="new-admin-password">Password (min 6 chars)</label>
              <input
                id="new-admin-password"
                type="password"
                autoComplete="new-password"
                placeholder="Enter password"
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="new-admin-confirm">Confirm Password</label>
              <input
                id="new-admin-confirm"
                type="password"
                autoComplete="new-password"
                placeholder="Confirm password"
                value={newAdminConfirm}
                onChange={(e) => setNewAdminConfirm(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-success"
              disabled={creatingAdmin}
            >
              {creatingAdmin ? "Creating..." : "Create Admin Account"}
            </button>
          </form>
        </section>

        <section className="card">
          <div className="table-header">
            <h2>Admin Accounts ({admins.length})</h2>
            <button
              type="button"
              className="btn-sm btn-edit"
              onClick={reloadAdmins}
            >
              Refresh
            </button>
          </div>

          <div className="table-wrapper">
            {loadingAdmins ? (
              <div className="empty-state">Loading admin accounts...</div>
            ) : admins.length === 0 ? (
              <div className="empty-state">No admin accounts found.</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Username</th>
                    <th>Created At</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {admins.map((a) => {
                    const isSelf = a.id === admin?.id;
                    const disableDelete =
                      isSelf || admins.length <= 1 || deletingAdminId === a.id;
                    return (
                      <tr key={a.id}>
                        <td>{a.id}</td>
                        <td>
                          {a.username}{" "}
                          {isSelf && <span className="badge badge-auto">You</span>}
                        </td>
                        <td>{a.created_at}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-sm btn-delete"
                            disabled={disableDelete}
                            title={
                              isSelf
                                ? "Cannot delete your signed-in account"
                                : "Delete admin account"
                            }
                            onClick={() => handleDeleteAdmin(a)}
                          >
                            {deletingAdminId === a.id ? "Deleting..." : "Delete"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

export default AccountTab;
