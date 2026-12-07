@echo off
cd /d "%~dp0"
echo Starting local server at http://127.0.0.1:8080 ...
start "" http://127.0.0.1:8080/index.html
python -m http.server 8080
