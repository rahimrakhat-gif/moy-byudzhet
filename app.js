(function () {
  'use strict';

  var STORAGE_KEY = 'rakhat-budget-v2';
  var STEP = 1000;
  var CUSHION_GOAL = 900000;
  var CUSHION_NOTE = 'Цель: 3 месяца обычной жизни (около 300 000 \u20B8 в месяц)';

  var CATEGORIES = [
    { id: 'cushion',   name: 'Подушка безопасности', color: '#0b3f3b', def: 30000, mandatory: true },
    { id: 'debts',     name: 'Долги и кредиты',      color: '#7a2e2e', def: 34444, mandatory: true },
    { id: 'food',      name: 'Продукты',             color: '#0f5a52', def: 35000, mandatory: true },
    { id: 'cafe',      name: 'Кафе и рестораны',     color: '#137367', def: 12000, mandatory: false },
    { id: 'transport', name: 'Транспорт',            color: '#1a8d7c', def: 12000, mandatory: true  },
    { id: 'shopping',  name: 'Покупки',              color: '#2aa694', def: 8000, mandatory: false },
    { id: 'travel',    name: 'Путешествия',          color: '#3fb3a1', def: 8000, mandatory: false },
    { id: 'invest',    name: 'Накопления и инвестиции', color: '#5cc0b0', def: 10000, mandatory: false },
    { id: 'fun',       name: 'Развлечения и личное', color: '#7fcabd', def: 10000, mandatory: false }
  ];

  var DEFAULTS = {
    salary: 330000,
    housing: 170000,
    amounts: {
      cushion: 30000, debts: 34444, food: 35000, cafe: 12000, transport: 12000,
      shopping: 8000, travel: 8000, invest: 10000, fun: 10000
    },
    goals: { cushionSaved: 0, travelTarget: 400000, travelSaved: 0 },
    spentMonth: currentMonthKey(),
    spent: { cushion: 0, debts: 0, food: 0, cafe: 0, transport: 0, shopping: 0, travel: 0, invest: 0, fun: 0 },
    quickCat: 'food',
    lastExportAt: '',
    history: [],
    entries: [],
    importedIds: []
  };

  var FALLBACK_CAT = 'fun';

  var CAT_ALIASES = {
    'долги и кредиты': 'debts',
    'долг': 'debts',
    'долги': 'debts',
    'кредит': 'debts',
    'кредиты': 'debts',
    'платеж по кредиту': 'debts',
    'личное': 'fun',
    'развлечения': 'fun',
    'кафе': 'cafe',
    'рестораны': 'cafe',
    'накопления': 'invest',
    'инвестиции': 'invest',
    'подушка': 'cushion',
    'еда': 'food',
    'продукты питания': 'food'
  };

  var state = load();

  var el = {};
  var catNodes = {};
  var lastDeleted = null;
  var editingId = null;
  var activeView = 'main';
  var filterCat = 'all';
  var filterQuery = '';

  /* ---------- helpers ---------- */

  function num(v, fallback) {
    var n = parseInt(String(v).replace(/\D/g, ''), 10);
    return isFinite(n) && n >= 0 ? n : fallback;
  }

  function fmt(n) {
    var v = Math.round(Math.abs(n));
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function money(n) {
    return fmt(n) + ' \u20B8';
  }

  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100;
    var b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function monthsText(months) {
    return months + ' ' + plural(months, 'месяц', 'месяца', 'месяцев');
  }

  function digitsOf(str) {
    return String(str).replace(/\D/g, '').slice(0, 9);
  }

  var MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
    'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  function currentMonthKey() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }

  function monthName() {
    return MONTHS[new Date().getMonth()];
  }

  function lastDayOfMonth() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  }

  function daysLeftInMonth() {
    return lastDayOfMonth() - new Date().getDate() + 1;
  }

  function daysText(n) {
    return n + ' ' + plural(n, 'день', 'дня', 'дней');
  }

  function cleanHistory(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (h) {
      if (!h || typeof h.month !== 'string' || !/^\d{4}-\d{2}$/.test(h.month)) return;
      for (var i = 0; i < out.length; i++) {
        if (out[i].month === h.month) return;
      }
      var cats = {};
      if (h.cats && typeof h.cats === 'object') {
        CATEGORIES.forEach(function (c) {
          var v = num(h.cats[c.id], 0);
          if (v > 0) cats[c.id] = v;
        });
      }
      out.push({
        month: h.month,
        plan: num(h.plan, 0),
        spent: num(h.spent, 0),
        cats: cats
      });
    });
    out.sort(function (a, b) { return a.month < b.month ? 1 : -1; });
    return out.slice(0, 120);
  }

  function cleanEntries(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      var amount = num(e.amount, 0);
      if (amount <= 0 || !byId(e.cat)) return;
      if (typeof e.at !== 'string' || isNaN(new Date(e.at).getTime())) return;
      out.push({
        id: typeof e.id === 'string' && e.id ? e.id : uid(),
        cat: e.cat,
        amount: amount,
        at: e.at,
        note: typeof e.note === 'string' ? e.note.slice(0, 60) : ''
      });
    });
    out.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    return out.slice(0, 500);
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function planTotal(amounts) {
    var sum = 0;
    CATEGORIES.forEach(function (c) { sum += amounts[c.id] || 0; });
    return sum;
  }

  /* Трата больше месячного плана → спросить, чтобы опечатка не ломала бюджет. */
  function confirmBigAmount(amount, action) {
    var plan = planTotal(state.amounts);
    if (plan <= 0 || amount <= plan) return true;
    return window.confirm('Сумма ' + money(amount) + ' больше плана на месяц (' + money(plan) + ').\n' +
      action + ' всё равно?');
  }

  function spentTotalOf(spent) {
    var sum = 0;
    CATEGORIES.forEach(function (c) { sum += spent[c.id] || 0; });
    return sum;
  }

  function byId(id) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i];
    }
    return null;
  }

  function emptySpent() {
    var o = {};
    CATEGORIES.forEach(function (c) { o[c.id] = 0; });
    return o;
  }

  /* ---------- storage ---------- */

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function load() {
    var raw;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (!raw) return clone(DEFAULTS);
    try {
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  function normalizeState(saved) {
    var base = clone(DEFAULTS);
    if (!saved || typeof saved !== 'object') return base;
    {
      base.salary = num(saved.salary, base.salary);
      base.housing = num(saved.housing, base.housing);
      if (saved.amounts && typeof saved.amounts === 'object') {
        CATEGORIES.forEach(function (c) {
          base.amounts[c.id] = num(saved.amounts[c.id], base.amounts[c.id]);
        });
      }
      if (saved.goals && typeof saved.goals === 'object') {
        base.goals.cushionSaved = num(saved.goals.cushionSaved, base.goals.cushionSaved);
        base.goals.travelTarget = num(saved.goals.travelTarget, base.goals.travelTarget);
        base.goals.travelSaved = num(saved.goals.travelSaved, base.goals.travelSaved);
      }
      if (typeof saved.spentMonth === 'string') base.spentMonth = saved.spentMonth;
      base.history = cleanHistory(saved.history);
      base.entries = cleanEntries(saved.entries);
      if (Array.isArray(saved.importedIds)) {
        base.importedIds = saved.importedIds.filter(function (x) {
          return typeof x === 'string' && x.length > 0;
        }).slice(0, 500);
      }
      if (typeof saved.quickCat === 'string' && byId(saved.quickCat)) base.quickCat = saved.quickCat;
      if (typeof saved.lastExportAt === 'string' && !isNaN(new Date(saved.lastExportAt).getTime())) {
        base.lastExportAt = saved.lastExportAt;
      }
      if (saved.spent && typeof saved.spent === 'object') {
        CATEGORIES.forEach(function (c) {
          base.spent[c.id] = num(saved.spent[c.id], 0);
        });
      }
      migrateDebts(base, saved);
    }
    return base;
  }

  /* Старое состояние без категории долгов: добавляем её и переносим платежи. */
  function migrateDebts(base, saved) {
    var hasDebts = false;
    if (saved.amounts && typeof saved.amounts === 'object' &&
        Object.prototype.hasOwnProperty.call(saved.amounts, 'debts')) {
      hasDebts = true;
    }
    if (hasDebts) return;

    var oldPlan = 0;
    ['cushion', 'food', 'cafe', 'transport', 'shopping', 'travel', 'invest', 'fun']
      .forEach(function (id) {
        oldPlan += num(saved.amounts && saved.amounts[id], 0);
      });

    base.amounts.debts = 34444;
    if (oldPlan === 160000) {
      base.amounts.cushion = 30000;
      base.amounts.food = 35000;
      base.amounts.cafe = 12000;
      base.amounts.transport = 12000;
      base.amounts.shopping = 8000;
      base.amounts.travel = 8000;
      base.amounts.invest = 10000;
      base.amounts.fun = 10000;
    }

    base.entries.forEach(function (e) {
      if (e.cat !== 'shopping') return;
      if (!/долг|кредит/i.test(e.note || '')) return;
      e.cat = 'debts';
      base.spent.debts = (base.spent.debts || 0) + e.amount;
      base.spent.shopping = Math.max(0, (base.spent.shopping || 0) - e.amount);
    });
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function checkMonth() {
    var key = currentMonthKey();
    if (state.spentMonth === key) return;
    if (state.spentMonth > key) {
      /* часы переведены назад: данные текущего месяца не трогаем */
      state.spentMonth = key;
      save();
      return;
    }
    archiveMonth(state.spentMonth);
    state.spentMonth = key;
    state.spent = emptySpent();
    state.entries = [];
    save();
  }

  function archiveMonth(monthKey) {
    if (!/^\d{4}-\d{2}$/.test(monthKey || '')) return;
    var plan = planTotal(state.amounts);
    var spent = spentTotalOf(state.spent);
    if (plan === 0 && spent === 0) return;

    var cats = {};
    CATEGORIES.forEach(function (c) {
      var v = state.spent[c.id] || 0;
      if (v > 0) cats[c.id] = v;
    });

    state.history = state.history.filter(function (h) { return h.month !== monthKey; });
    state.history.push({ month: monthKey, plan: plan, spent: spent, cats: cats });
    state.history.sort(function (a, b) { return a.month < b.month ? 1 : -1; });
    state.history = state.history.slice(0, 120);
  }

  function monthTitle(key) {
    var parts = key.split('-');
    var idx = parseInt(parts[1], 10) - 1;
    if (!(idx >= 0 && idx < 12)) return key;
    var name = MONTHS[idx];
    return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + parts[0];
  }

  function filtersOn() {
    return filterCat !== 'all' || filterQuery.trim() !== '';
  }

  function resetFilters() {
    filterCat = 'all';
    filterQuery = '';
    if (el.entrySearch) el.entrySearch.value = '';
    if (el.entryCat) el.entryCat.value = 'all';
  }

  /* Поиск по названию категории или по сумме. */
  function filterEntries(list, catId, query) {
    var q = String(query == null ? '' : query).trim().toLowerCase();
    var qFlat = q.replace(/\s/g, '');
    return list.filter(function (e) {
      if (catId !== 'all' && e.cat !== catId) return false;
      if (!q) return true;
      var cat = byId(e.cat);
      var hay = ((cat ? cat.name : '') + ' ' + money(e.amount) + ' ' + String(e.amount)).toLowerCase();
      if (hay.indexOf(q) !== -1) return true;
      return !!qFlat && hay.replace(/\s/g, '').indexOf(qFlat) !== -1;
    });
  }

  function filteredEntries() {
    return filterEntries(state.entries, filterCat, filterQuery);
  }

  function renderEntries() {
    var wrap = el.entries;
    wrap.textContent = '';

    if (el.filterClear) el.filterClear.hidden = !filtersOn();

    if (state.entries.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'hist-empty';
      empty.textContent = 'Пока нет записей. Добавьте трату в блоке «Новая трата» выше.';
      wrap.appendChild(empty);
      el.entriesCount.textContent = '';
      renderSpendNote();
      return;
    }

    var list = filteredEntries();
    var sum = 0;
    list.forEach(function (e) { sum += e.amount; });

    var countText = list.length + ' ' + plural(list.length, 'запись', 'записи', 'записей');
    if (list.length !== state.entries.length) {
      countText = 'Найдено ' + list.length + ' из ' + state.entries.length;
    }
    el.entriesCount.textContent = countText + ' · ' + money(sum);

    if (list.length === 0) {
      var none = document.createElement('p');
      none.className = 'hist-empty';
      none.textContent = 'Ничего не найдено. Измените слово поиска или категорию.';
      wrap.appendChild(none);
      renderSpendNote();
      return;
    }

    list.forEach(function (entry) {
      var cat = byId(entry.cat);
      if (!cat) return;

      if (entry.id === editingId) {
        wrap.appendChild(buildEditor(entry, cat));
        return;
      }

      var row = document.createElement('div');
      row.className = 'entry';

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;

      var main = document.createElement('div');
      main.className = 'entry-main';

      var name = document.createElement('span');
      name.className = 'entry-cat';
      name.textContent = cat.name;

      var date = document.createElement('span');
      date.className = 'entry-date';
      var d = new Date(entry.at);
      date.textContent = d.getDate() + ' ' + MONTHS_GEN[d.getMonth()] +
        (entry.note ? ' · ' + entry.note : '');

      main.appendChild(name);
      main.appendChild(date);

      var amount = document.createElement('b');
      amount.className = 'entry-amount';
      amount.textContent = money(entry.amount);

      var edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'entry-icon';
      edit.setAttribute('data-edit', entry.id);
      edit.setAttribute('aria-label', 'Изменить трату ' + money(entry.amount) + ' в категории «' + cat.name + '»');
      edit.textContent = '\u270E';

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'entry-icon entry-del';
      del.setAttribute('data-del', entry.id);
      del.setAttribute('aria-label', 'Удалить трату ' + money(entry.amount) + ' в категории «' + cat.name + '»');
      del.textContent = '\u00D7';

      row.appendChild(dot);
      row.appendChild(main);
      row.appendChild(amount);
      row.appendChild(edit);
      row.appendChild(del);
      wrap.appendChild(row);
    });

    renderSpendNote();
  }

  function buildEditor(entry, cat) {
    var box = document.createElement('div');
    box.className = 'entry entry-editing';

    var select = document.createElement('select');
    select.className = 'select edit-cat';
    select.setAttribute('aria-label', 'Категория траты');
    CATEGORIES.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      if (c.id === cat.id) opt.selected = true;
      select.appendChild(opt);
    });

    var line = document.createElement('div');
    line.className = 'edit-line';

    var field = document.createElement('span');
    field.className = 'money-field small edit-field';

    var input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.className = 'money edit-amount';
    input.value = fmt(entry.amount);
    input.setAttribute('aria-label', 'Сумма траты');

    input.addEventListener('input', function () {
      var d = digitsOf(input.value);
      var v = d ? parseInt(d, 10) : 0;
      input.value = d ? fmt(v) : '';
      var end = input.value.length;
      try { input.setSelectionRange(end, end); } catch (e) {}
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveEdit(entry.id);
      }
    });

    var cur = document.createElement('span');
    cur.className = 'cur';
    cur.textContent = '\u20B8';

    field.appendChild(input);
    field.appendChild(cur);

    var ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'quick-add edit-ok';
    ok.setAttribute('data-save', entry.id);
    ok.textContent = 'Сохранить';

    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'entry-icon';
    cancel.setAttribute('data-cancel', '1');
    cancel.setAttribute('aria-label', 'Отменить изменение');
    cancel.textContent = '\u00D7';

    line.appendChild(field);
    line.appendChild(ok);
    line.appendChild(cancel);

    box.appendChild(select);
    box.appendChild(line);
    return box;
  }

  function startEdit(id) {
    editingId = id;
    lastDeleted = null;
    update();
    var input = el.entries.querySelector('.edit-amount');
    if (input) {
      input.focus();
      var end = input.value.length;
      try { input.setSelectionRange(end, end); } catch (e) {}
    }
  }

  function saveEdit(id) {
    var box = el.entries.querySelector('.entry-editing');
    if (!box) return;

    var input = box.querySelector('.edit-amount');
    var select = box.querySelector('.edit-cat');
    var amount = num(digitsOf(input.value), 0);
    var catId = select ? select.value : '';

    if (amount <= 0) {
      input.focus();
      return;
    }
    if (!byId(catId)) return;

    if (!confirmBigAmount(amount, 'Сохранить')) {
      input.focus();
      return;
    }

    for (var i = 0; i < state.entries.length; i++) {
      var entry = state.entries[i];
      if (entry.id !== id) continue;
      state.spent[entry.cat] = Math.max(0, (state.spent[entry.cat] || 0) - entry.amount);
      entry.amount = amount;
      entry.cat = catId;
      state.spent[catId] = (state.spent[catId] || 0) + amount;
      break;
    }

    editingId = null;
    save();
    update();
  }

  function renderCatBars() {
    var wrap = el.catBars;
    wrap.textContent = '';

    CATEGORIES.forEach(function (cat) {
      var plan = state.amounts[cat.id] || 0;
      var spent = state.spent[cat.id] || 0;
      var left = plan - spent;
      var over = left < 0;

      var row = document.createElement('div');
      row.className = 'cbar' + (over ? ' over' : '');

      var top = document.createElement('div');
      top.className = 'cbar-top';

      var name = document.createElement('span');
      name.className = 'cbar-name';
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;
      var text = document.createElement('span');
      text.textContent = cat.name;
      name.appendChild(dot);
      name.appendChild(text);

      var leftNode = document.createElement('b');
      leftNode.className = 'cbar-left';
      leftNode.textContent = plan <= 0
        ? 'Нет плана'
        : (over ? 'Перерасход ' + money(-left) : 'Осталось ' + money(left));

      top.appendChild(name);
      top.appendChild(leftNode);

      var track = document.createElement('div');
      track.className = 'cbar-track';
      var fill = document.createElement('span');
      fill.className = 'cbar-fill';
      var width = plan > 0 ? (spent / plan) * 100 : (spent > 0 ? 100 : 0);
      fill.style.width = Math.max(0, Math.min(100, width)).toFixed(1) + '%';
      track.appendChild(fill);

      var meta = document.createElement('p');
      meta.className = 'cbar-meta';
      meta.textContent = 'Потрачено ' + money(spent) + ' из ' + money(plan);

      row.appendChild(top);
      row.appendChild(track);
      row.appendChild(meta);
      wrap.appendChild(row);
    });

    el.catBarsMonth.textContent = 'Траты за ' + monthName();
  }

  /* Короткий отчёт: сколько ушло по категориям, где перерасход и главная трата. */
  function buildReport(spent, amounts, entries) {
    var total = 0;
    var cats = [];
    CATEGORIES.forEach(function (c) {
      var v = spent[c.id] || 0;
      total += v;
      if (v <= 0) return;
      var plan = amounts[c.id] || 0;
      cats.push({
        id: c.id,
        name: c.name,
        color: c.color,
        amount: v,
        over: plan > 0 ? Math.max(0, v - plan) : 0
      });
    });
    cats.sort(function (a, b) { return b.amount - a.amount || (a.name < b.name ? -1 : 1); });

    var over = cats.filter(function (c) { return c.over > 0; });
    over.sort(function (a, b) { return b.over - a.over; });
    var overTotal = 0;
    over.forEach(function (c) { overTotal += c.over; });

    var top = null;
    (Array.isArray(entries) ? entries : []).forEach(function (e) {
      var cat = byId(e.cat);
      if (!cat || !(e.amount > 0)) return;
      if (!top || e.amount > top.amount) {
        top = { name: cat.name, color: cat.color, amount: e.amount };
      }
    });
    if (!top && cats.length) {
      top = { name: cats[0].name, color: cats[0].color, amount: cats[0].amount };
    }

    return { total: total, cats: cats, over: over, overTotal: overTotal, top: top };
  }

  function renderReport() {
    if (!el.reportTotal) return;
    var rep = buildReport(state.spent, state.amounts, state.entries);

    el.reportMonth.textContent = 'Траты за ' + monthName();
    el.reportTotal.textContent = rep.total > 0
      ? 'Потрачено ' + money(rep.total)
      : 'Пока нет трат за этот месяц';

    el.reportCats.textContent = '';
    rep.cats.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'report-row';

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = c.color;

      var name = document.createElement('span');
      name.className = 'report-name';
      name.textContent = c.name;

      var amount = document.createElement('b');
      amount.className = 'report-amount' + (c.over > 0 ? ' over' : '');
      amount.textContent = money(c.amount);

      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(amount);
      el.reportCats.appendChild(row);
    });

    if (rep.over.length) {
      var parts = rep.over.map(function (c) { return c.name + ' — ' + money(c.over); });
      el.reportOver.className = 'report-line danger';
      el.reportOver.textContent = 'Перерасход: ' + parts.join(', ') + '.';
    } else {
      el.reportOver.className = 'report-line';
      el.reportOver.textContent = 'Перерасхода нет.';
    }

    if (rep.top) {
      el.reportTop.className = 'report-line';
      el.reportTop.textContent = 'Главная трата: ' + rep.top.name + ' — ' + money(rep.top.amount) + '.';
    } else {
      el.reportTop.className = 'report-line';
      el.reportTop.textContent = 'Главная трата: пока нет записей.';
    }
  }

  function renderSummary(spentTotal) {
    el.sumMonth.textContent = 'Траты за ' + monthName();
    el.sumSpent.textContent = money(spentTotal);

    var cushion = state.spent.cushion || 0;
    el.sumCushion.textContent = money(cushion);

    var goalLeft = Math.max(CUSHION_GOAL - state.goals.cushionSaved, 0);
    el.sumGoalLeft.textContent = money(goalLeft);

    var plan = state.amounts.cushion || 0;
    if (plan > 0 && cushion < plan) {
      el.sumNote.textContent = 'До плана подушки осталось ' + money(plan - cushion) + '.';
      el.sumNote.className = 'entry-note muted';
    } else if (cushion > plan) {
      el.sumNote.textContent = 'В подушку ушло больше плана на ' + money(cushion - plan) + '.';
      el.sumNote.className = 'entry-note';
    } else {
      el.sumNote.textContent = 'Взнос в подушку этого месяца выполнен.';
      el.sumNote.className = 'entry-note muted';
    }
  }

  function renderSpendNote() {
    var note = el.spendNote;
    note.textContent = '';
    note.className = 'entry-note';

    if (lastDeleted) {
      var cat = byId(lastDeleted.cat);
      note.appendChild(document.createTextNode(
        'Удалено ' + money(lastDeleted.amount) + ' в «' + (cat ? cat.name : '') + '». '));
      var undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'undo';
      undo.setAttribute('data-undo', '1');
      undo.textContent = 'Вернуть';
      note.appendChild(undo);
      return;
    }

    var entrySum = 0;
    state.entries.forEach(function (e) { entrySum += e.amount; });
    var manual = spentTotalOf(state.spent) - entrySum;
    if (manual > 0) {
      note.textContent = 'Плюс ' + money(manual) + ' введено вручную в поле «Потрачено».';
      note.className = 'entry-note muted';
    } else {
      note.className = 'entry-note';
    }
  }

  function deleteEntry(id) {
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].id !== id) continue;
      var entry = state.entries[i];
      state.entries.splice(i, 1);
      state.spent[entry.cat] = Math.max(0, (state.spent[entry.cat] || 0) - entry.amount);
      if (editingId === id) editingId = null;
      lastDeleted = entry;
      save();
      update();
      return;
    }
  }

  function undoDelete() {
    if (!lastDeleted) return;
    state.entries.push(lastDeleted);
    state.entries.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    state.spent[lastDeleted.cat] = (state.spent[lastDeleted.cat] || 0) + lastDeleted.amount;
    lastDeleted = null;
    save();
    update();
  }

  function renderHistory() {
    var wrap = el.history;
    wrap.textContent = '';

    var count = state.history.length;
    el.histCount.textContent = count > 0
      ? count + ' ' + plural(count, 'месяц', 'месяца', 'месяцев')
      : '';

    if (count === 0) {
      var empty = document.createElement('p');
      empty.className = 'hist-empty';
      empty.textContent = 'Пока пусто. План и траты этого месяца перейдут сюда, когда начнётся новый месяц.';
      wrap.appendChild(empty);
      return;
    }

    state.history.forEach(function (h) {
      var row = document.createElement('div');
      row.className = 'hist-row';

      var top = document.createElement('div');
      top.className = 'hist-top';

      var month = document.createElement('span');
      month.className = 'hist-month';
      month.textContent = monthTitle(h.month);

      var plan = document.createElement('b');
      plan.className = 'hist-plan';
      plan.textContent = money(h.plan);

      top.appendChild(month);
      top.appendChild(plan);

      var sub = document.createElement('p');
      sub.className = 'hist-sub';
      var diff = h.plan - h.spent;
      if (diff < 0) {
        sub.className = 'hist-sub danger';
        sub.textContent = 'Потрачено ' + money(h.spent) + ' · перерасход ' + money(-diff);
      } else {
        sub.textContent = 'Потрачено ' + money(h.spent) + ' · осталось ' + money(diff);
      }

      row.appendChild(top);
      row.appendChild(sub);

      var topCat = null;
      var topSum = 0;
      CATEGORIES.forEach(function (c) {
        var v = (h.cats && h.cats[c.id]) || 0;
        if (v > topSum) { topSum = v; topCat = c; }
      });
      if (topCat) {
        var catsLine = document.createElement('p');
        catsLine.className = 'hist-sub muted';
        catsLine.textContent = 'Больше всего: ' + topCat.name + ' — ' + money(topSum);
        row.appendChild(catsLine);
      }

      wrap.appendChild(row);
    });
  }

  /* ---------- money inputs ---------- */

  function moneyField(input, get, set) {
    input.addEventListener('focus', function () {
      var len = input.value.length;
      try { input.setSelectionRange(len, len); } catch (e) {}
    });

    input.addEventListener('input', function () {
      var d = digitsOf(input.value);
      var value = d ? parseInt(d, 10) : 0;
      set(value);
      input.value = d ? fmt(value) : '';
      var end = input.value.length;
      try { input.setSelectionRange(end, end); } catch (e) {}
      update();
      save();
    });

    input.addEventListener('blur', function () {
      input.value = fmt(get());
      update();
    });
  }

  /* ---------- build ---------- */

  function buildCategories() {
    var wrap = el.categories;
    CATEGORIES.forEach(function (cat) {
      var card = document.createElement('div');
      card.className = 'cat';

      var top = document.createElement('div');
      top.className = 'cat-top';

      var name = document.createElement('div');
      name.className = 'cat-name';
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;
      var title = document.createElement('span');
      title.textContent = cat.name;
      name.appendChild(dot);
      name.appendChild(title);

      var sum = document.createElement('div');
      sum.className = 'cat-sum';

      top.appendChild(name);
      top.appendChild(sum);

      var meta = document.createElement('div');
      meta.className = 'cat-meta';
      var share = document.createElement('span');
      share.className = 'cat-share';
      var perMonth = document.createElement('span');
      perMonth.textContent = 'в месяц';
      meta.appendChild(share);
      meta.appendChild(perMonth);

      var range = document.createElement('input');
      range.type = 'range';
      range.className = 'cat-range';
      range.min = '0';
      range.step = String(STEP);
      range.setAttribute('aria-label', cat.name);
      range.style.setProperty('--c', cat.color);

      range.addEventListener('input', function () {
        state.amounts[cat.id] = parseInt(range.value, 10) || 0;
        update();
        save();
      });

      var spendRow = document.createElement('div');
      spendRow.className = 'cat-spend';

      var spendLabel = document.createElement('span');
      spendLabel.className = 'spend-label';
      spendLabel.textContent = 'Потрачено';

      var spendField = document.createElement('span');
      spendField.className = 'money-field small';

      var spendInput = document.createElement('input');
      spendInput.type = 'text';
      spendInput.inputMode = 'numeric';
      spendInput.autocomplete = 'off';
      spendInput.className = 'money';
      spendInput.value = '0';
      spendInput.setAttribute('aria-label', 'Потрачено за месяц: ' + cat.name);

      var spendCur = document.createElement('span');
      spendCur.className = 'cur';
      spendCur.textContent = '\u20B8';

      spendField.appendChild(spendInput);
      spendField.appendChild(spendCur);

      spendRow.appendChild(spendLabel);
      spendRow.appendChild(spendField);

      var leftText = document.createElement('p');
      leftText.className = 'cat-left';

      card.appendChild(top);
      card.appendChild(meta);
      card.appendChild(range);
      card.appendChild(spendRow);
      card.appendChild(leftText);
      wrap.appendChild(card);

      catNodes[cat.id] = {
        sum: sum, share: share, range: range, color: cat.color,
        spent: spendInput, left: leftText
      };

      moneyField(spendInput,
        function () { return state.spent[cat.id] || 0; },
        function (v) { state.spent[cat.id] = v; });
    });
  }

  function buildQuick() {
    CATEGORIES.forEach(function (cat) {
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile';
      tile.setAttribute('data-cat', cat.id);
      tile.setAttribute('aria-pressed', 'false');

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;

      var name = document.createElement('span');
      name.textContent = cat.name;

      tile.appendChild(dot);
      tile.appendChild(name);
      el.quickTiles.appendChild(tile);
    });

    el.quickTiles.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var tile = target.closest('[data-cat]');
      if (!tile) return;
      state.quickCat = tile.getAttribute('data-cat');
      save();
      renderTiles();
      el.quickNote.textContent = '';
    });

    renderTiles();

    el.quickAmount.addEventListener('input', function () {
      var d = digitsOf(el.quickAmount.value);
      var value = d ? parseInt(d, 10) : 0;
      el.quickAmount.value = d ? fmt(value) : '';
      var end = el.quickAmount.value.length;
      try { el.quickAmount.setSelectionRange(end, end); } catch (e) {}
      el.quickNote.textContent = '';
    });

    el.quickAmount.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addQuickSpend();
      }
    });

    el.quickAdd.addEventListener('click', addQuickSpend);

    el.entries.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var del = target.closest('[data-del]');
      if (del) {
        deleteEntry(del.getAttribute('data-del'));
        return;
      }
      var edit = target.closest('[data-edit]');
      if (edit) {
        startEdit(edit.getAttribute('data-edit'));
        return;
      }
      var ok = target.closest('[data-save]');
      if (ok) {
        saveEdit(ok.getAttribute('data-save'));
        return;
      }
      if (target.closest('[data-cancel]')) {
        editingId = null;
        update();
      }
    });

    el.spendNote.addEventListener('click', function (e) {
      var target = e.target;
      if (target && target.closest && target.closest('[data-undo]')) undoDelete();
    });
  }

  function buildFilters() {
    var select = el.entryCat;
    if (!select || !el.entrySearch) return;

    var all = document.createElement('option');
    all.value = 'all';
    all.textContent = 'Все категории';
    select.appendChild(all);

    CATEGORIES.forEach(function (cat) {
      var opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.name;
      select.appendChild(opt);
    });

    select.value = filterCat;

    select.addEventListener('change', function () {
      filterCat = byId(select.value) ? select.value : 'all';
      renderEntries();
    });

    el.entrySearch.addEventListener('input', function () {
      filterQuery = el.entrySearch.value;
      renderEntries();
    });

    if (el.filterClear) {
      el.filterClear.addEventListener('click', function () {
        resetFilters();
        renderEntries();
      });
    }
  }

  function renderTiles() {
    var tiles = el.quickTiles.querySelectorAll('[data-cat]');
    for (var i = 0; i < tiles.length; i++) {
      var on = tiles[i].getAttribute('data-cat') === state.quickCat;
      tiles[i].classList.toggle('is-on', on);
      tiles[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function addQuickSpend() {
    var d = digitsOf(el.quickAmount.value);
    var amount = d ? parseInt(d, 10) : 0;
    if (amount <= 0) {
      el.quickNote.className = 'quick-note danger';
      el.quickNote.textContent = 'Введите сумму траты';
      el.quickAmount.focus();
      return;
    }

    if (!confirmBigAmount(amount, 'Добавить')) {
      el.quickNote.className = 'quick-note';
      el.quickNote.textContent = 'Сумма не добавлена';
      el.quickAmount.value = fmt(amount);
      el.quickAmount.focus();
      return;
    }

    var cat = byId(state.quickCat) || CATEGORIES[0];
    state.spent[cat.id] = (state.spent[cat.id] || 0) + amount;
    state.entries.unshift({ id: uid(), cat: cat.id, amount: amount, at: new Date().toISOString() });
    lastDeleted = null;
    state.quickCat = cat.id;
    save();
    update();

    el.quickNote.className = 'quick-note';
    el.quickNote.textContent = 'Добавлено ' + money(amount) + ' в «' + cat.name + '»';

    el.quickAmount.value = '';
    el.quickAmount.focus();
  }

  function buildLegend() {
    var frag = document.createDocumentFragment();
    CATEGORIES.forEach(function (cat) {
      var row = document.createElement('div');
      row.className = 'legend-item';
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cat.color;
      var label = document.createElement('span');
      label.textContent = cat.name;
      var value = document.createElement('b');
      row.appendChild(dot);
      row.appendChild(label);
      row.appendChild(value);
      frag.appendChild(row);
      catNodes[cat.id].legend = value;
    });
    el.legend.appendChild(frag);
  }

  function buildDonut() {
    var frag = document.createDocumentFragment();
    CATEGORIES.forEach(function (cat) {
      var seg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      seg.setAttribute('class', 'donut-seg');
      seg.setAttribute('cx', '100');
      seg.setAttribute('cy', '100');
      seg.setAttribute('r', '80');
      seg.setAttribute('stroke', cat.color);
      frag.appendChild(seg);
      catNodes[cat.id].seg = seg;
    });
    el.donutSegments.appendChild(frag);
  }

  /* ---------- update ---------- */

  var CIRC = 2 * Math.PI * 80;

  function setInputValue(input, value) {
    if (document.activeElement === input) return;
    var text = fmt(value);
    if (input.value !== text) input.value = text;
  }

  function update() {
    var salary = state.salary;
    var housing = state.housing;
    var remainder = salary - housing;
    var hasMoney = remainder > 0;

    setInputValue(el.salary, salary);
    setInputValue(el.housing, housing);

    /* hint under inputs */
    if (remainder > 0) {
      el.hint.className = 'hint';
      el.hint.textContent = 'На категории остаётся ' + money(remainder);
    } else if (remainder === 0) {
      el.hint.className = 'hint danger';
      el.hint.textContent = 'Вся зарплата уходит на жильё. На категории ничего не остаётся.';
    } else {
      el.hint.className = 'hint danger';
      el.hint.textContent = 'Зарплата меньше стоимости жилья на ' + money(-remainder) +
        '. Уменьшите сумму на жильё.';
    }

    el.restLabel.textContent = 'Остаток: ' + money(Math.max(remainder, 0));

    /* categories */
    var distributed = 0;
    CATEGORIES.forEach(function (cat) {
      distributed += state.amounts[cat.id];
    });

    CATEGORIES.forEach(function (cat) {
      var node = catNodes[cat.id];
      var amount = state.amounts[cat.id];
      var share = remainder > 0 ? (amount / remainder) * 100 : 0;

      var max = Math.max(remainder, amount, STEP);
      node.range.max = String(Math.ceil(max / STEP) * STEP);
      node.range.value = String(amount);
      node.range.disabled = !hasMoney && amount === 0;

      var spent = state.spent[cat.id] || 0;
      var catLeft = amount - spent;
      setInputValue(node.spent, spent);
      node.left.textContent = catLeft < 0
        ? 'Перерасход ' + money(-catLeft)
        : 'Осталось потратить ' + money(catLeft);
      node.left.className = 'cat-left' + (catLeft < 0 ? ' danger' : '');

      node.sum.textContent = money(amount);
      node.share.textContent = remainder > 0 ? Math.round(share) + '% от остатка' : 'нет остатка';
      node.share.style.color = share > 100 ? 'var(--danger)' : '';

      var fill = Math.max(0, Math.min(100, share));
      node.range.style.background =
        'linear-gradient(to right, ' + cat.color + ' 0 ' + fill + '%, #e6ecea ' + fill + '% 100%)';

      if (node.legend) node.legend.textContent = money(amount);
    });

    /* donut */
    var total = Math.max(distributed, 0);
    var offset = 0;
    var gap = 1.5;
    CATEGORIES.forEach(function (cat) {
      var seg = catNodes[cat.id].seg;
      var amount = state.amounts[cat.id];
      var len = total > 0 ? (amount / total) * CIRC : 0;
      var visible = Math.max(len - gap, 0);
      seg.setAttribute('stroke-dasharray', visible.toFixed(2) + ' ' + (CIRC - visible).toFixed(2));
      seg.setAttribute('stroke-dashoffset', (-offset).toFixed(2));
      seg.style.display = len > 0.4 ? '' : 'none';
      offset += len;
    });

    el.donutValue.textContent = money(total);
    el.donutUnder.textContent = hasMoney ? 'из ' + money(remainder) : 'нет свободных денег';

    /* spending vs plan */
    var spentTotal = 0;
    CATEGORIES.forEach(function (cat) {
      spentTotal += state.spent[cat.id] || 0;
    });
    el.monthLabel.textContent = 'Траты за ' + monthName();
    el.planTotal.textContent = money(distributed);
    el.spentTotal.textContent = money(spentTotal);
    var spendLeft = distributed - spentTotal;
    el.spendLeft.textContent = money(Math.max(spendLeft, 0));
    el.spendLeft.parentNode.classList.toggle('over', spendLeft < 0);
    if (spendLeft < 0) {
      el.spendWarn.hidden = false;
      el.spendWarn.textContent = 'Потрачено больше плана на ' + money(-spendLeft);
    } else {
      el.spendWarn.hidden = true;
      el.spendWarn.textContent = '';
    }

    renderCatBars();
    renderSummary(spentTotal);
    renderReport();

    /* money left per day */
    var daysLeft = daysLeftInMonth();
    var dayShare = spendLeft > 0 ? Math.floor(spendLeft / daysLeft) : 0;

    setBadge(el.dayBadge, daysText(daysLeft), false);
    el.dayValue.textContent = money(dayShare);
    el.dayValue.className = 'day-value';

    if (spendLeft <= 0) {
      el.dayValue.classList.add('danger');
      el.dayNote.textContent = distributed <= 0
        ? 'План на месяц не задан'
        : 'План на месяц уже израсходован';
    } else if (daysLeft === 1) {
      el.dayNote.textContent = 'Последний день месяца: ' + money(spendLeft) + ' на сегодня';
    } else {
      el.dayNote.textContent = 'Осталось ' + daysText(daysLeft) + ' до конца месяца. Тратьте не больше этой суммы в день.';
    }

    /* totals */
    el.totalDistributed.textContent = money(distributed);
    var left = remainder - distributed;
    el.totalLeft.textContent = money(Math.max(left, 0));
    el.totalLeft.parentNode.classList.toggle('over', left < 0);

    if (left < 0) {
      el.warn.hidden = false;
      el.warn.textContent = 'Распределено больше, чем есть';
      var extra = document.createElement('span');
      extra.textContent = 'Превышение на ' + money(-left);
      el.warn.appendChild(extra);
      el.donutValue.classList.add('danger');
    } else {
      el.warn.hidden = true;
      el.warn.textContent = '';
      el.donutValue.classList.remove('danger');
    }

    renderHistory();
    renderEntries();
    renderBackupNote();

    updateGoals(remainder, distributed);
  }

  function updateGoals(remainder, distributed) {
    /* ----- подушка ----- */
    var cushionGoal = CUSHION_GOAL;
    var cushionSaved = state.goals.cushionSaved;
    var cushionMonthly = state.amounts.cushion;
    var cushionLeft = Math.max(cushionGoal - cushionSaved, 0);
    var cushionProgress = cushionGoal > 0 ? Math.min(cushionSaved / cushionGoal * 100, 100) : 0;

    el.cushionNote.textContent = CUSHION_NOTE;
    el.cushionGoalLabel.textContent = money(cushionGoal);
    el.cushionSavedLabel.textContent = money(cushionSaved);
    el.cushionBar.style.width = cushionProgress.toFixed(1) + '%';
    el.cushionLeft.textContent = money(cushionLeft);
    el.cushionMonthly.textContent = money(cushionMonthly);
    setInputValue(el.cushionSaved, cushionSaved);

    if (cushionGoal <= 0) {
      el.cushionTime.textContent = 'Цель не задана';
      el.cushionTime.className = '';
      setBadge(el.cushionMonths, '—', true);
    } else if (cushionLeft === 0) {
      el.cushionTime.textContent = 'Цель достигнута';
      el.cushionTime.className = '';
      setBadge(el.cushionMonths, 'Готово', false);
    } else if (cushionMonthly <= 0) {
      el.cushionTime.textContent = 'Нет взноса';
      el.cushionTime.className = 'danger';
      setBadge(el.cushionMonths, 'Нет взноса', true);
    } else {
      var months = Math.ceil(cushionLeft / cushionMonthly);
      el.cushionTime.textContent = monthsText(months);
      el.cushionTime.className = '';
      setBadge(el.cushionMonths, monthsText(months), false);
    }

    /* ----- путешествия ----- */
    var travelTarget = state.goals.travelTarget;
    var travelSaved = state.goals.travelSaved;
    var travelMonthly = state.amounts.travel;
    var travelLeft = Math.max(travelTarget - travelSaved, 0);
    var travelProgress = travelTarget > 0 ? Math.min(travelSaved / travelTarget * 100, 100) : 0;

    el.travelNote.textContent = travelTarget > 0
      ? 'Цель: ' + money(travelTarget)
      : 'Укажите сумму цели';
    el.travelGoalLabel.textContent = money(travelTarget);
    el.travelSavedLabel.textContent = money(travelSaved);
    el.travelBar.style.width = travelProgress.toFixed(1) + '%';
    el.travelLeft.textContent = money(travelLeft);
    el.travelMonthly.textContent = money(travelMonthly);
    setInputValue(el.travelTarget, travelTarget);
    setInputValue(el.travelSaved, travelSaved);

    if (travelTarget <= 0) {
      el.travelTime.textContent = 'Цель не задана';
      el.travelTime.className = '';
      setBadge(el.travelMonths, '—', true);
    } else if (travelLeft === 0) {
      el.travelTime.textContent = 'Цель достигнута';
      el.travelTime.className = '';
      setBadge(el.travelMonths, 'Готово', false);
    } else if (travelMonthly <= 0) {
      el.travelTime.textContent = 'Нет взноса';
      el.travelTime.className = 'danger';
      setBadge(el.travelMonths, 'Нет взноса', true);
    } else {
      var tmonths = Math.ceil(travelLeft / travelMonthly);
      el.travelTime.textContent = monthsText(tmonths);
      el.travelTime.className = '';
      setBadge(el.travelMonths, monthsText(tmonths), false);
    }

    void remainder;
    void distributed;
  }

  function setBadge(node, text, muted) {
    node.textContent = text;
    node.className = 'badge' + (muted ? ' muted' : '');
  }

  /* ---------- import by link ---------- */

  function catIdByName(name) {
    var text = String(name == null ? '' : name).trim().toLowerCase();
    if (!text) return FALLBACK_CAT;
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].name.toLowerCase() === text) return CATEGORIES[i].id;
    }
    if (CAT_ALIASES[text]) return CAT_ALIASES[text];
    for (var j = 0; j < CATEGORIES.length; j++) {
      if (CATEGORIES[j].name.toLowerCase().indexOf(text) !== -1) return CATEGORIES[j].id;
    }
    return FALLBACK_CAT;
  }

  function b64urlDecode(str) {
    var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function dateFromField(value) {
    var text = String(value == null ? '' : value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    var d = new Date(text + 'T12:00:00');
    if (isNaN(d.getTime())) return null;
    return d;
  }

  function showNotice(text) {
    var node = el.notice;
    node.textContent = text;
    node.hidden = false;
    window.clearTimeout(showNotice.timer);
    showNotice.timer = window.setTimeout(function () { node.hidden = true; }, 12000);
  }

  function showNoticeAction(text, label, onAction) {
    var node = el.notice;
    node.textContent = text;
    node.hidden = false;

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'undo';
    button.textContent = label;
    button.addEventListener('click', function () {
      node.hidden = true;
      onAction();
    });

    node.appendChild(document.createTextNode(' '));
    node.appendChild(button);

    window.clearTimeout(showNotice.timer);
    showNotice.timer = window.setTimeout(function () { node.hidden = true; }, 15000);
  }

  /* ---------- напоминание о копии ---------- */

  var BACKUP_DAYS = 30;

  function backupDaysSince() {
    var t = new Date(state.lastExportAt || '').getTime();
    if (!state.lastExportAt || isNaN(t)) return -1;
    return Math.floor((Date.now() - t) / 86400000);
  }

  function renderBackupNote() {
    var node = el.backupNote;
    if (!node) return;

    var has = state.entries.length > 0 || state.history.length > 0;
    var days = backupDaysSince();

    if (!has || (days >= 0 && days < BACKUP_DAYS)) {
      node.hidden = true;
      node.textContent = '';
      return;
    }

    node.hidden = false;
    node.textContent = days < 0
      ? 'Копии нет. Данные хранятся только в этом телефоне.'
      : 'Копии нет уже ' + days + ' ' + plural(days, 'день', 'дня', 'дней') + '.';

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'undo';
    button.setAttribute('data-backup', '1');
    button.textContent = 'Скачать копию';
    node.appendChild(document.createTextNode(' '));
    node.appendChild(button);
  }

  function importFromLink() {
    var param;
    try { param = new URLSearchParams(location.search).get('add'); } catch (e) { param = null; }
    if (!param) return;

    var list = null;

    try {
      list = JSON.parse(b64urlDecode(param));
    } catch (e) {
      list = null;
    }

    var toAdd = [];
    if (Array.isArray(list)) {
      list.forEach(function (item) {
        if (!item || typeof item !== 'object') return;

        var amount = num(item.amount, 0);
        var when = dateFromField(item.date);
        if (amount <= 0 || !when) return;

        var id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
        if (id) {
          if (state.importedIds.indexOf(id) !== -1) return;
          for (var i = 0; i < state.entries.length; i++) {
            if (state.entries[i].id === id) return;
          }
        } else {
          id = uid();
        }

        toAdd.push({
          id: id,
          cat: catIdByName(item.category),
          amount: amount,
          at: when.toISOString(),
          note: typeof item.note === 'string' ? item.note.slice(0, 60) : ''
        });
      });
    }

    /* Крупные траты из ссылки тоже спрашивают подтверждение. */
    var plan = planTotal(state.amounts);
    var accept = [];
    var big = [];
    toAdd.forEach(function (item) {
      if (plan > 0 && item.amount > plan) big.push(item);
      else accept.push(item);
    });

    var skipped = 0;
    if (big.length > 0) {
      var question = big.length === 1
        ? 'Сумма ' + money(big[0].amount) + ' больше плана на месяц (' + money(plan) + ').'
        : 'В ссылке ' + big.length + ' ' + plural(big.length, 'трата', 'траты', 'трат') +
          ' больше плана на месяц (' + money(plan) + ').';
      if (window.confirm(question + '\nДобавить из ссылки?')) {
        accept = accept.concat(big);
      } else {
        skipped = big.length;
      }
    }

    accept.forEach(function (item) {
      state.entries.unshift({
        id: item.id, cat: item.cat, amount: item.amount, at: item.at, note: item.note || ''
      });
      state.spent[item.cat] = (state.spent[item.cat] || 0) + item.amount;
      state.importedIds.unshift(item.id);
    });

    var added = accept.length;

    state.entries.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    state.importedIds = state.importedIds.slice(0, 500);

    if (added > 0) save();

    try {
      var params = new URLSearchParams(location.search);
      params.delete('add');
      var qs = params.toString();
      var clean = location.pathname + (qs ? '?' + qs : '') + location.hash;
      history.replaceState(null, '', clean);
    } catch (e) {}

    if (list === null) showNotice('Не удалось прочитать ссылку');
    else if (added === 0 && skipped > 0) showNotice('Крупная трата не добавлена');
    else if (added === 0) showNotice('Новых трат нет');
    else if (skipped > 0) showNotice('Добавлено трат: ' + added + '. Крупных не добавлено: ' + skipped);
    else showNotice('Добавлено трат: ' + added);
  }

  /* ---------- views ---------- */

  function switchView(name) {
    activeView = name === 'spend' ? 'spend' : 'main';
    el.viewMain.hidden = activeView !== 'main';
    el.viewSpend.hidden = activeView !== 'spend';
    el.tabMain.classList.toggle('is-active', activeView === 'main');
    el.tabSpend.classList.toggle('is-active', activeView === 'spend');
    el.tabMain.setAttribute('aria-pressed', activeView === 'main' ? 'true' : 'false');
    el.tabSpend.setAttribute('aria-pressed', activeView === 'spend' ? 'true' : 'false');
    window.scrollTo(0, 0);
  }

  function openSpendView() {
    switchView('spend');
    var input = el.quickAmount;
    if (input) {
      setTimeout(function () { input.focus(); }, 60);
    }
  }

  /* ---------- backup ---------- */

  function downloadCopy() {
    state.lastExportAt = new Date().toISOString();
    save();
    renderBackupNote();

    var d = new Date();
    var day = ('0' + d.getDate()).slice(-2);
    var month = ('0' + (d.getMonth() + 1)).slice(-2);
    var data = {
      app: 'Мой бюджет',
      version: 2,
      exportedAt: d.toISOString(),
      data: state
    };
    var text = JSON.stringify(data, null, 2);
    var name = 'moy-byudzhet-' + d.getFullYear() + '-' + month + '-' + day + '.json';

    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    } catch (e) {
      var win = window.open('', '_blank');
      if (win) {
        win.document.write('<pre></pre>');
        win.document.querySelector('pre').textContent = text;
      }
    }
  }

  /* ---------- restore ---------- */

  function applyRestored(next) {
    state = next;
    lastDeleted = null;
    editingId = null;
    resetFilters();
    el.quickAmount.value = '';
    el.quickNote.className = 'quick-note';
    el.quickNote.textContent = '';
    renderTiles();
    ['salary', 'housing', 'cushionSaved', 'travelTarget', 'travelSaved'].forEach(function (id) {
      var input = document.getElementById(id);
      input.value = '';
      input.blur();
    });
    update();
    save();
  }

  function copyDateText(parsed) {
    if (!parsed || typeof parsed.exportedAt !== 'string') return '';
    var d = new Date(parsed.exportedAt);
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear();
  }

  function restoreFromText(text) {
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) { parsed = null; }

    var payload = parsed;
    if (parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object') {
      payload = parsed.data;
    }

    var looksLikeCopy = !!payload && typeof payload === 'object' &&
      ((payload.amounts && typeof payload.amounts === 'object') ||
        Array.isArray(payload.entries) ||
        typeof payload.salary === 'number');

    if (!looksLikeCopy) {
      showNotice('Не удалось прочитать файл копии');
      return;
    }

    var restored = normalizeState(payload);
    var lines = ['Заменить текущие данные копией?'];
    var when = copyDateText(parsed);
    if (when) lines.push('Копия от ' + when + '.');
    lines.push('Записей в копии: ' + restored.entries.length + '.');
    lines.push('Текущие план, траты и цели пропадут.');

    if (!window.confirm(lines.join('\n'))) return;

    applyRestored(restored);
    showNotice('Данные из копии восстановлены');
  }

  function readCopyFile(file) {
    var reader = new FileReader();
    reader.onload = function () { restoreFromText(String(reader.result || '')); };
    reader.onerror = function () { showNotice('Не удалось прочитать файл копии'); };
    reader.readAsText(file);
  }

  /* ---------- init ---------- */

  function init() {
    el.categories = document.getElementById('categories');
    el.legend = document.getElementById('legend');
    el.donut = document.getElementById('donut');
    el.donutSegments = document.getElementById('donut-segments');
    el.donutValue = document.getElementById('donutValue');
    el.donutUnder = document.getElementById('donutUnder');
    el.salary = document.getElementById('salary');
    el.housing = document.getElementById('housing');
    el.hint = document.getElementById('hint');
    el.restLabel = document.getElementById('restLabel');
    el.totalDistributed = document.getElementById('totalDistributed');
    el.totalLeft = document.getElementById('totalLeft');
    el.warn = document.getElementById('warn');
    el.monthLabel = document.getElementById('monthLabel');
    el.planTotal = document.getElementById('planTotal');
    el.spentTotal = document.getElementById('spentTotal');
    el.spendLeft = document.getElementById('spendLeft');
    el.spendWarn = document.getElementById('spendWarn');
    el.dayValue = document.getElementById('dayValue');
    el.dayNote = document.getElementById('dayNote');
    el.dayBadge = document.getElementById('dayBadge');
    el.history = document.getElementById('history');
    el.histCount = document.getElementById('histCount');
    el.entries = document.getElementById('entries');
    el.entriesCount = document.getElementById('entriesCount');
    el.spendNote = document.getElementById('spendNote');
    el.quickAmount = document.getElementById('quickAmount');
    el.quickTiles = document.getElementById('quickTiles');
    el.quickAdd = document.getElementById('quickAdd');
    el.quickNote = document.getElementById('quickNote');
    el.notice = document.getElementById('notice');
    el.backupNote = document.getElementById('backupNote');
    el.catBars = document.getElementById('catBars');
    el.catBarsMonth = document.getElementById('catBarsMonth');
    el.entrySearch = document.getElementById('entrySearch');
    el.entryCat = document.getElementById('entryCat');
    el.filterClear = document.getElementById('filterClear');
    el.viewMain = document.getElementById('view-main');
    el.viewSpend = document.getElementById('view-spend');
    el.tabMain = document.getElementById('tabMain');
    el.tabSpend = document.getElementById('tabSpend');
    el.goSpend = document.getElementById('goSpend');
    el.sumMonth = document.getElementById('sumMonth');
    el.sumSpent = document.getElementById('sumSpent');
    el.sumCushion = document.getElementById('sumCushion');
    el.sumGoalLeft = document.getElementById('sumGoalLeft');
    el.sumNote = document.getElementById('sumNote');
    el.reportMonth = document.getElementById('reportMonth');
    el.reportTotal = document.getElementById('reportTotal');
    el.reportCats = document.getElementById('reportCats');
    el.reportOver = document.getElementById('reportOver');
    el.reportTop = document.getElementById('reportTop');

    el.cushionNote = document.getElementById('cushionNote');
    el.cushionBar = document.getElementById('cushionBar');
    el.cushionSavedLabel = document.getElementById('cushionSavedLabel');
    el.cushionGoalLabel = document.getElementById('cushionGoalLabel');
    el.cushionLeft = document.getElementById('cushionLeft');
    el.cushionMonthly = document.getElementById('cushionMonthly');
    el.cushionTime = document.getElementById('cushionTime');
    el.cushionMonths = document.getElementById('cushionMonths');
    el.cushionSaved = document.getElementById('cushionSaved');

    el.travelNote = document.getElementById('travelNote');
    el.travelBar = document.getElementById('travelBar');
    el.travelSavedLabel = document.getElementById('travelSavedLabel');
    el.travelGoalLabel = document.getElementById('travelGoalLabel');
    el.travelLeft = document.getElementById('travelLeft');
    el.travelMonthly = document.getElementById('travelMonthly');
    el.travelTime = document.getElementById('travelTime');
    el.travelMonths = document.getElementById('travelMonths');
    el.travelTarget = document.getElementById('travelTarget');
    el.travelSaved = document.getElementById('travelSaved');

    checkMonth();
    importFromLink();

    buildCategories();
    buildQuick();
    buildFilters();
    buildLegend();
    buildDonut();

    moneyField(el.salary, function () { return state.salary; }, function (v) { state.salary = v; });
    moneyField(el.housing, function () { return state.housing; }, function (v) { state.housing = v; });
    moneyField(el.cushionSaved, function () { return state.goals.cushionSaved; }, function (v) { state.goals.cushionSaved = v; });
    moneyField(el.travelTarget, function () { return state.goals.travelTarget; }, function (v) { state.goals.travelTarget = v; });
    moneyField(el.travelSaved, function () { return state.goals.travelSaved; }, function (v) { state.goals.travelSaved = v; });

    document.getElementById('reset').addEventListener('click', function () {
      if (!window.confirm('Вернуть все суммы к значениям по умолчанию?')) return;
      var back = clone(state);
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      applyRestored(clone(DEFAULTS));
      showNoticeAction('Суммы сброшены.', 'Вернуть', function () {
        applyRestored(back);
        showNotice('Прежние данные возвращены');
      });
    });

    el.tabMain.addEventListener('click', function () { switchView('main'); });
    el.tabSpend.addEventListener('click', function () { switchView('spend'); });
    el.goSpend.addEventListener('click', openSpendView);
    document.getElementById('download').addEventListener('click', downloadCopy);

    var restoreBtn = document.getElementById('restore');
    var restoreFile = document.getElementById('restoreFile');
    if (restoreBtn && restoreFile) {
      restoreBtn.addEventListener('click', function () {
        restoreFile.value = '';
        restoreFile.click();
      });
      restoreFile.addEventListener('change', function () {
        var file = restoreFile.files && restoreFile.files[0];
        if (file) readCopyFile(file);
      });
    }

    if (el.backupNote) {
      el.backupNote.addEventListener('click', function (e) {
        var target = e.target;
        if (target && target.closest && target.closest('[data-backup]')) downloadCopy();
      });
    }

    update();
    renderTiles();
    switchView('main');

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  /* Тесты в Node берут эти функции из модуля. */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      DEFAULTS: DEFAULTS,
      fmt: fmt,
      money: money,
      planTotal: planTotal,
      catIdByName: catIdByName,
      filterEntries: filterEntries,
      buildReport: buildReport,
      normalizeState: normalizeState,
      cleanHistory: cleanHistory
    };
  }
})();
