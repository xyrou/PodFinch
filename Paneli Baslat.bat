@echo off
cd /d "%~dp0"
echo Starting PodFinch (http://localhost:3050)...
start "" "http://localhost:3050"
npm run dev
