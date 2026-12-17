@echo off
setlocal
pushd "%~dp0"
set "localpy=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if exist "%localpy%" goto local
py -3.11 -I -S -c "import sys;assert sys.maxsize>2**32" >nul 2>&1
if not errorlevel 1 goto launcher
python -I -S -c "import sys;assert sys.version_info[:2]==(3,11) and sys.maxsize>2**32" >nul 2>&1
if not errorlevel 1 goto system
echo Please install Python 3.11 x64 with pip and try again.
goto failed
:local
"%localpy%" -I -S -B -X utf8 launch.py "%~1"
goto finish
:launcher
py -3.11 -I -S -B -X utf8 launch.py "%~1"
goto finish
:system
python -I -S -B -X utf8 launch.py "%~1"
:finish
if not errorlevel 1 goto ok
:failed
if /i not "%~1"=="--check" pause
popd
exit /b 1
:ok
popd
exit /b 0
