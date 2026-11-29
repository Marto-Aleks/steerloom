/**
 * POSIX shell installer for macOS and Linux. Everything runs inside main() so
 * the shell has read the whole script before any command can consume the
 * piped input, and child processes get /dev/null as stdin.
 */
export function installScript(archiveUrl: string, sha256?: string): string {
  if (!/^https?:\/\/[^\s'"]+$/.test(archiveUrl))
    throw new Error('Invalid archive address.')
  if (sha256 !== undefined && !/^[0-9a-f]{64}$/.test(sha256))
    throw new Error('Invalid package checksum.')
  return `#!/bin/sh
# Steerloom local installer for macOS and Linux.
# Installs into ~/steerloom (override with STEERLOOM_DIR). No admin rights needed.
set -eu

ARCHIVE_URL='${archiveUrl}'
ARCHIVE_SHA256='${sha256 ?? ''}'
NODE_MAJOR=22

say() { printf '\\n\\033[1m%s\\033[0m\\n' "$*"; }
fail() { printf '\\n\\033[31m%s\\033[0m\\n' "$*" >&2; exit 1; }

node_ok() {
  command -v node >/dev/null 2>&1 &&
    [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" -ge "$NODE_MAJOR" ] 2>/dev/null
}

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else sha256sum "$1" | awk '{print $1}'; fi
}

install_node() {
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  case "$os" in darwin|linux) ;; *) fail "This installer supports macOS and Linux. On Windows, follow the step-by-step guide." ;; esac
  case "$(uname -m)" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=x64 ;;
    *) fail "Unsupported processor: $(uname -m)" ;;
  esac
  base="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
  say "Installing Node.js $NODE_MAJOR into $DIR/node (only for Steerloom)..."
  sums=$(curl -fsSL "$base/SHASUMS256.txt") || fail "Could not reach nodejs.org."
  file=$(printf '%s\\n' "$sums" | awk -v want="-$os-$arch.tar.gz" 'substr($2, length($2) - length(want) + 1) == want && $2 ~ /^node-v/ {print $2; exit}')
  [ -n "$file" ] || fail "No Node.js download found for $os-$arch."
  expected=$(printf '%s\\n' "$sums" | awk -v f="$file" '$2 == f {print $1}')
  curl -fsSL "$base/$file" -o "$DIR/node.tar.gz" || fail "Node.js download failed."
  [ "$(sha256 "$DIR/node.tar.gz")" = "$expected" ] || fail "Node.js download did not match its checksum."
  # Only Steerloom's own Node.js folder is replaced, never another "node".
  # An empty folder, or one left by an install that stopped halfway, is ours.
  if [ -e "$DIR/node" ] && [ ! -x "$DIR/node/bin/node" ] && [ ! -e "$DIR/node/.steerloom" ] &&
    [ -n "$(ls -A "$DIR/node" 2>/dev/null)" ]; then
    rm -f "$DIR/node.tar.gz"
    fail "$DIR/node exists and is not Steerloom's Node.js. Move it, or set STEERLOOM_DIR to another folder."
  fi
  rm -rf "$DIR/node" && mkdir -p "$DIR/node" && : >"$DIR/node/.steerloom"
  tar -xzf "$DIR/node.tar.gz" -C "$DIR/node" --strip-components 1
  rm -f "$DIR/node.tar.gz"
}

# Replaces the app files and keeps the person's data: .flowlens/ (accounts,
# encrypted connections, dashboards) and .env.local (their own settings).
replace_app() {
  APP="$DIR/steerloom-local"
  mkdir -p "$APP"
  for entry in "$APP"/* "$APP"/.[!.]*; do
    [ -e "$entry" ] || continue
    case "\${entry##*/}" in .flowlens|.env.local) ;; *) rm -rf "$entry" ;; esac
  done
  cp -R "$1/steerloom-local/." "$APP/"
}

write_launchers() {
  NODE_BIN=$(command -v node)
  cat >"$DIR/start-steerloom" <<START
#!/bin/sh
# Starts Steerloom in the background (if it is not running yet) and opens it.
cd "$APP" || exit 1
"$NODE_BIN" "$APP/server.mjs" --open >>"$DIR/steerloom.log" 2>&1 </dev/null &
START
  cat >"$DIR/stop-steerloom" <<STOP
#!/bin/sh
if pkill -f "$APP/server.mjs" 2>/dev/null; then echo "Steerloom stopped."; else echo "Steerloom was not running."; fi
STOP
  chmod +x "$DIR/start-steerloom" "$DIR/stop-steerloom"

  if [ "$(uname -s)" = Darwin ]; then
    BUNDLE="$HOME/Applications/Steerloom.app"
    rm -rf "$BUNDLE"
    mkdir -p "$BUNDLE/Contents/MacOS" "$BUNDLE/Contents/Resources"
    cat >"$BUNDLE/Contents/MacOS/Steerloom" <<LAUNCH
#!/bin/sh
exec "$DIR/start-steerloom"
LAUNCH
    chmod +x "$BUNDLE/Contents/MacOS/Steerloom"
    sips -s format icns "$APP/dist/icons/steerloom-512.png" --out "$BUNDLE/Contents/Resources/Steerloom.icns" >/dev/null 2>&1 || true
    cat >"$BUNDLE/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Steerloom</string>
  <key>CFBundleDisplayName</key><string>Steerloom</string>
  <key>CFBundleIdentifier</key><string>app.steerloom.local</string>
  <key>CFBundleExecutable</key><string>Steerloom</string>
  <key>CFBundleIconFile</key><string>Steerloom</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST
    touch "$BUNDLE"
    LAUNCHER="Open Steerloom from Launchpad or Spotlight (it is in ~/Applications)."
  else
    mkdir -p "$HOME/.local/share/applications"
    cat >"$HOME/.local/share/applications/steerloom.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Steerloom
Comment=Delivery flow briefings from your boards
Exec="$DIR/start-steerloom"
Icon=$APP/dist/icons/steerloom-512.png
Terminal=false
Categories=Office;ProjectManagement;
DESKTOP
    LAUNCHER="Open Steerloom from your applications menu."
  fi
}

# Terminal does not follow the computer's proxy settings; the browser does.
# On a Mac with a system proxy, use it for every download here.
use_system_proxy() {
  [ -n "\${HTTPS_PROXY:-}\${https_proxy:-}" ] && return 0
  command -v scutil >/dev/null 2>&1 || return 0
  P=$(scutil --proxy | awk '/HTTPSEnable : 1/{e=1} /HTTPSProxy :/{h=$3} /HTTPSPort :/{p=$3} END{if(e&&h)printf "http://%s:%s",h,p}')
  [ -n "$P" ] || return 0
  HTTPS_PROXY=$P; HTTP_PROXY=$P; https_proxy=$P; http_proxy=$P
  export HTTPS_PROXY HTTP_PROXY https_proxy http_proxy
  say "Using your computer's proxy ($P)"
}

main() {
  use_system_proxy
  DIR="\${STEERLOOM_DIR:-$HOME/steerloom}"
  mkdir -p "$DIR"
  if [ -x "$DIR/node/bin/node" ]; then PATH="$DIR/node/bin:$PATH"; export PATH; fi
  if ! node_ok; then
    install_node
    PATH="$DIR/node/bin:$PATH"; export PATH
  fi
  say "Using Node.js $(node --version)"

  say "Downloading Steerloom..."
  TMP=$(mktemp -d)
  curl -fsSL "$ARCHIVE_URL" -o "$TMP/steerloom-local.tar.gz" ||
    fail "Download failed.${sha256 ? ' Check that this computer can reach github.com, then try again.' : ' The command is valid for 30 minutes; copy a fresh one from the Steerloom page.'}"
  if [ -n "$ARCHIVE_SHA256" ] && [ "$(sha256 "$TMP/steerloom-local.tar.gz")" != "$ARCHIVE_SHA256" ]; then
    rm -rf "$TMP"
    fail "The download does not match this release. Nothing was changed; try again."
  fi
  tar -xzf "$TMP/steerloom-local.tar.gz" -C "$TMP" || fail "The download could not be unpacked."
  [ -f "$TMP/steerloom-local/server.mjs" ] || fail "The download is incomplete. Copy a fresh command and try again."

  # Stop a running copy before replacing its files: this version, or the
  # development server earlier installers started with npm run dev.
  pkill -f "$DIR/steerloom-local/server.mjs" 2>/dev/null || true
  pkill -f "$DIR/steerloom-local/node_modules/.bin/vite" 2>/dev/null || true
  replace_app "$TMP"
  rm -rf "$TMP"
  write_launchers

  if [ "\${STEERLOOM_NO_START:-}" = 1 ]; then say "Installed. $LAUNCHER"; return 0; fi
  "$DIR/start-steerloom"
  say "Steerloom is opening at http://127.0.0.1:5173/"
  printf '%s\\nYou can close this window. To stop Steerloom: %s/stop-steerloom\\n' "$LAUNCHER" "$DIR"
}

main "$@"
`
}

/**
 * Windows PowerShell installer (Windows PowerShell 5.1 and PowerShell 7), run
 * with `irm ... | iex`. Because iex runs inside the person's own window,
 * failures are reported and the function returns instead of calling exit,
 * which would close that window before the message can be read.
 */
export function installPowerShellScript(
  archiveUrl: string,
  sha256?: string,
): string {
  if (!/^https?:\/\/[A-Za-z0-9._~:/?#[\]@!&()*+,;=%-]+$/.test(archiveUrl))
    throw new Error('Invalid archive address.')
  if (sha256 !== undefined && !/^[0-9a-f]{64}$/.test(sha256))
    throw new Error('Invalid package checksum.')
  return String.raw`# Steerloom local installer for Windows (PowerShell 5.1 or 7).
# Installs into $HOME\steerloom (override with $env:STEERLOOM_DIR). No admin rights needed.

$SteerloomArchiveUrl = '${archiveUrl}'
$SteerloomArchiveSha256 = '${sha256 ?? ''}'

function Write-SteerloomStep([string]$Message) {
  Write-Host ''
  Write-Host $Message -ForegroundColor Cyan
}

# Native programs report failure through exit codes, not PowerShell errors.
# Their warnings on stderr must not stop the install either.
function Invoke-SteerloomNative([string]$What, [scriptblock]$Command) {
  $global:LASTEXITCODE = 0
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $Command } finally { $ErrorActionPreference = $previous }
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)." }
}

# Windows 10 and 11 ship bsdtar. Call it by full path so another tar on PATH
# (for example Git for Windows) cannot misread C:\ paths.
function Get-SteerloomTar {
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (Test-Path -LiteralPath $tar) { return $tar }
  if (Get-Command tar.exe -ErrorAction SilentlyContinue) { return 'tar.exe' }
  throw 'This installer needs Windows 10 (version 1803) or newer, which includes tar.'
}

function Get-SteerloomNodeMajor {
  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { return 0 }
  try { $version = (& node.exe --version 2>$null | Out-String).Trim() } catch { return 0 }
  if ($version -match '^v(\d+)\.') { return [int]$Matches[1] }
  return 0
}

function Install-SteerloomNode([string]$Dir, [int]$Major) {
  $machine = $env:PROCESSOR_ARCHITEW6432
  if (-not $machine) { $machine = $env:PROCESSOR_ARCHITECTURE }
  switch ($machine) {
    'AMD64' { $arch = 'x64' }
    'ARM64' { $arch = 'arm64' }
    default { throw "Unsupported processor: $machine" }
  }
  $base = "https://nodejs.org/dist/latest-v$Major.x"
  Write-SteerloomStep "Installing Node.js $Major into $Dir\node (only for Steerloom)..."
  try { $content = (Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt").Content }
  catch { throw "Could not reach nodejs.org ($($_.Exception.Message)). Check your internet connection or proxy settings." }
  if ($content -is [byte[]]) { $content = [Text.Encoding]::ASCII.GetString($content) }
  $file = $null
  $expected = $null
  foreach ($line in ([string]$content -split '\r?\n')) {
    if ($line -match ('^([0-9a-f]{64})\s+(node-v[0-9.]+-win-' + $arch + '\.zip)$')) {
      $expected = $Matches[1]
      $file = $Matches[2]
      break
    }
  }
  if (-not $file) { throw "No Node.js download found for win-$arch." }
  $zip = Join-Path $Dir 'node.zip'
  try { Invoke-WebRequest -UseBasicParsing -Uri "$base/$file" -OutFile $zip }
  catch { throw "Node.js download failed ($($_.Exception.Message)). Check your internet connection or proxy settings." }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
  if ($actual -ne $expected) {
    Remove-Item -LiteralPath $zip -Force
    throw 'Node.js download did not match its checksum.'
  }
  $target = Join-Path $Dir 'node'
  # Only Steerloom's own Node.js folder is replaced, never another "node".
  # An empty folder, or one left by an install that stopped halfway, is ours.
  if ((Test-Path -LiteralPath $target) -and
      -not (Test-Path -LiteralPath (Join-Path $target 'node.exe')) -and
      -not (Test-Path -LiteralPath (Join-Path $target '.steerloom')) -and
      (Get-ChildItem -LiteralPath $target -Force | Select-Object -First 1)) {
    Remove-Item -LiteralPath $zip -Force
    throw "$target exists and is not Steerloom's Node.js. Move it, or set STEERLOOM_DIR to another folder."
  }
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  New-Item -ItemType File -Force -Path (Join-Path $target '.steerloom') | Out-Null
  # bsdtar reads zip files and strips the top folder much faster than Expand-Archive.
  $tar = Get-SteerloomTar
  Invoke-SteerloomNative 'Unpacking Node.js' { & $tar -xf $zip -C $target --strip-components 1 }
  Remove-Item -LiteralPath $zip -Force
}

function Install-Steerloom {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $nodeMajor = 22
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  } catch { }
  # Let company proxies that use Windows sign-in through (PowerShell 5.1).
  try { [Net.WebRequest]::DefaultWebProxy.Credentials = [Net.CredentialCache]::DefaultNetworkCredentials } catch { }
  try {
    $dir = $env:STEERLOOM_DIR
    if (-not $dir) { $dir = Join-Path $HOME 'steerloom' }
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $nodeDir = Join-Path $dir 'node'
    if (Test-Path -LiteralPath (Join-Path $nodeDir 'node.exe')) { $env:Path = "$nodeDir;$env:Path" }
    if ((Get-SteerloomNodeMajor) -lt $nodeMajor) {
      Install-SteerloomNode $dir $nodeMajor
      $env:Path = "$nodeDir;$env:Path"
    }
    Write-SteerloomStep "Using Node.js $(& node.exe --version)"

    Write-SteerloomStep 'Downloading Steerloom...'
    $temp = Join-Path ([IO.Path]::GetTempPath()) ('steerloom-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $temp | Out-Null
    $archive = Join-Path $temp 'steerloom-local.tar.gz'
    try { Invoke-WebRequest -UseBasicParsing -Uri $SteerloomArchiveUrl -OutFile $archive }
    catch { throw "Download failed ($($_.Exception.Message)).${sha256 ? ' Check that this computer can reach github.com, then try again.' : ' The command is valid for 30 minutes; copy a fresh one from the Steerloom page.'}" }
    if ($SteerloomArchiveSha256 -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant() -ne $SteerloomArchiveSha256)) {
      Remove-Item -LiteralPath $temp -Recurse -Force
      throw 'The download does not match this release. Nothing was changed; try again.'
    }
    $tar = Get-SteerloomTar
    Invoke-SteerloomNative 'Unpacking Steerloom' { & $tar -xzf $archive -C $temp }
    if (-not (Test-Path -LiteralPath (Join-Path $temp 'steerloom-local\server.mjs'))) {
      throw 'The download is incomplete. Copy a fresh command and try again.'
    }

    # Stop a running copy (this version, or the development server earlier
    # installers started) so its files can be replaced.
    $app = Join-Path $dir 'steerloom-local'
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($app) } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

    # Replace the app files; keep the person's data (.flowlens) and settings (.env.local).
    New-Item -ItemType Directory -Force -Path $app | Out-Null
    Get-ChildItem -LiteralPath $app -Force | Where-Object { $_.Name -ne '.flowlens' -and $_.Name -ne '.env.local' } |
      Remove-Item -Recurse -Force
    Copy-Item -Path (Join-Path $temp 'steerloom-local\*') -Destination $app -Recurse -Force
    Remove-Item -LiteralPath $temp -Recurse -Force

    $nodeExe = (Get-Command node.exe).Source
    $server = Join-Path $app 'server.mjs'

    # Steerloom starts itself in the background (--detach): node.exe runs
    # server.mjs, which starts a hidden copy and returns. No script host and
    # no command prompt are involved.
    $q = [char]34
    $launchArgs = $q + $server + $q + ' --open --detach'
    # Launchers from earlier installs ran a VBScript through wscript.exe.
    Remove-Item -LiteralPath (Join-Path $dir 'steerloom.vbs') -Force -ErrorAction SilentlyContinue
    $start = Join-Path $dir 'start-steerloom.cmd'
    Set-Content -LiteralPath $start -Encoding Ascii -Value @(
      '@echo off',
      ($q + $nodeExe + $q + ' ' + $launchArgs)
    )
    $stop = Join-Path $dir 'stop-steerloom.cmd'
    Set-Content -LiteralPath $stop -Encoding Ascii -Value @(
      '@echo off',
      ('powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter ' + [char]39 + 'Name = ' + [char]39 + [char]39 + 'node.exe' + [char]39 + [char]39 + [char]39 + ' | Where-Object { $_.CommandLine -like ' + [char]39 + '*steerloom-local\server.mjs*' + [char]39 + ' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"'),
      'echo Steerloom stopped.'
    )

    # Start menu and desktop shortcuts with the Steerloom icon.
    $icon = Join-Path $app 'dist\icons\steerloom.ico'
    $shell = New-Object -ComObject WScript.Shell
    $places = @(
      (Join-Path ([Environment]::GetFolderPath('Programs')) 'Steerloom.lnk'),
      (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Steerloom.lnk')
    )
    foreach ($place in $places) {
      try {
        $link = $shell.CreateShortcut($place)
        $link.TargetPath = $nodeExe
        $link.Arguments = $launchArgs
        $link.WorkingDirectory = $app
        # Minimised: the short-lived console of the first start stays out of sight.
        $link.WindowStyle = 7
        $link.IconLocation = $icon
        $link.Description = 'Steerloom'
        $link.Save()
      } catch { }
    }

    if ($env:STEERLOOM_NO_START -eq '1') {
      Write-SteerloomStep 'Installed. Open Steerloom from the Start menu or your desktop.'
      return
    }
    Start-Process -FilePath $nodeExe -ArgumentList $launchArgs -WorkingDirectory $app -WindowStyle Hidden
    Write-SteerloomStep 'Steerloom is opening at http://127.0.0.1:5173/'
    Write-Host 'Open it next time from the Start menu or your desktop. You can close this window.'
    Write-Host ('To stop Steerloom: ' + $stop)
  } catch {
    Write-Host ''
    Write-Host $_.Exception.Message -ForegroundColor Red
  }
}

Install-Steerloom
`
}

/**
 * Served for install commands from before the GitHub releases. The
 * PowerShell one does not call exit: under `irm | iex` that would close the
 * window.
 */
export const EXPIRED_POWERSHELL_SCRIPT =
  "Write-Host 'This Steerloom install command has expired. Copy the new one from the Steerloom page.' -ForegroundColor Red\n"
export const EXPIRED_SHELL_SCRIPT =
  "#!/bin/sh\necho 'This Steerloom install command has expired. Copy the new one from the Steerloom page.' >&2\nexit 1\n"
