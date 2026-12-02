# Datenschutzerklärung – Zahlungskalender für OTTO (inoffiziell)

## 1. Grundsatz der Datenverarbeitung
Diese Browser-Erweiterung verarbeitet alle Rechnungs- und Ratendaten **ausschließlich lokal im Arbeitsspeicher Ihres Browsers** auf der Seite `https://www.otto.de/myaccount/invoices*`.

- Es werden **keine** personenbezogenen Daten, Rechnungs-IDs, Beträge, Artikelnamen oder Zahlungstermine an Server des Entwicklers oder an Dritte übermittelt.
- Die Erweiterung enthält **keine** Analyse-, Tracking- oder Werbe-Skripte.
- Netzwerkanfragen erfolgen ausschließlich als Same-Origin-Abruf gegen `https://www.otto.de` innerhalb Ihrer bereits bestehenden OTTO-Sitzung, um paginierte offene Rechnungen zu laden.

## 2. Lokale Speicherung (`chrome.storage.local`)
Die Berechtigung `storage` wird ausschließlich genutzt, um Ihre lokalen UI-Einstellungen unter dem Schlüssel `ottoUiPrefs` zu speichern:
- Filter `«Als bezahlt markiert» einbeziehen` (an/aus)
- Zuletzt gewählte Ansicht (`calendar` / `invoices`)
- Sortierreihenfolge (`due_asc`, `remaining_asc`, `remaining_desc`, `rate_desc`)

Es werden keine Rechnungsdaten, UUIDs, Beträge oder Produktbeschreibungen dauerhaft auf Datenträgern gespeichert. Die Auswahl im Auswahl-Rechner existiert ausschließlich temporär im Arbeitsspeicher des aktiven Tabs.

## 3. Exporte (CSV, HTML, ICS)
Exporte als CSV-, HTML- oder iCalendar-Datei (`.ics`) werden lokal im Browser über `Blob`-URLs erzeugt und erst durch einen ausdrücklichen Klick auf die jeweilige Export-Schaltfläche heruntergeladen.

---

## Privacy Summary (for Chrome Web Store Reviewers)

This unofficial extension runs solely on `https://www.otto.de/myaccount/invoices*` and processes invoice schedules locally in tab memory. It collects, transmits, or sells **zero** personal or financial data to any external server. Same-origin fetches strictly target `https://www.otto.de` using the user's existing authenticated session to load paginated invoice lists. The `storage` permission is used exclusively to persist non-personal UI preferences (`ottoUiPrefs`: filter toggle, active view mode, and sort order). User-triggered CSV, HTML, and ICS exports are generated 100% locally in the browser.
