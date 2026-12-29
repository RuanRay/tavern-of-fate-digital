@echo off
cd /d "%~dp0"
echo Building, please wait...
call pnpm build || (echo BUILD FAILED & pause & exit /b 1)
call pnpm --filter @tavern/desktop start %* || (echo START FAILED & pause & exit /b 1)
