# Sicherheitsrichtlinie / Security Policy

## Unterstützte Versionen / Supported Versions

| Version | Supported |
| ------- | --------- |
| 2.1.x   | Yes       |
| < 2.1.0 | No        |

## Bedrohungsmodell / Threat Model

- **Geltungsbereich / Scope:** Die Erweiterung läuft ausschließlich als Content-Script auf `https://www.otto.de/myaccount/invoices*` (`manifest_version: 3`).
- **Keine externen Server / Zero Backend:** Es gibt keinen Entwickler-Server, keine Telemetrie und keine externen API-Aufrufe. Paginierte Rechnungen werden ausschließlich Same-Origin über die bestehende OTTO-Sitzung abgerufen (`fetch` mit 15s Timeout und Origin-Prüfung).
- **Lokale Daten / Local Storage:** `chrome.storage.local` (`permissions: ["storage"]`) speichert nur UI-Einstellungen (`ottoUiPrefs`), niemals Rechnungsdaten oder UUIDs.

## Sicherheitslücken melden / Reporting a Vulnerability

**Bitte melden Sie Sicherheitslücken niemals in öffentlichen GitHub Issues.**  
**Please do NOT report security vulnerabilities in public GitHub issues.**

Nutzen Sie stattdessen **GitHub Security Advisories** für eine vertrauliche Meldung:  
https://github.com/Wolfie6444/otto-payment-schedule/security/advisories/new

Bitte beschreiben Sie die Reproduktionsschritte ohne echte personenbezogene Rechnungsdaten oder Session-Cookies anzuhängen.
