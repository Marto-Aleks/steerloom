/*
 * What steerloom.app answers to an install command from before the npm
 * package. Steerloom is installed with npm and serves no install script: an
 * old command gets one line saying so, and nothing is installed. The
 * PowerShell line does not call exit: under `irm | iex` that would close the
 * person's window before they could read it.
 */
export const EXPIRED_POWERSHELL_SCRIPT =
  "Write-Host 'This Steerloom install command has expired. Copy the new one from the Steerloom page.' -ForegroundColor Red\n"
export const EXPIRED_SHELL_SCRIPT =
  "#!/bin/sh\necho 'This Steerloom install command has expired. Copy the new one from the Steerloom page.' >&2\nexit 1\n"
