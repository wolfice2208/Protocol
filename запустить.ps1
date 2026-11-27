# Wrapper: starts run.ps1 from the same folder.
$launcher = Join-Path $PSScriptRoot "run.ps1"
& $launcher