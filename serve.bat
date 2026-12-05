@echo off
rem CircuitoLab — servidor local PHP + SQLite (contas, nuvem e IA)
cd /d "%~dp0"
setlocal
set "PHP="
where php >nul 2>nul && set "PHP=php"
if not defined PHP if exist "C:\xampp\php\php.exe" set "PHP=C:\xampp\php\php.exe"
if not defined PHP if exist "C:\php\php.exe" set "PHP=C:\php\php.exe"
if not defined PHP if exist "C:\wamp64\bin\php\php8.2.0\php.exe" set "PHP=C:\wamp64\bin\php\php8.2.0\php.exe"
if not defined PHP (
  echo PHP nao encontrado. Instale o PHP 8 e rode novamente.
  pause
  exit /b 1
)
start "" http://localhost:8000/
"%PHP%" -S localhost:8000 serve.php
