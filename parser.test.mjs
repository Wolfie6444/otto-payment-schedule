// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Parser = require('./parser.js');

test('parseEuroAmount parses German currency strings to integer cents', () => {
  assert.equal(Parser.parseEuroAmount('11,22 €'), 1122);
  assert.equal(Parser.parseEuroAmount('1.234,56\u00a0€'), 123456);
  assert.equal(Parser.parseEuroAmount('0,00 €'), 0);
  assert.equal(Parser.parseEuroAmount(''), null);
});

test('parseGermanDate and addMonthsClamped handle month-end boundaries', () => {
  const jan31 = Parser.parseGermanDate('Fällig am 31.01.2026');
  assert.equal(jan31.iso, '2026-01-31');
  assert.equal(jan31.monthKey, '2026-01');

  assert.equal(Parser.addMonthsClamped(jan31, 1).iso, '2026-02-28');
  assert.equal(Parser.addMonthsClamped(jan31, 2).iso, '2026-03-31');
  assert.equal(Parser.parseGermanDate('31.02.2026'), null);
});

test('overdue installment with Insgesamt offen expands accurately to the cent', () => {
  const inv = Parser.normalizeInvoiceFields({
    id: 'inv-overdue-1',
    detailPath: '/paymentinfo/invoice-details/inv-overdue-1',
    amountText: '11,22 €',
    status1: 'Zahle schnellstmöglich',
    status2: 'Überfällig seit 21.11.2026',
    markedAsPaid: true,
    progressText: 'Insgesamt offen: 67,30 €',
    products: ['Artikel A', 'Artikel A'],
    seller: 'Verkäufer: OTTO'
  });

  assert.equal(inv.isOverdue, true);
  assert.equal(inv.markedAsPaid, true);
  assert.equal(inv.totalRemainingCents, 6730);
  assert.deepEqual(inv.products, ['Artikel A']);

  const payments = Parser.expandInvoicePayments(inv);
  assert.equal(payments.length, 6);
  assert.equal(payments[0].monthKey, '2026-11');
  assert.equal(payments[0].isOverdue, true);
  assert.equal(payments[5].monthKey, '2027-04');
  assert.equal(payments[5].amountCents, 1120);
  assert.equal(payments.reduce((sum, p) => sum + p.amountCents, 0), 6730);
});

test('Offene Rate X von Y splits remaining total across remaining months', () => {
  const inv = Parser.normalizeInvoiceFields({
    id: 'inv-rate-1',
    detailPath: '/paymentinfo/invoice-details/inv-rate-1',
    amountText: '1,41 €',
    status1: 'Offene Rate 5 von 12',
    status2: 'Fällig am 02.12.2026',
    markedAsPaid: false,
    progressText: '5,64 € von 16,96 € bezahlt',
    products: ['Artikel B'],
    seller: 'Verkäufer: OTTO'
  });

  assert.equal(inv.isInstallment, true);
  assert.equal(inv.currentRate, 5);
  assert.equal(inv.totalRates, 12);
  assert.equal(inv.totalRemainingCents, 1132);

  const payments = Parser.expandInvoicePayments(inv);
  assert.equal(payments.length, 8);
  assert.equal(payments[0].rateLabel, 'Rate 5 von 12');
  assert.equal(payments[0].monthKey, '2026-12');
  assert.equal(payments[7].rateLabel, 'Rate 12 von 12');
  assert.equal(payments[7].monthKey, '2027-07');
  assert.equal(payments[7].amountCents, 145);
  assert.equal(payments.reduce((sum, p) => sum + p.amountCents, 0), 1132);
});

test('buildSummaryAndCalendar aggregates months and filters markedAsPaid', () => {
  const overdue = Parser.normalizeInvoiceFields({
    id: '1',
    amountText: '11,22 €',
    status1: 'Zahle schnellstmöglich',
    status2: 'Überfällig seit 21.11.2026',
    markedAsPaid: true,
    progressText: 'Insgesamt offen: 67,30 €',
    products: ['Item 1']
  });
  const rate = Parser.normalizeInvoiceFields({
    id: '2',
    amountText: '1,41 €',
    status1: 'Offene Rate 5 von 12',
    status2: 'Fällig am 02.12.2026',
    markedAsPaid: false,
    progressText: '5,64 € von 16,96 € bezahlt',
    products: ['Item 2']
  });
  const single = Parser.normalizeInvoiceFields({
    id: '3',
    amountText: '49,90 €',
    status1: 'Offen',
    status2: 'Fällig am 06.01.2027',
    markedAsPaid: false,
    progressText: '',
    products: ['Item 3']
  });

  const allView = Parser.buildSummaryAndCalendar([overdue, rate, single], {
    includeMarkedAsPaid: true,
    currentMonthKey: '2026-12'
  });
  assert.equal(allView.summary.invoiceCount, 3);
  assert.equal(allView.summary.installmentPlansCount, 2);
  assert.equal(allView.summary.paymentsCount, 6 + 8 + 1);
  assert.equal(allView.summary.totalRemainingCents, 6730 + 1132 + 4990);
  assert.equal(allView.summary.overdueCents, 1122);
  assert.equal(allView.summary.thisMonthCents, 1122 + 141);
  assert.equal(allView.months[0].monthKey, '2026-11');
  assert.equal(allView.months[2].monthKey, '2027-01');
  assert.equal(allView.months[2].totalCents, 1122 + 141 + 4990);

  const unpaidOnly = Parser.buildSummaryAndCalendar([overdue, rate, single], {
    includeMarkedAsPaid: false,
    currentMonthKey: '2026-12'
  });
  assert.equal(unpaidOnly.summary.invoiceCount, 2);
  assert.equal(unpaidOnly.summary.overdueCents, 0);
  assert.equal(unpaidOnly.summary.totalRemainingCents, 1132 + 4990);
  assert.equal(unpaidOnly.summary.markedAsPaidCount, 1);
});

test('parseInvoiceListDocument and extractNextExpandUrl extract Otto DOM selectors', () => {
  const makeEl = ({ attrs = {}, text = '', children = {} } = {}) => ({
    textContent: text,
    getAttribute: name => (name in attrs ? attrs[name] : null),
    querySelector: sel => children[sel] || null,
    querySelectorAll: sel => (Array.isArray(children[sel]) ? children[sel] : []),
    closest: () => null
  });

  const fakeCard = makeEl({
    attrs: { 'data-pui-invoice-id': 'uuid-123' },
    children: {
      'a[href*="/paymentinfo/invoice-details/"]': makeEl({
        attrs: { href: '/paymentinfo/invoice-details/uuid-123' }
      }),
      '[data-qa="pui-invoice-total-amount"]': makeEl({ text: '25,00 €' }),
      '[data-qa="pui-invoice-status1"]': makeEl({ text: 'Offen' }),
      '[data-qa="pui-invoice-status2"]': makeEl({ text: 'Fällig am 15.12.2026' }),
      '[data-qa="pui-partner-name"]': makeEl({ text: 'Verkäufer: OTTO' }),
      '[data-qa="pui-product-preview-image"]': [
        makeEl({ attrs: { alt: 'Kopfhörer' } }),
        makeEl({ attrs: { alt: 'Kopfhörer' } })
      ]
    }
  });

  const fakeDoc = {
    querySelector: sel => (
      sel === 'a[data-qa="pui-invoice-list-expand"]'
        ? makeEl({ attrs: { 'data-pui-click-loader-url': '/paymentinfo/invoice-list?activeTab=open&action=EXPAND&pageNumber=1' } })
        : null
    ),
    querySelectorAll: sel => (
      sel === 'oc-card-v3[data-qa="pui-invoice-item-link"]' ? [fakeCard] : []
    )
  };

  const parsed = Parser.parseInvoiceListDocument(fakeDoc);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'uuid-123');
  assert.equal(parsed[0].title, 'Kopfhörer');
  assert.equal(parsed[0].currentAmountCents, 2500);
  assert.equal(
    Parser.extractNextExpandUrl(fakeDoc),
    '/paymentinfo/invoice-list?activeTab=open&action=EXPAND&pageNumber=1'
  );
});

test('buildPaymentsCsv exports German Excel semicolon/comma format and prevents formula injection', () => {
  const mkInv = (id, title) => Parser.normalizeInvoiceFields({
    id,
    detailPath: `/paymentinfo/invoice-details/${id}`,
    amountText: '12,34 €',
    status1: 'Offen',
    status2: 'Fällig am 10.12.2026',
    markedAsPaid: false,
    progressText: '',
    products: [title],
    seller: 'Verkäufer: OTTO'
  });
  const view = Parser.buildSummaryAndCalendar(
    [
      mkInv('csv-1', '=SUM(A1:A2); "Test" <tag>'),
      mkInv('csv-2', '+1'),
      mkInv('csv-3', '-2'),
      mkInv('csv-4', '@cmd')
    ],
    { currentMonthKey: '2026-12' }
  );

  const csv = Parser.buildPaymentsCsv(view);
  const lines = csv.trimEnd().split('\r\n');
  assert.ok(lines[0].startsWith('\uFEFF"Monat";"Fällig am";'));
  assert.ok(lines[1].includes('"\'=SUM(A1:A2); ""Test"" <tag>"'));
  assert.ok(lines[1].includes(';12,34;'));
  assert.ok(!lines[1].includes(';"12,34";'));
  assert.ok(lines[1].includes('"https://www.otto.de/paymentinfo/invoice-details/csv-1"'));
  assert.ok(lines[2].includes('"\'+1"'));
  assert.ok(lines[3].includes('"\'-2"'));
  assert.ok(lines[4].includes('"\'@cmd"'));

  const html = Parser.buildPaymentsHtml(view, '2026-12-01T12:00:00Z');
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('OTTO</span>Zahlungskalender'));
  assert.ok(html.includes('&lt;tag&gt;'));
  assert.ok(!html.includes('<tag>'));
  assert.ok(html.includes('12,34'));
});

test('installment expansion always matches totalRemainingCents including partial and zero balances', () => {
  const partial = Parser.normalizeInvoiceFields({
    id: 'partial-1',
    amountText: '10,00 €',
    status1: 'Offene Rate 5 von 12',
    status2: 'Fällig am 02.12.2026',
    progressText: '105,00 € von 120,00 € bezahlt',
    products: ['Partial']
  });
  const partialPayments = Parser.expandInvoicePayments(partial);
  assert.deepEqual(partialPayments.map(p => p.amountCents), [1000, 500]);

  const excess = Parser.normalizeInvoiceFields({
    id: 'excess-1',
    amountText: '10,00 €',
    status1: 'Offene Rate 10 von 12',
    status2: 'Fällig am 02.12.2026',
    progressText: 'Insgesamt offen: 45,00 €',
    products: ['Excess']
  });
  const excessPayments = Parser.expandInvoicePayments(excess);
  assert.deepEqual(excessPayments.map(p => p.amountCents), [1000, 1000, 2500]);

  const zeroLeft = Parser.normalizeInvoiceFields({
    id: 'zero-1',
    amountText: '1,41 €',
    status1: 'Offene Rate 12 von 12',
    status2: 'Fällig am 02.12.2026',
    progressText: '16,96 € von 16,96 € bezahlt',
    products: ['Settled']
  });
  assert.equal(zeroLeft.isCompleted, true);
  assert.equal(zeroLeft.totalRemainingCents, 0);
  const zeroView = Parser.buildSummaryAndCalendar([zeroLeft], { currentMonthKey: '2026-12' });
  assert.equal(zeroView.summary.invoiceCount, 0);
  assert.equal(zeroView.summary.totalRemainingCents, 0);
  assert.equal(zeroView.months.length, 0);
});

test('completed/paid invoices are excluded from parsing and totals while Als bezahlt markiert stays filterable', () => {
  const makeCard = ({ id, amount, status1, status2, marked = false }) => ({
    textContent: '',
    getAttribute: name => (name === 'data-pui-invoice-id' ? id : null),
    closest: () => null,
    querySelector: sel => {
      if (sel === '[data-qa="pui-invoice-total-amount"]') return { textContent: amount };
      if (sel === '[data-qa="pui-invoice-status1"]') return { textContent: status1 };
      if (sel === '[data-qa="pui-invoice-status2"]') return { textContent: status2 };
      if (sel === '[data-qa="pui-invoice-marked-as-paid"]') return marked ? {} : null;
      return null;
    },
    querySelectorAll: () => []
  });

  const fakeDoc = {
    querySelector: () => null,
    querySelectorAll: sel => (
      sel === 'oc-card-v3[data-qa="pui-invoice-item-link"]'
        ? [
            makeCard({ id: 'paid-1', amount: '50,00 €', status1: 'Bezahlt', status2: 'Bezahlt am 01.11.2026' }),
            makeCard({ id: 'done-2', amount: '29,99 €', status1: 'Erledigt', status2: '' }),
            makeCard({ id: 'zero-3', amount: '0,00 €', status1: 'Offen', status2: 'Fällig am 10.12.2026' }),
            makeCard({ id: 'cancelled-4', amount: '19,90 €', status1: 'Storniert', status2: '' }),
            makeCard({ id: 'open-marked', amount: '12,00 €', status1: 'Zahle schnellstmöglich', status2: 'Überfällig seit 20.11.2026', marked: true }),
            makeCard({ id: 'open-normal', amount: '30,00 €', status1: 'Offen', status2: 'Fällig am 15.12.2026', marked: false })
          ]
        : []
    )
  };

  const parsed = Parser.parseInvoiceListDocument(fakeDoc);
  assert.deepEqual(parsed.map(i => i.id), ['open-marked', 'open-normal']);

  const view = Parser.buildSummaryAndCalendar(parsed, { currentMonthKey: '2026-12' });
  assert.equal(view.summary.invoiceCount, 2);
  assert.equal(view.summary.totalRemainingCents, 4200);
});

test('isOpenTabActiveInDoc and collectPaginatedOpenInvoices handle calendar mode and EXPAND pages', async () => {
  const makeCardDoc = (ids, nextExpandUrl, hasActiveOpenClass = false) => {
    const cards = ids.map(id => ({
      textContent: '',
      getAttribute: name => (name === 'data-pui-invoice-id' ? id : null),
      closest: () => null,
      querySelector: sel => {
        if (sel === '[data-qa="pui-invoice-total-amount"]') return { textContent: '10,00 €' };
        if (sel === '[data-qa="pui-invoice-status1"]') return { textContent: 'Offen' };
        if (sel === '[data-qa="pui-invoice-status2"]') return { textContent: 'Fällig am 05.12.2026' };
        return null;
      },
      querySelectorAll: () => []
    }));
    const openTabEl = { closest: sel => (sel === '.pui-invoice-list__tab--active' && hasActiveOpenClass ? {} : null) };
    return {
      querySelector: sel => {
        if (sel === '[data-qa="pui-invoice-list-tab-open"]') return openTabEl;
        if (sel === 'a[data-qa="pui-invoice-list-expand"]') {
          return nextExpandUrl ? { getAttribute: a => (a === 'data-pui-click-loader-url' ? nextExpandUrl : null) } : null;
        }
        return null;
      },
      querySelectorAll: sel => (sel === 'oc-card-v3[data-qa="pui-invoice-item-link"]' ? cards : [])
    };
  };

  // When KALENDER is active, stripped native active class must not hide that OFFEN was active.
  const strippedOpenDoc = makeCardDoc(['a'], '/expand?p=1', false);
  assert.equal(
    Parser.isOpenTabActiveInDoc(strippedOpenDoc, { isCalendarActive: true, lastNativeActiveQa: 'pui-invoice-list-tab-open' }),
    true
  );
  assert.equal(
    Parser.isOpenTabActiveInDoc(strippedOpenDoc, { isCalendarActive: true, lastNativeActiveQa: 'pui-invoice-list-tab-all' }),
    false
  );

  // When starting on ALLE, fetches OFFEN page 0, then EXPAND page 1, deduplicating overlapping IDs.
  const fetchedUrls = [];
  const res = await Parser.collectPaginatedOpenInvoices({
    initialDoc: makeCardDoc(['wrong-tab'], null, false),
    isOpenActive: false,
    fetchDoc: async url => {
      fetchedUrls.push(url);
      if (url.includes('activeTab=open&action=CHANGE')) return makeCardDoc(['id-1', 'id-2'], '/expand?p=1', true);
      if (url === '/expand?p=1') return makeCardDoc(['id-2', 'id-3'], '/expand?p=1', true);
      throw new Error(`unexpected ${url}`);
    }
  });
  assert.deepEqual(fetchedUrls, ['/paymentinfo/invoice-list?activeTab=open&action=CHANGE', '/expand?p=1']);
  assert.deepEqual(res.invoices.map(i => i.id), ['id-1', 'id-2', 'id-3']);
  assert.equal(res.pagesFetched, 2);
  assert.equal(res.truncated, false);
});

test('fallback installment >120 payments folds tail into 120th entry and preserves totalRemainingCents', () => {
  const inv = Parser.normalizeInvoiceFields({
    id: 'long-plan-1',
    amountText: '1,00 €',
    status1: 'Zahle schnellstmöglich',
    status2: 'Überfällig seit 01.12.2026',
    progressText: 'Insgesamt offen: 150,00 €',
    products: ['Long Plan']
  });
  const payments = Parser.expandInvoicePayments(inv);
  assert.equal(payments.length, 120);
  assert.equal(payments[119].amountCents, 15000 - 119 * 100);
  assert.equal(payments.reduce((sum, p) => sum + p.amountCents, 0), 15000);
});

test('missing or zero currentAmountCents with positive progressText stays open and emits payment', () => {
  const mkDocCard = ({ id, amountText, progressText }) => ({
    textContent: '',
    getAttribute: name => (name === 'data-pui-invoice-id' ? id : null),
    closest: () => null,
    querySelector: sel => {
      if (sel === '[data-qa="pui-invoice-total-amount"]') return amountText != null ? { textContent: amountText } : null;
      if (sel === '[data-qa="pui-invoice-status1"]') return { textContent: 'Offene Rate 2 von 5' };
      if (sel === '[data-qa="pui-invoice-status2"]') return { textContent: 'Fällig am 15.12.2026' };
      if (sel === '[data-pui-component="pui-invoice-list-installments-progress-bar-description"]') {
        return { textContent: progressText };
      }
      return null;
    },
    querySelectorAll: () => []
  });

  const parsed = Parser.parseInvoiceListDocument({
    querySelectorAll: () => [
      mkDocCard({ id: 'missing-amt', amountText: null, progressText: 'Insgesamt offen: 42,50 €' }),
      mkDocCard({ id: 'zero-amt', amountText: '0,00 €', progressText: '10,00 € von 35,00 € bezahlt' })
    ]
  });

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].currentAmountCents, null);
  assert.equal(parsed[0].totalRemainingCents, 4250);
  assert.equal(parsed[1].currentAmountCents, 0);
  assert.equal(parsed[1].totalRemainingCents, 2500);

  const p0 = Parser.expandInvoicePayments(parsed[0]);
  const p1 = Parser.expandInvoicePayments(parsed[1]);
  assert.deepEqual(p0.map(p => p.amountCents), [4250]);
  assert.deepEqual(p1.map(p => p.amountCents), [2500]);
});

test('COMPLETED_STATUS_RE ignores German negations while filtering positive completed statuses', () => {
  const nochNicht = Parser.normalizeInvoiceFields({
    id: 'neg-1',
    amountText: '20,00 €',
    status1: 'Noch nicht bezahlt',
    status2: 'Fällig am 10.12.2026'
  });
  const unbezahlt = Parser.normalizeInvoiceFields({
    id: 'neg-2',
    amountText: '20,00 €',
    status1: 'Unbezahlt',
    status2: 'Fällig am 10.12.2026'
  });
  const bezahlt = Parser.normalizeInvoiceFields({
    id: 'pos-1',
    amountText: '20,00 €',
    status1: 'Bezahlt',
    status2: ''
  });
  const storniert = Parser.normalizeInvoiceFields({
    id: 'pos-2',
    amountText: '20,00 €',
    status1: 'Storniert',
    status2: ''
  });

  assert.equal(nochNicht.isCompleted, false);
  assert.equal(unbezahlt.isCompleted, false);
  assert.equal(bezahlt.isCompleted, true);
  assert.equal(storniert.isCompleted, true);
});

test('collectPaginatedOpenInvoices validates fetched open doc and reports truncated when stopped at maxPages', async () => {
  const mkDoc = (id, nextUrl = null) => ({
    querySelector: sel => (
      sel === 'a[data-qa="pui-invoice-list-expand"]' && nextUrl
        ? { getAttribute: a => (a === 'data-pui-click-loader-url' ? nextUrl : null) }
        : null
    ),
    querySelectorAll: sel => (
      sel === 'oc-card-v3[data-qa="pui-invoice-item-link"]'
        ? [{
            textContent: '',
            getAttribute: name => (name === 'data-pui-invoice-id' ? id : null),
            closest: () => null,
            querySelector: s => {
              if (s === '[data-qa="pui-invoice-total-amount"]') return { textContent: '10,00 €' };
              if (s === '[data-qa="pui-invoice-status1"]') return { textContent: 'Offen' };
              if (s === '[data-qa="pui-invoice-status2"]') return { textContent: 'Fällig am 10.12.2026' };
              return null;
            },
            querySelectorAll: () => []
          }]
        : []
    )
  });

  await assert.rejects(
    () => Parser.collectPaginatedOpenInvoices({
      initialDoc: mkDoc('init'),
      isOpenActive: false,
      fetchDoc: async () => mkDoc('stub'),
      validateDoc: () => false
    }),
    /Rechnungsliste nicht gefunden/
  );

  const capped = await Parser.collectPaginatedOpenInvoices({
    initialDoc: mkDoc('p1', '/expand?p=2'),
    isOpenActive: true,
    maxPages: 2,
    fetchDoc: async () => mkDoc('p2', '/expand?p=3')
  });
  assert.equal(capped.pagesFetched, 2);
  assert.equal(capped.truncated, true);
  assert.deepEqual(capped.invoices.map(i => i.id), ['p1', 'p2']);
});

test('formatMonthTitle and formatLocalDateIso handle edge values safely', () => {
  assert.equal(Parser.formatMonthTitle('unknown'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('bad-key'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('2026-13'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('2026-12'), 'Dezember 2026');
  assert.match(Parser.formatLocalDateIso(new Date(2026, 0, 5, 0, 30)), /^2026-01-05$/);
});

test('getWeekendTag identifies Saturday and Sunday strictly in UTC', () => {
  assert.equal(Parser.getWeekendTag(Parser.parseGermanDate('Fällig am 05.12.2026')), 'Sa');
  assert.equal(Parser.getWeekendTag(Parser.parseGermanDate('Fällig am 13.12.2026')), 'So');
  assert.equal(Parser.getWeekendTag(Parser.parseGermanDate('Fällig am 02.12.2026')), null);
  assert.equal(Parser.getWeekendTag(null), null);
});

test('sortInvoices supports all 4 sort modes without mutating input', () => {
  const overdueSmall = Parser.normalizeInvoiceFields({
    id: 'inv-a',
    amountText: '5,00 €',
    status1: 'Zahle schnellstmöglich',
    status2: 'Überfällig seit 01.12.2026'
  });
  const laterHuge = Parser.normalizeInvoiceFields({
    id: 'inv-b',
    amountText: '20,00 €',
    status1: 'Offene Rate 1 von 5',
    status2: 'Fällig am 20.12.2026',
    progressText: 'Insgesamt offen: 100,00 €'
  });
  const soonerMedium = Parser.normalizeInvoiceFields({
    id: 'inv-c',
    amountText: '30,00 €',
    status1: 'Offen',
    status2: 'Fällig am 10.12.2026'
  });
  const input = [laterHuge, soonerMedium, overdueSmall];
  const snapshotOrder = input.map(i => i.id);

  assert.deepEqual(Parser.sortInvoices(input, 'due_asc').map(i => i.id), ['inv-a', 'inv-c', 'inv-b']);
  assert.deepEqual(Parser.sortInvoices(input, 'unknown-mode').map(i => i.id), ['inv-a', 'inv-c', 'inv-b']);
  assert.deepEqual(Parser.sortInvoices(input, 'remaining_asc').map(i => i.id), ['inv-a', 'inv-c', 'inv-b']);
  assert.deepEqual(Parser.sortInvoices(input, 'remaining_desc').map(i => i.id), ['inv-b', 'inv-c', 'inv-a']);
  assert.deepEqual(Parser.sortInvoices(input, 'rate_desc').map(i => i.id), ['inv-c', 'inv-b', 'inv-a']);
  assert.deepEqual(input.map(i => i.id), snapshotOrder);
});

test('buildPaymentsIcs generates valid RFC 5545 calendar with grouping, escaping, DST/boundary DTEND and UTF-8 folding', () => {
  const yearEnd1 = Parser.normalizeInvoiceFields({
    id: 'ics-1',
    amountText: '12,34 €',
    status1: 'Offen',
    status2: 'Fällig am 31.12.2026',
    products: ['Bücherregal €; groß, inkl. Zubehör \\ Sonderedition'],
    seller: 'Verkäufer: Müller & Söhne GmbH; DE'
  });
  const yearEnd2 = Parser.normalizeInvoiceFields({
    id: 'ics-2',
    amountText: '20,00 €',
    status1: 'Offene Rate 1 von 2',
    status2: 'Fällig am 31.12.2026',
    progressText: 'Insgesamt offen: 40,00 €',
    products: ['Wärmepumpe äöüß mit extra langem Titel für den 75-Byte-Umbruch €€€'],
    seller: 'Verkäufer: OTTO'
  });
  const febEnd = Parser.normalizeInvoiceFields({
    id: 'ics-3',
    amountText: '15,00 €',
    status1: 'Offen',
    status2: 'Fällig am 28.02.2027',
    products: ['Artikel Feb'],
    seller: 'Verkäufer: OTTO'
  });
  const undated = Parser.normalizeInvoiceFields({
    id: 'ics-4',
    amountText: '9,99 €',
    status1: 'Offen',
    status2: 'Demnächst',
    products: ['Ohne Datum']
  });

  const view = Parser.buildSummaryAndCalendar([yearEnd1, yearEnd2, febEnd, undated], {
    currentMonthKey: '2026-12'
  });
  const ics = Parser.buildPaymentsIcs(view, new Date('2026-12-02T08:00:00Z'));

  assert.ok(ics.endsWith('\r\n'));
  assert.ok(!ics.includes('Ohne Datum'));
  assert.ok(ics.includes('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//OTTO Kalender//DE\r\nCALSCALE:GREGORIAN\r\nX-WR-CALNAME:OTTO Zahlungen\r\n'));
  assert.ok(ics.includes('DTSTAMP:20261202T080000Z\r\n'));

  const physicalLines = ics.slice(0, -2).split('\r\n');
  for (const line of physicalLines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Line exceeds 75 bytes: ${line}`);
    assert.equal(Buffer.from(line, 'utf8').toString('utf8'), line);
  }

  const unfolded = ics.replace(/\r\n /g, '');
  assert.equal((unfolded.match(/BEGIN:VEVENT/g) || []).length, 3);
  assert.ok(unfolded.includes('UID:otto-pay-20261231@otto-cal.local\r\n'));
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n'));
  const fmtIcs = cents => Parser.formatEuroCents(cents).replace(/,/g, '\\,');
  assert.ok(unfolded.includes(`SUMMARY:OTTO Zahlungen (2): ${fmtIcs(3234)}\r\n`));
  assert.ok(unfolded.includes('TRANSP:TRANSPARENT\r\n'));
  assert.ok(unfolded.includes('Bücherregal €\\; groß\\, inkl. Zubehör \\\\ Sonderedition'));
  assert.ok(unfolded.includes('[Müller & Söhne GmbH\\; DE]'));
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301\r\n'));
  assert.ok(unfolded.includes(`SUMMARY:OTTO Zahlung: ${fmtIcs(1500)}\r\n`));
});

test('buildPaymentsHtml includes weekend tags Sa and So next to due dates', () => {
  const sat = Parser.normalizeInvoiceFields({
    id: 'wk-1',
    amountText: '10,00 €',
    status1: 'Offen',
    status2: 'Fällig am 05.12.2026',
    products: ['Samstag']
  });
  const sun = Parser.normalizeInvoiceFields({
    id: 'wk-2',
    amountText: '20,00 €',
    status1: 'Offen',
    status2: 'Fällig am 13.12.2026',
    products: ['Sonntag']
  });
  const view = Parser.buildSummaryAndCalendar([sat, sun], { currentMonthKey: '2026-12' });
  const html = Parser.buildPaymentsHtml(view, '2026-12-02T08:00:00Z');
  assert.ok(html.includes('(Sa)'));
  assert.ok(html.includes('(So)'));
});

test('summarizeSelectedInvoices calculates buyout totals, monthly rate relief, current month and ignored IDs', () => {
  const rateA = Parser.normalizeInvoiceFields({
    id: 'sel-a',
    amountText: '10,00 €',
    status1: 'Offene Rate 10 von 12',
    status2: 'Fällig am 02.12.2026',
    progressText: 'Insgesamt offen: 35,00 €',
    markedAsPaid: false
  });
  const rateB = Parser.normalizeInvoiceFields({
    id: 'sel-b',
    amountText: '5,00 €',
    status1: 'Offene Rate 11 von 12',
    status2: 'Fällig am 15.12.2026',
    progressText: 'Insgesamt offen: 11,50 €',
    markedAsPaid: true
  });
  const singleC = Parser.normalizeInvoiceFields({
    id: 'sel-c',
    amountText: '49,90 €',
    status1: 'Offen',
    status2: 'Fällig am 20.12.2026',
    markedAsPaid: false
  });
  const all = [rateA, rateB, singleC];

  const emptyZero = {
    selectedCount: 0,
    totalRemainingCents: 0,
    monthlyRateCents: 0,
    thisMonthCents: 0,
    eliminatedPaymentsCount: 0
  };
  assert.deepEqual(Parser.summarizeSelectedInvoices(all, new Set(), { currentMonthKey: '2026-12' }), emptyZero);
  assert.deepEqual(Parser.summarizeSelectedInvoices(all, [], { currentMonthKey: '2026-12' }), emptyZero);
  assert.deepEqual(Parser.summarizeSelectedInvoices(all, ['does-not-exist'], { currentMonthKey: '2026-12' }), emptyZero);

  // Multiple installments (including Schlussrate: 35,00 + 11,50 = 46,50)
  assert.deepEqual(
    Parser.summarizeSelectedInvoices(all, new Set(['sel-a', 'sel-b']), { currentMonthKey: '2026-12' }),
    {
      selectedCount: 2,
      totalRemainingCents: 4650,
      monthlyRateCents: 1500,
      thisMonthCents: 1500,
      eliminatedPaymentsCount: 5
    }
  );

  // Mixed installment + single invoice: single adds to total/thisMonth/payments but NOT monthlyRateCents
  assert.deepEqual(
    Parser.summarizeSelectedInvoices(all, ['sel-a', 'sel-c'], { currentMonthKey: '2026-12' }),
    {
      selectedCount: 2,
      totalRemainingCents: 8490,
      monthlyRateCents: 1000,
      thisMonthCents: 5990,
      eliminatedPaymentsCount: 4
    }
  );

  // Hidden marked-as-paid invoice filtered out of view.invoices is ignored even if still selected in memory
  const unpaidOnlyView = Parser.buildSummaryAndCalendar(all, {
    includeMarkedAsPaid: false,
    currentMonthKey: '2026-12'
  });
  assert.deepEqual(
    Parser.summarizeSelectedInvoices(unpaidOnlyView.invoices, new Set(['sel-a', 'sel-b']), { currentMonthKey: '2026-12' }),
    {
      selectedCount: 1,
      totalRemainingCents: 3500,
      monthlyRateCents: 1000,
      thisMonthCents: 1000,
      eliminatedPaymentsCount: 3
    }
  );
  assert.deepEqual(
    Parser.summarizeSelectedInvoices(unpaidOnlyView.invoices, new Set(['sel-a', 'sel-b']), {
      currentMonthKey: '2026-12',
      paymentsByInvoiceId: unpaidOnlyView.paymentsByInvoiceId
    }),
    {
      selectedCount: 1,
      totalRemainingCents: 3500,
      monthlyRateCents: 1000,
      thisMonthCents: 1000,
      eliminatedPaymentsCount: 3
    }
  );
  assert.deepEqual(Parser.summarizeSelectedInvoices(all, null, { currentMonthKey: '2026-12' }), emptyZero);
  assert.deepEqual(Parser.summarizeSelectedInvoices(all, undefined, { currentMonthKey: '2026-12' }), emptyZero);
});

test('buildPaymentsIcs prevents CRLF property injection in title and seller fields', () => {
  const malicious = Parser.normalizeInvoiceFields({
    id: 'crlf-1',
    amountText: '19,99 €',
    status1: 'Offen',
    status2: 'Fällig am 18.12.2026',
    products: ['Item\r\nBEGIN:VALARM\nACTION:DISPLAY'],
    seller: 'Verkäufer: Evil\r\nBEGIN:VALARM\nACTION:DISPLAY'
  });
  const view = Parser.buildSummaryAndCalendar([malicious], { currentMonthKey: '2026-12' });
  const ics = Parser.buildPaymentsIcs(view, new Date('2026-12-02T08:00:00Z'));

  const physicalLines = ics.split('\r\n');
  for (const line of physicalLines) {
    assert.ok(!line.startsWith('BEGIN:VALARM'), `Unexpected VALARM line: ${line}`);
    assert.ok(!line.startsWith('ACTION:DISPLAY'), `Unexpected ACTION line: ${line}`);
  }
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(!unfolded.includes('\r\nBEGIN:VALARM'));
  assert.ok(!unfolded.includes('\nACTION:DISPLAY'));
  assert.ok(unfolded.includes('Item BEGIN:VALARM ACTION:DISPLAY'));
  assert.ok(unfolded.includes('[Evil BEGIN:VALARM ACTION:DISPLAY]'));
});

test('buildPaymentsHtml escapes XSS payloads, blocks unsafe detailPath URLs and formats updated KPI card', () => {
  const xssInstallment = Parser.normalizeInvoiceFields({
    id: 'xss-1',
    detailPath: 'javascript:alert(1)',
    amountText: '10,00 €',
    status1: '<script>alert(1)</script>"\'',
    status2: 'Fällig am 10.12.2026',
    progressText: '10,00 € von 30,00 € bezahlt',
    products: ['<script>alert(1)</script>"\''],
    seller: 'Verkäufer: <script>alert(1)</script>"\''
  });
  const evilUrlSingle = Parser.normalizeInvoiceFields({
    id: 'xss-2',
    detailPath: 'https://evil.example/x',
    amountText: '20,00 €',
    status1: 'Offen',
    status2: 'Fällig am 15.12.2026',
    products: ['Safe Item']
  });
  const view = Parser.buildSummaryAndCalendar([xssInstallment, evilUrlSingle], { currentMonthKey: '2026-12' });
  const html = Parser.buildPaymentsHtml(view, '2026-12-02T08:00:00Z');

  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;'));
  assert.ok(!html.includes('javascript:alert(1)'));
  assert.ok(!html.includes('https://evil.example/x'));
  assert.ok(html.includes('2 (1 Raten)'));
  assert.ok(html.includes('3 Zahlungen offen'));
});
