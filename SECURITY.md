# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in RunwayPulse, please **do not** open a public issue with exploit details. Instead, report it privately via GitHub Security Advisories on this repository so it can be triaged and patched promptly.

## Security Boundaries & Hardening

- **CSV Export (CWE-1236):** `flightsToCsv()` escapes quotes/newlines per RFC 4180 and neutralizes leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Backend URL Validation:** `validateBackendUrl()` restricts URLs to `http:` / `https:`, rejects embedded credentials (`user:pass@`), and caps length. Both REST (`backendClient.ts`) and MJPEG stream URLs (`RunwayViewport.tsx`) route through this validator.
- **No Secrets in Frontend:** Never place API keys or private credentials in `VITE_*` variables or committed `.env` files.
- **Operational Scope:** This project is a decision-support / CV monitoring console prototype and is **not** certified for primary air traffic control use.
