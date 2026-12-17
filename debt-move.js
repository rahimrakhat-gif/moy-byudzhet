(function () {
  'use strict';

  var STORAGE_KEY = 'rakhat-budget-v2';
  var DONE_KEY = 'rakhat-budget-v2-debt-move';
  var OLD_AMOUNTS = [30000, 34444];

  function fmt(n) {
    var v = Math.round(Math.abs(n));
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function isDone() {
    try { return !!localStorage.getItem(DONE_KEY); } catch (e) { return true; }
  }

  function markDone() {
    try { localStorage.setItem(DONE_KEY, '1'); } catch (e) {}
  }

  /* Одноразовый перенос старых записей «Покупок» на 30 000 и 34 444 ₸.
     Спрашиваем один раз; по согласию двигаем записи и суммы по категориям. */
  function run() {
    if (isDone()) return;

    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { return; }
    if (!raw) return;

    var data = null;
    try { data = JSON.parse(raw); } catch (e) { return; }
    if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) return;

    var list = data.entries.filter(function (e) {
      return e && e.cat === 'shopping' &&
        OLD_AMOUNTS.indexOf(parseInt(e.amount, 10)) !== -1;
    });
    if (list.length === 0) return;

    var total = 0;
    list.forEach(function (e) { total += parseInt(e.amount, 10); });

    var text = 'Перенести старые траты из «Покупок» в «Долги и кредиты»?\n' +
      'Найдено записей: ' + list.length + ' на ' + fmt(total) + ' \u20B8: ' +
      list.map(function (e) { return fmt(e.amount) + ' \u20B8'; }).join(', ') + '.';

    if (!window.confirm(text)) {
      markDone();
      return;
    }

    if (!data.spent || typeof data.spent !== 'object') data.spent = {};
    var shop = parseInt(data.spent.shopping, 10) || 0;
    var debts = parseInt(data.spent.debts, 10) || 0;
    list.forEach(function (e) {
      var amount = parseInt(e.amount, 10);
      e.cat = 'debts';
      shop = Math.max(0, shop - amount);
      debts += amount;
    });
    data.spent.shopping = shop;
    data.spent.debts = debts;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) { return; }
    markDone();

    window.location.reload();
  }

  if (document.readyState === 'complete') {
    window.setTimeout(run, 300);
  } else {
    window.addEventListener('load', function () { window.setTimeout(run, 300); });
  }
})();
