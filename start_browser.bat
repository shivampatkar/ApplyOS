@echo off
echo ===================================================
echo Starting Chrome for LinkedIn Job Automation...
echo ===================================================
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\ChromeAutomationProfile" "https://www.linkedin.com/login"
echo Chrome started!
echo 1. Log in to your LinkedIn account in the Chrome window.
echo 2. Check 'Remember me' so you stay logged in.
echo 3. Keep the browser open, or run 'npm start' in another terminal!
