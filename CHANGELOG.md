# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.0] - 2026-12-02

### Added
- **RFC 5545 `.ics` Calendar Export:** All-day `VEVENT` entries grouped by due date with UTC date math (`DTEND` exclusive), UTF-8 75-byte line folding, and control-character/CRLF escaping (`buildPaymentsIcs`).
- **Weekend Badges (`Sa` / `So`):** Marks Saturday and Sunday due dates in the calendar UI and HTML export (`getWeekendTag`).
- **Invoice Sorting:** Sort open invoices in `Alle Rechnungen` by due date (`due_asc`), remaining amount (`remaining_asc`, `remaining_desc`), or monthly installment (`rate_desc`).
- **Auswahl-Rechner (Selection Summary):** Interactive click and `Shift + click` range selection on open invoices to compute immediate payoff total, monthly relief, and eliminated future payments (`summarizeSelectedInvoices`) with monochrome OTTO card styling and sticky summary bar.
- **Accessibility:** Added `aria-selected`, `aria-controls`, `role="tabpanel"`, `role="alert"` / `role="status"`, `aria-live="polite"`, and `aria-hidden="true"` attributes.
- **Packaging & Docs:** Monochrome extension icons (`16x16`, `48x48`, `128x128`), `PRIVACY.md`, and Chrome Web Store ZIP builder (`scripts/pack-cws.ps1`).

### Changed
- **Hardening & Export Compatibility:**
  - Integer-cent tail folding at the 120-installment fallback cap (`k === 119`) so installment sums always match remaining balance.
  - Fallback handling when `currentAmountCents` is `0`/`null` while `progressText` indicates remaining installments.
  - `NEGATED_COMPLETED_STATUS_RE` refinement so negated payment phrases do not mask cancelled/credited (`storniert`, `gutgeschrieben`) states.
  - `de-DE` Excel CSV format (`;` separator, `,` decimal comma, UTF-8 BOM, and CSV formula-injection neutralization).
  - Same-origin guard, 15s `AbortController` timeout, `refreshSeq` race-condition guard, pagination document validation, and `truncated` page-limit warning banner.
- **Performance:** Cached `paymentsByInvoiceId` map in `buildSummaryAndCalendar` and O(1) `isConnected` + `requestAnimationFrame` coalescing in `MutationObserver`.
- **License:** Switched project license from MIT to `AGPL-3.0-only` with SPDX headers across all source files.

## [2.0.0] - 2026-12-02

### Added
- Initial Manifest V3 release injecting the `KALENDER` tab into `https://www.otto.de/myaccount/invoices*`.
- DOM/SSR parsing of open invoices and installment schedules (`OFFEN` / `EXPAND` pagination).
- Monthly payment calendar view (`Kalender`) and all-invoices overview (`Alle Rechnungen`) with KPI summary cards.
- Local CSV and print-friendly HTML exports plus `ottoUiPrefs` persistence in `chrome.storage.local`.
