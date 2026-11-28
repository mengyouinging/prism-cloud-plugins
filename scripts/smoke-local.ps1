# Trusted, operator-run diagnostic ONLY. No installer or production plugin.
# Keep PowerShell transcription / screen recording off for private input.
param([ValidateSet('OpenList','LinkSwift')][string]$Source='OpenList',
      [switch]$CheckRefresh)
$ErrorActionPreference='Stop'
function ReadPrivate([string]$Label) {
    $secure=Read-Host $Label -AsSecureString
    $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
}
$node=(Get-Command node -CommandType Application -ErrorAction Stop).Source
$script=Join-Path $PSScriptRoot 'smoke-local.mjs'
$directHost=(Read-Host 'Approved exact HTTPS direct-link hostname (no scheme/path)').Trim().ToLowerInvariant()
$copy=(Read-Host 'After resolution, copy private direct URL to local clipboard for Prism? Type YES to approve') -ceq 'YES'
$cfg=@{port=1;token='unused-for-browser-handoff';mounts=@();allowed_hosts=@($directHost);drives=@();handoffs=@()}
if($Source -eq 'OpenList'){
    $cfg.port=[int](Read-Host 'Local OpenList port (default service usually 5244)')
    $cfg.token=ReadPrivate 'Read-only OpenList Authorization (hidden)'
    $mount=Read-Host 'Approved mount path, e.g. /baidu'
    $file=Read-Host 'File path within mount, including filename'
    $cfg.mounts=@($mount)
    $encoded=(($file -split '/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
    $op=@{method='resolve';url=('openlist://'+$encoded)}
}else{
    $drive=(Read-Host 'Drive ID (baidu/ali/quark/123/mobile/tianyi/xunlei/uc)').Trim()
    if($drive -notin @('baidu','ali','quark','123','mobile','tianyi','xunlei','uc')){throw 'Invalid drive'}
    $driveFile=Join-Path (Join-Path (Split-Path $PSScriptRoot -Parent) 'drives') ($drive+'.json')
    $config=Get-Content -LiteralPath $driveFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $share=ReadPrivate 'Original share URL (hidden; no extraction code needed)'
    $direct=ReadPrivate 'Plain direct URL copied from LinkSwift (hidden; no cURL/aria2 command)'
    $fileName=Read-Host 'Filename'
    $size=[long](Read-Host 'Exact byte size')
    $cfg.drives=@(@{enabled=$true;share_hosts=@($config.share_hosts);direct_hosts=@($directHost)})
    $cfg.handoffs=@(@{share_url=$share;direct_url=$direct;filename=$fileName;size=$size})
    $op=@{method='resolve';url=$share}
}
# Pipe UTF-8 through stdin, capture stdout in memory; no credential arguments,
# no raw JSON printing, no file containing tokens. Diagnostic is trusted code.
$psi=New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName=$node
$psi.Arguments='"'+$script+'"'
$psi.UseShellExecute=$false
$psi.CreateNoWindow=$true
$psi.RedirectStandardInput=$true
$psi.RedirectStandardOutput=$true
$psi.RedirectStandardError=$true
$psi.StandardInputEncoding=[Text.UTF8Encoding]::new($false)
$psi.StandardOutputEncoding=[Text.UTF8Encoding]::new($false)
$psi.EnvironmentVariables.Clear()
if($env:SystemRoot){$psi.EnvironmentVariables['SystemRoot']=$env:SystemRoot}
$p=[Diagnostics.Process]::Start($psi)
try {
    $p.StandardInput.Write((@{config=$cfg;operation=$op;refresh=[bool]$CheckRefresh;private_clipboard_handoff=$copy}|ConvertTo-Json -Depth 12 -Compress))
    $p.StandardInput.Close()
    $outTask=$p.StandardOutput.ReadToEndAsync()
    $errTask=$p.StandardError.ReadToEndAsync()
    if(-not $p.WaitForExit(25000)){ $p.Kill(); throw 'Diagnostic timed out' }
    $result=$outTask.GetAwaiter().GetResult() | ConvertFrom-Json
    $null=$errTask.GetAwaiter().GetResult()
    if($p.ExitCode -ne 0 -or $result.kind -eq 'error'){throw "Diagnostic rejected: $($result.code)"}
    Write-Host "Diagnostic: $($result.kind) size_bytes=$($result.size) refresh=$($result.refresh)"
    if($copy -and $result.direct_url){
        Set-Clipboard -Value $result.direct_url
        Write-Host 'Private URL copied. Paste into Prism Add Download; clear clipboard/history afterwards.'
    }
} finally {
    if(-not $p.HasExited){$p.Kill()}
    $p.Dispose()
    Remove-Variable cfg,op,result,share,direct,outTask,errTask -ErrorAction SilentlyContinue
}
