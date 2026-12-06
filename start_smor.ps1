# Script de arranque rápido — SMOR 3D Wound Care AI
Write-Host "A iniciar Backend Python FastAPI (http://localhost:8000)..." -ForegroundColor Cyan
Start-Process -NoNewWindow -FilePath "$PSScriptRoot\backend\.venv\Scripts\uvicorn.exe" -ArgumentList "app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory "$PSScriptRoot\backend"

Write-Host "A iniciar Frontend Web App / PWA (http://localhost:5173)..." -ForegroundColor Emerald
Set-Location "$PSScriptRoot\frontend"
npm run dev
