# Women's Bus Rights Portal (Module 1: Foundation & Design System)

A full-stack, accessible, bilingual (English & தமிழ்) civic platform empowering women bus passengers to report transit rights violations, track resolutions, and support depot/admin accountability.

## Project Structure

```text
women bus complaints/
├── .env.example
├── .gitignore
├── README.md
├── database/
│   ├── schema.sql
│   └── seed.sql
├── shared/
│   └── constants/
│       └── domain.json
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   ├── run.py
│   ├── test_db.py
│   ├── tests/test_app.py
│   └── app/
│       ├── __init__.py
│       ├── config.py
│       ├── errors.py
│       ├── common/
│       ├── database/
│       ├── health/
│       ├── auth/
│       ├── complaints/
│       ├── officer/
│       ├── admin/
│       ├── ai/
│       └── voice/
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── styles/
        ├── context/
        ├── services/
        ├── components/
        ├── features/
        ├── pages/
        └── test/
```

## 1. Environment Setup

Copy the example environment files:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Update `backend/.env` with your MySQL credentials (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`).

## 2. Dependency Installation

### Backend (Python / Flask)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Frontend (React / Vite)

```powershell
cd frontend
npm install
```

## 3. MySQL Database Initialization & Connection Test

Ensure MySQL/MariaDB is running on `127.0.0.1:3306`, then run:

```powershell
cd backend
python test_db.py --init
```

To verify an existing database without re-applying SQL:

```powershell
cd backend
python test_db.py
```

## 4. Startup Instructions

### Start Flask Backend (`http://127.0.0.1:5000`)

```powershell
cd backend
python run.py
```

### Start React Frontend (`http://127.0.0.1:5173`)

```powershell
cd frontend
npm run dev
```

## 5. Verification Tests

```powershell
# Backend API tests
cd backend
pytest

# Frontend homepage & accessibility tests + production build check
cd frontend
npm test
npm run build
```
