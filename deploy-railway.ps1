# Voxly -> Railway: установка CLI, вход, проект, переменные из .env, диск /data, деплой, адрес.
# Запуск: двойной щелчок по deploy-railway.cmd (или powershell -ExecutionPolicy Bypass -File deploy-railway.ps1)
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$svc = 'voxly'
function Run($what) { Write-Host "`n> $what" -ForegroundColor Cyan }
function Check($msg) { if ($LASTEXITCODE -ne 0) { Write-Host "ОШИБКА: $msg" -ForegroundColor Red; exit 1 } }

Run 'Railway CLI'
if (-not (Get-Command railway -ErrorAction SilentlyContinue)) {
  npm i -g @railway/cli; Check 'не удалось установить @railway/cli'
  $env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')
}
railway --version

Run 'Вход в Railway (откроется браузер — подтвердите)'
railway whoami 2>$null
if ($LASTEXITCODE -ne 0) { railway login; Check 'вход не выполнен' }

Run 'Проект'
railway status 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  railway init -n voxly; Check 'не удалось создать проект'
  railway add -s $svc; Check 'не удалось создать сервис'
} else { Write-Host 'Папка уже привязана к проекту Railway' }

Run 'Переменные из .env'
$skip = @('PORT','DEBUG_STT','RECORD','GEMINI_URL')
$vars = @{}
if (Test-Path .env) {
  foreach ($l in Get-Content .env -Encoding UTF8) {
    if ($l -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$' -and $Matches[2] -ne '' -and $skip -notcontains $Matches[1]) {
      $vars[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
    }
  }
}
if (-not $vars.ContainsKey('GEMINI_API_KEY')) { Write-Host 'ОШИБКА: в .env нет GEMINI_API_KEY' -ForegroundColor Red; exit 1 }
$vars['DATA_DIR'] = '/data'
$vars['NODE_ENV'] = 'production'
if (-not $vars.ContainsKey('ACCESS_CODE')) { $vars['ACCESS_CODE'] = [string](Get-Random -Minimum 100000 -Maximum 999999) }
foreach ($k in $vars.Keys) {
  railway variable set "$k=$($vars[$k])" -s $svc --skip-deploys | Out-Null; Check "не удалось задать $k"
  Write-Host "  $k задан"
}

Run 'Диск /data для voices.json и logs'
$vol = railway volume -s $svc list 2>$null | Out-String
if ($vol -notmatch '/data') { railway volume -s $svc add -m /data; Check 'не удалось создать диск' } else { Write-Host 'Диск уже есть' }

Run 'Загрузка и сборка (пара минут: npm install + скачивание моделей)'
railway up -s $svc -c; Check 'сборка не прошла — смотрите лог выше'

Run 'Адрес сайта'
railway domain -s $svc
Write-Host "`nКод доступа к сайту (ACCESS_CODE): $($vars['ACCESS_CODE'])" -ForegroundColor Green
Write-Host 'Логи работы: railway logs -s voxly' -ForegroundColor Green
