# Security

## Reporting a vulnerability
Please report privately through GitHub Security Advisories on this repository ("Report a vulnerability"). Do not open a public issue. We aim to acknowledge within 3 business days.

## Scope and design
- Audio is transcribed on the user's computer and is never uploaded or stored.
- Meetings, notes, names and documents are stored locally. There is no vendor cloud copy.
- Text goes only to the AI provider the user or company configured.
- Company policy file (see `src/main/policy.js`) enforces provider, web search, telemetry, updates, retention and archive encryption.
- `audit.log` in the app data folder records every AI request (time, provider, model, size, result) without content.
- Archive files can be sealed with AES-256-GCM; the key is kept in the OS keychain (Electron safeStorage).

## Not yet done
Signed and notarized installers, SSO, a central admin console, SOC 2 / ISO 27001, an independent penetration test.
