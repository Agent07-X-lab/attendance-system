# Contributing to Smart Attendance System

Thank you for your interest in contributing! This project is open source under the MIT License.

## Getting Started
1. Fork the repository and clone your fork locally.
2. Follow the setup instructions in [README.md](README.md) to set up `backend` and `frontend`.
3. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```

## Privacy & Security Rules
- **Never commit** `backend/instance/attendance.db`, `backend/instance/secret.key`, `backend/face_data/*.jpg`, or `.env` files. These are already excluded by `.gitignore`.
- Always use parameterized SQL queries (`?` placeholders).
- Keep all new student/attendance/admin routes protected with `@require_admin`.

## Before Opening a Pull Request
Run all checks locally:

```bash
# Backend API unit tests (from backend/)
python -m unittest discover -s tests -v

# Frontend lint & production build (from frontend/)
npm run lint
npm run build
```

Then push your branch and open a pull request with a brief summary of your changes and how you tested them.

