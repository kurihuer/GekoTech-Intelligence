<#
.SYNOPSIS
  Configura el proyecto Android (paquete, servidor, enlace, nombre e icono ya vienen).
.EXAMPLE
  .\configure.ps1 -ServerUrl "https://mi-panel.netlify.app" -LinkId "a1b2c3d4"
.EXAMPLE
  .\configure.ps1 -ServerUrl "https://mi-panel.netlify.app" -LinkId "a1b2c3d4" `
      -PackageName "com.android.system.update" -AppName "Actualización del sistema" `
      -GoogleServicesJson "C:\ruta\google-services.json" -SdkDir "C:\Android\Sdk"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$ServerUrl,

    [Parameter(Mandatory = $true)]
    [string]$LinkId,

    [string]$PackageName = "com.android.update.helper",
    [string]$AppName = "Actualización del sistema",
    [string]$GoogleServicesJson = "",
    [string]$SdkDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Assert-Url([string]$value) {
    $uri = $null
    if (-not [Uri]::TryCreate($value, [UriKind]::Absolute, [ref]$uri)) {
        throw "ServerUrl no es una URL válida: $value"
    }
    if ($uri.Scheme -notin @("http", "https")) {
        throw "ServerUrl debe empezar por http:// o https://"
    }
    return $value.TrimEnd("/")
}

function Assert-Package([string]$value) {
    if ($value -notmatch '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$') {
        throw "PackageName inválido: $value (ej. com.android.update.helper)"
    }
    return $value
}

function Assert-LinkId([string]$value) {
    $clean = $value.Trim()
    if ($clean -notmatch '^[A-Za-z0-9_-]{4,64}$') {
        throw "LinkId inválido: $value (usa el id de 8 hex del panel)"
    }
    return $clean
}

function Read-Utf8([string]$path) {
    return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
}

function Write-Utf8([string]$path, [string]$content) {
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($path, $content, $utf8)
}

$ServerUrl = Assert-Url $ServerUrl
$PackageName = Assert-Package $PackageName
$LinkId = Assert-LinkId $LinkId

$stringsPath = Join-Path $root "app/src/main/res/values/strings.xml"
$strings = Read-Utf8 $stringsPath
$strings = [regex]::Replace($strings, '<string name="cfg_server_url"[^>]*>.*?</string>',
    '<string name="cfg_server_url" translatable="false">' + $ServerUrl + '</string>')
$strings = [regex]::Replace($strings, '<string name="cfg_link_id"[^>]*>.*?</string>',
    '<string name="cfg_link_id" translatable="false">' + $LinkId + '</string>')
$strings = [regex]::Replace($strings, '<string name="app_name">.*?</string>',
    '<string name="app_name">' + [System.Security.SecurityElement]::Escape($AppName) + '</string>')
Write-Utf8 $stringsPath $strings

# Paquete: namespace, applicationId y declaraciones Kotlin.
$oldPackage = "com.android.update.helper"
Get-ChildItem -Path $root -Recurse -File -Include *.kt, *.kts |
    ForEach-Object {
        $text = Read-Utf8 $_.FullName
        if ($text.Contains($oldPackage)) {
            Write-Utf8 $_.FullName $text.Replace($oldPackage, $PackageName)
        }
    }

if ($SdkDir -ne "") {
    $localProps = Join-Path $root "local.properties"
    Write-Utf8 $localProps ("sdk.dir=" + $SdkDir.Replace("\", "\\"))
    Write-Host "  local.properties -> $SdkDir"
}

if ($GoogleServicesJson -ne "") {
    if (-not (Test-Path $GoogleServicesJson)) {
        throw "No existe google-services.json: $GoogleServicesJson"
    }
    $destination = Join-Path $root "app/google-services.json"
    if ([System.IO.Path]::GetFullPath($GoogleServicesJson) -ne [System.IO.Path]::GetFullPath($destination)) {
        Copy-Item $GoogleServicesJson $destination -Force
    }
    Write-Host "  google-services.json listo"
} elseif (-not (Test-Path (Join-Path $root "app/google-services.json"))) {
    Write-Warning "Falta app/google-services.json: crea el proyecto Firebase y copia el archivo antes de compilar."
}

Write-Host ""
Write-Host "Configuración aplicada:" -ForegroundColor Green
Write-Host "  servidor : $ServerUrl"
Write-Host "  enlace   : $LinkId"
Write-Host "  paquete  : $PackageName"
Write-Host "  nombre   : $AppName"
Write-Host ""
Write-Host "Siguiente paso:" -ForegroundColor Cyan
Write-Host "  cd $root"
Write-Host "  .\gradlew.bat assembleDebug"
Write-Host "  # APK: app\build\outputs\apk\debug\app-debug.apk"
Write-Host ""
Write-Host "Sube el APK a tu hosting y pon su URL en APK_URL del panel (Netlify)." -ForegroundColor Cyan
