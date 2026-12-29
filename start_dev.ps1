# Start RunwayPulse FastAPI Backend (port 8000) + Frontend UI (port 4173)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Py = Join-Path $Root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $Py)) {
  Write-Error "Missing backend virtualenv at backend\.venv. Create it with: python -m venv backend\.venv && backend\.venv\Scripts\pip install -r backend\requirements.txt"
}

Write-Host "Starting RunwayPulse FastAPI Backend (YOLO11m ONNX) on http://127.0.0.1:8000 ..."
$backend = Start-Process -FilePath $Py -ArgumentList "-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000" -PassThru

Write-Host "Building & starting RunwayPulse UI preview on http://127.0.0.1:4173 ..."
npm run build | Out-Host
$frontend = Start-Process -FilePath "npx.cmd" -ArgumentList "vite", "preview", "--host", "0.0.0.0", "--port", "4173", "--strictPort" -PassThru

Write-Host "`nRunwayPulse is running:`n  Frontend UI:  http://127.0.0.1:4173 (or http://localhost:4173)`n  FastAPI Docs: http://127.0.0.1:8000/docs`nPress Ctrl+C or close this window to stop both servers."

try {
  Wait-Process -Id $backend.Id, $frontend.Id
} finally {
  if ($backend -and -not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
  if ($frontend -and -not $frontend.HasExited) { Stop-Process -Id $frontend.Id -Force }
}
