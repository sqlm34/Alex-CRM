# Android startup splash (removed)

The animated startup splash was removed on 2026-12-23 at the owner's request. The CRM
now opens straight to its normal screen, with its usual loading and error states.

- Removed: src/StartupSplash.tsx, src/StartupSplash.css, the early `android-startup`
  style/script in index.html, the matching Back-button guard in App.tsx and the preview harness.
- Unchanged: the short native Android launch window (AppTheme.NoActionBarLaunch) that the
  system draws before the WebView starts. It is part of the installed APK, not the web app.
- The production bundle was changed by a small literal patch of the live file, because `main`
  is not a direct build of `source`. The previous bundle stays in `assets/` for rollback.
