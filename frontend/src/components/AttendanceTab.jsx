import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../config";

function playSuccessChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.08, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.19);
    });
  } catch {
    // Ignore audio errors if browser blocks autoplay
  }
}

function AttendanceTab({ onUnauthorized }) {
  const [cameraActive, setCameraActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scanAlert, setScanAlert] = useState(null);
  const [todayDate, setTodayDate] = useState("");
  const [todayRecords, setTodayRecords] = useState([]);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const scanningRef = useRef(false);
  const overlayTimerRef = useRef(null);

  const clearOverlay = useCallback(() => {
    if (overlayTimerRef.current) {
      clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
    const overlay = overlayRef.current;
    if (overlay) {
      const ctx = overlay.getContext("2d");
      ctx.clearRect(0, 0, overlay.width, overlay.height);
    }
  }, []);

  const drawFaceOverlays = useCallback(
    (frameSize, recognizedList, unknownBoxes) => {
      const overlay = overlayRef.current;
      if (!overlay || !frameSize?.width || !frameSize?.height) return;

      const cw = overlay.clientWidth || frameSize.width;
      const ch = overlay.clientHeight || frameSize.height;
      overlay.width = cw;
      overlay.height = ch;

      const ctx = overlay.getContext("2d");
      ctx.clearRect(0, 0, cw, ch);

      // Match CSS object-fit: cover scaling & crop offset
      const scale = Math.max(cw / frameSize.width, ch / frameSize.height);
      const offsetX = (cw - frameSize.width * scale) / 2;
      const offsetY = (ch - frameSize.height * scale) / 2;

      const drawBox = (box, label, color) => {
        if (!box || box.w === undefined) return;
        // Video preview is horizontally mirrored via CSS scaleX(-1)
        const mirroredX = frameSize.width - (box.x + box.w);
        const x = offsetX + mirroredX * scale;
        const y = offsetY + box.y * scale;
        const w = box.w * scale;
        const h = box.h * scale;

        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);

        ctx.font = "600 13px Segoe UI, sans-serif";
        const textWidth = ctx.measureText(label).width;
        const labelY = y > 24 ? y - 24 : y + h;
        ctx.fillStyle = color;
        ctx.fillRect(x, labelY, textWidth + 12, 22);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, x + 6, labelY + 15);
      };

      recognizedList.forEach((r) => {
        drawBox(r.facial_area, `${r.name} (${r.confidence}%)`, "#10b981");
      });

      unknownBoxes.forEach((box) => {
        drawBox(box, "Unknown Face", "#f59e0b");
      });

      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = setTimeout(() => {
        clearOverlay();
      }, 2500);
    },
    [clearOverlay]
  );

  const fetchTodayAttendance = useCallback(async () => {
    try {
      const res = await apiFetch("/attendance/today", {}, onUnauthorized);
      const data = await res.json();
      if (res.ok) {
        setTodayDate(data.date || "");
        setTodayRecords(data.records || []);
      }
    } catch {
      // Ignore transient load error
    }
  }, [onUnauthorized]);

  const stopCamera = useCallback(() => {
    setAutoScan(false);
    clearOverlay();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, [clearOverlay]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialToday() {
      try {
        const res = await apiFetch("/attendance/today", {}, onUnauthorized);
        const data = await res.json();
        if (!cancelled && res.ok) {
          setTodayDate(data.date || "");
          setTodayRecords(data.records || []);
        }
      } catch {
        // Ignore transient load error
      }
    }

    loadInitialToday();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [onUnauthorized, stopCamera]);

  const handleScanAttendance = useCallback(async () => {
    if (
      scanningRef.current ||
      !videoRef.current ||
      !canvasRef.current ||
      !streamRef.current
    ) {
      return;
    }
    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imageDataUrl = canvas.toDataURL("image/jpeg", 0.92);

    scanningRef.current = true;
    setScanning(true);

    try {
      const res = await apiFetch(
        "/attendance/recognize",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: imageDataUrl }),
        },
        onUnauthorized
      );
      const data = await res.json();

      if (!res.ok) {
        setScanAlert({ type: "error", text: data.error || "Scan failed." });
        setAutoScan(false);
        return;
      }

      if (data.faces_detected === 0) {
        clearOverlay();
        setScanAlert({
          type: "info",
          text: "No face detected in camera. Look directly at the webcam.",
        });
        return;
      }

      drawFaceOverlays(
        data.frame_size,
        data.recognized || [],
        data.unknown_boxes || []
      );

      if (data.recognized && data.recognized.length > 0) {
        const newlyMarked = data.recognized.filter((r) => !r.already_marked);
        const alreadyMarked = data.recognized.filter((r) => r.already_marked);

        if (newlyMarked.length > 0) {
          if (soundEnabled) playSuccessChime();
          const names = newlyMarked
            .map((r) => `${r.name} (${r.student_id}, ${r.confidence}% match)`)
            .join(", ");
          setScanAlert({
            type: "success",
            text: `Attendance Marked Present: ${names}`,
          });
          fetchTodayAttendance();
        } else if (alreadyMarked.length > 0) {
          const names = alreadyMarked
            .map((r) => `${r.name} (${r.student_id})`)
            .join(", ");
          setScanAlert({
            type: "info",
            text: `Already marked today: ${names}`,
          });
        }
      } else if (data.unmatched_count > 0) {
        setScanAlert({
          type: "warning",
          text: "Face detected, but it did not match any enrolled student.",
        });
      }
    } catch {
      setScanAlert({
        type: "error",
        text: "Could not reach Flask backend for recognition.",
      });
      setAutoScan(false);
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  }, [
    clearOverlay,
    drawFaceOverlays,
    fetchTodayAttendance,
    onUnauthorized,
    soundEnabled,
  ]);

  useEffect(() => {
    if (!cameraActive || !autoScan) return;
    const timer = setInterval(() => {
      handleScanAttendance();
    }, 3000);
    return () => clearInterval(timer);
  }, [cameraActive, autoScan, handleScanAttendance]);

  const startCamera = async () => {
    setScanAlert(null);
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
      setScanAlert({
        type: "error",
        text: "Could not access webcam. Please allow camera permission in your browser.",
      });
    }
  };

  return (
    <main className="page-container">
      <div className="two-col-media">
        <section className="card">
          <h2>Live Face Recognition Scanner</h2>
          {scanAlert && (
            <div className={`alert ${scanAlert.type}`}>{scanAlert.text}</div>
          )}

          <div className="video-box">
            <video
              ref={videoRef}
              className="video-feed"
              autoPlay
              playsInline
              muted
            />
            <canvas ref={overlayRef} className="video-overlay" />
            {!cameraActive && (
              <div className="video-placeholder">
                Click &quot;Start Camera&quot; to begin automatic face
                attendance.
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
                  disabled={scanning}
                  onClick={handleScanAttendance}
                >
                  {scanning ? "Scanning..." : "Scan & Mark Attendance"}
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

          {cameraActive && (
            <>
              <label className="auto-scan-row">
                <input
                  type="checkbox"
                  checked={autoScan}
                  onChange={(e) => setAutoScan(e.target.checked)}
                />
                Auto-Scan every 3 seconds while camera is on
              </label>

              <label className="auto-scan-row">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
                Play confirmation chime when attendance is marked
              </label>
            </>
          )}

          <p className="helper-text">
            Enrolled students are marked Present automatically once per day. If a
            webcam or lighting issue occurs, use the Manual Attendance tab as
            fallback.
          </p>
        </section>

        <section className="card">
          <div className="table-header">
            <h2>
              Today&apos;s Attendance ({todayDate || "Today"}) —{" "}
              {todayRecords.length}
            </h2>
            <button
              type="button"
              className="btn-sm btn-edit"
              onClick={fetchTodayAttendance}
            >
              Refresh
            </button>
          </div>

          <div className="table-wrapper">
            {todayRecords.length === 0 ? (
              <div className="empty-state">
                No attendance marked yet today. Scan an enrolled student&apos;s
                face on the left!
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Student ID</th>
                    <th>Name</th>
                    <th>Time</th>
                    <th>Method</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {todayRecords.map((rec) => (
                    <tr key={rec.id}>
                      <td>{rec.student_id}</td>
                      <td>{rec.name}</td>
                      <td>{rec.time}</td>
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
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

export default AttendanceTab;
