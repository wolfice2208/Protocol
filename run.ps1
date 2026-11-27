# ПРОТОКОЛ - запуск стабильной версии (Windows PowerShell)
#
# Что делает:
#   1. находит свободные порты (по умолчанию backend 8000, фронтенд 5173);
#   2. создаёт .venv и ставит зависимости (только при первом запуске);
#   3. прописывает адрес backend в dist\config.js;
#   4. поднимает backend и раздаёт собранный фронтенд;
#   5. открывает браузер.
#
# Остановка: закройте два окна консоли (backend и frontend) или нажмите Ctrl+C в них.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$dist = Join-Path $frontend "dist"
$venv = Join-Path $root ".venv"
$python = Join-Path $venv "Scripts\python.exe"

function Write-Step($text) { Write-Host "==> $text" -ForegroundColor Green }

function Test-PortBusy([int]$port) {
    try {
        $client = New-Object Net.Sockets.TcpClient
        $client.Connect("127.0.0.1", $port)
        $client.Close()
        return $true
    } catch { return $false }
}

function Find-FreePort([int[]]$candidates) {
    foreach ($port in $candidates) {
        if (-not (Test-PortBusy $port)) { return $port }
    }
    return $null
}

if (-not (Test-Path $backend)) {
    Write-Host "Не найдена папка backend рядом со скриптом." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path (Join-Path $dist "index.html"))) {
    Write-Host "Не найдена собранная версия frontend\dist." -ForegroundColor Red
    exit 1
}

$backendPort = Find-FreePort @(8000, 8010, 8020, 8030)
$frontendPort = Find-FreePort @(5173, 5180, 5190, 5200)
if (-not $backendPort -or -not $frontendPort) {
    Write-Host "Не нашёл свободные порты. Закройте лишние приложения и повторите." -ForegroundColor Red
    exit 1
}

# --- Python и окружение -----------------------------------------------------
Write-Step "Проверяю Python"
$pyExe = $null
$pyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
    $pyExe = "py"
    $pyArgs = @("-3")
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    $pyExe = "python"
} else {
    Write-Host "Python не найден. Установите Python 3.11+ и запустите снова." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $python)) {
    Write-Step "Создаю виртуальное окружение .venv"
    & $pyExe @pyArgs -m venv $venv
    if (-not (Test-Path $python)) {
        Write-Host "Не удалось создать .venv." -ForegroundColor Red
        exit 1
    }
}

Write-Step "Ставлю зависимости (при первом запуске это занимает пару минут)"
& $python -m pip install --disable-pip-version-check -q -r (Join-Path $backend "requirements.txt")
if ($LASTEXITCODE -ne 0) {
    Write-Host "Не удалось установить зависимости. Проверьте интернет и повторите запуск." -ForegroundColor Red
    exit 1
}

# --- Адрес API для собранного фронтенда ------------------------------------
$apiUrl = "http://127.0.0.1:$backendPort"
$configPath = Join-Path $dist "config.js"
$configContent = "window.__PROTOKOL_API__ = '$apiUrl';" + [Environment]::NewLine
[System.IO.File]::WriteAllText($configPath, $configContent, (New-Object System.Text.UTF8Encoding($false)))
Write-Step "API для фронтенда: $apiUrl"

# --- Запуск: два отдельных процесса, окна можно закрыть --------------------
$env:CORS_ORIGINS = "http://127.0.0.1:$frontendPort,http://localhost:$frontendPort"

Write-Step "Запускаю backend на $apiUrl"
$backendProcess = Start-Process -FilePath $python `
    -ArgumentList @("-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", [string]$backendPort) `
    -WorkingDirectory $backend -PassThru
if (-not $backendProcess) {
    Write-Host "Не удалось запустить backend." -ForegroundColor Red
    exit 1
}

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $response = Invoke-WebRequest -Uri "$apiUrl/api/system/health" -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
}
if ($ready) {
    Write-Step "Backend готов (pid $($backendProcess.Id))"
} else {
    Write-Host "Backend не ответил за 30 секунд. Проверьте окно консоли backend." -ForegroundColor Red
}

Write-Step "Запускаю фронтенд на http://127.0.0.1:$frontendPort"
$frontendProcess = Start-Process -FilePath $python `
    -ArgumentList @("-m", "http.server", [string]$frontendPort, "--bind", "127.0.0.1", "--directory", "dist") `
    -WorkingDirectory $frontend -PassThru

Start-Sleep -Seconds 2
Start-Process "http://127.0.0.1:$frontendPort/" | Out-Null

Write-Host ""
Write-Host "ПРОТОКОЛ запущен." -ForegroundColor Green
Write-Host "  Интерфейс: http://127.0.0.1:$frontendPort"
Write-Host "  API:       $apiUrl/docs"
Write-Host "  Остановка: закройте окна консоли (backend pid $($backendProcess.Id), frontend pid $($frontendProcess.Id))"
