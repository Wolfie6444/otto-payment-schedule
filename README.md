# Zahlungskalender für OTTO (inoffiziell)

[![CI](https://github.com/Wolfie6444/otto-payment-schedule/actions/workflows/ci.yml/badge.svg)](https://github.com/Wolfie6444/otto-payment-schedule/actions/workflows/ci.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue.svg)](LICENSE)
[![Latest Release](https://img.shields.io/github/v/release/Wolfie6444/otto-payment-schedule?label=Release)](https://github.com/Wolfie6444/otto-payment-schedule/releases/latest)

> **Hinweis / Disclaimer:** Dies ist ein unabhängiges Open-Source-Projekt und steht in **keiner Verbindung** zur OTTO GmbH & Co KG. „OTTO“ ist eine eingetragene Marke der jeweiligen Rechteinhaber.  
> **English:** Independent open-source project **not affiliated** with OTTO GmbH & Co KG.

Eine schlanke Manifest-V3-Browser-Erweiterung (Vanilla JS / CSS, ohne Build-Step oder externe Abhängigkeiten), die auf der OTTO-Rechnungsübersicht (`https://www.otto.de/myaccount/invoices`) einen zusätzlichen Tab **`KALENDER`** ergänzt.

---

## Features

- **Monatskalender:** Gruppiert offene Rechnungen und Ratenzahlungspläne monatlich mit KPI-Karten (`Gesamt offen`, `Überfällig`, `Diesen Monat`, offene Ratenpläne & Zahlungen).
- **Alle Rechnungen & Sortierung:** Sortierbar nach Fälligkeit, kleinstem/größtem Restbetrag oder höchster Monatsrate.
- **Auswahl-Rechner (`Shift + Klick`):** Rechnungen direkt per Klick auswählen, um Sofort-Ablösebetrag, monatliche Entlastung und entfallende Einzelzahlungen zu berechnen.
- **Wochenend-Hinweise (`Sa` / `So`):** Markiert Zahlungstermine am Wochenende direkt in der UI und im HTML-Export.
- **Lokale Exporte (100 % Client-Side):**
  - **CSV (`de-DE`):** UTF-8 mit BOM, Semikolon-Trennzeichen, Komma-Dezimalzahlen für Excel sowie Formula-Injection-Schutz.
  - **HTML:** Druckfreundliche Monatsübersicht.
  - **ICS (RFC 5545):** Ganztägige Zahlungstermine pro Fälligkeitstag für Google Calendar, Apple Kalender oder Thunderbird.

---

## Installation

### 1. Über GitHub Releases (empfohlen)

1. Das aktuelle Paket `otto-zahlungskalender-v*.zip` von [**GitHub Releases**](https://github.com/Wolfie6444/otto-payment-schedule/releases/latest) herunterladen und entpacken.
2. Im Browser `chrome://extensions` (bzw. `brave://extensions` oder `edge://extensions`) öffnen und den **Entwicklermodus** aktivieren.
3. Auf **Entpackte Erweiterung laden** klicken und den entpackten Ordner auswählen.
4. `https://www.otto.de/myaccount/invoices` öffnen und den Tab **`KALENDER`** wählen.

### 2. Aus dem Quellcode

1. Repository klonen (`git clone https://github.com/Wolfie6444/otto-payment-schedule.git`).
2. In `chrome://extensions` den **Entwicklermodus** aktivieren, **Entpackte Erweiterung laden** wählen und das geklonte Verzeichnis auswählen.

---

## Privacy & Permissions

- **`permissions`: `["storage"]`** — speichert ausschließlich lokale UI-Präferenzen (`ottoUiPrefs`), keine Rechnungsdaten oder UUIDs.
- **`content_scripts.matches`: `["https://www.otto.de/myaccount/invoices*"]`** — läuft nur auf der OTTO-Rechnungsseite; Same-Origin-Abrufe nutzen ausschließlich die bestehende Sitzung, ohne externe Server oder Tracking.
- Vollständige Hinweise (DE + EN): [PRIVACY.md](PRIVACY.md).

---

## Development & Tests

Voraussetzung: Node.js (`>= 20`, getestet mit Node `22`), keine `npm`-Abhängigkeiten erforderlich.

```sh
node --test parser.test.mjs
node --check parser.js && node --check content.js
```

Sauberes Chrome-Web-Store-/Release-Archiv erzeugen (Windows PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack-cws.ps1
```

---

## Security & Changelog

- Sicherheitsrichtlinie & vertrauliche Meldung von Schwachstellen: [SECURITY.md](SECURITY.md)
- Versionshistorie: [CHANGELOG.md](CHANGELOG.md)

---

## License

Dieses Projekt steht unter der **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — siehe [LICENSE](LICENSE). Jede Weitergabe modifizierter Versionen sowie die Bereitstellung über ein Netzwerk verpflichtet zur Veröffentlichung des vollständigen Quellcodes des abgeleiteten Werks unter derselben Lizenz (`AGPL-3.0-only`).

---

## English Summary

Unofficial, dependency-free Manifest V3 browser extension adding a `KALENDER` tab to `https://www.otto.de/myaccount/invoices*` for monthly installment tracking, sorting, early-payoff calculations (`Shift + click`), weekend markers (`Sa`/`So`), and local CSV/HTML/ICS exports. Runs 100% client-side with zero external requests ([PRIVACY.md](PRIVACY.md)). Licensed under [`AGPL-3.0-only`](LICENSE).
