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

test('buildPaymentsCsv and buildPaymentsHtml escape safely and include totals', () => {
  const inv = Parser.normalizeInvoiceFields({
    id: 'csv-1',
    detailPath: '/paymentinfo/invoice-details/csv-1',
    amountText: '12,34 €',
    status1: 'Offen',
    status2: 'Fällig am 10.12.2026',
    markedAsPaid: false,
    progressText: '',
    products: ['=SUM(A1:A2) "Test" <tag>'],
    seller: 'Verkäufer: OTTO'
  });
  const view = Parser.buildSummaryAndCalendar([inv], { currentMonthKey: '2026-12' });

  const csv = Parser.buildPaymentsCsv(view);
  assert.ok(csv.startsWith('\uFEFF"Monat"'));
  assert.ok(csv.includes('"\'=SUM(A1:A2) ""Test"" <tag>"'));
  assert.ok(csv.includes('"12.34"'));
  assert.ok(csv.includes('"https://www.otto.de/paymentinfo/invoice-details/csv-1"'));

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
});

test('formatMonthTitle and formatLocalDateIso handle edge values safely', () => {
  assert.equal(Parser.formatMonthTitle('unknown'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('bad-key'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('2026-13'), 'Ohne Fälligkeitsdatum');
  assert.equal(Parser.formatMonthTitle('2026-12'), 'Dezember 2026');
  assert.match(Parser.formatLocalDateIso(new Date(2026, 0, 5, 0, 30)), /^2026-01-05$/);
});
