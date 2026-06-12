var useState = React.useState;
var useEffect = React.useEffect;
var useMemo = React.useMemo;
var useRef = React.useRef;
var csrfToken = '';

function api(action, method, data) {
  method = method || 'GET';
  data = data || null;
  var parts = action.split('&');
  var url = 'api.asp?action=' + encodeURIComponent(parts[0]);
  if (parts.length > 1) {
    url += '&' + parts.slice(1).map(function(p) {
      var eq = p.indexOf('=');
      if (eq === -1) return encodeURIComponent(p);
      return encodeURIComponent(p.substring(0, eq)) + '=' + encodeURIComponent(p.substring(eq + 1));
    }).join('&');
  }
  var opts = { method: method, credentials: 'same-origin' };
  if (method === 'POST' && data) {
    opts.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    var postData = Object.entries(data).map(function(pair) {
      return encodeURIComponent(pair[0]) + '=' + encodeURIComponent(pair[1] == null ? '' : pair[1]);
    }).join('&');
    if (csrfToken) postData += '&csrf_token=' + encodeURIComponent(csrfToken);
    opts.body = postData;
  }
  return fetch(url, opts).then(function(r) {
    return r.json().then(function(j) {
      if (j.csrf_token) csrfToken = j.csrf_token;
      return j;
    });
  }).catch(function(err) {
    return { error: 'Network error', code: 0 };
  });
}

function escapeCSV(val) {
  var s = String(val == null ? '' : val);
  if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function downloadCSV(filename, headers, rows) {
  var csv = headers.map(escapeCSV).join(',') + '\n';
  rows.forEach(function(row) { csv += row.map(escapeCSV).join(',') + '\n'; });
  var blob = new Blob([csv], { type: 'text/csv' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function parseCSV(text) {
  var lines = text.split(/\r?\n/).filter(function(l) { return l.trim(); });
  if (lines.length < 2) return [];
  var headers = lines[0].split(',').map(function(h) { return h.trim().replace(/^"|"$/g, ''); });
  var rows = [];
  for (var i = 1; i < lines.length; i++) {
    var vals = []; var inQ = false; var cur = '';
    for (var c = 0; c < lines[i].length; c++) {
      var ch = lines[i][c];
      if (ch === '"') { if (inQ && lines[i][c+1] === '"') { cur += '"'; c++; } else { inQ = !inQ; } }
      else if (ch === ',' && !inQ) { vals.push(cur); cur = ''; }
      else { cur += ch; }
    }
    vals.push(cur);
    var obj = {};
    headers.forEach(function(h, idx) { obj[h] = (vals[idx] || '').trim(); });
    rows.push(obj);
  }
  return rows;
}

function Modal(props) {
  var inner = props.children;
  if (props.onSubmit) {
    inner = React.createElement('form', { onSubmit: function(e) { e.preventDefault(); props.onSubmit(); } }, inner);
  }
  return React.createElement('div', { className: 'modal-overlay' },
    React.createElement('div', { className: 'modal' },
      React.createElement('button', { className: 'modal-close', onClick: props.onClose }, '\u00D7'),
      inner
    )
  );
}

function SearchableSelect(props) {
  var value = props.value;
  var onChange = props.onChange;
  var options = props.options || [];
  var placeholder = props.placeholder || 'Search...';
  var noneLabel = props.noneLabel || 'None';

  var openState = useState(false); var open = openState[0]; var setOpen = openState[1];
  var searchState = useState(''); var search = searchState[0]; var setSearch = searchState[1];
  var highlightState = useState(-1); var highlight = highlightState[0]; var setHighlight = highlightState[1];
  var inputRef = useRef(null);
  var wrapRef = useRef(null);

  var filtered = useMemo(function() {
    if (!search) return options;
    var q = search.toLowerCase();
    return options.filter(function(o) { return String(o.label).toLowerCase().indexOf(q) !== -1; });
  }, [options, search]);

  var selectedOption = useMemo(function() {
    return options.find(function(o) { return String(o.value) === String(value); });
  }, [options, value]);

  useEffect(function() {
    function handleClickOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return function() { document.removeEventListener('mousedown', handleClickOutside); };
  }, []);

  useEffect(function() { setHighlight(-1); }, [search]);
  useEffect(function() { if (open && inputRef.current) inputRef.current.focus(); }, [open]);

  function selectValue(val) {
    onChange(val === '' ? '' : (typeof value === 'number' || (selectedOption && typeof selectedOption.value === 'number') ? Number(val) : val));
    setOpen(false);
    setSearch('');
    setTimeout(function() { if (inputRef.current) inputRef.current.focus(); }, 0);
  }

  function handleKeyDown(e) {
    if (!open) { if (e.key === 'Enter' || e.key === ' ') { setOpen(true); e.preventDefault(); } return; }
    if (e.key === 'Escape') { setOpen(false); setSearch(''); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(function(h) { return Math.min(h + 1, filtered.length - 1); }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(function(h) { return Math.max(h - 1, 0); }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (highlight >= 0 && highlight < filtered.length) selectValue(filtered[highlight].value); }
  }

  function displayText() {
    if (search) return search;
    if (selectedOption) return selectedOption.label;
    return '';
  }

  return React.createElement('div', { className: 'ss-wrap', ref: wrapRef },
    React.createElement('div', { className: 'ss-control', onMouseDown: function(e) { e.preventDefault(); setOpen(!open); } },
      React.createElement('input', {
        ref: inputRef, placeholder: selectedOption && !open ? '' : placeholder,
        value: displayText(),
        onChange: function(e) { setSearch(e.target.value); setOpen(true); },
        onKeyDown: handleKeyDown
      }),
      value !== '' && value != null ? React.createElement('button', { className: 'ss-clear', onMouseDown: function(e) { e.stopPropagation(); }, onClick: function(e) { e.stopPropagation(); onChange(''); setSearch(''); }, title: 'Clear' }, '\u00D7') : null,
      React.createElement('span', { className: 'ss-arrow' }, open ? '\u25B4' : '\u25BE')
    ),
    open ? React.createElement('div', { className: 'ss-menu' },
      React.createElement('div', { className: 'ss-option ss-none' + (value === '' || value == null ? ' ss-selected' : ''), onMouseDown: function(e) { e.preventDefault(); selectValue(''); } }, noneLabel),
      filtered.length === 0 ? React.createElement('div', { className: 'ss-empty' }, 'No results') :
        filtered.map(function(o, i) {
          return React.createElement('div', {
            key: o.value,
            className: 'ss-option' + (String(o.value) === String(value) ? ' ss-selected' : '') + (i === highlight ? ' ss-highlighted' : ''),
            onMouseDown: function(e) { e.preventDefault(); selectValue(o.value); },
            onMouseEnter: function() { setHighlight(i); }
          }, o.label);
        })
    ) : null
  );
}

function DataTable(props) {
  var columns = props.columns;
  var data = props.data;
  var defaultPageSize = props.defaultPageSize || 10;
  var onSelectionChange = props.onSelectionChange;

  var searchState = useState('');
  var search = searchState[0]; var setSearch = searchState[1];
  var sortKeyState = useState(props.defaultSortKey || null);
  var sortKey = sortKeyState[0]; var setSortKey = sortKeyState[1];
  var sortDirState = useState(props.defaultSortDir || 'asc');
  var sortDir = sortDirState[0]; var setSortDir = sortDirState[1];
  var pageState = useState(0);
  var page = pageState[0]; var setPage = pageState[1];
  var pageSizeState = useState(defaultPageSize);
  var pageSize = pageSizeState[0]; var setPageSize = pageSizeState[1];
  var selState = useState({});
  var sel = selState[0]; var setSel = selState[1];
  var mobileState = useState(window.innerWidth <= 768);
  var isMobile = mobileState[0]; var setMobile = mobileState[1];

  useEffect(function() {
    function checkMobile() { setMobile(window.innerWidth <= 768); }
    window.addEventListener('resize', checkMobile);
    return function() { window.removeEventListener('resize', checkMobile); };
  }, []);

  var filtered = useMemo(function() {
    if (!search) return data;
    var q = search.toLowerCase();
    return data.filter(function(row) {
      return columns.some(function(c) {
        var v = c.accessor ? c.accessor(row) : '';
        return v != null && String(v).toLowerCase().indexOf(q) !== -1;
      });
    });
  }, [data, search, columns]);

  var sorted = useMemo(function() {
    if (!sortKey) return filtered;
    var col = columns.find(function(c) { return c.key === sortKey; });
    if (!col) return filtered;
    return filtered.slice().sort(function(a, b) {
      var va = col.accessor ? col.accessor(a) : '';
      var vb = col.accessor ? col.accessor(b) : '';
      var na = va == null ? '' : va;
      var nb = vb == null ? '' : vb;
      if (typeof na === 'number' && typeof nb === 'number') return sortDir === 'asc' ? na - nb : nb - na;
      return sortDir === 'asc' ? String(na).localeCompare(String(nb)) : String(nb).localeCompare(String(na));
    });
  }, [filtered, sortKey, sortDir, columns]);

  var totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  var safePage = Math.min(page, totalPages - 1);
  var start = safePage * pageSize + 1;
  var end = Math.min((safePage + 1) * pageSize, sorted.length);

  useEffect(function() { setPage(0); }, [search, pageSize]);

  var paged = useMemo(function() {
    return sorted.slice(safePage * pageSize, (safePage + 1) * pageSize);
  }, [sorted, safePage, pageSize]);

  useEffect(function() {
    if (onSelectionChange) onSelectionChange(sel);
  }, [sel]);

  function toggleSort(key) {
    if (sortKey === key) { setSortDir(sortDir === 'asc' ? 'desc' : 'asc'); }
    else { setSortKey(key); setSortDir('asc'); }
  }

  function goToPage(p) { setPage(p); }

  function toggleSel(id) {
    setSel(function(prev) {
      var next = Object.assign({}, prev);
      if (next[id]) delete next[id]; else next[id] = true;
      return next;
    });
  }
  function toggleAll() {
    setSel(function(prev) {
      var allSelected = paged.every(function(r) { return prev[r.id]; });
      if (allSelected) {
        var next = Object.assign({}, prev);
        paged.forEach(function(r) { delete next[r.id]; });
        return next;
      } else {
        var next = Object.assign({}, prev);
        paged.forEach(function(r) { next[r.id] = true; });
        return next;
      }
    });
  }

  var allOnPage = paged.length > 0 && paged.every(function(r) { return sel[r.id]; });

  var pagerButtons = [];
  var maxVisible = 7;
  if (totalPages <= maxVisible) {
    for (var i = 0; i < totalPages; i++) pagerButtons.push(i);
  } else {
    pagerButtons.push(0);
    if (safePage > 2) pagerButtons.push('...');
    for (var j = Math.max(1, safePage - 1); j <= Math.min(totalPages - 2, safePage + 1); j++) pagerButtons.push(j);
    if (safePage < totalPages - 3) pagerButtons.push('...');
    pagerButtons.push(totalPages - 1);
  }

  var infoText = sorted.length === 0 ? 'No results' : (start + '-' + end + ' of ' + sorted.length);

  var ths = [];
  if (onSelectionChange) {
    ths.push(React.createElement('th', { key: '_sel', style: { width: 40, cursor: 'default' } },
      React.createElement('input', { type: 'checkbox', checked: allOnPage, onChange: toggleAll })
    ));
  }
  columns.forEach(function(c) {
    var sortable = c.sortable !== false;
    var arrowClass = 'arrow' + (sortKey === c.key ? ' on' : '');
    var arrowChar = sortDir === 'asc' && sortKey === c.key ? '\u25B2' : '\u25BC';
    ths.push(React.createElement('th', {
      key: c.key,
      onClick: sortable ? function() { toggleSort(c.key); } : undefined,
      style: sortable ? {} : { cursor: 'default' }
    },
      React.createElement('span', { className: 'th-sort' },
        c.label,
        sortable ? React.createElement('span', { className: arrowClass }, arrowChar) : null
      )
    ));
  });

  var rows;
  if (paged.length === 0) {
    rows = React.createElement('tr', null,
      React.createElement('td', { colSpan: columns.length + (onSelectionChange ? 1 : 0), className: 'empty' }, 'No results')
    );
  } else {
    rows = paged.map(function(row, i) {
      var tds = [];
      if (onSelectionChange) {
        tds.push(React.createElement('td', { key: '_sel' },
          React.createElement('input', { type: 'checkbox', checked: !!sel[row.id], onChange: function() { toggleSel(row.id); } })
        ));
      }
      columns.forEach(function(c) {
        tds.push(React.createElement('td', { key: c.key },
          c.render ? c.render(row) : (c.accessor ? c.accessor(row) : '')
        ));
      });
      return React.createElement('tr', { key: row.id || i }, tds);
    });
  }

  var pager = null;
  if (totalPages > 1) {
    var btns = pagerButtons.map(function(b, i) {
      if (b === '...') return React.createElement('span', { key: 'e' + i, className: 'dt-ellipsis' }, '...');
      return React.createElement('button', {
        key: b, className: b === safePage ? 'active' : '',
        onClick: function() { goToPage(b); }
      }, b + 1);
    });
    pager = React.createElement('div', { className: 'dt-pager' },
      React.createElement('button', { disabled: safePage === 0, onClick: function() { goToPage(0); } }, '\u00AB'),
      React.createElement('button', { disabled: safePage === 0, onClick: function() { goToPage(safePage - 1); } }, '\u2039'),
      btns,
      React.createElement('button', { disabled: safePage >= totalPages - 1, onClick: function() { goToPage(safePage + 1); } }, '\u203A'),
      React.createElement('button', { disabled: safePage >= totalPages - 1, onClick: function() { goToPage(totalPages - 1); } }, '\u00BB')
    );
  }

  var controls = React.createElement('div', { className: 'dt-controls' },
    React.createElement('input', { className: 'dt-search', placeholder: 'Search...', value: search, onChange: function(e) { setSearch(e.target.value); } }),
    React.createElement('select', { className: 'dt-pagesize', value: pageSize, onChange: function(e) { setPageSize(Number(e.target.value)); } },
      [10, 25, 50, 100].map(function(n) {
        return React.createElement('option', { key: n, value: n }, n + ' / page');
      })
    ),
    React.createElement('div', { className: 'dt-info' }, infoText)
  );

  if (isMobile) {
    var cards = paged.length === 0 ? React.createElement('div', { className: 'dt-empty' }, 'No results') :
      paged.map(function(row, i) {
        var visibleCols = columns.filter(function(c) { return c.key !== 'actions'; });
        var fields = visibleCols.map(function(c) {
          return React.createElement('div', { key: c.key, className: 'dt-card-field' },
            React.createElement('span', { className: 'dt-card-label' }, c.label),
            React.createElement('span', { className: 'dt-card-value' },
              c.render ? c.render(row) : (c.accessor ? c.accessor(row) : '')
            )
          );
        });
        var actionCol = columns.find(function(c) { return c.key === 'actions'; });
        var actions = actionCol && actionCol.render ? React.createElement('div', { className: 'dt-card-actions' }, actionCol.render(row)) : null;
        var checkbox = onSelectionChange ? React.createElement('div', { className: 'dt-card-check' },
          React.createElement('input', { type: 'checkbox', checked: !!sel[row.id], onChange: function() { toggleSel(row.id); } })
        ) : null;
        return React.createElement('div', { key: row.id || i, className: 'dt-card' },
          React.createElement('div', { className: 'dt-card-body' }, checkbox, fields),
          actions
        );
      });
    return React.createElement('div', null, controls, cards, pager);
  }

  return React.createElement('div', null,
    controls,
    React.createElement('table', null,
      React.createElement('thead', null, React.createElement('tr', null, ths)),
      React.createElement('tbody', null, rows)
    ),
    pager
  );
}

function Login(props) {
  var uState = useState(''); var u = uState[0]; var setU = uState[1];
  var pState = useState(''); var p = pState[0]; var setP = pState[1];
  var eState = useState(''); var e = eState[0]; var setE = eState[1];
  var lState = useState(false); var l = lState[0]; var setL = lState[1];
  var fpState = useState(false); var fp = fpState[0]; var setFP = fpState[1];
  var fpMsgState = useState(''); var fpMsg = fpMsgState[0]; var setFPMsg = fpMsgState[1];
  var fpLoadState = useState(false); var fpLoad = fpLoadState[0]; var setFPLoad = fpLoadState[1];

  function submit(ev) {
    ev.preventDefault(); setE(''); setL(true);
    api('login', 'POST', { username: u, password: p }).then(function(d) {
      setL(false);
      if (d.ok) props.onLogin(d.user); else setE(d.error || 'Login failed');
    });
  }

  function doForgot(ev) {
    ev.preventDefault(); setFPMsg(''); setFPLoad(true);
    api('forgot_password', 'POST', { username: u }).then(function(d) {
      setFPLoad(false);
      setFPMsg(d.message || d.error || 'If your account exists, a new password has been sent to your email.');
    });
  }

  var logoEl = React.createElement('div', { className: 'login-logo' },
    React.createElement('svg', { width: 48, height: 48, viewBox: '0 0 48 48', fill: 'none', xmlns: 'http://www.w3.org/2000/svg' },
      React.createElement('circle', { cx: 18, cy: 24, r: 12, stroke: '#fff', strokeWidth: 2.5, fill: 'rgba(255,255,255,0.15)' }),
      React.createElement('circle', { cx: 30, cy: 24, r: 12, stroke: '#fff', strokeWidth: 2.5, fill: 'rgba(255,255,255,0.15)' }),
      React.createElement('circle', { cx: 24, cy: 24, r: 4, fill: '#fff' })
    )
  );

  if (fp) {
    return React.createElement('div', { className: 'login-wrap' },
      React.createElement('form', { className: 'login-box', onSubmit: doForgot },
        logoEl,
        React.createElement('h1', null, 'Relate'),
        React.createElement('p', null, 'Enter your username to reset your password'),
        fpMsg ? React.createElement('div', { className: fpMsg.indexOf('error') !== -1 ? 'error' : 'success-msg' }, fpMsg) : null,
        React.createElement('input', { placeholder: 'Username', value: u, onChange: function(ev) { setU(ev.target.value); }, autoFocus: true }),
        React.createElement('button', { disabled: fpLoad }, fpLoad ? 'Sending...' : 'Send New Password'),
        React.createElement('div', { style: { textAlign: 'center', marginTop: 16 } },
          React.createElement('a', { style: { color: '#667eea', cursor: 'pointer', fontSize: 13 }, onClick: function() { setFP(false); setFPMsg(''); } }, '\u2190 Back to Sign In')
        )
      )
    );
  }

  return React.createElement('div', { className: 'login-wrap' },
    React.createElement('form', { className: 'login-box', onSubmit: submit },
      logoEl,
      React.createElement('h1', null, 'Relate'),
      React.createElement('p', null, 'Sign in to your account'),
      e ? React.createElement('div', { className: 'error' }, e) : null,
      React.createElement('input', { placeholder: 'Username', value: u, onChange: function(ev) { setU(ev.target.value); }, autoFocus: true }),
      React.createElement('input', { placeholder: 'Password', type: 'password', value: p, onChange: function(ev) { setP(ev.target.value); } }),
      React.createElement('button', { disabled: l }, l ? 'Signing in...' : 'Sign In'),
      React.createElement('div', { style: { textAlign: 'center', marginTop: 16 } },
        React.createElement('a', { style: { color: '#667eea', cursor: 'pointer', fontSize: 13 }, onClick: function() { setFP(true); setE(''); } }, 'Forgot password?')
      )
    )
  );
}

function Dashboard(props) {
  var dState = useState(null); var d = dState[0]; var setD = dState[1];
  var dealModalState = useState(null); var dealModal = dealModalState[0]; var setDealModal = dealModalState[1];
  var dealFormState = useState(emptyDeal); var dealForm = dealFormState[0]; var setDealForm = dealFormState[1];
  var contactsState = useState([]); var contacts = contactsState[0]; var setContacts = contactsState[1];
  var companiesState = useState([]); var companies = companiesState[0]; var setCompanies = companiesState[1];
  useEffect(function() { api('dashboard').then(setD); }, []);
  if (!d) return React.createElement('div', { className: 'empty' }, 'Loading...');
  if (d.error) return React.createElement('div', { className: 'empty' }, 'Error: ' + d.error);

  function openDeal(dealId) {
    api('list_deals').then(function(deals) {
      var deal = deals.find(function(dd) { return dd.id == dealId; });
      if (deal) {
        setDealForm({ title: deal.title, value: deal.value, stage: deal.stage, contact_id: deal.contact_id || '', company_id: deal.company_id || '', notes: deal.notes || '' });
        setDealModal(deal);
        api('list_contacts').then(setContacts);
        api('list_companies').then(setCompanies);
      }
    });
  }
  function saveDeal() {
    api('update_deal', 'POST', Object.assign({}, dealForm, { id: dealModal.id })).then(function() { setDealModal(null); api('dashboard').then(setD); });
  }

  var totalVal = d.total_value || 0;
  var pipeline = d.pipeline || [];
  var recent = d.recent_activities || [];

  var stageColors = { Lead: '#2980b9', Proposal: '#e67e22', Negotiation: '#8e44ad', Won: '#27ae60', Lost: '#e74c3c' };
  var maxPipelineVal = Math.max.apply(null, pipeline.map(function(p) { return p.total_value || 0; }).concat([1]));

  var pipelineChart = React.createElement('div', { className: 'chart-card' },
    React.createElement('h3', null, 'Pipeline by Stage'),
    React.createElement('svg', { viewBox: '0 0 400 200', style: { width: '100%', height: 200 } },
      pipeline.map(function(p, i) {
        var barW = 50;
        var gap = 14;
        var x = i * (barW + gap) + 20;
        var h = Math.max(4, (p.total_value / maxPipelineVal) * 150);
        var y = 170 - h;
        var color = stageColors[p.stage] || '#999';
        return React.createElement('g', { key: p.stage },
          React.createElement('rect', { x: x, y: y, width: barW, height: h, fill: color, rx: 4 }),
          React.createElement('text', { x: x + barW/2, y: y - 6, textAnchor: 'middle', fontSize: 10, fill: '#666' }, '$' + Math.round(p.total_value).toLocaleString()),
          React.createElement('text', { x: x + barW/2, y: 185, textAnchor: 'middle', fontSize: 10, fill: '#888' }, p.stage)
        );
      })
    )
  );

  var wonCount = d.won || 0;
  var lostCount = d.lost || 0;
  var otherCount = (d.deals || 0) - wonCount - lostCount;
  var pieData = [{ label: 'Won', value: wonCount, color: '#27ae60' }, { label: 'Lost', value: lostCount, color: '#e74c3c' }, { label: 'Other', value: Math.max(0, otherCount), color: '#ccc' }];
  var pieTotal = pieData.reduce(function(s, p) { return s + p.value; }, 0) || 1;

  function describeArc(cx, cy, r, startAngle, endAngle) {
    var start = polarToCartesian(cx, cy, r, endAngle);
    var end = polarToCartesian(cx, cy, r, startAngle);
    var largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;
    return 'M ' + cx + ' ' + cy + ' L ' + start.x + ' ' + start.y + ' A ' + r + ' ' + r + ' 0 ' + largeArcFlag + ' 0 ' + end.x + ' ' + end.y + ' Z';
  }
  function polarToCartesian(cx, cy, r, angleDeg) {
    var rad = (angleDeg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  var pieAngle = 0;
  var pieSlices = pieData.filter(function(s) { return s.value > 0; }).map(function(s) {
    var startAngle = pieAngle;
    var sliceAngle = (s.value / pieTotal) * 360;
    pieAngle += sliceAngle;
    return React.createElement('path', { key: s.label, d: describeArc(100, 90, 70, startAngle, startAngle + sliceAngle), fill: s.color });
  });

  var pieChart = React.createElement('div', { className: 'chart-card' },
    React.createElement('h3', null, 'Win/Loss Ratio'),
    React.createElement('svg', { viewBox: '0 0 280 180', style: { width: '100%', height: 180 } },
      pieSlices,
      pieData.map(function(s, i) {
        return React.createElement('text', { key: s.label, x: 200, y: 50 + i * 18, fontSize: 11, fill: s.color },
          s.label + ': ' + s.value
        );
      })
    )
  );

  var activityIcon = { call: '\uD83D\uDCDE', email: '\u2709', note: '\uD83D\uDCDD', meeting: '\uD83D\uDCC5', task: '\u2611', 'contact create': '\uD83D\uDC64', 'contact update': '\uD83D\uDC64', 'contact delete': '\uD83D\uDC64', 'company create': '\uD83C\uDFE2', 'company update': '\uD83C\uDFE2', 'company delete': '\uD83C\uDFE2', 'deal create': '\uD83D\uDCB0', 'deal update': '\uD83D\uDCB0', 'deal delete': '\uD83D\uDCB0' };

  var recentList = recent.length === 0 ? React.createElement('div', { className: 'empty' }, 'No recent activities') :
    React.createElement('div', { className: 'timeline' },
      recent.map(function(a) {
        var contextParts = [];
        if (a.contact_name) {
          contextParts.push(React.createElement('span', { key: 'c', style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('contact:' + a.contact_id); } }, a.contact_name));
        }
        if (a.company_name) {
          contextParts.push(React.createElement('span', { key: 'co', style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('company:' + a.company_id); } }, a.company_name));
        }
        if (a.deal_title) contextParts.push(React.createElement('span', { key: 'd', style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { openDeal(a.deal_id); } }, a.deal_title));
        var contextChildren = [];
        for (var ci = 0; ci < contextParts.length; ci++) {
          if (ci > 0) contextChildren.push(' \u00B7 ');
          contextChildren.push(contextParts[ci]);
        }
        return React.createElement('div', { key: a.id, className: 'timeline-item' },
          React.createElement('div', { className: 'ti-type' }, activityIcon[a.activity_type] || '', ' ', a.activity_type),
          React.createElement('div', { className: 'ti-subject' }, a.subject || ''),
          a.description ? React.createElement('div', { className: 'ti-desc' }, a.description) : null,
          contextParts.length > 0 ? React.createElement('div', { className: 'ti-desc', style: { color: '#667eea', fontSize: 11 } }, contextChildren) : null,
          React.createElement('div', { className: 'ti-meta' }, a.display_name, ' \u00B7 ', a.created_at)
        );
      })
    );

  return React.createElement('div', null,
    React.createElement('h2', null, 'Dashboard'),
    React.createElement('div', { className: 'dashboard' },
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, d.contacts || 0), React.createElement('div', { className: 'label' }, 'Contacts')),
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, d.companies || 0), React.createElement('div', { className: 'label' }, 'Companies')),
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, d.deals || 0), React.createElement('div', { className: 'label' }, 'Total Deals')),
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, '$' + Math.round(totalVal).toLocaleString()), React.createElement('div', { className: 'label' }, 'Pipeline Value')),
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, d.won || 0), React.createElement('div', { className: 'label' }, 'Won')),
      React.createElement('div', { className: 'stat' }, React.createElement('div', { className: 'num' }, d.lost || 0), React.createElement('div', { className: 'label' }, 'Lost'))
    ),
    React.createElement('div', { className: 'charts' }, pipelineChart, pieChart),
    React.createElement('h3', null, 'Recent Activity'),
    recentList,
    dealModal ? React.createElement(Modal, { onClose: function() { setDealModal(null); }, onSubmit: saveDeal },
      React.createElement('h3', null, 'Edit Deal'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: dealForm.title, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Value ($)'), React.createElement('input', { type: 'number', value: dealForm.value, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { value: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Stage'),
          React.createElement('select', { value: dealForm.stage, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { stage: e.target.value })); } },
            STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
          )
        )
      ),
      React.createElement('label', null, 'Contact'),
      React.createElement(SearchableSelect, { value: dealForm.contact_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { contact_id: v })); }, placeholder: 'Search contacts...', options: contacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: dealForm.company_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: dealForm.notes, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setDealModal(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, 'Update')
      )
    ) : null
  );
}

var emptyContact = { first_name: '', last_name: '', email: '', phone: '', company_id: '', title: '', notes: '' };
var STAGES = ['Lead', 'Proposal', 'Negotiation', 'Won', 'Lost'];
var stageBadgeMap = { Lead: 'badge-lead', Proposal: 'badge-proposal', Negotiation: 'badge-negotiation', Won: 'badge-won', Lost: 'badge-lost' };
var activityIcon = { call: '\uD83D\uDCDE', email: '\u2709', note: '\uD83D\uDCDD', meeting: '\uD83D\uDCC5', task: '\u2611' };

function ContactDetail(props) {
  var contactId = props.contactId;
  var onClose = props.onClose;
  var contactState = useState(null); var contact = contactState[0]; var setContact = contactState[1];
  var activitiesState = useState([]); var activities = activitiesState[0]; var setActivities = activitiesState[1];
  var emailsState = useState([]); var emails = emailsState[0]; var setEmails = emailsState[1];
  var actFormState = useState({ activity_type: 'call', subject: '', description: '' }); var actForm = actFormState[0]; var setActForm = actFormState[1];
  var emailFormState = useState({ subject: '', body: '', direction: 'outgoing' }); var emailForm = emailFormState[0]; var setEmailForm = emailFormState[1];
  var tabState = useState('timeline'); var tab = tabState[0]; var setTab = tabState[1];

  function load() {
    api('get_contact&id=' + contactId).then(setContact);
    api('list_activities&contact_id=' + contactId).then(setActivities);
    api('list_emails&contact_id=' + contactId).then(setEmails);
  }
  useEffect(function() { load(); }, [contactId]);

  function addActivity() {
    api('add_activity', 'POST', Object.assign({}, actForm, { contact_id: contactId })).then(function() {
      setActForm({ activity_type: 'call', subject: '', description: '' });
      load();
    });
  }
  function addEmail() {
    api('add_email', 'POST', Object.assign({}, emailForm, { contact_id: contactId })).then(function() {
      setEmailForm({ subject: '', body: '', direction: 'outgoing' });
      load();
    });
  }
  function delActivity(id) { api('delete_activity', 'POST', { id: id }).then(load); }
  function delEmail(id) { api('delete_email', 'POST', { id: id }).then(load); }

  var activityIcon = { call: '\uD83D\uDCDE', email: '\u2709', note: '\uD83D\uDCDD', meeting: '\uD83D\uDCC5', task: '\u2611' };

  if (!contact) return React.createElement(Modal, { onClose: onClose }, React.createElement('div', null, 'Loading...'));

  var content;
  if (tab === 'timeline') {
    content = React.createElement('div', null,
      React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 12 } },
        React.createElement('select', { value: actForm.activity_type, onChange: function(e) { setActForm(Object.assign({}, actForm, { activity_type: e.target.value })); }, style: { padding: '6px 8px', borderRadius: 4, border: '1px solid #ddd' } },
          ['call', 'email', 'note', 'meeting', 'task'].map(function(t) { return React.createElement('option', { key: t }, t); })
        ),
        React.createElement('input', { placeholder: 'Subject', value: actForm.subject, onChange: function(e) { setActForm(Object.assign({}, actForm, { subject: e.target.value })); }, style: { flex: 1, padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4 } }),
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: addActivity }, 'Add')
      ),
      React.createElement('input', { placeholder: 'Description (optional)', value: actForm.description, onChange: function(e) { setActForm(Object.assign({}, actForm, { description: e.target.value })); }, style: { width: '100%', padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4, marginBottom: 12 } }),
      activities.length === 0 ? React.createElement('div', { className: 'empty' }, 'No activities yet') :
        React.createElement('div', { className: 'timeline' },
          activities.map(function(a) {
            return React.createElement('div', { key: a.id, className: 'timeline-item' },
              React.createElement('div', { className: 'ti-type' }, activityIcon[a.activity_type] || '', ' ', a.activity_type),
              React.createElement('div', { className: 'ti-subject' }, a.subject || ''),
              a.description ? React.createElement('div', { className: 'ti-desc' }, a.description) : null,
              React.createElement('div', { className: 'ti-meta' }, a.display_name, ' \u00B7 ', a.created_at,
                React.createElement('button', { onClick: function() { delActivity(a.id); }, style: { marginLeft: 8, color: '#e74c3c', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 } }, 'Delete')
              )
            );
          })
        )
    );
  } else if (tab === 'email') {
    content = React.createElement('div', null,
      React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
        React.createElement('select', { value: emailForm.direction, onChange: function(e) { setEmailForm(Object.assign({}, emailForm, { direction: e.target.value })); }, style: { padding: '6px 8px', borderRadius: 4, border: '1px solid #ddd' } },
          React.createElement('option', { value: 'outgoing' }, 'Outgoing'),
          React.createElement('option', { value: 'incoming' }, 'Incoming')
        ),
        React.createElement('input', { placeholder: 'Subject', value: emailForm.subject, onChange: function(e) { setEmailForm(Object.assign({}, emailForm, { subject: e.target.value })); }, style: { flex: 1, padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4 } }),
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: addEmail }, 'Log Email')
      ),
      React.createElement('textarea', { placeholder: 'Email body', value: emailForm.body, onChange: function(e) { setEmailForm(Object.assign({}, emailForm, { body: e.target.value })); }, style: { width: '100%', padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4, marginBottom: 12, height: 60 } }),
      contact.email ? React.createElement('a', { href: 'mailto:' + contact.email, target: '_blank', rel: 'noopener noreferrer', className: 'btn btn-sm btn-outline', style: { marginBottom: 12, display: 'inline-block' } }, '\u2709 Send Email to ' + contact.email) : null,
      emails.length === 0 ? React.createElement('div', { className: 'empty' }, 'No emails logged') :
        emails.map(function(e) {
          return React.createElement('div', { key: e.id, className: 'email-item' },
            React.createElement('div', { className: 'ei-dir ' + e.direction }, e.direction),
            React.createElement('div', { className: 'ei-subject' }, e.subject || '(no subject)'),
            e.body ? React.createElement('div', { className: 'ei-body' }, e.body) : null,
            React.createElement('div', { className: 'ei-meta' }, e.display_name, ' \u00B7 ', e.created_at,
              React.createElement('button', { onClick: function() { delEmail(e.id); }, style: { marginLeft: 8, color: '#e74c3c', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 } }, 'Delete')
            )
          );
        })
    );
  }

  return React.createElement(Modal, { onClose: onClose },
    React.createElement('h3', null, contact.first_name + ' ' + contact.last_name),
    React.createElement('div', { style: { fontSize: 13, color: '#666', marginBottom: 16 } },
      contact.email ? React.createElement('span', null, contact.email, ' \u00B7 ') : null,
      contact.phone || '',
      contact.company_name ? React.createElement('span', null, ' \u00B7 ', contact.company_name) : null
    ),
    React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      React.createElement('button', { className: 'btn-toggle' + (tab === 'timeline' ? ' active' : ''), onClick: function() { setTab('timeline'); } }, '\uD83D\uDCC5 Timeline'),
      React.createElement('button', { className: 'btn-toggle' + (tab === 'email' ? ' active' : ''), onClick: function() { setTab('email'); } }, '\u2709 Email')
    ),
    content
  );
}

function ContactDetailPage(props) {
  var contactId = props.contactId;
  var setPage = props.setPage;
  var contactState = useState(null); var contact = contactState[0]; var setContact = contactState[1];
  var dealsState = useState([]); var deals = dealsState[0]; var setDeals = dealsState[1];
  var activitiesState = useState([]); var activities = activitiesState[0]; var setActivities = activitiesState[1];
  var emailsState = useState([]); var emails = emailsState[0]; var setEmails = emailsState[1];
  var tasksState = useState([]); var tasks = tasksState[0]; var setTasks = tasksState[1];
  var contactsState = useState([]); var contacts = contactsState[0]; var setContacts = contactsState[1];
  var companiesState = useState([]); var companies = companiesState[0]; var setCompanies = companiesState[1];
  var usersState = useState([]); var users = usersState[0]; var setUsers = usersState[1];
  var dealsState2 = useState([]); var allDeals = dealsState2[0]; var setAllDeals = dealsState2[1];
  var editContactState = useState(false); var editContact = editContactState[0]; var setEditContact = editContactState[1];
  var editDealState = useState(null); var editDeal = editDealState[0]; var setEditDeal = editDealState[1];
  var editTaskState = useState(null); var editTask = editTaskState[0]; var setEditTask = editTaskState[1];
  var contactFormState = useState(emptyContact); var contactForm = contactFormState[0]; var setContactForm = contactFormState[1];
  var dealFormState = useState(emptyDeal); var dealForm = dealFormState[0]; var setDealForm = dealFormState[1];
  var taskFormState = useState({ title: '', due_date: '', contact_id: '', user_id: '' }); var taskForm = taskFormState[0]; var setTaskForm = taskFormState[1];
  var showNewDealState = useState(false); var showNewDeal = showNewDealState[0]; var setShowNewDeal = showNewDealState[1];
  var showNewTaskState = useState(false); var showNewTask = showNewTaskState[0]; var setShowNewTask = showNewTaskState[1];
  var actFormState = useState({ activity_type: 'call', subject: '', description: '' }); var actForm = actFormState[0]; var setActForm = actFormState[1];
  var emailFormState = useState({ subject: '', body: '', direction: 'outgoing' }); var emailForm = emailFormState[0]; var setEmailForm = emailFormState[1];

  function load() {
    api('get_contact&id=' + contactId).then(setContact);
    api('list_deals').then(function(d) { setDeals(d.filter(function(x) { return x.contact_id == contactId; })); setAllDeals(d); });
    api('list_activities&contact_id=' + contactId).then(setActivities);
    api('list_emails&contact_id=' + contactId).then(setEmails);
    api('list_tasks&contact_id=' + contactId).then(setTasks);
    api('list_contacts').then(setContacts);
    api('list_companies').then(setCompanies);
    api('list_users').then(setUsers);
  }
  useEffect(function() { load(); }, [contactId]);

  function saveContact() {
    api('update_contact', 'POST', Object.assign({}, contactForm, { id: contactId })).then(function() { setEditContact(false); load(); });
  }
  function saveDeal() {
    var p = editDeal ? api('update_deal', 'POST', Object.assign({}, dealForm, { id: editDeal.id })) : api('add_deal', 'POST', Object.assign({}, dealForm, { contact_id: contactId }));
    p.then(function() { setEditDeal(null); setShowNewDeal(false); load(); });
  }
  function saveTask() {
    var p = editTask ? api('update_task', 'POST', Object.assign({}, taskForm, { id: editTask.id, completed: editTask.completed ? 1 : 0 })) : api('add_task', 'POST', Object.assign({}, taskForm, { contact_id: contactId }));
    p.then(function() { setEditTask(null); setShowNewTask(false); load(); });
  }
  function toggleTask(t) {
    api('update_task', 'POST', { id: t.id, title: t.title, due_date: t.due_date || '', contact_id: t.contact_id || '', user_id: t.user_id || '', completed: t.completed ? 0 : 1 }).then(load);
  }
  function delActivity(id) { api('delete_activity', 'POST', { id: id }).then(load); }
  function delEmail(id) { api('delete_email', 'POST', { id: id }).then(load); }
  function delTask(id) { api('delete_task', 'POST', { id: id }).then(load); }
  function delDeal(id) { if (confirm('Delete this deal?')) api('delete_deal', 'POST', { id: id }).then(load); }
  function addActivity() {
    api('add_activity', 'POST', Object.assign({}, actForm, { contact_id: contactId })).then(function() { setActForm({ activity_type: 'call', subject: '', description: '' }); load(); });
  }
  function addEmail() {
    api('add_email', 'POST', Object.assign({}, emailForm, { contact_id: contactId })).then(function() { setEmailForm({ subject: '', body: '', direction: 'outgoing' }); load(); });
  }

  if (!contact) return React.createElement('div', { className: 'empty' }, 'Loading...');

  var today = new Date().toISOString().split('T')[0];
  var contactDeals = deals;

  return React.createElement('div', null,
    React.createElement('div', { className: 'back-link', onClick: function() { setPage('contacts'); } }, '\u2190 Back to Contacts'),
    React.createElement('div', { className: 'detail-header' },
      React.createElement('div', { className: 'dh-info' },
        React.createElement('h2', null, contact.first_name + ' ' + contact.last_name),
        React.createElement('div', { className: 'dh-sub' },
          contact.title ? React.createElement('span', null, contact.title, ' \u00B7 ') : null,
          contact.email ? React.createElement('a', { href: 'mailto:' + contact.email, target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, contact.email) : null,
          contact.email && contact.phone ? ' \u00B7 ' : null,
          contact.phone ? React.createElement('a', { href: 'tel:' + contact.phone.replace(/[^0-9+]/g, ''), target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, contact.phone) : null,
          contact.company_name ? React.createElement('span', null, ' \u00B7 ', React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { setPage('company:' + contact.company_id); } }, contact.company_name)) : null
        )
      ),
      React.createElement('div', { className: 'dh-actions' },
        React.createElement('button', { className: 'btn btn-primary btn-sm', onClick: function() {
          setContactForm({ first_name: contact.first_name, last_name: contact.last_name, email: contact.email, phone: contact.phone, company_id: contact.company_id || '', title: contact.title, notes: contact.notes });
          setEditContact(true);
        } }, 'Edit Contact')
      )
    ),
    contact.notes ? React.createElement('div', { className: 'detail-section' }, React.createElement('h3', null, 'Notes'), React.createElement('p', { style: { fontSize: 13, color: '#666' } }, contact.notes)) : null,
    React.createElement('div', { className: 'detail-section' },
      React.createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } },
        React.createElement('h3', null, 'Deals (' + contactDeals.length + ')'),
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: function() { setDealForm(Object.assign({}, emptyDeal, { contact_id: Number(contactId), company_id: contact.company_id || '' })); setEditDeal(null); setShowNewDeal(true); } }, '+ New Deal')
      ),
      contactDeals.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No deals') :
        React.createElement('table', { className: 'mini-table' },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', null, 'Title'), React.createElement('th', null, 'Value'), React.createElement('th', null, 'Stage'), React.createElement('th', null, '')
          )),
          React.createElement('tbody', null,
            contactDeals.map(function(d) {
              return React.createElement('tr', { key: d.id },
                React.createElement('td', { className: 'mt-link', onClick: function() { setDealForm({ title: d.title, value: d.value, stage: d.stage, contact_id: d.contact_id || '', company_id: d.company_id || '', notes: d.notes }); setEditDeal(d); } }, d.title),
                React.createElement('td', null, '$' + (d.value || 0).toLocaleString()),
                React.createElement('td', null, React.createElement('span', { className: 'badge ' + (stageBadgeMap[d.stage] || '') }, d.stage)),
                React.createElement('td', null, React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() { delDeal(d.id); } }, 'Del'))
              );
            })
          )
        )
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } },
      React.createElement('div', { className: 'detail-section' },
        React.createElement('h3', null, 'Activities'),
        React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 12 } },
          React.createElement('select', { value: actForm.activity_type, onChange: function(e) { setActForm(Object.assign({}, actForm, { activity_type: e.target.value })); }, style: { padding: '6px 8px', borderRadius: 4, border: '1px solid #ddd', fontSize: 12 } },
            ['call', 'email', 'note', 'meeting', 'task'].map(function(t) { return React.createElement('option', { key: t }, t); })
          ),
          React.createElement('input', { placeholder: 'Subject', value: actForm.subject, onChange: function(e) { setActForm(Object.assign({}, actForm, { subject: e.target.value })); }, style: { flex: 1, padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4, fontSize: 12 } }),
          React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: addActivity }, 'Add')
        ),
        activities.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No activities') :
          React.createElement('div', { className: 'timeline' },
            activities.slice(0, 10).map(function(a) {
              return React.createElement('div', { key: a.id, className: 'timeline-item' },
                React.createElement('div', { className: 'ti-type' }, activityIcon[a.activity_type] || '', ' ', a.activity_type),
                React.createElement('div', { className: 'ti-subject' }, a.subject || ''),
                a.description ? React.createElement('div', { className: 'ti-desc' }, a.description) : null,
                React.createElement('div', { className: 'ti-meta' }, a.display_name, ' \u00B7 ', a.created_at,
                  React.createElement('button', { onClick: function() { delActivity(a.id); }, style: { marginLeft: 8, color: '#e74c3c', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 } }, 'Del')
                )
              );
            })
          )
      ),
      React.createElement('div', { className: 'detail-section' },
        React.createElement('h3', null, 'Emails'),
        React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
          React.createElement('select', { value: emailForm.direction, onChange: function(e) { setEmailForm(Object.assign({}, emailForm, { direction: e.target.value })); }, style: { padding: '6px 8px', borderRadius: 4, border: '1px solid #ddd', fontSize: 12 } },
            React.createElement('option', { value: 'outgoing' }, 'Outgoing'),
            React.createElement('option', { value: 'incoming' }, 'Incoming')
          ),
          React.createElement('input', { placeholder: 'Subject', value: emailForm.subject, onChange: function(e) { setEmailForm(Object.assign({}, emailForm, { subject: e.target.value })); }, style: { flex: 1, padding: '6px 8px', border: '1px solid #ddd', borderRadius: 4, fontSize: 12 } }),
          React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: addEmail }, 'Log')
        ),
        emails.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No emails') :
          emails.slice(0, 10).map(function(e) {
            return React.createElement('div', { key: e.id, className: 'email-item' },
              React.createElement('div', { className: 'ei-dir ' + e.direction }, e.direction),
              React.createElement('div', { className: 'ei-subject' }, e.subject || '(no subject)'),
              React.createElement('div', { className: 'ei-meta' }, e.display_name, ' \u00B7 ', e.created_at,
                React.createElement('button', { onClick: function() { delEmail(e.id); }, style: { marginLeft: 8, color: '#e74c3c', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 } }, 'Del')
              )
            );
          })
      )
    ),
    React.createElement('div', { className: 'detail-section' },
      React.createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } },
        React.createElement('h3', null, 'Tasks (' + tasks.length + ')'),
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: function() { setTaskForm({ title: '', due_date: '', contact_id: contactId, user_id: '' }); setEditTask(null); setShowNewTask(true); } }, '+ New Task')
      ),
      tasks.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No tasks') :
        React.createElement('table', { className: 'mini-table' },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', { style: { width: 30 } }), React.createElement('th', null, 'Task'), React.createElement('th', null, 'Due'), React.createElement('th', null, 'Assigned'), React.createElement('th', null, '')
          )),
          React.createElement('tbody', null,
            tasks.map(function(t) {
              var isOverdue = t.due_date && t.due_date < today && !t.completed;
              return React.createElement('tr', { key: t.id, style: t.completed ? { opacity: 0.5 } : {} },
                React.createElement('td', null, React.createElement('input', { type: 'checkbox', checked: !!t.completed, onChange: function() { toggleTask(t); } })),
                React.createElement('td', { className: 'mt-link', style: { textDecoration: t.completed ? 'line-through' : 'none' }, onClick: function() { setTaskForm({ title: t.title, due_date: t.due_date || '', contact_id: t.contact_id || '', user_id: t.user_id || '' }); setEditTask(t); setShowNewTask(true); } }, t.title),
                React.createElement('td', { style: { color: isOverdue ? '#e74c3c' : '#666', fontSize: 12 } }, t.due_date || '-'),
                React.createElement('td', { style: { fontSize: 12, color: '#888' } }, t.assigned_to || '-'),
                React.createElement('td', null, React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() { delTask(t.id); } }, 'Del'))
              );
            })
          )
        )
    ),
    editContact ? React.createElement(Modal, { onClose: function() { setEditContact(false); }, onSubmit: saveContact },
      React.createElement('h3', null, 'Edit Contact'),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'First Name'), React.createElement('input', { required: true, value: contactForm.first_name, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { first_name: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Last Name'), React.createElement('input', { required: true, value: contactForm.last_name, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { last_name: e.target.value })); } }))
      ),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Email'), React.createElement('input', { type: 'email', value: contactForm.email, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { email: e.target.value })); } })),


        React.createElement('div', null, React.createElement('label', null, 'Phone'), React.createElement('input', { value: contactForm.phone, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { phone: e.target.value })); } }))
      ),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: contactForm.company_id, onChange: function(v) { setContactForm(Object.assign({}, contactForm, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Title'), React.createElement('input', { value: contactForm.title, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { title: e.target.value })); } }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: contactForm.notes, onChange: function(e) { setContactForm(Object.assign({}, contactForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setEditContact(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, 'Update')
      )
    ) : null,
    (showNewDeal || editDeal) ? React.createElement(Modal, { onClose: function() { setShowNewDeal(false); setEditDeal(null); }, onSubmit: saveDeal },
      React.createElement('h3', null, editDeal ? 'Edit Deal' : 'New Deal'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: dealForm.title, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Value ($)'), React.createElement('input', { type: 'number', value: dealForm.value, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { value: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Stage'),
          React.createElement('select', { value: dealForm.stage, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { stage: e.target.value })); } },
            STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
          )
        )
      ),
      React.createElement('label', null, 'Contact'),
      React.createElement(SearchableSelect, { value: dealForm.contact_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { contact_id: v })); }, placeholder: 'Search contacts...', options: contacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: dealForm.company_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: dealForm.notes, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShowNewDeal(false); setEditDeal(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, editDeal ? 'Update' : 'Create')
      )
    ) : null,
    (showNewTask || editTask) ? React.createElement(Modal, { onClose: function() { setShowNewTask(false); setEditTask(null); }, onSubmit: function() { saveTask(); } },
      React.createElement('h3', null, editTask ? 'Edit Task' : 'New Task'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: taskForm.title, onChange: function(e) { setTaskForm(Object.assign({}, taskForm, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Due Date'), React.createElement('input', { type: 'date', value: taskForm.due_date, onChange: function(e) { setTaskForm(Object.assign({}, taskForm, { due_date: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Assigned To'),
          React.createElement(SearchableSelect, { value: taskForm.user_id, onChange: function(v) { setTaskForm(Object.assign({}, taskForm, { user_id: v })); }, placeholder: 'Search users...', noneLabel: 'Unassigned', options: users.map(function(u) { return { value: u.id, label: u.display_name }; }) })
        )
      ),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShowNewTask(false); setEditTask(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, editTask ? 'Update' : 'Create')
      )
    ) : null
  );
}

function CompanyDetailPage(props) {
  var companyId = props.companyId;
  var setPage = props.setPage;
  var companyState = useState(null); var company = companyState[0]; var setCompany = companyState[1];
  var contactsState = useState([]); var compContacts = contactsState[0]; var setCompContacts = contactsState[1];
  var dealsState = useState([]); var compDeals = dealsState[0]; var setCompDeals = dealsState[1];
  var contactsState2 = useState([]); var allContacts = contactsState2[0]; var setAllContacts = contactsState2[1];
  var companiesState = useState([]); var companies = companiesState[0]; var setCompanies = companiesState[1];
  var usersState = useState([]); var users = usersState[0]; var setUsers = usersState[1];
  var editCompanyState = useState(false); var editCompany = editCompanyState[0]; var setEditCompany = editCompanyState[1];
  var companyFormState = useState(emptyCompany); var companyForm = companyFormState[0]; var setCompanyForm = companyFormState[1];
  var editDealState = useState(null); var editDeal = editDealState[0]; var setEditDeal = editDealState[1];
  var showNewDealState = useState(false); var showNewDeal = showNewDealState[0]; var setShowNewDeal = showNewDealState[1];
  var dealFormState = useState(emptyDeal); var dealForm = dealFormState[0]; var setDealForm = dealFormState[1];
  var showNewContactState = useState(false); var showNewContact = showNewContactState[0]; var setShowNewContact = showNewContactState[1];
  var newContactFormState = useState(emptyContact); var newContactForm = newContactFormState[0]; var setNewContactForm = newContactFormState[1];

  function load() {
    api('list_companies').then(function(d) { var c = d.find(function(x) { return x.id == companyId; }); setCompany(c); setCompanies(d); });
    api('list_contacts').then(function(d) { setCompContacts(d.filter(function(x) { return x.company_id == companyId; })); setAllContacts(d); });
    api('list_deals').then(function(d) { setCompDeals(d.filter(function(x) { return x.company_id == companyId; })); });
    api('list_users').then(setUsers);
  }
  useEffect(function() { load(); }, [companyId]);

  function saveCompany() {
    api('update_company', 'POST', Object.assign({}, companyForm, { id: companyId })).then(function() { setEditCompany(false); load(); });
  }
  function saveDeal() {
    var p = editDeal ? api('update_deal', 'POST', Object.assign({}, dealForm, { id: editDeal.id })) : api('add_deal', 'POST', Object.assign({}, dealForm, { company_id: companyId }));
    p.then(function() { setEditDeal(null); setShowNewDeal(false); load(); });
  }
  function delDeal(id) { if (confirm('Delete this deal?')) api('delete_deal', 'POST', { id: id }).then(load); }
  function openNewContact() { setNewContactForm(Object.assign({}, emptyContact, { company_id: companyId })); setShowNewContact(true); }
  function saveNewContact() { api('add_contact', 'POST', newContactForm).then(function() { setShowNewContact(false); load(); }); }

  if (!company) return React.createElement('div', { className: 'empty' }, 'Loading...');

  return React.createElement('div', null,
    React.createElement('div', { className: 'back-link', onClick: function() { setPage('companies'); } }, '\u2190 Back to Companies'),
    React.createElement('div', { className: 'detail-header' },
      React.createElement('div', { className: 'dh-info' },
        React.createElement('h2', null, company.name),
        React.createElement('div', { className: 'dh-sub' },
          company.email ? React.createElement('a', { href: 'mailto:' + company.email, target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, company.email) : null,
          company.email && company.phone ? ' \u00B7 ' : null,
          company.phone ? React.createElement('a', { href: 'tel:' + company.phone.replace(/[^0-9+]/g, ''), target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, company.phone) : null,
          company.website ? React.createElement('span', null, ' \u00B7 ', React.createElement('a', { href: company.website, target: '_blank', style: { color: '#667eea' } }, company.website)) : null
        ),
        (company.address1 || company.address2) ? React.createElement('div', { style: { fontSize: 12, color: '#aaa', marginTop: 4 } }, company.address1, company.address1 && company.address2 ? React.createElement('br', null) : null, company.address2) : null
      ),
      React.createElement('div', { className: 'dh-actions' },
        React.createElement('button', { className: 'btn btn-primary btn-sm', onClick: function() {
          setCompanyForm({ name: company.name, address1: company.address1, address2: company.address2, phone: company.phone, email: company.email, website: company.website, notes: company.notes });
          setEditCompany(true);
        } }, 'Edit Company')
      )
    ),
    company.notes ? React.createElement('div', { className: 'detail-section' }, React.createElement('h3', null, 'Notes'), React.createElement('p', { style: { fontSize: 13, color: '#666' } }, company.notes)) : null,
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } },
      React.createElement('div', { className: 'detail-section' },
        React.createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } },
          React.createElement('h3', null, 'Contacts (' + compContacts.length + ')'),
          React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: openNewContact }, '+ New Contact')
        ),
        compContacts.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No contacts') :
          React.createElement('table', { className: 'mini-table' },
            React.createElement('thead', null, React.createElement('tr', null,
              React.createElement('th', null, 'Name'), React.createElement('th', null, 'Email'), React.createElement('th', null, 'Title')
            )),
            React.createElement('tbody', null,
              compContacts.map(function(c) {
                return React.createElement('tr', { key: c.id },
                  React.createElement('td', { className: 'mt-link', onClick: function() { setPage('contact:' + c.id); } }, c.last_name + ', ' + c.first_name),
                  React.createElement('td', null, c.email ? React.createElement('a', { href: 'mailto:' + c.email, target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, c.email) : '-'),
                  React.createElement('td', { style: { fontSize: 12, color: '#888' } }, c.title || '-')
                );
              })
            )
          )
      ),
      React.createElement('div', { className: 'detail-section' },
        React.createElement('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } },
          React.createElement('h3', null, 'Deals (' + compDeals.length + ')'),
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: function() { setDealForm(Object.assign({}, emptyDeal, { company_id: Number(companyId) })); setEditDeal(null); setShowNewDeal(true); } }, '+ New Deal')
        ),
        compDeals.length === 0 ? React.createElement('p', { style: { color: '#aaa', fontSize: 13 } }, 'No deals') :
          React.createElement('table', { className: 'mini-table' },
            React.createElement('thead', null, React.createElement('tr', null,
              React.createElement('th', null, 'Title'), React.createElement('th', null, 'Value'), React.createElement('th', null, 'Stage'), React.createElement('th', null, '')
            )),
            React.createElement('tbody', null,
              compDeals.map(function(d) {
                return React.createElement('tr', { key: d.id },
                  React.createElement('td', { className: 'mt-link', onClick: function() { setDealForm({ title: d.title, value: d.value, stage: d.stage, contact_id: d.contact_id || '', company_id: d.company_id || '', notes: d.notes }); setEditDeal(d); } }, d.title),
                  React.createElement('td', null, '$' + (d.value || 0).toLocaleString()),
                  React.createElement('td', null, React.createElement('span', { className: 'badge ' + (stageBadgeMap[d.stage] || '') }, d.stage)),
                  React.createElement('td', null, React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() { delDeal(d.id); } }, 'Del'))
                );
              })
            )
          )
      )
    ),
    editCompany ? React.createElement(Modal, { onClose: function() { setEditCompany(false); }, onSubmit: saveCompany },
      React.createElement('h3', null, 'Edit Company'),
      React.createElement('label', null, 'Company Name'), React.createElement('input', { required: true, value: companyForm.name, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { name: e.target.value })); } }),
      React.createElement('label', null, 'Address 1'), React.createElement('input', { value: companyForm.address1, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { address1: e.target.value })); } }),
      React.createElement('label', null, 'Address 2'), React.createElement('input', { value: companyForm.address2, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { address2: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Phone'), React.createElement('input', { value: companyForm.phone, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { phone: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Email'), React.createElement('input', { type: 'email', value: companyForm.email, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { email: e.target.value })); } }))
      ),
      React.createElement('label', null, 'Website'), React.createElement('input', { value: companyForm.website, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { website: e.target.value })); } }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: companyForm.notes, onChange: function(e) { setCompanyForm(Object.assign({}, companyForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setEditCompany(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, 'Update')
      )
    ) : null,
    showNewContact ? React.createElement(Modal, { onClose: function() { setShowNewContact(false); }, onSubmit: saveNewContact },
      React.createElement('h3', null, 'New Contact'),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'First Name'), React.createElement('input', { required: true, value: newContactForm.first_name, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { first_name: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Last Name'), React.createElement('input', { required: true, value: newContactForm.last_name, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { last_name: e.target.value })); } }))
      ),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Email'), React.createElement('input', { type: 'email', value: newContactForm.email, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { email: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Phone'), React.createElement('input', { value: newContactForm.phone, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { phone: e.target.value })); } }))
      ),
      React.createElement('label', null, 'Title'), React.createElement('input', { value: newContactForm.title, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { title: e.target.value })); } }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: newContactForm.notes, onChange: function(e) { setNewContactForm(Object.assign({}, newContactForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShowNewContact(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, 'Create')
      )
    ) : null,
    (showNewDeal || editDeal) ? React.createElement(Modal, { onClose: function() { setShowNewDeal(false); setEditDeal(null); }, onSubmit: saveDeal },
      React.createElement('h3', null, editDeal ? 'Edit Deal' : 'New Deal'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: dealForm.title, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Value ($)'), React.createElement('input', { type: 'number', value: dealForm.value, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { value: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Stage'),
          React.createElement('select', { value: dealForm.stage, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { stage: e.target.value })); } },
            STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
          )
        )
      ),
      React.createElement('label', null, 'Contact'),
      React.createElement(SearchableSelect, { value: dealForm.contact_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { contact_id: v })); }, placeholder: 'Search contacts...', options: allContacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: dealForm.notes, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShowNewDeal(false); setEditDeal(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, editDeal ? 'Update' : 'Create')
      )
    ) : null
  );
}

function Contacts(props) {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var coState = useState([]); var companies = coState[0]; var setCompanies = coState[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var editState = useState(null); var edit = editState[0]; var setEdit = editState[1];
  var formState = useState(emptyContact); var form = formState[0]; var setForm = formState[1];
  var selState = useState({}); var sel = selState[0]; var setSel = selState[1];
  var filterCompanyState = useState(''); var filterCompany = filterCompanyState[0]; var setFilterCompany = filterCompanyState[1];
  var dupeState = useState([]); var dupes = dupeState[0]; var setDupes = dupeState[1];
  var importState = useState(false); var showImport = importState[0]; var setShowImport = importState[1];

  function load() {
    api('list_contacts').then(setList);
    api('list_companies').then(setCompanies);
  }
  useEffect(function() { load(); }, []);

  var filtered = useMemo(function() {
    if (!filterCompany) return list;
    return list.filter(function(c) { return String(c.company_id) === String(filterCompany); });
  }, [list, filterCompany]);

  var columns = [
    { key: 'name', label: 'Name', accessor: function(r) { return r.last_name + ', ' + r.first_name; },
      render: function(r) {
        return React.createElement('span', { style: { cursor: 'pointer' }, onClick: function() { props.onNavigate('contact:' + r.id); } },
          React.createElement('strong', { style: { color: '#667eea' } }, r.last_name + ', ' + r.first_name),
          r.title ? React.createElement('span', { style: { color: '#888', fontSize: 11 } }, ' \u00B7 ' + r.title) : null
        );
      }
    },
    { key: 'email', label: 'Email', accessor: function(r) { return r.email; },
      render: function(r) { return r.email ? React.createElement('a', { href: 'mailto:' + r.email, target: '_blank', rel: 'noopener noreferrer' }, r.email) : '-'; }
    },
    { key: 'phone', label: 'Phone', accessor: function(r) { return r.phone; },
      render: function(r) { return r.phone ? React.createElement('a', { href: 'tel:' + r.phone.replace(/[^0-9+]/g, ''), target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, r.phone) : '-'; }
    },
    { key: 'company', label: 'Company', accessor: function(r) { return r.company_name || ''; },
      render: function(r) { return r.company_id ? React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('company:' + r.company_id); } }, r.company_name) : '-'; }
    },
    { key: 'actions', label: '', sortable: false,
      render: function(r) {
        return React.createElement('div', { className: 'actions' },
          React.createElement('button', { className: 'btn btn-sm', onClick: function() {
            setForm({ first_name: r.first_name, last_name: r.last_name, email: r.email, phone: r.phone, company_id: r.company_id || '', title: r.title, notes: r.notes });
            setEdit(r.id); setShow(true);
          } }, 'Edit'),
          React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() {
            if (confirm('Delete this contact?')) api('delete_contact', 'POST', { id: r.id }).then(load);
          } }, 'Del')
        );
      }
    }
  ];

  function openNew() { setForm(emptyContact); setEdit(null); setDupes([]); setShow(true); }
  function checkDupes() {
    api('check_duplicates', 'POST', { email: form.email, phone: form.phone }).then(function(d) {
      var filtered = d.filter(function(item) { return !edit || item.id != edit; });
      setDupes(filtered);
    });
  }
  function save() {
    var p;
    if (edit) { p = api('update_contact', 'POST', Object.assign({}, form, { id: edit })); }
    else { p = api('add_contact', 'POST', form); }
    p.then(function() { setShow(false); load(); });
  }
  function exportCSV() {
    downloadCSV('contacts.csv', ['First Name', 'Last Name', 'Email', 'Phone', 'Company', 'Title', 'Notes'],
      filtered.map(function(r) { return [r.first_name, r.last_name, r.email, r.phone, r.company_name || '', r.title, r.notes]; })
    );
  }
  function importCSV(ev) {
    var file = ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(e) {
      var rows = parseCSV(e.target.result);
      var count = 0;
      var promises = rows.map(function(row) {
        var data = { first_name: row.first_name || row.First || '', last_name: row.last_name || row.Last || '', email: row.email || row.Email || '', phone: row.phone || row.Phone || '', company_id: '', title: row.title || row.Title || '', notes: row.notes || row.Notes || '' };
        return api('add_contact', 'POST', data).then(function() { count++; });
      });
      Promise.all(promises).then(function() { alert('Imported ' + count + ' contacts'); setShowImport(false); load(); });
    };
    reader.readAsText(file);
  }
  function bulkDelete() {
    var ids = Object.keys(sel);
    if (!ids.length || !confirm('Delete ' + ids.length + ' contacts?')) return;
    var promises = ids.map(function(id) { return api('delete_contact', 'POST', { id: id }); });
    Promise.all(promises).then(function() { setSel({}); load(); });
  }
  function bulkExport() {
    var ids = Object.keys(sel);
    var selected = list.filter(function(r) { return ids.indexOf(String(r.id)) !== -1; });
    downloadCSV('contacts_selected.csv', ['First Name', 'Last Name', 'Email', 'Phone', 'Company', 'Title'],
      selected.map(function(r) { return [r.first_name, r.last_name, r.email, r.phone, r.company_name || '', r.title]; })
    );
  }

  var modalContent = null;
  if (show) {
    modalContent = React.createElement(Modal, { onClose: function() { setShow(false); }, onSubmit: save },
      React.createElement('h3', null, edit ? 'Edit Contact' : 'New Contact'),
      dupes.length > 0 ? React.createElement('div', { className: 'dupe-warning' },
        React.createElement('strong', null, 'Potential duplicates found: '),
        dupes.map(function(d) { return d.first_name + ' ' + d.last_name + ' (' + d.email + ')'; }).join(', ')
      ) : null,
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'First Name'), React.createElement('input', { required: true, value: form.first_name, onChange: function(e) { setForm(Object.assign({}, form, { first_name: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Last Name'), React.createElement('input', { required: true, value: form.last_name, onChange: function(e) { setForm(Object.assign({}, form, { last_name: e.target.value })); } }))
      ),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null,
          React.createElement('label', null, 'Email'),
          React.createElement('input', { type: 'email', value: form.email, onChange: function(e) { setForm(Object.assign({}, form, { email: e.target.value })); }, onBlur: !edit ? checkDupes : undefined })
        ),
        React.createElement('div', null, React.createElement('label', null, 'Phone'), React.createElement('input', { value: form.phone, onChange: function(e) { setForm(Object.assign({}, form, { phone: e.target.value })); }, onBlur: !edit ? checkDupes : undefined }))
      ),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: form.company_id, onChange: function(v) { setForm(Object.assign({}, form, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Title'), React.createElement('input', { value: form.title, onChange: function(e) { setForm(Object.assign({}, form, { title: e.target.value })); } }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: form.notes, onChange: function(e) { setForm(Object.assign({}, form, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShow(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, edit ? 'Update' : 'Create')
      )
    );
  }

  var hasSelection = Object.keys(sel).length > 0;

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('div', { className: 'toolbar-left' },
        React.createElement('h2', null, 'Contacts'),
        React.createElement('div', { className: 'filter-bar' },
          React.createElement(SearchableSelect, { value: filterCompany, onChange: setFilterCompany, placeholder: 'All Companies', noneLabel: 'All Companies', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) })
        )
      ),
      React.createElement('div', { style: { display: 'flex', gap: 8 } },
        React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: function() { setShowImport(true); } }, '\u2B07 Import CSV'),
        React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: exportCSV }, '\u2B06 Export CSV'),
        React.createElement('button', { className: 'btn btn-primary', onClick: openNew }, '+ New Contact')
      )
    ),
    hasSelection ? React.createElement('div', { className: 'bulk-bar' },
      React.createElement('span', null, Object.keys(sel).length + ' selected'),
      React.createElement('button', { onClick: bulkExport }, '\u2B06 Export Selected'),
      React.createElement('button', { onClick: bulkDelete }, '\u2716 Delete Selected')
    ) : null,
    filtered.length === 0 ? React.createElement('div', { className: 'empty' }, 'No contacts yet.') :
      React.createElement(DataTable, { columns: columns, data: filtered, defaultPageSize: 10, defaultSortKey: 'name', defaultSortDir: 'asc', onSelectionChange: function(s) { setSel(s); } }),
    modalContent,
    showImport ? React.createElement(Modal, { onClose: function() { setShowImport(false); } },
      React.createElement('h3', null, 'Import Contacts from CSV'),
      React.createElement('p', { style: { fontSize: 13, color: '#666', marginBottom: 12 } }, 'CSV should have columns: first_name, last_name, email, phone, title, notes'),
      React.createElement('input', { type: 'file', accept: '.csv', onChange: importCSV })
    ) : null
  );
}

var emptyCompany = { name: '', address1: '', address2: '', phone: '', email: '', website: '', notes: '' };

function Companies(props) {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var editState = useState(null); var edit = editState[0]; var setEdit = editState[1];
  var formState = useState(emptyCompany); var form = formState[0]; var setForm = formState[1];
  var selState = useState({}); var sel = selState[0]; var setSel = selState[1];

  function load() { api('list_companies').then(setList); }
  useEffect(function() { load(); }, []);

  var columns = [
    { key: 'name', label: 'Name', accessor: function(r) { return r.name; },
      render: function(r) { return React.createElement('strong', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('company:' + r.id); } }, r.name); }
    },
    { key: 'email', label: 'Email', accessor: function(r) { return r.email; },
      render: function(r) { return r.email ? React.createElement('a', { href: 'mailto:' + r.email, target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, r.email) : '-'; }
    },
    { key: 'phone', label: 'Phone', accessor: function(r) { return r.phone; },
      render: function(r) { return r.phone ? React.createElement('a', { href: 'tel:' + r.phone.replace(/[^0-9+]/g, ''), target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, r.phone) : '-'; }
    },
    { key: 'website', label: 'Website', accessor: function(r) { return r.website; },
      render: function(r) { return r.website ? React.createElement('a', { href: r.website.indexOf('http') === 0 ? r.website : 'http://' + r.website, target: '_blank', rel: 'noopener noreferrer', style: { color: '#667eea' } }, r.website) : '-'; }
    },
    { key: 'address', label: 'Address', accessor: function(r) { return [r.address1, r.address2].filter(Boolean).join(', '); } },
    { key: 'actions', label: '', sortable: false,
      render: function(r) {
        return React.createElement('div', { className: 'actions' },
          React.createElement('button', { className: 'btn btn-sm', onClick: function() {
            setForm({ name: r.name, address1: r.address1, address2: r.address2, phone: r.phone, email: r.email, website: r.website, notes: r.notes });
            setEdit(r.id); setShow(true);
          } }, 'Edit'),
          React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() {
            if (confirm('Delete this company?')) api('delete_company', 'POST', { id: r.id }).then(load);
          } }, 'Del')
        );
      }
    }
  ];

  function openNew() { setForm(emptyCompany); setEdit(null); setShow(true); }
  function save() {
    var p;
    if (edit) { p = api('update_company', 'POST', Object.assign({}, form, { id: edit })); }
    else { p = api('add_company', 'POST', form); }
    p.then(function() { setShow(false); load(); });
  }
  function exportCSV() {
    downloadCSV('companies.csv', ['Name', 'Email', 'Phone', 'Website', 'Address 1', 'Address 2', 'Notes'],
      list.map(function(r) { return [r.name, r.email, r.phone, r.website, r.address1, r.address2, r.notes]; })
    );
  }
  function bulkDelete() {
    var ids = Object.keys(sel);
    if (!ids.length || !confirm('Delete ' + ids.length + ' companies?')) return;
    var promises = ids.map(function(id) { return api('delete_company', 'POST', { id: id }); });
    Promise.all(promises).then(function() { setSel({}); load(); });
  }

  var modalContent = null;
  if (show) {
    modalContent = React.createElement(Modal, { onClose: function() { setShow(false); }, onSubmit: save },
      React.createElement('h3', null, edit ? 'Edit Company' : 'New Company'),
      React.createElement('label', null, 'Company Name'), React.createElement('input', { required: true, value: form.name, onChange: function(e) { setForm(Object.assign({}, form, { name: e.target.value })); } }),
      React.createElement('label', null, 'Address 1'), React.createElement('input', { value: form.address1, onChange: function(e) { setForm(Object.assign({}, form, { address1: e.target.value })); } }),
      React.createElement('label', null, 'Address 2'), React.createElement('input', { value: form.address2, onChange: function(e) { setForm(Object.assign({}, form, { address2: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Phone'), React.createElement('input', { value: form.phone, onChange: function(e) { setForm(Object.assign({}, form, { phone: e.target.value })); } })),
        React.createElement('div', null, React.createElement('label', null, 'Email'), React.createElement('input', { type: 'email', value: form.email, onChange: function(e) { setForm(Object.assign({}, form, { email: e.target.value })); } }))
      ),
      React.createElement('label', null, 'Website'), React.createElement('input', { value: form.website, onChange: function(e) { setForm(Object.assign({}, form, { website: e.target.value })); } }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: form.notes, onChange: function(e) { setForm(Object.assign({}, form, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShow(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, edit ? 'Update' : 'Create')
      )
    );
  }

  var hasSelection = Object.keys(sel).length > 0;

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('h2', null, 'Companies'),
      React.createElement('div', { style: { display: 'flex', gap: 8 } },
        React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: exportCSV }, '\u2B06 Export CSV'),
        React.createElement('button', { className: 'btn btn-primary', onClick: openNew }, '+ New Company')
      )
    ),
    hasSelection ? React.createElement('div', { className: 'bulk-bar' },
      React.createElement('span', null, Object.keys(sel).length + ' selected'),
      React.createElement('button', { onClick: bulkDelete }, '\u2716 Delete Selected')
    ) : null,
    list.length === 0 ? React.createElement('div', { className: 'empty' }, 'No companies yet.') :
      React.createElement(DataTable, { columns: columns, data: list, defaultPageSize: 10, onSelectionChange: function(s) { setSel(s); } }),
    modalContent
  );
}

var emptyDeal = { title: '', value: '', stage: 'Lead', contact_id: '', company_id: '', notes: '' };

function Deals(props) {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var coState = useState([]); var contacts = coState[0]; var setContacts = coState[1];
  var coState2 = useState([]); var companies = coState2[0]; var setCompanies = coState2[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var editState = useState(null); var edit = editState[0]; var setEdit = editState[1];
  var formState = useState(emptyDeal); var form = formState[0]; var setForm = formState[1];
  var viewState = useState('table'); var view = viewState[0]; var setView = viewState[1];
  var filterStageState = useState(''); var filterStage = filterStageState[0]; var setFilterStage = filterStageState[1];
  var selState = useState({}); var sel = selState[0]; var setSel = selState[1];

  function load() {
    api('list_deals').then(setList);
    api('list_contacts').then(setContacts);
    api('list_companies').then(setCompanies);
  }
  useEffect(function() { load(); }, []);

  var filtered = useMemo(function() {
    if (!filterStage) return list;
    return list.filter(function(d) { return d.stage === filterStage; });
  }, [list, filterStage]);

  function moveDeal(id, newStage) {
    var deal = list.find(function(d) { return d.id == id; });
    if (!deal) return;
    api('update_deal', 'POST', Object.assign({}, deal, { stage: newStage, contact_id: deal.contact_id || '', company_id: deal.company_id || '' })).then(load);
  }

  var columns = [
    { key: 'title', label: 'Title', accessor: function(r) { return r.title; },
      render: function(r) { return React.createElement('strong', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { setForm({ title: r.title, value: r.value, stage: r.stage, contact_id: r.contact_id || '', company_id: r.company_id || '', notes: r.notes }); setEdit(r.id); setShow(true); } }, r.title); }
    },
    { key: 'value', label: 'Value', accessor: function(r) { return r.value; },
      render: function(r) { return '$' + (r.value || 0).toLocaleString(); }
    },
    { key: 'stage', label: 'Stage', accessor: function(r) { return r.stage; },
      render: function(r) { return React.createElement('span', { className: 'badge ' + (stageBadgeMap[r.stage] || '') }, r.stage); }
    },
    { key: 'contact', label: 'Contact', accessor: function(r) { return r.contact_name || ''; },
      render: function(r) { return r.contact_id ? React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('contact:' + r.contact_id); } }, r.contact_name) : '-'; }
    },
    { key: 'company', label: 'Company', accessor: function(r) { return r.company_name || ''; },
      render: function(r) { return r.company_id ? React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('company:' + r.company_id); } }, r.company_name) : '-'; }
    },
    { key: 'actions', label: '', sortable: false,
      render: function(r) {
        return React.createElement('div', { className: 'actions' },
          React.createElement('button', { className: 'btn btn-sm', onClick: function() {
            setForm({ title: r.title, value: r.value, stage: r.stage, contact_id: r.contact_id || '', company_id: r.company_id || '', notes: r.notes });
            setEdit(r.id); setShow(true);
          } }, 'Edit'),
          React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() {
            if (confirm('Delete this deal?')) api('delete_deal', 'POST', { id: r.id }).then(load);
          } }, 'Del')
        );
      }
    }
  ];

  function openNew() { setForm(emptyDeal); setEdit(null); setShow(true); }
  function save() {
    var p;
    if (edit) { p = api('update_deal', 'POST', Object.assign({}, form, { id: edit })); }
    else { p = api('add_deal', 'POST', form); }
    p.then(function() { setShow(false); load(); });
  }
  function exportCSV() {
    downloadCSV('deals.csv', ['Title', 'Value', 'Stage', 'Contact', 'Company', 'Notes'],
      filtered.map(function(r) { return [r.title, r.value, r.stage, r.contact_name || '', r.company_name || '', r.notes]; })
    );
  }
  function bulkDelete() {
    var ids = Object.keys(sel);
    if (!ids.length || !confirm('Delete ' + ids.length + ' deals?')) return;
    var promises = ids.map(function(id) { return api('delete_deal', 'POST', { id: id }); });
    Promise.all(promises).then(function() { setSel({}); load(); });
  }

  var modalContent = null;
  if (show) {
    modalContent = React.createElement(Modal, { onClose: function() { setShow(false); }, onSubmit: save },
      React.createElement('h3', null, edit ? 'Edit Deal' : 'New Deal'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: form.title, onChange: function(e) { setForm(Object.assign({}, form, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Value ($)'), React.createElement('input', { type: 'number', value: form.value, onChange: function(e) { setForm(Object.assign({}, form, { value: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Stage'),
          React.createElement('select', { value: form.stage, onChange: function(e) { setForm(Object.assign({}, form, { stage: e.target.value })); } },
            STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
          )
        )
      ),
      React.createElement('label', null, 'Contact'),
      React.createElement(SearchableSelect, { value: form.contact_id, onChange: function(v) { setForm(Object.assign({}, form, { contact_id: v })); }, placeholder: 'Search contacts...', options: contacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: form.company_id, onChange: function(v) { setForm(Object.assign({}, form, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: form.notes, onChange: function(e) { setForm(Object.assign({}, form, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShow(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, edit ? 'Update' : 'Create')
      )
    );
  }

  var hasSelection = Object.keys(sel).length > 0;

  var kanbanView = view === 'kanban' ? React.createElement('div', { className: 'kanban' },
    STAGES.map(function(stage) {
      var stageDeals = filtered.filter(function(d) { return d.stage === stage; });
      var totalVal = stageDeals.reduce(function(s, d) { return s + (parseFloat(d.value) || 0); }, 0);
      return React.createElement('div', { key: stage, className: 'kanban-col' },
        React.createElement('h4', null, stage, ' (', stageDeals.length, ') \u2014 $', Math.round(totalVal).toLocaleString()),
        stageDeals.map(function(d) {
          return React.createElement('div', { key: d.id, className: 'kanban-card', draggable: true,
            onDragStart: function(e) { e.dataTransfer.setData('text/plain', d.id); },
            onClick: function() {
              setForm({ title: d.title, value: d.value, stage: d.stage, contact_id: d.contact_id || '', company_id: d.company_id || '', notes: d.notes });
              setEdit(d.id); setShow(true);
            }
          },
            React.createElement('div', { className: 'kc-title' }, d.title),
            React.createElement('div', { className: 'kc-value' }, '$' + (parseFloat(d.value) || 0).toLocaleString()),
            d.contact_name ? React.createElement('div', { className: 'kc-contact', style: { cursor: 'pointer', color: '#667eea' }, onClick: function(e) { e.stopPropagation(); props.onNavigate('contact:' + d.contact_id); } }, d.contact_name) : null
          );
        }),
        React.createElement('div', {
          style: { minHeight: 40, borderRadius: 6, border: '2px dashed transparent', padding: 4 },
          onDragOver: function(e) { e.preventDefault(); e.currentTarget.style.borderColor = '#667eea'; e.currentTarget.style.background = '#f0f2ff'; },
          onDragLeave: function(e) { e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.background = 'transparent'; },
          onDrop: function(e) {
            e.preventDefault();
            e.currentTarget.style.borderColor = 'transparent';
            e.currentTarget.style.background = 'transparent';
            var dealId = e.dataTransfer.getData('text/plain');
            if (dealId) moveDeal(dealId, stage);
          }
        })
      );
    })
  ) : null;

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('div', { className: 'toolbar-left' },
        React.createElement('h2', null, 'Deals'),
        React.createElement('div', { style: { display: 'flex', gap: 4 } },
          React.createElement('button', { className: 'btn-toggle' + (view === 'table' ? ' active' : ''), onClick: function() { setView('table'); } }, '\u2630 Table'),
          React.createElement('button', { className: 'btn-toggle' + (view === 'kanban' ? ' active' : ''), onClick: function() { setView('kanban'); } }, '\u25A6 Kanban')
        ),
        React.createElement('select', { value: filterStage, onChange: function(e) { setFilterStage(e.target.value); }, style: { padding: '6px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 12 } },
          React.createElement('option', { value: '' }, 'All Stages'),
          STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
        )
      ),
      React.createElement('div', { style: { display: 'flex', gap: 8 } },
        React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: exportCSV }, '\u2B06 Export CSV'),
        React.createElement('button', { className: 'btn btn-primary', onClick: openNew }, '+ New Deal')
      )
    ),
    hasSelection && view === 'table' ? React.createElement('div', { className: 'bulk-bar' },
      React.createElement('span', null, Object.keys(sel).length + ' selected'),
      React.createElement('button', { onClick: bulkDelete }, '\u2716 Delete Selected')
    ) : null,
    view === 'kanban' ? kanbanView : (
      filtered.length === 0 ? React.createElement('div', { className: 'empty' }, 'No deals yet.') :
        React.createElement(DataTable, { columns: columns, data: filtered, defaultPageSize: 10, onSelectionChange: function(s) { setSel(s); } })
    ),
    modalContent
  );
}

var emptyUser = { username: '', password: '', display_name: '', role: 'user', email: '' };

function Users() {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var editState = useState(null); var edit = editState[0]; var setEdit = editState[1];
  var formState = useState(emptyUser); var form = formState[0]; var setForm = formState[1];
  var resetMsgState = useState(''); var resetMsg = resetMsgState[0]; var setResetMsg = resetMsgState[1];
  var resetLoadState = useState(null); var resetLoad = resetLoadState[0]; var setResetLoad = resetLoadState[1];

  function load() { api('list_users').then(setList); }
  useEffect(function() { load(); }, []);

  function resetPassword(userId, userName) {
    if (confirm('Reset password for user "' + userName + '"? A new password will be generated and emailed to them.')) {
      setResetLoad(userId); setResetMsg('');
      api('reset_password', 'POST', { id: userId }).then(function(d) {
        setResetLoad(null);
        if (d.ok) {
          setResetMsg(d.warning || ('Password reset for ' + userName + '. New password sent to their email.'));
        } else {
          setResetMsg(d.error || 'Error resetting password');
        }
      });
    }
  }

  var columns = [
    { key: 'username', label: 'Username', accessor: function(r) { return r.username; },
      render: function(r) { return React.createElement('strong', null, r.username); }
    },
    { key: 'display_name', label: 'Display Name', accessor: function(r) { return r.display_name; } },
    { key: 'email', label: 'Email', accessor: function(r) { return r.email || ''; },
      render: function(r) { return r.email ? React.createElement('a', { href: 'mailto:' + r.email, style: { color: '#667eea' } }, r.email) : '-'; }
    },
    { key: 'role', label: 'Role', accessor: function(r) { return r.role; },
      render: function(r) { return React.createElement('span', { className: 'badge badge-' + r.role }, r.role); }
    },
    { key: 'created', label: 'Created', accessor: function(r) { return r.created_at; } },
    { key: 'actions', label: '', sortable: false,
      render: function(r) {
        return React.createElement('div', { className: 'actions' },
          React.createElement('button', { className: 'btn btn-sm', onClick: function() {
            setForm({ username: r.username, password: '', display_name: r.display_name, role: r.role, email: r.email || '' });
            setEdit(r.id); setShow(true);
          } }, 'Edit'),
          React.createElement('button', { className: 'btn btn-sm btn-warning', disabled: resetLoad === r.id, onClick: function() { resetPassword(r.id, r.username); } }, resetLoad === r.id ? 'Sending...' : 'Reset PW'),
          React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() {
            if (confirm('Delete this user?')) api('delete_user', 'POST', { id: r.id }).then(function(d) { if (d.error) alert(d.error); load(); });
          } }, 'Del')
        );
      }
    }
  ];

  function openNew() { setForm(emptyUser); setEdit(null); setShow(true); }
  function save() {
    var p;
    if (edit) { p = api('update_user', 'POST', Object.assign({}, form, { id: edit })); }
    else { p = api('add_user', 'POST', form); }
    p.then(function() { setShow(false); load(); });
  }

  var modalContent = null;
  if (show) {
    modalContent = React.createElement(Modal, { onClose: function() { setShow(false); }, onSubmit: save },
      React.createElement('h3', null, edit ? 'Edit User' : 'New User'),
      React.createElement('label', null, 'Username'), React.createElement('input', { value: form.username, onChange: function(e) { setForm(Object.assign({}, form, { username: e.target.value })); } }),
      React.createElement('label', null, 'Display Name'), React.createElement('input', { value: form.display_name, onChange: function(e) { setForm(Object.assign({}, form, { display_name: e.target.value })); } }),
      React.createElement('label', null, 'Email'), React.createElement('input', { type: 'email', value: form.email || '', onChange: function(e) { setForm(Object.assign({}, form, { email: e.target.value })); }, placeholder: 'user@example.com' }),
      React.createElement('label', null, 'Role'),
      React.createElement('select', { value: form.role, onChange: function(e) { setForm(Object.assign({}, form, { role: e.target.value })); } },
        React.createElement('option', { value: 'user' }, 'User'),
        React.createElement('option', { value: 'admin' }, 'Admin')
      ),
      React.createElement('label', null, edit ? 'New Password (blank = keep)' : 'Password'),
      React.createElement('input', { type: 'password', value: form.password, onChange: function(e) { setForm(Object.assign({}, form, { password: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShow(false); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, edit ? 'Update' : 'Create')
      )
    );
  }

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('h2', null, 'Users'),
      React.createElement('button', { className: 'btn btn-primary', onClick: openNew }, '+ New User')
    ),
    resetMsg ? React.createElement('div', { className: 'success-msg', style: { marginBottom: 16 } }, resetMsg) : null,
    list.length === 0 ? React.createElement('div', { className: 'empty' }, 'No users.') :
      React.createElement(DataTable, { columns: columns, data: list, defaultPageSize: 10 }),
    modalContent
  );
}

function Tasks(props) {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var coState = useState([]); var contacts = coState[0]; var setContacts = coState[1];
  var usersState = useState([]); var users = usersState[0]; var setUsers = usersState[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var editState = useState(null); var edit = editState[0]; var setEdit = editState[1];
  var formState = useState({ title: '', due_date: '', contact_id: '', user_id: '' }); var form = formState[0]; var setForm = formState[1];
  var filterState = useState('active'); var filter = filterState[0]; var setFilter = filterState[1];

  function load() {
    api('list_tasks').then(setList);
    api('list_contacts').then(setContacts);
    api('list_users').then(setUsers);
  }
  useEffect(function() { load(); }, []);

  var filtered = useMemo(function() {
    if (filter === 'active') return list.filter(function(t) { return !t.completed; });
    if (filter === 'completed') return list.filter(function(t) { return t.completed; });
    return list;
  }, [list, filter]);

  function toggleComplete(task) {
    api('update_task', 'POST', { id: task.id, title: task.title, due_date: task.due_date || '', contact_id: task.contact_id || '', user_id: task.user_id || '', completed: task.completed ? 0 : 1 }).then(load);
  }

  var columns = [
    { key: 'completed', label: '', sortable: false, render: function(r) {
      return React.createElement('input', { type: 'checkbox', checked: !!r.completed, onChange: function() { toggleComplete(r); } });
    }},
    { key: 'title', label: 'Task', accessor: function(r) { return r.title; },
      render: function(r) {
        return React.createElement('span', { style: { fontWeight: 600, textDecoration: r.completed ? 'line-through' : 'none', cursor: 'pointer', color: '#667eea' }, onClick: function() { openEdit(r); } }, r.title);
      }
    },
    { key: 'due_date', label: 'Due Date', accessor: function(r) { return r.due_date || ''; },
      render: function(r) {
        var isOverdue = r.due_date && r.due_date < new Date().toISOString().split('T')[0] && !r.completed;
        return React.createElement('span', { style: { color: isOverdue ? '#e74c3c' : '#666', fontSize: 12 } }, r.due_date || '-');
      }
    },
    { key: 'contact', label: 'Contact', accessor: function(r) { return r.contact_name || ''; },
      render: function(r) { return r.contact_id ? React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate('contact:' + r.contact_id); } }, r.contact_name) : '-'; }
    },
    { key: 'assigned', label: 'Assigned To', accessor: function(r) { return r.assigned_to || ''; },
      render: function(r) { return r.assigned_to || '-'; }
    },
    { key: 'actions', label: '', sortable: false,
      render: function(r) {
        return React.createElement('div', { className: 'actions' },
          React.createElement('button', { className: 'btn btn-sm', onClick: function() { openEdit(r); } }, 'Edit'),
          React.createElement('button', { className: 'btn btn-sm btn-danger', onClick: function() {
            if (confirm('Delete this task?')) api('delete_task', 'POST', { id: r.id }).then(load);
          } }, 'Del')
        );
      }
    }
  ];

  function openNew() { setForm({ title: '', due_date: '', contact_id: '', user_id: '' }); setEdit(null); setShow(true); }
  function openEdit(task) {
    setForm({ title: task.title, due_date: task.due_date || '', contact_id: task.contact_id || '', user_id: task.user_id || '' });
    setEdit(task); setShow(true);
  }
  function save() {
    if (edit) {
      api('update_task', 'POST', Object.assign({}, form, { id: edit.id, completed: edit.completed ? 1 : 0 })).then(function() {
        setShow(false); setEdit(null); load();
      });
    } else {
      api('add_task', 'POST', form).then(function() {
        setForm({ title: '', due_date: '', contact_id: '', user_id: '' });
        setShow(false); load();
      });
    }
  }

  function exportCSV() {
    downloadCSV('tasks.csv', ['Title', 'Due Date', 'Completed', 'Contact', 'Assigned To'],
      filtered.map(function(r) { return [r.title, r.due_date || '', r.completed ? 'Yes' : 'No', r.contact_name || '', r.assigned_to || '']; })
    );
  }

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('div', { className: 'toolbar-left' },
        React.createElement('h2', null, 'Tasks'),
        React.createElement('div', { style: { display: 'flex', gap: 4 } },
          ['active', 'completed', 'all'].map(function(f) {
            return React.createElement('button', { key: f, className: 'btn-toggle' + (filter === f ? ' active' : ''), onClick: function() { setFilter(f); } }, f.charAt(0).toUpperCase() + f.slice(1));
          })
        )
      ),
      React.createElement('div', { style: { display: 'flex', gap: 8 } },
        React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: exportCSV }, '\u2B06 Export CSV'),
        React.createElement('button', { className: 'btn btn-primary', onClick: openNew }, '+ New Task')
      )
    ),
    filtered.length === 0 ? React.createElement('div', { className: 'empty' }, 'No tasks.') :
      React.createElement(DataTable, { columns: columns, data: filtered, defaultPageSize: 10 }),
    show ? React.createElement(Modal, { onClose: function() { setShow(false); setEdit(null); }, onSubmit: save },
      React.createElement('h3', null, edit ? 'Edit Task' : 'New Task'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: form.title, onChange: function(e) { setForm(Object.assign({}, form, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Due Date'), React.createElement('input', { type: 'date', value: form.due_date, onChange: function(e) { setForm(Object.assign({}, form, { due_date: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Assigned To'),
          React.createElement(SearchableSelect, { value: form.user_id, onChange: function(v) { setForm(Object.assign({}, form, { user_id: v })); }, placeholder: 'Search users...', noneLabel: 'Unassigned', options: users.map(function(u) { return { value: u.id, label: u.display_name }; }) })
        )
      ),
      React.createElement('label', null, 'Contact (optional)'),
      React.createElement(SearchableSelect, { value: form.contact_id, onChange: function(v) { setForm(Object.assign({}, form, { contact_id: v })); }, placeholder: 'Search contacts...', options: contacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setShow(false); setEdit(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, edit ? 'Update' : 'Create')
      )
    ) : null
  );
}

function SettingsPage() {
  var sState = useState({}); var s = sState[0]; var setS = sState[1];
  var msgState = useState(''); var msg = msgState[0]; var setMsg = msgState[1];
  var loadState = useState(true); var load = loadState[0]; var setLoad = loadState[1];
  var savingState = useState(false); var saving = savingState[0]; var setSaving = savingState[1];

  useEffect(function() {
    api('get_settings').then(function(d) {
      setS(d); setLoad(false);
    });
  }, []);

  function update(key, val) {
    var c = Object.assign({}, s); c[key] = val; setS(c);
  }

  function save(ev) {
    ev.preventDefault(); setMsg(''); setSaving(true);
    api('save_settings', 'POST', s).then(function(d) {
      setSaving(false);
      if (d.ok) setMsg('Settings saved successfully'); else setMsg(d.error || 'Error saving');
    });
  }

  if (load) return React.createElement('div', { className: 'page-card' }, 'Loading...');
  return React.createElement('div', null,
    React.createElement('div', { className: 'page-header', style: { alignItems: 'flex-start' } },
      React.createElement('div', null,
        React.createElement('h2', null, 'Settings'),
        React.createElement('p', { style: { color: '#666', fontSize: 14 } }, 'Configure email and application settings')
      )
    ),
    React.createElement('div', { className: 'page-card' },
      msg ? React.createElement('div', { className: msg.indexOf('Error') !== -1 || msg.indexOf('error') !== -1 ? 'error' : 'success-msg', style: { marginBottom: 16 } }, msg) : null,
      React.createElement('h3', { style: { marginBottom: 16 } }, 'SMTP Server Configuration'),
      React.createElement('form', { onSubmit: save },
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, 'SMTP Server'),
          React.createElement('input', { value: s.smtp_server || '', onChange: function(ev) { update('smtp_server', ev.target.value); }, placeholder: 'smtp.example.com' })
        ),
        React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
          React.createElement('div', { className: 'form-group' },
            React.createElement('label', null, 'SMTP Port'),
            React.createElement('input', { value: s.smtp_port || '25', onChange: function(ev) { update('smtp_port', ev.target.value); }, placeholder: '25' })
          ),
          React.createElement('div', { className: 'form-group' },
            React.createElement('label', null, 'Use SSL'),
            React.createElement('select', { value: s.smtp_use_ssl || '0', onChange: function(ev) { update('smtp_use_ssl', ev.target.value); } },
              React.createElement('option', { value: '0' }, 'No'),
              React.createElement('option', { value: '1' }, 'Yes')
            )
          )
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, 'SMTP Username'),
          React.createElement('input', { type: 'email', value: s.smtp_user || '', onChange: function(ev) { update('smtp_user', ev.target.value); }, placeholder: 'your@email.com' })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, 'SMTP Password'),
          React.createElement('input', { type: 'password', value: s.smtp_pass || '', onChange: function(ev) { update('smtp_pass', ev.target.value); }, placeholder: '********' })
        ),
        React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
          React.createElement('div', { className: 'form-group' },
            React.createElement('label', null, 'From Email Address'),
            React.createElement('input', { type: 'email', value: s.smtp_from_email || '', onChange: function(ev) { update('smtp_from_email', ev.target.value); }, placeholder: 'noreply@example.com' })
          ),
          React.createElement('div', { className: 'form-group' },
            React.createElement('label', null, 'From Name'),
            React.createElement('input', { value: s.smtp_from_name || '', onChange: function(ev) { update('smtp_from_name', ev.target.value); }, placeholder: 'Your App Name' })
          )
        ),
        React.createElement('h3', { style: { marginBottom: 16, marginTop: 24 } }, 'Password Reset Email Template'),
        React.createElement('p', { style: { fontSize: 13, color: '#666', marginBottom: 16 } }, 'Available placeholders: {{username}}, {{password}}, {{display_name}}'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, 'Email Subject'),
          React.createElement('input', { value: s.email_template_password_reset_subject || 'Your new password', onChange: function(ev) { update('email_template_password_reset_subject', ev.target.value); } })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, 'Email Body'),
          React.createElement('textarea', { rows: 8, value: s.email_template_password_reset_body || 'Hello {{display_name}},\n\nYour password has been reset.\n\nUsername: {{username}}\nPassword: {{password}}\n\nPlease change your password after logging in.', onChange: function(ev) { update('email_template_password_reset_body', ev.target.value); } })
        ),
        React.createElement('div', { style: { display: 'flex', gap: 8, marginTop: 16 } },
          React.createElement('button', { className: 'btn btn-primary', disabled: saving }, saving ? 'Saving...' : 'Save Settings'),
          React.createElement('button', { className: 'btn btn-secondary', type: 'button', onClick: function() { window.location.hash = '#/'; } }, 'Cancel')
        )
      )
    )
  );
}

function AuditLog(props) {
  var listState = useState([]); var list = listState[0]; var setList = listState[1];
  var dealModalState = useState(null); var dealModal = dealModalState[0]; var setDealModal = dealModalState[1];
  var dealFormState = useState(emptyDeal); var dealForm = dealFormState[0]; var setDealForm = dealFormState[1];
  var contactsState = useState([]); var contacts = contactsState[0]; var setContacts = contactsState[1];
  var companiesState = useState([]); var companies = companiesState[0]; var setCompanies = companiesState[1];
  useEffect(function() { api('list_audit').then(setList); }, []);

  function openDeal(dealId) {
    api('list_deals').then(function(deals) {
      var deal = deals.find(function(d) { return d.id == dealId; });
      if (deal) {
        setDealForm({ title: deal.title, value: deal.value, stage: deal.stage, contact_id: deal.contact_id || '', company_id: deal.company_id || '', notes: deal.notes || '' });
        setDealModal(deal);
        api('list_contacts').then(setContacts);
        api('list_companies').then(setCompanies);
      }
    });
  }
  function saveDeal() {
    api('update_deal', 'POST', Object.assign({}, dealForm, { id: dealModal.id })).then(function() { setDealModal(null); api('list_audit').then(setList); });
  }

  var columns = [
    { key: 'created_at', label: 'Time', accessor: function(r) { return r.created_at; } },
    { key: 'user', label: 'User', accessor: function(r) { return r.display_name || ''; } },
    { key: 'entity', label: 'Entity', accessor: function(r) { return (r.entity_type || '') + ' #' + (r.entity_id || ''); },
      render: function(r) {
        if (r.entity_type === 'contact' || r.entity_type === 'company') {
          var page = r.entity_type + ':' + r.entity_id;
          return React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { props.onNavigate(page); } }, r.entity_type, ' #', r.entity_id);
        }
        if (r.entity_type === 'deal') {
          return React.createElement('span', { style: { cursor: 'pointer', color: '#667eea' }, onClick: function() { openDeal(r.entity_id); } }, r.entity_type, ' #', r.entity_id);
        }
        return React.createElement('span', null, r.entity_type, ' #', r.entity_id);
      }
    },
    { key: 'action', label: 'Action', accessor: function(r) { return r.action; } },
    { key: 'details', label: 'Details', accessor: function(r) { return r.details; } }
  ];

  function exportCSV() {
    downloadCSV('audit_log.csv', ['Time', 'User', 'Entity Type', 'Entity ID', 'Action', 'Details'],
      list.map(function(r) { return [r.created_at, r.display_name || '', r.entity_type || '', r.entity_id || '', r.action || '', r.details || '']; })
    );
  }

  var modalContent = null;
  if (dealModal) {
    modalContent = React.createElement(Modal, { onClose: function() { setDealModal(null); }, onSubmit: saveDeal },
      React.createElement('h3', null, 'Edit Deal'),
      React.createElement('label', null, 'Title'), React.createElement('input', { required: true, value: dealForm.title, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { title: e.target.value })); } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' } },
        React.createElement('div', null, React.createElement('label', null, 'Value ($)'), React.createElement('input', { type: 'number', value: dealForm.value, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { value: e.target.value })); } })),
        React.createElement('div', null,
          React.createElement('label', null, 'Stage'),
          React.createElement('select', { value: dealForm.stage, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { stage: e.target.value })); } },
            STAGES.map(function(s) { return React.createElement('option', { key: s }, s); })
          )
        )
      ),
      React.createElement('label', null, 'Contact'),
      React.createElement(SearchableSelect, { value: dealForm.contact_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { contact_id: v })); }, placeholder: 'Search contacts...', options: contacts.map(function(c) { return { value: c.id, label: c.last_name + ', ' + c.first_name }; }) }),
      React.createElement('label', null, 'Company'),
      React.createElement(SearchableSelect, { value: dealForm.company_id, onChange: function(v) { setDealForm(Object.assign({}, dealForm, { company_id: v })); }, placeholder: 'Search companies...', options: companies.map(function(c) { return { value: c.id, label: c.name }; }) }),
      React.createElement('label', null, 'Notes'), React.createElement('textarea', { value: dealForm.notes, onChange: function(e) { setDealForm(Object.assign({}, dealForm, { notes: e.target.value })); } }),
      React.createElement('div', { className: 'btn-row' },
        React.createElement('button', { className: 'btn', onClick: function() { setDealModal(null); } }, 'Cancel'),
        React.createElement('button', { className: 'btn btn-primary', type: 'submit' }, 'Update')
      )
    );
  }

  return React.createElement('div', null,
    React.createElement('div', { className: 'toolbar' },
      React.createElement('h2', null, 'Audit Log'),
      React.createElement('button', { className: 'btn btn-outline btn-sm', onClick: exportCSV }, '\u2B06 Export CSV')
    ),
    list.length === 0 ? React.createElement('div', { className: 'empty' }, 'No audit entries.') :
      React.createElement(DataTable, { columns: columns, data: list, defaultPageSize: 10 }),
    modalContent
  );
}

function GlobalSearch(props) {
  var queryState = useState(''); var query = queryState[0]; var setQuery = queryState[1];
  var resultsState = useState([]); var results = resultsState[0]; var setResults = resultsState[1];
  var showState = useState(false); var show = showState[0]; var setShow = showState[1];
  var timerRef = useRef(null);

  function doSearch(q) {
    if (!q || q.length < 2) { setResults([]); setShow(false); return; }
    fetch('api.asp?action=search&q=' + encodeURIComponent(q), { credentials: 'same-origin' })
      .then(function(r) { return r.json(); })
      .then(function(d) {
        if (Array.isArray(d)) { setResults(d); setShow(true); }
      }).catch(function() {});
  }
  function handleChange(e) {
    var v = e.target.value;
    setQuery(v);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(function() { doSearch(v); }, 300);
  }
  function navigate(item) {
    setShow(false); setQuery('');
    props.onNavigate(item.type, item.id);
  }

  var typeLabel = { contact: 'Contact', company: 'Company', deal: 'Deal' };

  return React.createElement('div', { style: { position: 'relative' } },
    React.createElement('input', {
      placeholder: '\uD83D\uDD0D Search...',
      value: query,
      onChange: handleChange,
      onFocus: function() { if (results.length) setShow(true); },
      style: { width: '100%', padding: '8px 10px', border: '1px solid #444', borderRadius: 6, fontSize: 12, background: '#16213e', color: '#fff' }
    }),
    show ? React.createElement('div', { className: 'search-results', onBlur: function() { setShow(false); } },
      results.length === 0 ? React.createElement('div', { className: 'sr-empty' }, 'No results') :
        results.slice(0, 10).map(function(r, i) {
          return React.createElement('div', { key: i, className: 'sr-item', onClick: function() { navigate(r); } },
            React.createElement('div', { className: 'sr-type' }, typeLabel[r.type] || r.type),
            React.createElement('div', { className: 'sr-name' }, r.name),
            r.email ? React.createElement('div', { className: 'sr-sub' }, r.email) : null
          );
        })
    ) : null
  );
}

function App() {
  var userState = useState(null); var user = userState[0]; var setUser = userState[1];
  var pageState = useState('dashboard'); var page = pageState[0]; var setPage = pageState[1];
  var loadState = useState(true); var loading = loadState[0]; var setLoading = loadState[1];
  var showChangePwState = useState(false); var showChangePw = showChangePwState[0]; var setShowChangePw = showChangePwState[1];
  var cpwFormState = useState({ current_password: '', new_password: '', confirm_password: '' }); var cpwForm = cpwFormState[0]; var setCpwForm = cpwFormState[1];
  var cpwMsgState = useState(''); var cpwMsg = cpwMsgState[0]; var setCpwMsg = cpwMsgState[1];
  var cpwLoadState = useState(false); var cpwLoad = cpwLoadState[0]; var setCpwLoad = cpwLoadState[1];
  var sidebarOpenState = useState(false); var sidebarOpen = sidebarOpenState[0]; var setSidebarOpen = sidebarOpenState[1];
  var showAccountState = useState(false); var showAccount = showAccountState[0]; var setShowAccount = showAccountState[1];

  useEffect(function() {
    api('checkauth').then(function(d) {
      setLoading(false);
      if (d.authenticated) setUser(d.user);
    });
  }, []);

  function logout() {
    api('logout', 'POST', {}).then(function() { setUser(null); setPage('dashboard'); });
  }

  function navigateTo(p) {
    setPage(p);
    setSidebarOpen(false);
  }

  function handleSearchNav(type, id) {
    if (type === 'contact') navigateTo('contact:' + id);
    else if (type === 'company') navigateTo('company:' + id);
    else if (type === 'deal') navigateTo('deals');
  }

  function changePassword(ev) {
    ev.preventDefault(); setCpwMsg(''); setCpwLoad(true);
    if (cpwForm.new_password !== cpwForm.confirm_password) {
      setCpwLoad(false); setCpwMsg('New passwords do not match'); return;
    }
    api('change_password', 'POST', { current_password: cpwForm.current_password, new_password: cpwForm.new_password }).then(function(d) {
      setCpwLoad(false);
      if (d.ok) {
        setCpwMsg('Password changed successfully');
        setCpwForm({ current_password: '', new_password: '', confirm_password: '' });
      } else {
        setCpwMsg(d.error || 'Error changing password');
      }
    });
  }

  if (loading) return React.createElement('div', { className: 'empty', style: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' } }, 'Loading...');
  if (!user) return React.createElement(Login, { onLogin: setUser });

  var isAdmin = user.role === 'admin';
  var nav = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'contacts', label: 'Contacts' },
    { id: 'companies', label: 'Companies' },
    { id: 'deals', label: 'Deals' },
    { id: 'tasks', label: 'Tasks' }
  ];
  if (isAdmin) nav.push({ id: 'users', label: 'Users' });
  if (isAdmin) nav.push({ id: 'audit', label: 'Audit Log' });
  if (isAdmin) nav.push({ id: 'settings', label: 'Settings' });

  var activePage = page.indexOf(':') !== -1 ? page.split(':')[0] : page;

  var pageComponents = { dashboard: Dashboard, contacts: Contacts, companies: Companies, deals: Deals, tasks: Tasks };
  if (isAdmin) pageComponents.users = Users;
  if (isAdmin) pageComponents.audit = AuditLog;
  if (isAdmin) pageComponents.settings = SettingsPage;

  var content;
  if (page.indexOf('contact:') === 0) {
    var contactId = page.split(':')[1];
    content = React.createElement(ContactDetailPage, { key: page, contactId: contactId, setPage: navigateTo });
  } else if (page.indexOf('company:') === 0) {
    var companyId = page.split(':')[1];
    content = React.createElement(CompanyDetailPage, { key: page, companyId: companyId, setPage: navigateTo });
  } else {
    var Page = pageComponents[page] || Dashboard;
    content = React.createElement(Page, { key: page, onNavigate: navigateTo });
  }

  var sidebarClass = 'sidebar' + (sidebarOpen ? ' open' : '');

  return React.createElement('div', { className: 'app' },
    React.createElement('button', { className: 'sidebar-toggle', onClick: function() { setSidebarOpen(!sidebarOpen); }, style: sidebarOpen ? { display: 'none' } : {} }, '\u2630'),
    sidebarOpen ? React.createElement('div', { className: 'sidebar-overlay', onClick: function() { setSidebarOpen(false); } }) : null,
    React.createElement('div', { className: sidebarClass },
      React.createElement('h2', null,
        React.createElement('svg', { width: 24, height: 24, viewBox: '0 0 48 48', fill: 'none', xmlns: 'http://www.w3.org/2000/svg', style: { verticalAlign: 'middle', marginRight: 8 } },
          React.createElement('circle', { cx: 18, cy: 24, r: 12, stroke: '#fff', strokeWidth: 2.5, fill: 'rgba(255,255,255,0.15)' }),
          React.createElement('circle', { cx: 30, cy: 24, r: 12, stroke: '#fff', strokeWidth: 2.5, fill: 'rgba(255,255,255,0.15)' }),
          React.createElement('circle', { cx: 24, cy: 24, r: 4, fill: '#fff' })
        ),
        'Relate'
      ),
      React.createElement('div', { className: 'search-box' },
        React.createElement(GlobalSearch, { onNavigate: handleSearchNav })
      ),
      React.createElement('nav', null,
        nav.map(function(n) {
          return React.createElement('a', {
            key: n.id, className: activePage === n.id ? 'active' : '',
            onClick: function() { navigateTo(n.id); }
          }, n.label);
        })
      ),
      React.createElement('div', { className: 'sidebar-user' },
        React.createElement('button', { className: 'btn btn-sm btn-primary', onClick: function() { setShowAccount(true); setCpwMsg(''); setCpwForm({ current_password: '', new_password: '', confirm_password: '' }); } }, 'My Account')
      )
    ),
    React.createElement('div', { className: 'main' },
      content
    ),
    showChangePw ? React.createElement(Modal, { onClose: function() { setShowChangePw(false); } },
      React.createElement('h3', null, 'Change Password'),
      cpwMsg ? React.createElement('div', { className: cpwMsg.indexOf('success') !== -1 ? 'success-msg' : 'error', style: { marginBottom: 12 } }, cpwMsg) : null,
      React.createElement('form', { onSubmit: changePassword },
        React.createElement('label', null, 'Current Password'),
        React.createElement('input', { type: 'password', value: cpwForm.current_password, onChange: function(e) { setCpwForm(Object.assign({}, cpwForm, { current_password: e.target.value })); }, required: true }),
        React.createElement('label', null, 'New Password'),
        React.createElement('input', { type: 'password', value: cpwForm.new_password, onChange: function(e) { setCpwForm(Object.assign({}, cpwForm, { new_password: e.target.value })); }, required: true, minLength: 4 }),
        React.createElement('label', null, 'Confirm New Password'),
        React.createElement('input', { type: 'password', value: cpwForm.confirm_password, onChange: function(e) { setCpwForm(Object.assign({}, cpwForm, { confirm_password: e.target.value })); }, required: true }),
        React.createElement('div', { className: 'btn-row' },
          React.createElement('button', { className: 'btn', type: 'button', onClick: function() { setShowChangePw(false); } }, 'Cancel'),
          React.createElement('button', { className: 'btn btn-primary', disabled: cpwLoad }, cpwLoad ? 'Changing...' : 'Change Password')
        )
      )
    ) : null,
    showAccount ? React.createElement(Modal, { onClose: function() { setShowAccount(false); } },
      React.createElement('h3', null, 'My Account'),
      React.createElement('div', { style: { marginBottom: 20 } },
        React.createElement('div', { style: { fontSize: 14, marginBottom: 4 } }, React.createElement('strong', null, user.display_name)),
        React.createElement('div', { style: { fontSize: 12, color: '#666' } }, user.username, ' \u00B7 ', React.createElement('span', { className: 'role role-' + user.role }, user.role))
      ),
      React.createElement('h3', { style: { fontSize: 16, marginBottom: 12 } }, 'Change Password'),
      cpwMsg ? React.createElement('div', { className: cpwMsg.indexOf('success') !== -1 ? 'success-msg' : 'error', style: { marginBottom: 12 } }, cpwMsg) : null,
      React.createElement('form', { onSubmit: function(ev) { ev.preventDefault(); setShowChangePw(true); setShowAccount(false); } },
        React.createElement('button', { className: 'btn btn-primary', style: { width: '100%', marginBottom: 16 } }, 'Change Password')
      ),
      React.createElement('hr', { style: { border: 'none', borderTop: '1px solid #eee', margin: '16px 0' } }),
      React.createElement('button', { className: 'btn btn-danger', style: { width: '100%' }, onClick: function() { setShowAccount(false); logout(); } }, 'Sign Out')
    ) : null
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App));