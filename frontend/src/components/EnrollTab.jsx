import { useEffect, useRef, useState } from "react";
import { API_BASE, apiFetch, getAuthToken } from "../config";

function EnrollTab({
  students,
  selectedStudentId,
  setSelectedStudentId,
  onEnrollmentSuccess,
  onUnauthorized,
}) {
  const [cameraActive, setCameraActive] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [alert, setAlert] = useState(null);
  const [imageVersion, setImageVersion] = useState(0);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setAlert(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
    } catch {
      setAlert({
        type: "error",
        text: "Could not access webcam. Please allow camera permission in your browser.",
      });
    }
  };

  const sendFaceForEnrollment = async (imageDataUrl) => {
    if (!selectedStudentId) {
      setAlert({ type: "error", text: "Please select a student first." });
      return;
    }

    setEnrolling(true);
    setAlert({
      type: "info",
      text: "Analyzing face with OpenCV & DeepFace...",
    });

    try {
      const res = await apiFetch(
        `/students/${selectedStudentId}/enroll-face`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: imageDataUrl }),
        },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setAlert({ type: "error", text: data.error || "Enrollment failed." });
        return;
      }

      setAlert({ type: "success", text: data.message });
      setImageVersion((v) => v + 1);
      onEnrollmentSuccess();
    } catch {
      setAlert({
        type: "error",
        text: "Could not reach Flask backend during enrollment.",
      });
    } finally {
      setEnrolling(false);
    }
  };

  const handleCaptureAndEnroll = () => {
    if (!videoRef.current || !canvasRef.current || !streamRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    sendFaceForEnrollment(canvas.toDataURL("image/jpeg", 0.92));
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => sendFaceForEnrollment(reader.result);
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const selectedStudent = students.find(
    (s) => String(s.id) === String(selectedStudentId)
  );

  return (
    <main className="page-container">
      <div className="two-col-media">
        <section className="card">
          <h2>Webcam Face Capture</h2>
          {alert && <div className={`alert ${alert.type}`}>{alert.text}</div>}

          <div className="form-group" style={{ marginBottom: "16px" }}>
            <label htmlFor="student-select">Select Student to Enroll</label>
            <select
              id="student-select"
              value={selectedStudentId}
              onChange={(e) => {
                setSelectedStudentId(e.target.value);
                setAlert(null);
              }}
            >
              <option value="">-- Choose a student --</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.student_id} — {s.name} (
                  {s.face_enrolled ? "Enrolled" : "Not Enrolled"})
                </option>
              ))}
            </select>
          </div>

          <div className="video-box">
            <video
              ref={videoRef}
              className="video-feed"
              autoPlay
              playsInline
              muted
            />
            {!cameraActive && (
              <div className="video-placeholder">
                Camera is off. Click &quot;Start Camera&quot; below to preview
                your webcam.
              </div>
            )}
          </div>

          <canvas ref={canvasRef} style={{ display: "none" }} />

          <div className="form-actions">
            {!cameraActive ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={startCamera}
              >
                Start Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-success"
                  style={{ flex: 1 }}
                  disabled={enrolling || !selectedStudentId}
                  onClick={handleCaptureAndEnroll}
                >
                  {enrolling ? "Enrolling..." : "Capture & Enroll Face"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={stopCamera}
                >
                  Stop Camera
                </button>
              </>
            )}
          </div>

          <div className="upload-divider">
            <label htmlFor="photo-upload" style={{ fontWeight: 600 }}>
              Or upload a photo file instead:
            </label>
            <input
              id="photo-upload"
              type="file"
              accept="image/*"
              disabled={enrolling || !selectedStudentId}
              onChange={handleFileUpload}
              style={{ display: "block", marginTop: "8px" }}
            />
          </div>
        </section>

        <section className="card">
          <h2>Enrollment Preview</h2>
          {selectedStudent ? (
            <>
              <p>
                <strong>Name:</strong> {selectedStudent.name}
              </p>
              <p style={{ marginTop: "4px" }}>
                <strong>ID:</strong> {selectedStudent.student_id} |{" "}
                <strong>Department:</strong> {selectedStudent.department}
              </p>
              <p style={{ marginTop: "4px" }}>
                <strong>Status:</strong>{" "}
                <span
                  className={`badge ${
                    selectedStudent.face_enrolled
                      ? "badge-ready"
                      : "badge-pending"
                  }`}
                >
                  {selectedStudent.face_enrolled ? "Enrolled" : "Not Enrolled"}
                </span>
              </p>

              <div className="face-preview-box">
                {selectedStudent.face_enrolled ? (
                  <img
                    className="face-preview-img"
                    src={`${API_BASE}/students/${selectedStudent.id}/face-image?v=${imageVersion}&token=${encodeURIComponent(
                      getAuthToken()
                    )}`}
                    alt={`${selectedStudent.name} enrolled face`}
                  />
                ) : (
                  <span className="empty-state">
                    No face photo enrolled yet.
                  </span>
                )}
              </div>

              <p className="helper-text">
                Tips: Look straight at the camera in good lighting and ensure
                only one person is visible in the frame.
              </p>
            </>
          ) : (
            <div className="empty-state">
              Register a student on the Students tab first, then select them
              here.
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default EnrollTab;

