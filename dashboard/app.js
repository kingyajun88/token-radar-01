// Token Radar dashboard, model radar-3-blend. Reads window.RADAR (written
// beside dashboard/ by main.ts) and renders the ranked board, a filterable
// table, and a per-protocol detail view with the model's own inputs and
// the farm plan board.json carries for that row. No network: every byte
// it shows is in data.js. Farm steps are never recomputed here; the page
// prints the exact strings board.json holds, so a screenshot and the
// board can never disagree about a plan.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  // Category multiples, the same shrunk medians lib/model.ts scores with.
  var COMPS = [
    ['Canonical Bridge', 0.542], ['Basis Trading', 0.471], ['Cross Chain Bridge', 0.661],
    ['Bridge', 0.401], ['Dexs', 0.302], ['RWA', 0.253], ['Yield', 0.199],
    ['Yield Aggregator', 0.186], ['Lending', 0.153], ['Liquid Staking', 0.102],
    ['CEX', 0.124], ['Any other category', 0.214],
  ];

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function verdictLabel(v) {
    return v === 'farm' ? 'Farm it' : v === 'small' ? 'Farm it small' : 'Watch only';
  }

  // Recompute a row from the snapshot figures, using the row's own
  // category multiple and size factor for the composite half, and the
  // fitted comps curve for the other half, to check the board's number.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var composite = Math.max(1, Math.round(row.tvl_usd * row.category_multiple * row.size_factor * growthMult * maturity));
    var curve = Math.max(1, Math.round(Math.exp(model.curve_intercept + model.curve_slope_log10 * Math.log10(Math.max(row.tvl_usd, 1)))));
    var w = model.blend_curve_weight;
    return Math.max(1, Math.round(Math.exp(w * Math.log(curve) + (1 - w) * Math.log(composite))));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('verdict')) state.verdict = params.get('verdict');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'verdict') { av = a.verdict === 'farm' ? 0 : a.verdict === 'small' ? 1 : 2; bv = b.verdict === 'farm' ? 0 : b.verdict === 'small' ? 1 : 2; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    var v = DATA.verdict_counts;
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds the ' + DATA.early_size + ' highest-implied pre-token protocols below that floor — selection and ranking use the same value, so no row on the board is worth less than a row left off it. Implied value is a model, not a promise: it is calibrated on the 128 protocols whose token already trades, and the blind test is reported below. Every protocol in the snapshot is accounted for: ' + DATA.board_ranked + ' ranked here, ' + DATA.trading_count + ' already trading, and the rest screened out by stated rules — the full ledger is in the method panel below.' }),
        el('p', { class: 'top-pick', text: 'Top of the board: ' + top.name + ' — ' + fmtUsd(top.implied_value_usd) + ' implied value, ' + verdictLabel(top.verdict).toLowerCase() + ', expected farmer share ' + fmtUsd(top.expected_share_usd) + '.' }),
        el('div', { class: 'verdicts' },
          el('span', { class: 'pill farm', text: 'Farm it: ' + v.farm }),
          el('span', { class: 'pill small', text: 'Farm it small: ' + v.small }),
          el('span', { class: 'pill watch', text: 'Watch only: ' + v.watch })
        )
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var verdict = el('select', { id: 'verdict', 'aria-label': 'Filter by verdict' },
      el('option', { value: 'all', text: 'All verdicts' }),
      el('option', { value: 'farm', text: 'Farm it', selected: state.verdict === 'farm' ? 'selected' : null }),
      el('option', { value: 'small', text: 'Farm it small', selected: state.verdict === 'small' ? 'selected' : null }),
      el('option', { value: 'watch', text: 'Watch only', selected: state.verdict === 'watch' ? 'selected' : null })
    );
    verdict.addEventListener('change', function () { state.verdict = verdict.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'verdict', text: 'Verdict' }), verdict),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.verdict = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('div', { class: 'verdict-cell' },
          el('span', { class: 'verdict ' + r.verdict, text: verdictLabel(r.verdict) }),
          el('span', { class: 'sub', text: 'expected ' + fmtUsd(r.expected_share_usd) })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('verdict', 'Verdict')
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and they are the comparables the model is calibrated on.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var c = DATA.calibration;
    var compRows = COMPS.map(function (pair) {
      return el('tr', null, el('td', { text: pair[0] }), el('td', { class: 'num', text: String(pair[1]) }));
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = exp( 0.5 x ln(composite) + 0.5 x ln(curve) ), where composite = round( tvl_usd x categoryMultiple x sizeFactor x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') ) and curve = exp(' + m.curve_intercept + ' + ' + m.curve_slope_log10 + ' x log10(tvl_usd))'
      ),
      el('p', { class: 'sub', text: 'sizeFactor = (tvl_usd / $100M)^-0.15, clamped to 0.75..1.25: big protocols trade at a lower multiple. The curve is the log-log fit of market cap on TVL over all 128 live comps (elasticity ' + c.log_slope_full + '). Age is the time since the protocol was first listed; an unlisted age uses ' + m.unknown_age_days + ' days. Growth and age showed no clean pattern in the live comps, so both are dampened.' }),
      el('h3', { text: 'Comparables: market cap / TVL among the ' + c.live_comps + ' live-token protocols' }),
      el('table', { class: 'comps' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Multiple (shrunk median)' }))),
        el('tbody', null, compRows)
      ),
      el('p', { class: 'sub', text: 'Two independent estimators, one answer. The composite scores each protocol from its own category multiple, size, growth and age; the curve is the log-log fit of market cap on TVL over all ' + c.live_comps + ' live comps. The curve beats the composite on both blind-test splits, so the shipped value is their 50/50 blend: the blend is the only one of the three that beats both parents on the time split (the honest test for a radar, since a launch is always in the future) while staying within 0.13 of the curve on the slug split. Global median 0.214. Each multiple is its category median, shrunk toward the global by n/(n+5) and capped to 0.05..0.80.' }),
      el('p', { class: 'sub', text: 'Blind tests, each estimator fitted on one half and tested on the other half it never saw (median absolute log error; typical miss in parentheses). On the time split — oldest half trains, newest half tests, the honest test for a radar — the blend\'s typical miss is ' + c.blend_time_error + ' (4.13x), ahead of both parents (the composite ' + c.v1_time_error + ', 4.61x, and the curve ' + c.curve_time_error + ', 4.31x). On the slug split the blend is ' + c.blend_slug_error + ' (3.29x), between its parents (composite ' + c.v1_slug_error + ', 4.05x; curve ' + c.curve_slug_error + ', 2.91x). The numbers use the strictest protocol yet — curve and multiples both re-fitted on each train half only, so no test protocol contributes to any fitted number — where earlier versions of this note used looser protocols. Category dummies and a full multivariate fit were tried and rejected: they overfit on 64 training comps and score worse on both splits. The curve alone on half the comps has slope ' + c.log_slope_half_train + ' and held-out error ' + c.held_out_median_abs_log_error + ' (about 2.9x). The curve is a guide, not a price.' }),
      el('p', { class: 'sub', text: 'Screening ledger: of ' + DATA.snapshot_total + ' protocols in the snapshot, ' + DATA.trading_count + ' already trade and calibrate the model (the ' + DATA.live_size + ' largest by market cap are shown as live comps), ' + DATA.board_ranked + ' pre-token protocols are ranked on this board, and the rest were screened out by the stated rules — ' + DATA.screened_below_floor_outside_top180 + ' rankable protocols below the floor but outside the top 180 by implied value, ' + DATA.screened_above_floor_nonwatchlist + ' rankable protocols at or above the floor that are not on the watchlist, ' + DATA.screened_excluded_not_rankable + ' pre-token protocols excluded as centralised venues or versioned pools, and ' + DATA.screened_token_signals_no_mcap + ' protocols that already carry token signals (a listing or symbol) but report no market cap, so they can neither calibrate the model nor be ranked as pre-token. Every count is computed from the snapshot by these rules.' }),
      el('p', { class: 'sub', text: 'Across the ' + DATA.board_ranked + ' board rows the two estimators typically agree closely: the median row\'s two values sit within ' + DATA.agreement_median_ratio + 'x of each other, and ' + DATA.agreement_within_2x_count + ' of ' + DATA.board_ranked + ' rows are within 2x.' }),
      el('p', { class: 'sub', text: 'Farm verdicts are net economics, not slogans: capital is recoverable, only gas is sunk (setup $4-8, $2 a week, $3 to claim). The expected farmer share assumes 5% of the token supply goes to farmers and about 10,000 farmers qualify, so one share is implied value x 0.05 / 10,000. Farm it means the share is at least $250 (implied value at least $50M); farm it small means at least $50 (implied value at least $10M) and a $25 test first; watch only means below $50 and no capital deployed yet.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row, DATA.model);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('div', null, el('span', { class: 'verdict ' + row.verdict, text: verdictLabel(row.verdict) + '  ·  expected share $' + row.expected_share_usd + '  ·  capital $' + row.capital_usd + '  ·  sunk gas $' + row.sunk_gas_usd + ' over ' + row.hold_days + ' days  ·  expected share net of sunk gas $' + (row.expected_share_usd - row.sunk_gas_usd) })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { class: 'num', text: String(row.category_multiple) })),
        el('div', null, el('span', { text: 'Size factor' }), el('b', { class: 'num', text: String(row.size_factor) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Composite value' }), el('b', { class: 'num', text: fmtUsd(row.composite_value_usd) })),
        el('div', null, el('span', { text: 'Comps curve value' }), el('b', { class: 'num', text: fmtUsd(row.curve_value_usd) })),
        el('div', null, el('span', { text: 'Expected farmer share' }), el('b', { class: 'num', text: fmtUsd(row.expected_share_usd) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why this value' }),
      el('p', { class: 'sub', text: 'Implied value ' + fmtUsd(row.implied_value_usd) + ' is the geometric mean of two independent estimators: the composite, ' + fmtUsd(row.composite_value_usd) + ', from this protocol\'s own category multiple, size, growth and age; and the comps curve, ' + fmtUsd(row.curve_value_usd) + ', the log-log fit over all 128 live-token protocols. One number, two routes to it.' }),
      el('p', { class: 'sub', text: 'The three live-token protocols whose market multiple is closest to this row\'s implied multiple — same category first, within 5x, infrastructure never fills in for another category. The market\'s own numbers for protocols valued the way this one is:' }),
      el('p', { class: 'sub', text: 'This row\'s own implied multiple is ' + (row.implied_value_usd / Math.max(row.tvl_usd, 1)).toFixed(3) + 'x — implied value ' + fmtUsd(row.implied_value_usd) + ' on TVL ' + fmtUsd(row.tvl_usd) + ' — so the closeness of the three below can be checked against the row itself:' }),
      el('table', { class: 'comps' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Comparable' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'mcap / TVL' }))),
        el('tbody', null, (row.comps || []).map(function (cp) {
          return el('tr', null,
            el('td', { text: cp.name + (cp.category === row.category ? ' (same category)' : ' (' + (cp.category || 'Other') + ')') }),
            el('td', { class: 'num', text: fmtUsd(cp.tvl_usd) }),
            el('td', { class: 'num', text: fmtUsd(cp.mcap_usd) }),
            el('td', { class: 'num', text: cp.ratio.toFixed(3) + 'x' })
          );
        }))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, (row.farm_steps || []).map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    dialog.appendChild(el('p', { class: 'note', text: 'Airdrops are not guaranteed. Never pay to claim, and never send funds to a link that is not the protocol\u2019s own page.' }));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
