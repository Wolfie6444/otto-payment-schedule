// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';

  const CURRENCY_FMT = new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR'
  });

  function parseEuroAmount(text) {
    if (typeof text !== 'string') return null;
    const match = text.replace(/\u00a0/g, ' ').match(/-?\d[\d.]*(?:,\d{1,2})?/);
    if (!match) return null;
    const normalized = match[0].replace(/\./g, '').replace(',', '.');
    const value = Number(normalized);
    return Number.isFinite(value) ? Math.round(value * 100) : null;
  }

  function formatEuroCents(cents) {
    return CURRENCY_FMT.format((cents || 0) / 100);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function buildDateParts(year, month, day) {
    return {
      year,
      month,
      day,
      iso: `${year}-${pad2(month)}-${pad2(day)}`,
      monthKey: `${year}-${pad2(month)}`,
      label: `${pad2(day)}.${pad2(month)}.${year}`
    };
  }

  function parseGermanDate(text) {
    if (typeof text !== 'string') return null;
    const match = text.match(/(\d{2})\.(\d{2})\.(\d{4})/);
    if (!match) return null;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return buildDateParts(year, month, day);
  }

  function addMonthsClamped(dateParts, offsetMonths) {
    if (!dateParts) return null;
    const zeroBased = dateParts.year * 12 + (dateParts.month - 1) + offsetMonths;
    const targetYear = Math.floor(zeroBased / 12);
    const targetMonth = (zeroBased % 12) + 1;
    const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    return buildDateParts(targetYear, targetMonth, Math.min(dateParts.day, lastDayOfMonth));
  }

  function parseProgressDescription(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const openMatch = text.match(/Insgesamt\s+offen:\s*([\d.,]+\s*€?)/i);
    if (openMatch) {
      const totalRemainingCents = parseEuroAmount(openMatch[1]);
      return totalRemainingCents == null ? null : { totalRemainingCents };
    }
    const paidMatch = text.match(/([\d.,]+)\s*€?\s+von\s+([\d.,]+)\s*€?\s+bezahlt/i);
    if (paidMatch) {
      const paidCents = parseEuroAmount(paidMatch[1]);
      const planTotalCents = parseEuroAmount(paidMatch[2]);
      if (paidCents == null || planTotalCents == null) return null;
      return {
        totalRemainingCents: Math.max(0, planTotalCents - paidCents)
      };
    }
    return null;
  }

  const COMPLETED_STATUS_RE = /\b(bezahlt|erledigt|abgeschlossen|beendet|beglichen|ausgeglichen|erstattet|rückerstattet|storniert|zurückgesendet|retourniert|gutschrift|zahlung\s+erhalten)\b/i;
  const NEGATED_COMPLETED_STATUS_RE = /\b(?:als\s+bezahlt\s+markiert|(?:noch\s+)?nicht\s+(?:vollständig\s+)?(?:bezahlt|erledigt|abgeschlossen|beendet|beglichen|ausgeglichen|erstattet|rückerstattet|storniert|zurückgesendet|retourniert)|zahlung\s+(?:noch\s+)?nicht\s+erhalten)\b/gi;

  function normalizeInvoiceFields(raw) {
    const status1 = (raw.status1 || '').replace(/\s+/g, ' ').trim();
    const status2 = (raw.status2 || '').replace(/\s+/g, ' ').trim();
    const currentAmountCents = parseEuroAmount(raw.amountText);
    const dueDate = parseGermanDate(status2);
    const isOverdue = /überfällig/i.test(status2) || /zahle\s+schnellstmöglich/i.test(status1);
    const rateMatch = status1.match(/Rate\s+(\d+)\s+von\s+(\d+)/i);
    const currentRate = rateMatch ? Number(rateMatch[1]) : null;
    const totalRates = rateMatch ? Number(rateMatch[2]) : null;
    const progress = parseProgressDescription(raw.progressText || '');
    const isInstallment = Boolean((currentRate && totalRates) || progress);

    let totalRemainingCents = currentAmountCents ?? 0;
    if (progress && progress.totalRemainingCents != null) {
      totalRemainingCents = progress.totalRemainingCents;
    } else if (currentRate && totalRates && totalRates >= currentRate && currentAmountCents != null) {
      totalRemainingCents = (totalRates - currentRate + 1) * currentAmountCents;
    }

    const statusText = `${status1} ${status2}`.replace(NEGATED_COMPLETED_STATUS_RE, ' ');
    const isCompletedStatus = COMPLETED_STATUS_RE.test(statusText);
    const isCompleted = isCompletedStatus || totalRemainingCents <= 0;

    const seller = (raw.seller || '').replace(/^Verkäufer:\s*/i, '').trim();
    const products = Array.from(new Set((raw.products || []).map(p => p.trim()).filter(Boolean)));
    const title = products.length ? products.join(', ') : (seller || 'OTTO Rechnung');

    return {
      id: raw.id,
      detailPath: raw.detailPath || '',
      title,
      products,
      seller,
      status1,
      status2,
      currentAmountCents,
      totalRemainingCents,
      dueDate,
      isOverdue,
      markedAsPaid: Boolean(raw.markedAsPaid),
      isCompleted,
      isInstallment,
      currentRate,
      totalRates,
      progressText: (raw.progressText || '').trim()
    };
  }

  function extractCardRaw(cardEl) {
    const linkEl = cardEl.querySelector('a[href*="/paymentinfo/invoice-details/"]') || cardEl.querySelector('a[href]');
    const href = linkEl ? linkEl.getAttribute('href') || '' : '';
    const idAttr = cardEl.getAttribute('data-pui-invoice-id') || cardEl.closest('li')?.id || '';
    const hrefId = href.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
    const id = idAttr || hrefId;

    const textOf = sel => cardEl.querySelector(sel)?.textContent?.trim() || '';
    const products = Array.from(cardEl.querySelectorAll('[data-qa="pui-product-preview-image"]'))
      .map(el => el.getAttribute('alt') || '');

    return {
      id,
      detailPath: href,
      amountText: textOf('[data-qa="pui-invoice-total-amount"]'),
      status1: textOf('[data-qa="pui-invoice-status1"]'),
      status2: textOf('[data-qa="pui-invoice-status2"]'),
      markedAsPaid: Boolean(cardEl.querySelector('[data-qa="pui-invoice-marked-as-paid"]')),
      progressText: textOf('[data-pui-component="pui-invoice-list-installments-progress-bar-description"]'),
      products,
      seller: textOf('[data-qa="pui-partner-name"]')
    };
  }

  function parseInvoiceListDocument(doc) {
    const cards = Array.from(doc.querySelectorAll('oc-card-v3[data-qa="pui-invoice-item-link"]'));
    return cards
      .map(card => normalizeInvoiceFields(extractCardRaw(card)))
      .filter(inv => Boolean(inv.id) && inv.totalRemainingCents > 0 && !inv.isCompleted);
  }

  function extractNextExpandUrl(doc) {
    const el = doc.querySelector('a[data-qa="pui-invoice-list-expand"]');
    if (!el) return null;
    return el.getAttribute('data-pui-click-loader-url') || el.getAttribute('href') || null;
  }

  function makePaymentEntry(invoice, dateParts, amountCents, extra) {
    return {
      invoiceId: invoice.id,
      detailPath: invoice.detailPath,
      title: invoice.title,
      seller: invoice.seller,
      amountCents,
      dueDate: dateParts,
      monthKey: dateParts ? dateParts.monthKey : 'unknown',
      isOverdue: Boolean(extra.isOverdue),
      markedAsPaid: invoice.markedAsPaid,
      isInstallment: invoice.isInstallment,
      rateLabel: extra.rateLabel || invoice.status1
    };
  }

  function expandInvoicePayments(invoice) {
    const rateAmt = invoice.currentAmountCents ?? 0;
    if (rateAmt <= 0 && invoice.totalRemainingCents <= 0) return [];

    // Known installment count (e.g. "Offene Rate 5 von 12")
    if (invoice.currentRate && invoice.totalRates && invoice.totalRates >= invoice.currentRate && rateAmt > 0) {
      const count = invoice.totalRates - invoice.currentRate + 1;
      let remaining = invoice.totalRemainingCents ?? rateAmt * count;
      if (remaining <= 0) return [];
      const payments = [];
      for (let k = 0; k < count && remaining > 0; k++) {
        const isLast = k === count - 1;
        const amt = isLast ? remaining : Math.min(rateAmt, remaining);
        const dateParts = invoice.dueDate ? addMonthsClamped(invoice.dueDate, k) : null;
        payments.push(makePaymentEntry(invoice, dateParts, amt, {
          isOverdue: k === 0 && invoice.isOverdue,
          rateLabel: `Rate ${invoice.currentRate + k} von ${invoice.totalRates}`
        }));
        remaining -= amt;
      }
      return payments;
    }

    // Installment/overdue without "X von Y" in status1, but with larger remaining balance
    if (invoice.isInstallment && rateAmt > 0 && invoice.totalRemainingCents > rateAmt) {
      const payments = [
        makePaymentEntry(invoice, invoice.dueDate, rateAmt, {
          isOverdue: invoice.isOverdue,
          rateLabel: invoice.status1 || 'Rate'
        })
      ];
      let remaining = invoice.totalRemainingCents - rateAmt;
      let k = 1;
      while (remaining > 0 && k < 120) {
        // Fold any tail beyond the 120-month safety cap into the 120th entry to preserve total sum.
        const chunk = k === 119 ? remaining : Math.min(rateAmt, remaining);
        const dateParts = invoice.dueDate ? addMonthsClamped(invoice.dueDate, k) : null;
        payments.push(makePaymentEntry(invoice, dateParts, chunk, {
          isOverdue: false,
          rateLabel: `Rate (+${k} Mon.)`
        }));
        remaining -= chunk;
        k += 1;
      }
      return payments;
    }

    // Single invoice, final installment, or installment missing current rate amount
    const amount = invoice.totalRemainingCents > 0 ? invoice.totalRemainingCents : rateAmt;
    if (!(amount > 0)) return [];
    return [
      makePaymentEntry(invoice, invoice.dueDate, amount, {
        isOverdue: invoice.isOverdue,
        rateLabel: invoice.status1 || 'Offen'
      })
    ];
  }

  function formatLocalDateIso(now = new Date()) {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function currentLocalMonthKey(now = new Date()) {
    return formatLocalDateIso(now).slice(0, 7);
  }

  function getWeekendTag(dateParts) {
    if (!dateParts || !dateParts.year || !dateParts.month || !dateParts.day) return null;
    const dow = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day)).getUTCDay();
    if (dow === 6) return 'Sa';
    if (dow === 0) return 'So';
    return null;
  }

  function compareByDueDate(a, b) {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    const isoA = a.dueDate ? a.dueDate.iso : '9999-99-99';
    const isoB = b.dueDate ? b.dueDate.iso : '9999-99-99';
    return isoA.localeCompare(isoB);
  }

  function sortInvoices(invoices, sortBy = 'due_asc') {
    const list = [...(invoices || [])];
    const compareIds = (a, b) => String(a.id || '').localeCompare(String(b.id || ''));
    const remainingOf = inv => inv.totalRemainingCents ?? inv.currentAmountCents ?? 0;
    const rateOf = inv => (inv.currentAmountCents > 0 ? inv.currentAmountCents : remainingOf(inv));
    const dueCmp = (a, b) => compareByDueDate(a, b) || compareIds(a, b);
    const remDescCmp = (a, b) => (remainingOf(b) - remainingOf(a)) || dueCmp(a, b);

    switch (sortBy) {
      case 'remaining_asc':
        return list.sort((a, b) => (remainingOf(a) - remainingOf(b)) || dueCmp(a, b));
      case 'remaining_desc':
        return list.sort(remDescCmp);
      case 'rate_desc':
        return list.sort((a, b) => (rateOf(b) - rateOf(a)) || remDescCmp(a, b));
      case 'due_asc':
      default:
        return list.sort(dueCmp);
    }
  }

  function buildSummaryAndCalendar(invoices, options = {}) {
    const includeMarkedAsPaid = options.includeMarkedAsPaid !== false;
    const currentMonthKey = options.currentMonthKey || currentLocalMonthKey();
    const openInvoices = invoices.filter(
      inv => !inv.isCompleted && (inv.totalRemainingCents ?? inv.currentAmountCents ?? 0) > 0
    );

    let markedAsPaidCount = 0;
    let markedAsPaidTotalCents = 0;
    for (const inv of openInvoices) {
      if (inv.markedAsPaid) {
        markedAsPaidCount += 1;
        markedAsPaidTotalCents += inv.totalRemainingCents ?? inv.currentAmountCents ?? 0;
      }
    }

    const filtered = includeMarkedAsPaid ? openInvoices : openInvoices.filter(inv => !inv.markedAsPaid);
    const byMonth = new Map();
    const paymentsByInvoiceId = new Map();

    let totalRemainingCents = 0;
    let overdueCents = 0;
    let overdueCount = 0;
    let thisMonthCents = 0;
    let installmentPlansCount = 0;
    let paymentsCount = 0;

    for (const inv of filtered) {
      totalRemainingCents += inv.totalRemainingCents ?? inv.currentAmountCents ?? 0;
      if (inv.isInstallment) installmentPlansCount += 1;
      const payments = expandInvoicePayments(inv);
      paymentsByInvoiceId.set(inv.id, payments);
      paymentsCount += payments.length;

      for (const payment of payments) {
        if (payment.isOverdue) {
          overdueCents += payment.amountCents;
          overdueCount += 1;
        }
        if (payment.monthKey === currentMonthKey) {
          thisMonthCents += payment.amountCents;
        }
        let bucket = byMonth.get(payment.monthKey);
        if (!bucket) {
          bucket = {
            monthKey: payment.monthKey,
            totalCents: 0,
            overdueCents: 0,
            payments: []
          };
          byMonth.set(payment.monthKey, bucket);
        }
        bucket.totalCents += payment.amountCents;
        if (payment.isOverdue) bucket.overdueCents += payment.amountCents;
        bucket.payments.push(payment);
      }
    }

    const months = Array.from(byMonth.values()).sort((a, b) => {
      if (a.monthKey === 'unknown') return 1;
      if (b.monthKey === 'unknown') return -1;
      return a.monthKey.localeCompare(b.monthKey);
    });

    for (const bucket of months) {
      bucket.payments.sort(compareByDueDate);
    }

    return {
      summary: {
        invoiceCount: filtered.length,
        installmentPlansCount,
        paymentsCount,
        totalRemainingCents,
        overdueCents,
        overdueCount,
        thisMonthCents,
        markedAsPaidCount,
        markedAsPaidTotalCents,
        currentMonthKey
      },
      months,
      invoices: filtered,
      paymentsByInvoiceId
    };
  }

  function summarizeSelectedInvoices(invoices, selectedIds, options = {}) {
    const idSet = selectedIds instanceof Set
      ? selectedIds
      : Array.isArray(selectedIds)
        ? new Set(selectedIds)
        : null;
    if (!idSet || idSet.size === 0 || !Array.isArray(invoices) || invoices.length === 0) {
      return {
        selectedCount: 0,
        totalRemainingCents: 0,
        monthlyRateCents: 0,
        thisMonthCents: 0,
        eliminatedPaymentsCount: 0
      };
    }

    const currentMonthKey = options.currentMonthKey || currentLocalMonthKey();
    const paymentsMap = options.paymentsByInvoiceId instanceof Map ? options.paymentsByInvoiceId : null;
    let selectedCount = 0;
    let totalRemainingCents = 0;
    let monthlyRateCents = 0;
    let thisMonthCents = 0;
    let eliminatedPaymentsCount = 0;

    for (const inv of invoices) {
      if (!inv || !idSet.has(inv.id)) continue;
      selectedCount += 1;
      totalRemainingCents += inv.totalRemainingCents ?? inv.currentAmountCents ?? 0;
      if (inv.isInstallment && inv.currentAmountCents > 0) {
        monthlyRateCents += inv.currentAmountCents;
      }
      const payments = paymentsMap?.get(inv.id) || expandInvoicePayments(inv);
      eliminatedPaymentsCount += payments.length;
      for (const p of payments) {
        if (p.monthKey === currentMonthKey) {
          thisMonthCents += p.amountCents || 0;
        }
      }
    }

    return {
      selectedCount,
      totalRemainingCents,
      monthlyRateCents,
      thisMonthCents,
      eliminatedPaymentsCount
    };
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeOttoUrl(detailPath) {
    if (!detailPath) return '';
    try {
      const url = new URL(detailPath, 'https://www.otto.de');
      return url.origin === 'https://www.otto.de' ? url.href : '';
    } catch {
      return '';
    }
  }

  function csvCell(value, isNumeric = false) {
    let str = String(value ?? '');
    if (isNumeric) {
      return /^-?\d+(?:,\d+)?$/.test(str) ? str : `"${str.replace(/"/g, '""')}"`;
    }
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  }

  function buildPaymentsCsv(view) {
    const header = [
      'Monat',
      'Fällig am',
      'Beschreibung',
      'Verkäufer',
      'Status / Rate',
      'Betrag (EUR)',
      'Überfällig',
      'Als bezahlt markiert',
      'Link'
    ].map(h => csvCell(h)).join(';');

    const rows = [header];
    for (const bucket of view.months || []) {
      for (const p of bucket.payments || []) {
        rows.push([
          csvCell(bucket.monthKey),
          csvCell(p.dueDate ? p.dueDate.label : ''),
          csvCell(p.title),
          csvCell(p.seller),
          csvCell(p.rateLabel),
          csvCell(((p.amountCents || 0) / 100).toFixed(2).replace('.', ','), true),
          csvCell(p.isOverdue ? 'Ja' : 'Nein'),
          csvCell(p.markedAsPaid ? 'Ja' : 'Nein'),
          csvCell(safeOttoUrl(p.detailPath))
        ].join(';'));
      }
    }
    // UTF-8 BOM + semicolon/comma-decimal ensures German Excel opens umlauts and amounts cleanly.
    return `\uFEFF${rows.join('\r\n')}\r\n`;
  }

  const MONTH_FMT = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  function formatMonthTitle(monthKey) {
    if (!/^\d{4}-\d{2}$/.test(String(monthKey || ''))) return 'Ohne Fälligkeitsdatum';
    const [y, m] = monthKey.split('-').map(Number);
    if (m < 1 || m > 12) return 'Ohne Fälligkeitsdatum';
    const label = MONTH_FMT.format(new Date(Date.UTC(y, m - 1, 1)));
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function isOpenTabActiveInDoc(doc, { search = '', isCalendarActive = false, lastNativeActiveQa = '' } = {}) {
    if (isCalendarActive) {
      return lastNativeActiveQa === 'pui-invoice-list-tab-open';
    }
    const openTab = doc.querySelector('[data-qa="pui-invoice-list-tab-open"]');
    if (openTab) {
      return Boolean(openTab.closest('.pui-invoice-list__tab--active'));
    }
    return new URLSearchParams(search).get('activeTab') !== 'all';
  }

  async function collectPaginatedOpenInvoices({ initialDoc, isOpenActive, fetchDoc, maxPages = 25, validateDoc }) {
    const firstDoc = isOpenActive
      ? initialDoc
      : await fetchDoc('/paymentinfo/invoice-list?activeTab=open&action=CHANGE');

    if (!isOpenActive && typeof validateDoc === 'function' && !validateDoc(firstDoc)) {
      throw new Error('Unerwartete Antwort von OTTO – Rechnungsliste nicht gefunden.');
    }

    const byId = new Map();
    const appendFromDoc = doc => {
      for (const inv of parseInvoiceListDocument(doc)) {
        if (!byId.has(inv.id)) byId.set(inv.id, inv);
      }
    };

    appendFromDoc(firstDoc);
    let pagesFetched = 1;
    let nextUrl = extractNextExpandUrl(firstDoc);
    const seenUrls = new Set();

    while (nextUrl && pagesFetched < maxPages && !seenUrls.has(nextUrl)) {
      seenUrls.add(nextUrl);
      const nextDoc = await fetchDoc(nextUrl);
      const prevSize = byId.size;
      appendFromDoc(nextDoc);
      pagesFetched += 1;
      const candidateNext = extractNextExpandUrl(nextDoc);
      if (!candidateNext || byId.size === prevSize) {
        nextUrl = null;
        break;
      }
      nextUrl = candidateNext;
    }

    return {
      invoices: Array.from(byId.values()),
      pagesFetched,
      truncated: Boolean(nextUrl && pagesFetched >= maxPages && !seenUrls.has(nextUrl))
    };
  }

  function escapeIcsText(value) {
    return String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function foldIcsLine(line) {
    const out = [];
    let current = '';
    let bytes = 0;
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      const chBytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
      if (bytes + chBytes > 75 && current.length > 0) {
        out.push(current);
        current = ` ${ch}`;
        bytes = 1 + chBytes;
      } else {
        current += ch;
        bytes += chBytes;
      }
    }
    if (current) out.push(current);
    return out.join('\r\n');
  }

  function buildPaymentsIcs(view, now = new Date()) {
    const stampDate = now instanceof Date ? now : new Date(now);
    const dtstamp = `${stampDate.getUTCFullYear()}${pad2(stampDate.getUTCMonth() + 1)}${pad2(stampDate.getUTCDate())}T${pad2(stampDate.getUTCHours())}${pad2(stampDate.getUTCMinutes())}${pad2(stampDate.getUTCSeconds())}Z`;

    const byDate = new Map();
    for (const bucket of view.months || []) {
      if (bucket.monthKey === 'unknown') continue;
      for (const p of bucket.payments || []) {
        if (!p.dueDate || !p.dueDate.iso) continue;
        if (!byDate.has(p.dueDate.iso)) byDate.set(p.dueDate.iso, []);
        byDate.get(p.dueDate.iso).push(p);
      }
    }

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//OTTO Kalender//DE',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:OTTO Zahlungen'
    ];

    const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
    for (const iso of sortedDates) {
      const dayPayments = byDate.get(iso);
      const { year, month, day } = dayPayments[0].dueDate;
      const startYmd = `${year}${pad2(month)}${pad2(day)}`;
      const nextUtc = new Date(Date.UTC(year, month - 1, day + 1));
      const endYmd = `${nextUtc.getUTCFullYear()}${pad2(nextUtc.getUTCMonth() + 1)}${pad2(nextUtc.getUTCDate())}`;

      const dayTotalCents = dayPayments.reduce((sum, p) => sum + (p.amountCents || 0), 0);
      const summaryText = dayPayments.length === 1
        ? `OTTO Zahlung: ${formatEuroCents(dayTotalCents)}`
        : `OTTO Zahlungen (${dayPayments.length}): ${formatEuroCents(dayTotalCents)}`;

      const cleanInline = s => String(s || '').replace(/\r\n|\r|\n/g, ' ').trim();
      const descItems = dayPayments.map(p => {
        const ratePart = cleanInline(p.rateLabel) ? ` (${cleanInline(p.rateLabel)})` : '';
        const sellerPart = cleanInline(p.seller) ? ` [${cleanInline(p.seller)}]` : '';
        return `- ${formatEuroCents(p.amountCents || 0)} | ${cleanInline(p.title) || 'OTTO Rechnung'}${ratePart}${sellerPart}`;
      });
      descItems.push(`Gesamt: ${formatEuroCents(dayTotalCents)}`);

      lines.push(
        'BEGIN:VEVENT',
        `UID:otto-pay-${startYmd}@otto-cal.local`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART;VALUE=DATE:${startYmd}`,
        `DTEND;VALUE=DATE:${endYmd}`,
        `SUMMARY:${escapeIcsText(summaryText)}`,
        `DESCRIPTION:${escapeIcsText(descItems.join('\n'))}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
  }

  function buildPaymentsHtml(view, fetchedAt) {
    const s = view.summary;
    const generated = fetchedAt ? new Date(fetchedAt).toLocaleString('de-DE') : new Date().toLocaleString('de-DE');

    const monthSections = (view.months || []).map(bucket => {
      const trs = bucket.payments.map(p => {
        const url = safeOttoUrl(p.detailPath);
        const linkHtml = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Details</a>` : '—';
        const weekendTag = getWeekendTag(p.dueDate);
        const dateHtml = p.dueDate
          ? `${escapeHtml(p.dueDate.label)}${weekendTag ? ` <span class="badge">${escapeHtml(`(${weekendTag})`)}</span>` : ''}`
          : '—';
        const badges = [
          p.rateLabel ? `<span class="badge ${p.isOverdue ? 'badge-red' : ''}">${escapeHtml(p.rateLabel)}</span>` : '',
          p.markedAsPaid ? '<span class="badge badge-blue">Als bezahlt markiert</span>' : ''
        ].filter(Boolean).join(' ');
        return `<tr>
          <td>${dateHtml}</td>
          <td>${escapeHtml(p.title)}</td>
          <td>${badges}</td>
          <td class="num ${p.isOverdue ? 'red' : ''}">${escapeHtml(formatEuroCents(p.amountCents))}</td>
          <td>${linkHtml}</td>
        </tr>`;
      }).join('\n');

      return `<section class="card">
        <div class="card-head">
          <h2>${escapeHtml(formatMonthTitle(bucket.monthKey))} (${bucket.payments.length})</h2>
          <strong>${escapeHtml(formatEuroCents(bucket.totalCents))}</strong>
        </div>
        <table>
          <thead><tr><th>Fällig am</th><th>Artikel / Beschreibung</th><th>Status</th><th class="num">Betrag</th><th>OTTO</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </section>`;
    }).join('\n');

    return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <title>OTTO Zahlungskalender</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; font-size: 14px; background: #f0f0f0; color: #212121; }
    .wrap { max-width: 900px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 16px; }
    h1 { margin: 0; font-size: 20px; }
    .otto { display: inline-block; background: #dc001d; color: #fff; font-weight: 800; padding: 2px 7px; border-radius: 4px; font-size: 12px; margin-right: 6px; }
    .meta { color: #666; font-size: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .kpi, .card { background: #fff; border: 1px solid #e2e2e2; border-radius: 8px; }
    .kpi { padding: 10px 12px; }
    .kpi span { display: block; font-size: 12px; color: #666; }
    .kpi strong { font-size: 16px; }
    .kpi .kpi-sub { font-size: 11px; margin-top: 2px; }
    .card { margin-bottom: 14px; overflow: hidden; }
    .card-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; background: #fafafa; border-bottom: 1px solid #e2e2e2; }
    .card-head h2 { margin: 0; font-size: 15px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 8px 14px; border-bottom: 1px solid #eee; vertical-align: top; }
    th { font-size: 12px; color: #666; font-weight: 600; }
    tr:last-child td { border-bottom: none; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 700; }
    .red { color: #dc001d; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; background: #f0f0f0; }
    .badge-red { background: #fdebed; color: #dc001d; }
    .badge-blue { background: #eaf1fb; color: #1a549e; }
    a { color: #1a549e; text-decoration: none; }
    @media print { body { background: #fff; padding: 0; } .card, .kpi { break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1><span class="otto">OTTO</span>Zahlungskalender</h1>
      <span class="meta">Erstellt am: ${escapeHtml(generated)}</span>
    </header>
    <section class="kpis">
      <div class="kpi"><span>Gesamt offen</span><strong>${escapeHtml(formatEuroCents(s.totalRemainingCents))}</strong></div>
      <div class="kpi"><span>Überfällig</span><strong class="${s.overdueCents > 0 ? 'red' : ''}">${escapeHtml(formatEuroCents(s.overdueCents))}</strong></div>
      <div class="kpi"><span>Diesen Monat</span><strong>${escapeHtml(formatEuroCents(s.thisMonthCents))}</strong></div>
      <div class="kpi"><span>Rechnungen / Raten</span><strong>${escapeHtml(`${s.invoiceCount} (${s.installmentPlansCount} Raten)`)}</strong><span class="kpi-sub">${escapeHtml(`${s.paymentsCount} Zahlungen offen`)}</span></div>
    </section>
    ${monthSections || '<p>Keine Zahlungen vorhanden.</p>'}
  </div>
</body>
</html>`;
  }

  const OttoParser = {
    parseEuroAmount,
    formatEuroCents,
    parseGermanDate,
    getWeekendTag,
    addMonthsClamped,
    normalizeInvoiceFields,
    parseInvoiceListDocument,
    extractNextExpandUrl,
    expandInvoicePayments,
    sortInvoices,
    buildSummaryAndCalendar,
    summarizeSelectedInvoices,
    formatLocalDateIso,
    formatMonthTitle,
    safeOttoUrl,
    isOpenTabActiveInDoc,
    collectPaginatedOpenInvoices,
    buildPaymentsCsv,
    buildPaymentsIcs,
    buildPaymentsHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = OttoParser;
  } else {
    globalThis.OttoParser = OttoParser;
  }
})();
