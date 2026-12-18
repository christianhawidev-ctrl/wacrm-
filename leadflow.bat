@echo off
:: ============================================================
::  LeadFlow — Windows quick start
::  Checks prerequisites, installs dependencies, creates a local
::  .env.local from the example, and starts the dev server.
::
::  Requirements:
::    - Node.js >= 22.12.0  (https://nodejs.org)
::    - npm (ships with Node)
::    - A Supabase project (https://supabase.com) with the
::      migrations in supabase/migrations applied.
::
::  Run by double-clicking this file, or from a terminal:
::    leadflow.bat
:: ============================================================

setlocal
set "ROOT=%~dp0"
pushd "%ROOT%"

echo ============================================================
echo  LeadFlow — local development bootstrap
echo ============================================================

:: ---- Node check -------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js >= 22.12.0 from https://nodejs.org
  goto :fail
)
for /f "tokens=*" %%v in ('node -p "process.versions.node"') do set "NODE_VER=%%v"
echo [ok] Node.js %NODE_VER%

:: ---- npm check --------------------------------------------------
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Reinstall Node.js (npm ships with it).
  goto :fail
)

:: ---- .env.local -------------------------------------------------
if not exist ".env.local" (
  if exist ".env.example" (
    copy ".env.example" ".env.local" >nul
    echo [ok] Created .env.local from .env.example — edit it with your Supabase keys.
  ) else (
    echo [WARN] .env.example not found; you will need to create .env.local manually.
  )
) else (
  echo [ok] .env.local already exists — leaving it untouched.
)

:: ---- dependencies ----------------------------------------------
echo [..] Installing dependencies (npm install)...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed. Check your network and Node version.
  goto :fail
)

:: ---- migrations hint -------------------------------------------
echo ============================================================
echo  Before the app works you must apply the database migrations.
echo  In the Supabase SQL editor, or with the Supabase CLI:
echo      supabase db push
echo  (or paste each file in supabase/migrations in order)
echo ============================================================

:: ---- dev server -------------------------------------------------
echo [..] Starting the dev server (npm run dev)...
call npm run dev
goto :eof

:fail
echo.
echo Bootstrap stopped. Fix the error above and run leadflow.bat again.
popd
exit /b 1

endlocal
