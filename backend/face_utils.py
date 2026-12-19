import base64
import json
import os
import threading
import cv2
import numpy as np
from deepface import DeepFace

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FACE_DATA_DIR = os.path.join(BASE_DIR, "face_data")

# SFace runs via ONNX Runtime (~0.03s per face after warmup) vs ~45s for TF FaceNet warmup
MODEL_NAME = "SFace"
COSINE_THRESHOLD = 0.593
MAX_IMAGE_DIM = 640

_model_warmed = False
_warmup_lock = threading.Lock()


def warm_up_face_model():
    """Pre-load the SFace model in the background so the first request is fast."""
    global _model_warmed
    with _warmup_lock:
        if _model_warmed:
            return
        try:
            DeepFace.build_model(MODEL_NAME)
            dummy = np.zeros((160, 160, 3), dtype=np.uint8)
            DeepFace.represent(
                img_path=dummy,
                model_name=MODEL_NAME,
                detector_backend="skip",
                enforce_detection=False,
            )
            _model_warmed = True
        except Exception:
            pass


def start_background_warmup():
    thread = threading.Thread(target=warm_up_face_model, daemon=True)
    thread.start()


def get_student_face_path(student_db_id):
    """Return the file path where a student's enrolled face photo is stored."""
    os.makedirs(FACE_DATA_DIR, exist_ok=True)
    return os.path.join(FACE_DATA_DIR, f"student_{student_db_id}.jpg")


def resize_if_large(img_bgr, max_dim=MAX_IMAGE_DIM):
    """Downscale oversized images while preserving aspect ratio for fast processing."""
    height, width = img_bgr.shape[:2]
    largest = max(height, width)
    if largest <= max_dim:
        return img_bgr
    scale = max_dim / float(largest)
    new_w = max(1, int(width * scale))
    new_h = max(1, int(height * scale))
    return cv2.resize(img_bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)


def decode_base64_image(image_data_url):
    """Convert a browser base64 image string into a resized OpenCV BGR image."""
    if not image_data_url or not isinstance(image_data_url, str):
        raise ValueError("No image data provided.")

    encoded = (
        image_data_url.split(",", 1)[1]
        if "," in image_data_url
        else image_data_url
    )

    try:
        image_bytes = base64.b64decode(encoded)
    except Exception as exc:
        raise ValueError("Invalid base64 image format.") from exc

    np_array = np.frombuffer(image_bytes, dtype=np.uint8)
    img_bgr = cv2.imdecode(np_array, cv2.IMREAD_COLOR)

    if img_bgr is None:
        raise ValueError("Could not decode image. Please try capturing again.")

    return resize_if_large(img_bgr)


def cosine_distance(vec_a, vec_b):
    """
    Calculate cosine distance between two face embeddings.
    0.0 means identical faces; <= 0.593 is considered a match for SFace.
    """
    a = np.asarray(vec_a, dtype=np.float32)
    b = np.asarray(vec_b, dtype=np.float32)
    norm_a = np.linalg.norm(a)
    norm_b = np.linalg.norm(b)
    if norm_a == 0 or norm_b == 0:
        return 1.0
    similarity = np.dot(a, b) / (norm_a * norm_b)
    return float(1.0 - similarity)


def enroll_student_face(image_data_url, student_db_id):
    """
    Detect a single face using DeepFace (OpenCV backend) in memory,
    extract an SFace embedding, and save the photo.
    """
    img_bgr = decode_base64_image(image_data_url)

    try:
        representations = DeepFace.represent(
            img_path=img_bgr,
            model_name=MODEL_NAME,
            detector_backend="opencv",
            enforce_detection=True,
        )
    except ValueError as exc:
        raise ValueError(
            "No face detected. Please look directly at the camera in good lighting."
        ) from exc
    except Exception as exc:
        raise ValueError(f"Face recognition error: {str(exc)}") from exc

    if not representations:
        raise ValueError(
            "No face detected. Please look directly at the camera in good lighting."
        )
    if len(representations) > 1:
        raise ValueError(
            "Multiple faces detected. Only one person should be in front of the camera."
        )

    embedding = representations[0]["embedding"]
    final_path = get_student_face_path(student_db_id)
    os.makedirs(FACE_DATA_DIR, exist_ok=True)
    cv2.imwrite(final_path, img_bgr)
    return embedding


def recognize_faces_from_image(image_data_url, enrolled_students):
    """
    Detect all faces in a webcam snapshot and match each face against
    enrolled students' stored SFace embeddings.
    """
    img_bgr = decode_base64_image(image_data_url)
    img_height, img_width = img_bgr.shape[:2]
    frame_size = {"width": int(img_width), "height": int(img_height)}

    known_students = []
    for student in enrolled_students:
        try:
            embedding = json.loads(student["face_embedding"])
            known_students.append({
                "id": student["id"],
                "student_id": student["student_id"],
                "name": student["name"],
                "department": student["department"],
                "embedding": embedding,
            })
        except (TypeError, json.JSONDecodeError):
            continue

    try:
        representations = DeepFace.represent(
            img_path=img_bgr,
            model_name=MODEL_NAME,
            detector_backend="opencv",
            enforce_detection=True,
        )
    except ValueError:
        return {
            "faces_detected": 0,
            "matches": [],
            "unmatched_count": 0,
            "unknown_boxes": [],
            "frame_size": frame_size,
        }

    matches = []
    matched_db_ids = set()
    unknown_boxes = []

    for rep in representations:
        live_embedding = rep["embedding"]
        facial_area = rep.get("facial_area")
        best_student = None
        best_distance = float("inf")

        for known in known_students:
            dist = cosine_distance(live_embedding, known["embedding"])
            if dist < best_distance:
                best_distance = dist
                best_student = known

        if best_student and best_distance <= COSINE_THRESHOLD:
            if best_student["id"] not in matched_db_ids:
                matched_db_ids.add(best_student["id"])
                confidence = round(max(0.0, (1.0 - best_distance)) * 100, 1)
                matches.append({
                    "id": best_student["id"],
                    "student_id": best_student["student_id"],
                    "name": best_student["name"],
                    "department": best_student["department"],
                    "distance": round(best_distance, 4),
                    "confidence": confidence,
                    "facial_area": facial_area,
                })
        else:
            if facial_area:
                unknown_boxes.append(facial_area)

    return {
        "faces_detected": len(representations),
        "matches": matches,
        "unmatched_count": len(unknown_boxes),
        "unknown_boxes": unknown_boxes,
        "frame_size": frame_size,
    }
