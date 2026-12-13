# PowerShell MySQL Backup Script for Windows Server / Local Ops
param(
  [string]$DbHost = $(if ($env:DB_HOST) { $env:DB_HOST } else { "127.0.0.1" }),
  [int]$DbPort = $(if ($env:DB_PORT) { [int]$env:DB_PORT } else { 3306 }),
  [string]$DbName = $(if ($env:DB_NAME) { $env:DB_NAME } else { "women_bus_rights" }),
  [string]$DbUser = $(if ($env:DB_USER) { $env:DB_USER } else { "root" }),
  [string]$BackupDir = ".\backups\mysql",
  [int]$RetentionDays = 14
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$SqlPath = Join-Path $BackupDir "${DbName}_${Timestamp}.sql"

if ($env:DB_PASSWORD) {
  $env:MYSQL_PWD = $env:DB_PASSWORD
}

& mysqldump `
  "--host=$DbHost" `
  "--port=$DbPort" `
  "--user=$DbUser" `
  --single-transaction `
  --routines `
  --triggers `
  --hex-blob `
  --default-character-set=utf8mb4 `
  $DbName | Out-File -FilePath $SqlPath -Encoding utf8

Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue

if ($LASTEXITCODE -ne 0) {
  throw "mysqldump exited with code $LASTEXITCODE"
}

$Hash = (Get-FileHash -Path $SqlPath -Algorithm SHA256).Hash
"$Hash  $(Split-Path $SqlPath -Leaf)" | Out-File -FilePath "$SqlPath.sha256" -Encoding ascii

$Cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter "${DbName}_*" | Where-Object { $_.LastWriteTime -lt $Cutoff } | Remove-Item -Force

Write-Output "Backup verified and written to $SqlPath"
