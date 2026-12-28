# Changelog

All notable changes to this project will be documented in this file.

## [0.2.0] - 2026-12-28

### Changed
- Reorganized repository into standard feature-based layout (`src/app`, `src/components/layout`, `src/features/*`, `tests/`, `scripts/`, `docs/`, `.github/`).
- Removed duplicate root `favicon.ico`, AI Studio export artifact `metadata.json`, unused dependencies (`@google/genai`, `express`, `dotenv`, `@types/express`, `autoprefixer`), and conflicting `esbuild` pin causing `npm install` `ERESOLVE` failures.
- Switched static image references from raw `/src/assets/images/...` strings (+ custom copy plugin hack) to proper ES module imports with hashed Vite bundling and clean kebab-case filenames.
- Added `README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `.editorconfig`, and GitHub CI/issue/PR templates.

### Fixed
- **Collapsed sidebar alert badge:** Active FOD & Wildlife alert count now displays as a red badge with accessible `aria-label` when the sidebar is collapsed.
- **Event ticker category tag:** `SYSTEM` initialization events now render with a `SYSTEM` badge instead of `TRACK`.
- **Runway state isolation:** Switching runways now resets `latencyMs` and `fps`, and scopes `movementsToday` and `lastRotSec` to the active runway.
- **Safe `togglePlay`:** Video playback state no longer flips to playing when `video.play()` rejects or no media duration is loaded.
- **Error resilience:** Added `ErrorBoundary` around the app root and active view panel.

### Security
- Neutralized CSV formula injection (CWE-1236) and `\r` quoting in `flightsToCsv()`.
- Hardened `validateBackendUrl()` to reject embedded credentials and oversized URLs.
- Routed MJPEG stream URL construction in `RunwayViewport` through `buildStreamUrl()`.

## [0.1.0] - Initial Release
- Initial RunwayPulse airside CV console prototype.
