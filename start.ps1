$ErrorActionPreference = 'Stop'

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerDir = Join-Path $ProjectDir 'server'
$ClientDir = Join-Path $ProjectDir 'client'

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Error 'Necesitas instalar Node.js y npm para iniciar los proyectos.'
  exit 1
}

foreach ($dir in @($ServerDir, $ClientDir)) {
  if (-not (Test-Path (Join-Path $dir 'node_modules'))) {
    Write-Error "Faltan dependencias. Ejecuta: npm --prefix `"$dir`" install"
    exit 1
  }
}

$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmCmd) { $npmCmd = (Get-Command npm).Source }

Write-Host 'Iniciando servidor (:4000) y cliente (:5173). Usa Ctrl+C para detener ambos.'
$serverProc = Start-Process -FilePath $npmCmd -ArgumentList 'start' -WorkingDirectory $ServerDir -NoNewWindow -PassThru
$clientProc = Start-Process -FilePath $npmCmd -ArgumentList 'run', 'dev' -WorkingDirectory $ClientDir -NoNewWindow -PassThru

try {
  while (-not $serverProc.HasExited -and -not $clientProc.HasExited) {
    Start-Sleep -Milliseconds 500
  }
} finally {
  Write-Host "`nDeteniendo cliente y servidor..."
  foreach ($proc in @($serverProc, $clientProc)) {
    if ($proc -and -not $proc.HasExited) {
      & taskkill /PID $proc.Id /T /F 2>$null | Out-Null
    }
  }
}
