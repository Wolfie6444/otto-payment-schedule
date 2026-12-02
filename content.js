// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';

  if (globalThis.__ottoInvoicesContentLoaded) return;
  globalThis.__ottoInvoicesContentLoaded = true;

  const PREFS_KEY = 'ottoUiPrefs';
  const MAX_PAGES = 25;
  const VALID_INVOICE_SORTS = new Set(['due_asc', 'remaining_asc', 'remaining_desc', 'rate_desc']);
  const INVOICE_SORT_OPTIONS = [
    ['due_asc', 'Fälligkeit'],
    ['remaining_asc', 'Kleinster Restbetrag'],
    ['remaining_desc', 'Größter Restbetrag'],
    ['rate_desc', 'Höchste Rate']
  ];
  const Parser = globalThis.OttoParser;

  const TIME_FMT = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });

  const state = {
    isCalendarActive: false,
    isLoading: false,
    error: '',
    banner: '',
    snapshot: null,
    refreshSeq: 0,
    activeRefreshController: null,
    selectedInvoiceIds: new Set(),
    lastSelectedInvoiceId: null,
    lastNativeActiveQa: 'pui-invoice-list-tab-open',
    monthOpenState: new Map(),
    prefs: {
      includeMarkedAsPaid: true,
      activeView: 'calendar',
      invoiceSort: 'due_asc'
    }
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function isInvoiceListPage(doc) {
    return Boolean(
      doc.querySelector('#pui-invoice-list') ||
      doc.querySelector('[data-qa="pui-invoice-list-tab-open"]')
    );
  }

  async function fetchHtmlDocument(urlPath, { signal, timeoutMs = 15000 } = {}) {
    const parsedUrl = new URL(urlPath, location.origin);
    if (parsedUrl.origin !== location.origin) {
      throw new Error(`Unerlaubte Zieladresse (${parsedUrl.origin}).`);
    }

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timerId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(parsedUrl.href, {
        credentials: 'include',
        signal: controller.signal
      });
      if (response.url.includes('/customer-identity/login')) {
        throw new Error('AUTH_REQUIRED');
      }
      if (!response.ok) {
        throw new Error(`HTTP_${response.status}`);
      }
      const html = await response.text();
      return new DOMParser().parseFromString(html, 'text/html');
    } catch (err) {
      if (timedOut) {
        throw new Error('Zeitüberschreitung beim Laden der Rechnungen.');
      }
      throw err;
    } finally {
      clearTimeout(timerId);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async function collectAllOpenInvoices({ signal } = {}) {
    if (!Parser) throw new Error('PARSER_MISSING');
    if (!isInvoiceListPage(document)) {
      throw new Error('INVOICE_LIST_NOT_FOUND');
    }

    const isOpenActive = Parser.isOpenTabActiveInDoc(document, {
      search: location.search,
      isCalendarActive: state.isCalendarActive,
      lastNativeActiveQa: state.lastNativeActiveQa
    });
    const { invoices, pagesFetched, truncated } = await Parser.collectPaginatedOpenInvoices({
      initialDoc: document,
      isOpenActive,
      fetchDoc: url => fetchHtmlDocument(url, { signal }),
      validateDoc: isInvoiceListPage,
      maxPages: MAX_PAGES
    });

    return {
      invoices,
      fetchedAt: new Date().toISOString(),
      pagesFetched,
      truncated: Boolean(truncated)
    };
  }

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportReport(format) {
    if (!state.snapshot) return;
    const view = Parser.buildSummaryAndCalendar(state.snapshot.invoices || [], {
      includeMarkedAsPaid: state.prefs.includeMarkedAsPaid
    });
    const stamp = Parser.formatLocalDateIso();
    if (format === 'csv') {
      downloadTextFile(`otto-zahlungen-${stamp}.csv`, Parser.buildPaymentsCsv(view), 'text/csv;charset=utf-8');
    } else if (format === 'ics') {
      downloadTextFile(`otto-zahlungen-${stamp}.ics`, Parser.buildPaymentsIcs(view), 'text/calendar;charset=utf-8');
    } else {
      downloadTextFile(
        `otto-zahlungen-${stamp}.html`,
        Parser.buildPaymentsHtml(view, state.snapshot.fetchedAt),
        'text/html;charset=utf-8'
      );
    }
  }

  async function savePrefs() {
    try {
      if (chrome?.storage?.local) {
        await chrome.storage.local.set({ [PREFS_KEY]: state.prefs });
      }
    } catch {
      // Extension context may be invalidated after an update while the tab stays open.
    }
  }

  function makeDetailLink(detailPath) {
    const href = Parser.safeOttoUrl(detailPath);
    if (!href) return null;
    const link = el('a', 'otto-cal-detail-link', 'Details →');
    link.href = href;
    return link;
  }

  function syncSelectionUi(view) {
    const root = document.getElementById('otto-cal-root');
    if (!root) return;

    for (const row of root.querySelectorAll('.otto-cal-row--selectable[data-invoice-id]')) {
      const id = row.getAttribute('data-invoice-id');
      const isSelected = state.selectedInvoiceIds.has(id);
      row.classList.toggle('otto-cal-row--selected', isSelected);
      const cb = row.querySelector('.otto-cal-select-cb');
      if (cb) cb.checked = isSelected;
    }

    const bar = document.getElementById('otto-cal-selection-bar');
    if (!bar) return;

    const summary = state.prefs.activeView === 'invoices' && view
      ? Parser.summarizeSelectedInvoices(view.invoices, state.selectedInvoiceIds, {
          currentMonthKey: view.summary.currentMonthKey,
          paymentsByInvoiceId: view.paymentsByInvoiceId
        })
      : null;

    if (!summary || summary.selectedCount === 0) {
      bar.classList.add('otto-cal-hidden');
      bar.textContent = '';
      return;
    }

    bar.classList.remove('otto-cal-hidden');
    bar.textContent = '';

    const main = el('div', 'otto-cal-selbar-main');
    const amountBlock = el('div', 'otto-cal-selbar-total');
    amountBlock.setAttribute('aria-live', 'polite');
    amountBlock.append(
      el('span', 'otto-cal-selbar-label', 'Auswahl zum Ablösen'),
      el('strong', 'otto-cal-selbar-amount', Parser.formatEuroCents(summary.totalRemainingCents))
    );

    const summaryParts = [
      `${summary.selectedCount} ${summary.selectedCount === 1 ? 'Rechnung' : 'Rechnungen'}`
    ];
    if (summary.monthlyRateCents > 0) {
      summaryParts.push(`−${Parser.formatEuroCents(summary.monthlyRateCents)} / Monat`);
    }
    if (summary.thisMonthCents > 0) {
      summaryParts.push(`davon ${Parser.formatEuroCents(summary.thisMonthCents)} diesen Monat`);
    }
    summaryParts.push(
      `${summary.eliminatedPaymentsCount} ${summary.eliminatedPaymentsCount === 1 ? 'Zahlung' : 'Zahlungen'} weniger`
    );
    const details = el('div', 'otto-cal-selbar-details', summaryParts.join(' · '));

    main.append(amountBlock, details);

    const clearBtn = el('button', 'otto-cal-btn otto-cal-selbar-clear', 'Zurücksetzen');
    clearBtn.type = 'button';
    clearBtn.setAttribute('data-otto-cal-control', 'clear-selection');
    clearBtn.addEventListener('click', () => {
      state.selectedInvoiceIds.clear();
      state.lastSelectedInvoiceId = null;
      syncSelectionUi(view);
    });

    bar.append(main, clearBtn);
  }

  function toggleInvoiceSelection(invoiceId, shiftKey, displayedInvoices, view) {
    const targetSelected = !state.selectedInvoiceIds.has(invoiceId);
    const orderedIds = displayedInvoices.map(inv => inv.id);
    const currentIdx = orderedIds.indexOf(invoiceId);
    const anchorIdx = state.lastSelectedInvoiceId ? orderedIds.indexOf(state.lastSelectedInvoiceId) : -1;

    if (shiftKey && anchorIdx !== -1 && currentIdx !== -1) {
      const start = Math.min(anchorIdx, currentIdx);
      const end = Math.max(anchorIdx, currentIdx);
      for (let i = start; i <= end; i++) {
        if (targetSelected) {
          state.selectedInvoiceIds.add(orderedIds[i]);
        } else {
          state.selectedInvoiceIds.delete(orderedIds[i]);
        }
      }
    } else if (targetSelected) {
      state.selectedInvoiceIds.add(invoiceId);
    } else {
      state.selectedInvoiceIds.delete(invoiceId);
    }

    state.lastSelectedInvoiceId = invoiceId;
    syncSelectionUi(view);
  }

  function buildPaymentRow({
    amountCents,
    isOverdue,
    title,
    metaParts,
    weekendTag,
    badges,
    progress,
    detailPath,
    selectable = false,
    invoiceId = '',
    isSelected = false,
    onSelectToggle = null
  }) {
    const row = el('div', 'otto-cal-row');
    if (selectable) {
      row.classList.add('otto-cal-row--selectable');
      if (isSelected) row.classList.add('otto-cal-row--selected');
      row.setAttribute('data-invoice-id', invoiceId);
    }

    const amountEl = el(
      'div',
      isOverdue ? 'otto-cal-row-amount otto-cal-row-amount--overdue' : 'otto-cal-row-amount',
      Parser.formatEuroCents(amountCents)
    );

    const main = el('div', 'otto-cal-row-main');
    main.append(el('div', 'otto-cal-row-title', title));

    const sub = el('div', 'otto-cal-row-sub');
    for (const badge of badges) {
      sub.append(el('span', badge.cls, badge.text));
    }
    metaParts.forEach((text, idx) => {
      if (!text) return;
      if (idx === 0 && weekendTag) {
        const wrap = el('span', 'otto-cal-date-with-badge');
        wrap.append(el('span', null, text));
        const wb = el('span', 'otto-cal-weekend-badge', weekendTag);
        wb.title = 'Wochenende – Abbuchung meist am nächsten Bankarbeitstag';
        wrap.append(wb);
        sub.append(wrap);
      } else {
        sub.append(el('span', null, text));
      }
    });
    main.append(sub);

    if (progress) {
      const bar = document.createElement('progress');
      bar.className = 'otto-cal-progress';
      bar.max = progress.max;
      bar.value = progress.value;
      main.append(bar);
    }

    const link = makeDetailLink(detailPath);
    if (selectable && onSelectToggle) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'otto-cal-select-cb';
      cb.checked = Boolean(isSelected);
      cb.setAttribute('aria-label', `Rechnung auswählen: ${title}`);
      cb.addEventListener('click', e => {
        e.stopPropagation();
        onSelectToggle(e.shiftKey);
      });
      row.addEventListener('mousedown', e => {
        if (e.shiftKey && !e.target.closest('a, button, input, label')) {
          e.preventDefault();
        }
      });
      row.addEventListener('click', e => {
        if (e.target.closest('a, button, input, label')) return;
        if (window.getSelection?.()?.toString()) return;
        onSelectToggle(e.shiftKey);
      });
      row.append(cb, amountEl, main, link || el('span'));
    } else {
      row.append(amountEl, main, link || el('span'));
    }
    return row;
  }

  function renderPanel() {
    const root = document.getElementById('otto-cal-root');
    if (!root) return;

    root.classList.toggle('otto-cal-hidden', !state.isCalendarActive);
    if (!state.isCalendarActive) return;

    const focusedControl = document.activeElement && root.contains(document.activeElement)
      ? document.activeElement.getAttribute('data-otto-cal-control')
      : null;

    root.textContent = '';

    const view = state.snapshot
      ? Parser.buildSummaryAndCalendar(state.snapshot.invoices, {
          includeMarkedAsPaid: state.prefs.includeMarkedAsPaid
        })
      : null;

    // Toolbar
    const toolbar = el('div', 'otto-cal-toolbar');
    const left = el('div', 'otto-cal-toolbar-left');
    const metaText = state.isLoading
      ? 'Lade Rechnungen…'
      : state.snapshot
        ? `Aktualisiert: ${TIME_FMT.format(new Date(state.snapshot.fetchedAt))} (Seiten: ${state.snapshot.pagesFetched})`
        : 'Keine Daten';
    left.append(el('span', 'otto-cal-meta', metaText));

    const right = el('div', 'otto-cal-toolbar-right');
    const hasInvoices = Boolean(state.snapshot?.invoices?.length);
    const hasDatedPayments = Boolean(
      view?.months?.some(bucket => bucket.monthKey !== 'unknown' && bucket.payments.length > 0)
    );

    const htmlBtn = el('button', 'otto-cal-btn', 'HTML');
    htmlBtn.type = 'button';
    htmlBtn.disabled = !hasInvoices;
    htmlBtn.addEventListener('click', () => exportReport('html'));

    const csvBtn = el('button', 'otto-cal-btn', 'CSV');
    csvBtn.type = 'button';
    csvBtn.disabled = !hasInvoices;
    csvBtn.addEventListener('click', () => exportReport('csv'));

    const icsBtn = el('button', 'otto-cal-btn', 'ICS');
    icsBtn.type = 'button';
    icsBtn.setAttribute('data-otto-cal-control', 'export-ics');
    icsBtn.disabled = !hasDatedPayments;
    icsBtn.addEventListener('click', () => exportReport('ics'));

    const refreshBtn = el('button', 'otto-cal-btn otto-cal-btn--primary', 'Aktualisieren');
    refreshBtn.type = 'button';
    refreshBtn.classList.toggle('is-loading', state.isLoading);
    refreshBtn.disabled = state.isLoading;
    refreshBtn.addEventListener('click', () => refreshInvoices(true));

    right.append(htmlBtn, csvBtn, icsBtn, refreshBtn);
    toolbar.append(left, right);
    root.append(toolbar);

    if (state.error) {
      const errBanner = el('div', 'otto-cal-banner otto-cal-banner--error', state.error);
      errBanner.setAttribute('role', 'alert');
      root.append(errBanner);
    } else if (state.banner) {
      const okBanner = el('div', 'otto-cal-banner', state.banner);
      okBanner.setAttribute('role', 'status');
      okBanner.setAttribute('aria-live', 'polite');
      root.append(okBanner);
    }
    if (state.snapshot?.truncated) {
      const warnBanner = el(
        'div',
        'otto-cal-banner otto-cal-banner--warning',
        `Hinweis: Seitenlimit (${MAX_PAGES}) erreicht – weitere Rechnungen konnten nicht geladen werden, Gesamtsummen sind möglicherweise unvollständig.`
      );
      warnBanner.setAttribute('role', 'status');
      warnBanner.setAttribute('aria-live', 'polite');
      root.append(warnBanner);
    }

    if (!view) {
      root.append(el('p', 'otto-cal-empty', state.isLoading ? 'Offene Rechnungen werden geladen…' : 'Keine Rechnungen geladen.'));
      return;
    }

    const s = view.summary;

    // KPI grid
    const kpis = el('div', 'otto-cal-kpis');
    const makeKpi = (label, val, danger, subText) => {
      const card = el('div', danger ? 'otto-cal-kpi otto-cal-kpi--danger' : 'otto-cal-kpi');
      if (danger && s.overdueCents > 0) card.classList.add('has-overdue');
      card.append(el('span', 'otto-cal-kpi-label', label), el('strong', 'otto-cal-kpi-value', val));
      if (subText) {
        card.append(el('span', 'otto-cal-kpi-sub', subText));
      }
      return card;
    };
    kpis.append(
      makeKpi('Gesamt offen', Parser.formatEuroCents(s.totalRemainingCents), false),
      makeKpi('Überfällig', Parser.formatEuroCents(s.overdueCents), true),
      makeKpi('Diesen Monat', Parser.formatEuroCents(s.thisMonthCents), false),
      makeKpi(
        'Rechnungen / Raten',
        `${s.invoiceCount} (${s.installmentPlansCount} Raten)`,
        false,
        `${s.paymentsCount} Zahlungen offen`
      )
    );
    root.append(kpis);

    // Subbar: Calendar/Invoices switch + Marked-as-paid filter
    const subbar = el('div', 'otto-cal-subbar');
    const pills = el('div', 'otto-cal-view-pills');
    const calBtn = el('button', 'otto-cal-view-btn', 'Monatskalender');
    calBtn.type = 'button';
    calBtn.setAttribute('data-otto-cal-control', 'view-calendar');
    calBtn.classList.toggle('is-active', state.prefs.activeView === 'calendar');
    calBtn.addEventListener('click', async () => {
      state.prefs.activeView = 'calendar';
      renderPanel();
      await savePrefs();
    });

    const invBtn = el('button', 'otto-cal-view-btn', 'Alle Rechnungen');
    invBtn.type = 'button';
    invBtn.setAttribute('data-otto-cal-control', 'view-invoices');
    invBtn.classList.toggle('is-active', state.prefs.activeView === 'invoices');
    invBtn.addEventListener('click', async () => {
      state.prefs.activeView = 'invoices';
      renderPanel();
      await savePrefs();
    });
    pills.append(calBtn, invBtn);

    const subbarRight = el('div', 'otto-cal-subbar-controls');
    if (state.prefs.activeView === 'invoices') {
      const sortSelect = document.createElement('select');
      sortSelect.className = 'otto-cal-sort-select';
      sortSelect.setAttribute('data-otto-cal-control', 'invoice-sort');
      sortSelect.setAttribute('aria-label', 'Sortierung');
      for (const [val, text] of INVOICE_SORT_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = text;
        sortSelect.append(opt);
      }
      sortSelect.value = VALID_INVOICE_SORTS.has(state.prefs.invoiceSort) ? state.prefs.invoiceSort : 'due_asc';
      sortSelect.addEventListener('change', async () => {
        state.prefs.invoiceSort = VALID_INVOICE_SORTS.has(sortSelect.value) ? sortSelect.value : 'due_asc';
        renderPanel();
        await savePrefs();
      });
      subbarRight.append(sortSelect);
    }

    const label = el('label', 'otto-cal-checkbox');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.setAttribute('data-otto-cal-control', 'include-paid');
    cb.checked = state.prefs.includeMarkedAsPaid;
    cb.addEventListener('change', async () => {
      state.prefs.includeMarkedAsPaid = cb.checked;
      renderPanel();
      await savePrefs();
    });
    const hint = s.markedAsPaidCount > 0
      ? ` (${s.markedAsPaidCount} Stk., ${Parser.formatEuroCents(s.markedAsPaidTotalCents)})`
      : '';
    label.append(cb, document.createTextNode(`«Als bezahlt markiert» einbeziehen${hint}`));

    subbarRight.append(label);
    subbar.append(pills, subbarRight);
    root.append(subbar);

    // List content
    const list = el('div', 'otto-cal-list');
    if (state.prefs.activeView === 'calendar') {
      if (!view.months.length) {
        list.append(el('p', 'otto-cal-empty', 'Keine offenen Zahlungen für den aktuellen Filter.'));
      } else {
        view.months.forEach((bucket, idx) => {
          const details = el('details', 'otto-cal-month');
          const defaultOpen = bucket.overdueCents > 0 || bucket.monthKey === s.currentMonthKey || idx < 2;
          details.open = state.monthOpenState.has(bucket.monthKey)
            ? state.monthOpenState.get(bucket.monthKey)
            : defaultOpen;
          details.addEventListener('toggle', () => {
            state.monthOpenState.set(bucket.monthKey, details.open);
          });
          const summary = el('summary', 'otto-cal-month-summary');
          const mLeft = el('div', 'otto-cal-month-left');
          const chevron = el('span', 'otto-cal-chevron', '▶');
          chevron.setAttribute('aria-hidden', 'true');
          mLeft.append(
            chevron,
            el('span', null, Parser.formatMonthTitle(bucket.monthKey)),
            el('span', 'otto-cal-meta', `(${bucket.payments.length})`)
          );
          if (bucket.overdueCents > 0) {
            mLeft.append(el('span', 'otto-cal-badge otto-cal-badge--overdue', 'überfällig'));
          }
          summary.append(mLeft, el('span', 'otto-cal-month-total', Parser.formatEuroCents(bucket.totalCents)));
          details.append(summary);

          const rows = el('div', 'otto-cal-rows');
          for (const p of bucket.payments) {
            const badges = [];
            if (p.rateLabel) {
              badges.push({
                cls: p.isOverdue ? 'otto-cal-badge otto-cal-badge--overdue' : 'otto-cal-badge',
                text: p.rateLabel
              });
            }
            if (p.markedAsPaid) {
              badges.push({ cls: 'otto-cal-badge otto-cal-badge--paid', text: 'Als bezahlt markiert' });
            }
            rows.append(buildPaymentRow({
              amountCents: p.amountCents,
              isOverdue: p.isOverdue,
              title: p.title,
              badges,
              weekendTag: Parser.getWeekendTag(p.dueDate),
              metaParts: [p.dueDate ? p.dueDate.label : 'Datum unbekannt', p.seller ? `Verkäufer: ${p.seller}` : ''],
              detailPath: p.detailPath
            }));
          }
          details.append(rows);
          list.append(details);
        });
      }
    } else {
      if (!view.invoices.length) {
        list.append(el('p', 'otto-cal-empty', 'Keine offenen Rechnungen für den aktuellen Filter.'));
      } else {
        const rows = el('div', 'otto-cal-invoice-rows');
        const sorted = Parser.sortInvoices(view.invoices, state.prefs.invoiceSort);
        for (const inv of sorted) {
          const badges = [
            { cls: inv.isOverdue ? 'otto-cal-badge otto-cal-badge--overdue' : 'otto-cal-badge', text: inv.status1 || 'Offen' }
          ];
          if (inv.markedAsPaid) {
            badges.push({ cls: 'otto-cal-badge otto-cal-badge--paid', text: 'Als bezahlt markiert' });
          }
          const rateHint = inv.isInstallment && inv.currentAmountCents != null && inv.totalRemainingCents !== inv.currentAmountCents
            ? `Rate: ${Parser.formatEuroCents(inv.currentAmountCents)}`
            : '';
          rows.append(buildPaymentRow({
            amountCents: inv.totalRemainingCents,
            isOverdue: inv.isOverdue,
            title: inv.title,
            badges,
            weekendTag: Parser.getWeekendTag(inv.dueDate),
            metaParts: [inv.status2, inv.progressText, rateHint, inv.seller ? `Verkäufer: ${inv.seller}` : ''],
            progress: inv.currentRate && inv.totalRates ? { value: Math.max(0, inv.currentRate - 1), max: inv.totalRates } : null,
            detailPath: inv.detailPath,
            selectable: true,
            invoiceId: inv.id,
            isSelected: state.selectedInvoiceIds.has(inv.id),
            onSelectToggle: shiftKey => toggleInvoiceSelection(inv.id, shiftKey, sorted, view)
          }));
        }
        list.append(rows);
      }
    }

    root.append(list);

    const selBar = el('div', 'otto-cal-selection-bar otto-cal-hidden');
    selBar.id = 'otto-cal-selection-bar';
    root.append(selBar);
    syncSelectionUi(view);

    if (focusedControl) {
      root.querySelector(`[data-otto-cal-control="${focusedControl}"]`)?.focus();
    }
  }

  async function refreshInvoices(showSuccessBanner = false) {
    if (state.activeRefreshController) {
      state.activeRefreshController.abort();
    }
    const seq = ++state.refreshSeq;
    const controller = new AbortController();
    state.activeRefreshController = controller;

    state.isLoading = true;
    state.error = '';
    if (!showSuccessBanner) state.banner = '';
    renderPanel();
    try {
      const snapshot = await collectAllOpenInvoices({ signal: controller.signal });
      if (seq !== state.refreshSeq || controller.signal.aborted) return;
      state.snapshot = snapshot;
      const validIds = new Set((snapshot.invoices || []).map(inv => inv.id));
      for (const id of Array.from(state.selectedInvoiceIds)) {
        if (!validIds.has(id)) state.selectedInvoiceIds.delete(id);
      }
      if (state.lastSelectedInvoiceId && !validIds.has(state.lastSelectedInvoiceId)) {
        state.lastSelectedInvoiceId = null;
      }
      state.banner = showSuccessBanner ? `Synchronisiert: ${snapshot.invoices.length} Rechnungen.` : '';
    } catch (err) {
      if (seq !== state.refreshSeq || controller.signal.aborted || err?.name === 'AbortError') {
        return;
      }
      state.error = err?.message === 'AUTH_REQUIRED'
        ? 'Sitzung abgelaufen – bitte erneut bei OTTO anmelden.'
        : `Rechnungen konnten nicht geladen werden (${err?.message || String(err)}).`;
    } finally {
      if (seq === state.refreshSeq) {
        state.activeRefreshController = null;
        state.isLoading = false;
        renderPanel();
      }
    }
  }

  function setCalendarMode(active) {
    state.isCalendarActive = active;
    const container = document.querySelector('#pui-invoice-list');
    if (!container) return;

    const nativeContent = container.querySelector('.pui-tab-content');
    const calTabLink = container.querySelector('a[data-qa="otto-cal-tab"]');
    const nativeTabs = container.querySelectorAll('.pui-invoice-list__tab:not([data-otto-cal-tab-item])');

    if (active) {
      for (const h2 of nativeTabs) {
        const hasActive = h2.classList.contains('pui-invoice-list__tab--active') ||
          Boolean(h2.querySelector('.pui-invoice-list__tab--active'));
        if (hasActive) {
          const qa = h2.querySelector('a[data-qa]')?.getAttribute('data-qa');
          if (qa) state.lastNativeActiveQa = qa;
        }
        h2.classList.remove('pui-invoice-list__tab--active');
        h2.querySelectorAll('.pui-invoice-list__tab--active').forEach(el => el.classList.remove('pui-invoice-list__tab--active'));
        h2.classList.add('otto-cal-tab-deactivated');
      }
      calTabLink?.classList.add('pui-invoice-list__tab--active');
      calTabLink?.setAttribute('aria-selected', 'true');
      calTabLink?.setAttribute('aria-controls', 'otto-cal-root');
      nativeContent?.classList.add('otto-cal-hidden');
      renderPanel();
      if (!state.snapshot && !state.isLoading) {
        refreshInvoices(false);
      }
    } else {
      calTabLink?.classList.remove('pui-invoice-list__tab--active');
      calTabLink?.setAttribute('aria-selected', 'false');
      calTabLink?.setAttribute('aria-controls', 'otto-cal-root');
      for (const h2 of nativeTabs) {
        h2.classList.remove('otto-cal-tab-deactivated');
      }
      nativeContent?.classList.remove('otto-cal-hidden');
      const root = document.getElementById('otto-cal-root');
      if (root) root.classList.add('otto-cal-hidden');
      const hasActiveNative = Array.from(nativeTabs).some(
        h2 => h2.classList.contains('pui-invoice-list__tab--active') || Boolean(h2.querySelector('.pui-invoice-list__tab--active'))
      );
      if (!hasActiveNative && state.lastNativeActiveQa) {
        container.querySelector(`a[data-qa="${state.lastNativeActiveQa}"]`)?.classList.add('pui-invoice-list__tab--active');
      }
    }
  }

  function syncTabTypography(switcher, calH2, calLink) {
    const inactiveLink = switcher.querySelector('.pui-invoice-list__tab:not([data-otto-cal-tab-item]) a:not(.pui-invoice-list__tab--active)');
    const refLink = inactiveLink || switcher.querySelector('.pui-invoice-list__tab:not([data-otto-cal-tab-item]) a');
    const refH2 = refLink?.closest('.pui-invoice-list__tab');
    if (!refLink || !refH2) return;

    const h2Style = getComputedStyle(refH2);
    calH2.style.fontFamily = h2Style.fontFamily;
    calH2.style.fontSize = h2Style.fontSize;
    calH2.style.lineHeight = h2Style.lineHeight;
    calH2.style.letterSpacing = h2Style.letterSpacing;
    calH2.style.flex = h2Style.flex;
    calH2.style.textAlign = h2Style.textAlign;

    const linkStyle = getComputedStyle(refLink);
    calLink.style.fontFamily = linkStyle.fontFamily;
    calLink.style.fontSize = linkStyle.fontSize;
    calLink.style.lineHeight = linkStyle.lineHeight;
    calLink.style.letterSpacing = linkStyle.letterSpacing;
    calLink.style.padding = linkStyle.padding;
    calLink.style.display = linkStyle.display;
    calLink.style.textDecoration = 'none';
  }

  let cachedTabItem = null;
  let cachedRoot = null;
  let injectScheduled = false;

  function ensureInjected() {
    const container = document.querySelector('#pui-invoice-list');
    const switcher = container?.querySelector('[data-pui-component="pui-tab-switcher"]');
    if (!container || !switcher) return;

    if (!state.isCalendarActive) {
      const activeNativeLink = switcher.querySelector('.pui-invoice-list__tab:not([data-otto-cal-tab-item]) a.pui-invoice-list__tab--active');
      const activeQa = activeNativeLink?.getAttribute('data-qa');
      if (activeQa) state.lastNativeActiveQa = activeQa;
    }

    let created = false;
    let tabItem = switcher.querySelector('[data-otto-cal-tab-item]');

    if (!tabItem) {
      tabItem = el('h2', 'pui-flex-col pui-invoice-list__tab oc-headline-50');
      tabItem.setAttribute('data-otto-cal-tab-item', '1');
      const link = el('a', 'pui-invoice-list__tab--link oc-p-75', 'KALENDER');
      link.href = '#otto-kalender';
      link.setAttribute('data-qa', 'otto-cal-tab');
      link.setAttribute('aria-controls', 'otto-cal-root');
      link.setAttribute('aria-selected', state.isCalendarActive ? 'true' : 'false');
      link.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.isCalendarActive) setCalendarMode(true);
      });
      tabItem.append(link);
      switcher.append(tabItem);
      syncTabTypography(switcher, tabItem, link);
      created = true;
    }
    cachedTabItem = tabItem;

    if (!switcher.dataset.ottoCalBound) {
      switcher.dataset.ottoCalBound = '1';
      switcher.addEventListener('click', e => {
        const nativeLink = e.target.closest('a[data-qa="pui-invoice-list-tab-open"], a[data-qa="pui-invoice-list-tab-all"]');
        if (nativeLink) {
          state.lastNativeActiveQa = nativeLink.getAttribute('data-qa') || state.lastNativeActiveQa;
          setCalendarMode(false);
        }
      });
    }

    let root = container.querySelector('#otto-cal-root');
    if (!root) {
      root = el('div');
      root.id = 'otto-cal-root';
      root.setAttribute('role', 'tabpanel');
      if (!state.isCalendarActive) root.classList.add('otto-cal-hidden');
      container.append(root);
      created = true;
    } else if (!root.hasAttribute('role')) {
      root.setAttribute('role', 'tabpanel');
    }
    cachedRoot = root;

    if (created && state.isCalendarActive) {
      setCalendarMode(true);
    }
  }

  async function init() {
    try {
      if (chrome?.storage?.local) {
        const stored = await chrome.storage.local.get(PREFS_KEY);
        if (stored[PREFS_KEY] && typeof stored[PREFS_KEY] === 'object') {
          const loaded = stored[PREFS_KEY];
          state.prefs = {
            includeMarkedAsPaid: loaded.includeMarkedAsPaid !== false,
            activeView: loaded.activeView === 'invoices' ? 'invoices' : 'calendar',
            invoiceSort: VALID_INVOICE_SORTS.has(loaded.invoiceSort) ? loaded.invoiceSort : 'due_asc'
          };
        }
      }
    } catch {
      // Ignore storage errors and keep default in-memory preferences.
    }

    ensureInjected();

    // Observe document.body so full SPA swaps never detach it, with O(1) ref check + rAF coalescing.
    const host = document.body || document.documentElement;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : cb => setTimeout(cb, 0);
    const observer = new MutationObserver(() => {
      if (cachedTabItem?.isConnected && cachedRoot?.isConnected) return;
      if (injectScheduled) return;
      injectScheduled = true;
      raf(() => {
        injectScheduled = false;
        if (cachedTabItem?.isConnected && cachedRoot?.isConnected) return;
        ensureInjected();
      });
    });
    observer.observe(host, { childList: true, subtree: true });
  }

  init();
})();
