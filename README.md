# Zahlungskalender für OTTO (inoffiziell)

> **Hinweis / Disclaimer:** Dies ist ein unabhängiges Open-Source-Projekt und steht in **keiner Verbindung** zur OTTO GmbH & Co KG. „OTTO“ ist eine eingetragene Marke der jeweiligen Rechteinhaber.

Eine schlanke Manifest-V3-Browser-Erweiterung (Vanilla JS / CSS, ohne externe Abhängigkeiten), die auf der OTTO-Rechnungsübersicht (`otto.de/myaccount/invoices`) einen zusätzlichen Tab **`KALENDER`** ergänzt.

## Funktionen

- **Monatskalender:** Gruppiert offene Rechnungen und Ratenzahlungspläne monatlich mit Gesamtsummen (`Gesamt offen`, `Überfällig`, `Diesen Monat`, offene Raten & Zahlungen).
- **Alle Rechnungen & Sortierung:** Übersicht aller offenen Rechnungen sortierbar nach Fälligkeit, kleinstem/größtem Restbetrag oder höchster Rate.
- **Auswahl-Rechner (inkl. `Shift + Klick`):** Rechnungen direkt per Klick auswählen, um den Sofort-Ablösebetrag, die monatliche Entlastung und wegfallende Einzelzahlungen zu berechnen.
- **Wochenend-Hinweise (`Sa` / `So`):** Markiert Zahlungstermine am Wochenende direkt in der Oberfläche und im HTML-Export.
- **Lokale Exporte:**
  - **CSV (`de-DE`):** UTF-8 mit BOM, Semikolon-Trennzeichen, Komma-Dezimalzahlen für Excel sowie Formula-Injection-Schutz.
  - **HTML:** Druckfreundliche Übersicht.
  - **ICS (RFC 5545):** Ganztägige Zahlungstermine pro Fälligkeitstag für Google Calendar, Apple Kalender oder Thunderbird.

## Lokale Installation (Chrome / Brave / Edge)

1. Repository klonen oder herunterladen.
2. Im Browser `chrome://extensions` (bzw. `brave://extensions`) öffnen und **Entwicklermodus** aktivieren.
3. Auf **Entpackte Erweiterung laden** klicken und diesen Projektordner auswählen.
4. `https://www.otto.de/myaccount/invoices` öffnen und den Tab **`KALENDER`** wählen.

## Tests & Build

Voraussetzung: Node.js (für `node --test`).

```sh
node --test parser.test.mjs
node --check content.js
```

Sauberes Chrome-Web-Store-Paket erzeugen (Windows PowerShell):

```powershell
pwsh -File scripts/pack-cws.ps1
```

## Datenschutz & Berechtigungen

- **`permissions`: `["storage"]`** — speichert ausschließlich UI-Präferenzen (`ottoUiPrefs`), keine Rechnungsdaten oder UUIDs.
- **`content_scripts.matches`: `["https://www.otto.de/myaccount/invoices*"]`** — läuft nur auf der OTTO-Rechnungsseite, keine externen Requests. Details siehe [PRIVACY.md](PRIVACY.md).

## Lizenz

Dieses Projekt steht unter der **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — siehe [LICENSE](LICENSE). Jede Weitergabe modifizierter Versionen sowie die Nutzung des Codes in Netzwerkdiensten (z. B. über ein Netzwerk bereitgestellte Server-/Web-Backends) verpflichtet zur Veröffentlichung des vollständigen Quellcodes des abgeleiteten Werks unter derselben Lizenz (`AGPL-3.0-only`).

---

## English Overview

Unofficial, dependency-free Manifest V3 browser extension adding a `KALENDER` tab to `otto.de/myaccount/invoices` for monthly installment tracking, sorting, early-payoff selection calculations, and local CSV/HTML/ICS exports. Runs 100% client-side with zero external network requests; see [PRIVACY.md](PRIVACY.md) for details.

Licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (see [LICENSE](LICENSE)). Any distribution of modified versions or use of the code in network services requires making the complete source code of the derivative work available under the same `AGPL-3.0-only` license.
