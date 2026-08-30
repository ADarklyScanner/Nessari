# Lottery Frequency Picker 1.2

Android WebView app for historical lottery-frequency analysis.

## Main behavior
- Lists supported lottery states and games from DrawAnalytics.
- Downloads historical draws in pages of up to 100 until the available archive is exhausted.
- The three primary generated sets ALWAYS use the complete downloaded history.
- Set 1: hot-weighted all-time frequency.
- Set 2: all-time frequency + consistency across four historical eras.
- Set 3: all-time frequency + a small full-history overdue/gap component.
- All-history and Last 100 hot/cold comparison views.
- Frequency counts and percentages.
- Separate bonus-ball frequency when applicable.
- Favorite states and games saved locally on the device.
- Progressive history display: while downloading, shows `Top from last 100`, `Top from last 200`, etc.

## Important
Lottery drawings are random. Historical frequency does not improve the mathematical odds of a number being drawn.

## Build
Open this folder in Android Studio, allow Gradle sync, then use Build > Build APK(s).

## v1.2 progressive history display
While full history downloads, the app now recalculates and displays the current frequency leaders after every batch: `Top from last 100`, `Top from last 200`, `Top from last 300`, and so on until the available archive is exhausted. These are live checkpoints only; final primary picks still use the complete downloaded history.