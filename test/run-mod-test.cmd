@echo off
rem Starts the clean Zen copy that loads the Split View Pin mod, with its own profile.
set "BUILD=%~dp0build"
if not exist "%BUILD%\app\zen.exe" (
  echo Test build not found. Run: python "%~dp0make_mod_test_build.py"
  exit /b 1
)
start "" "%BUILD%\app\zen.exe" -no-remote -profile "%BUILD%\profile" -purgecaches %*
