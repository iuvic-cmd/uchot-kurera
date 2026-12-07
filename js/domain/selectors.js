<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>💰 Бюджет (просто)</title>
<link rel="stylesheet" href="css/theme.css">
<link rel="stylesheet" href="css/components.css">
<style>
.container{max-width:560px}
h1{font-size:30px;margin:4px 0 8px}
h2{font-size:15px;margin:4px 0 10px;color:var(--text-dim);font-weight:600}
.card{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:14px;margin-bottom:12px}
.mut{color:var(--text-dim);font-size:13px}
.g{color:var(--green)}.r{color:var(--red)}.o{color:var(--orange)}
.monthbar{display:flex;align-items:center;gap:8px;margin-bottom:12px}
.monthbar button{width:44px;height:40px;border:1px solid var(--border);border-radius:10px;background:var(--panel);color:var(--text);font-size:18px;cursor:pointer}
.monthbar .ttl{flex:1;text-align:center;font-weight:700;font-size:17px}
.big{font-size:34px;font-weight:800;margin:2px 0}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--border)}
.row.tap{cursor:pointer}
.seg{display:flex;gap:6px;margin:4px 0 10px}.seg button{flex:1;padding:9px 6px;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--text);font-weight:600;font-size:14px}.seg button.on{background:var(--accent);border-color:var(--accent);color:#fff}
.card>.row:first-of-type,.card>h2+.row{border-top:0}
.row b{white-space:nowrap}
.bar{height:8px;background:var(--border);border-radius:4px;overflow:hidden;margin:6px 0 2px;position:relative}
.bar i{display:block;height:100%;background:var(--green)}
.bar i.y{background:var(--orange)}.bar i.rd{background:var(--red)}
.bar u{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--text);opacity:.55}
.stack{display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--border);margin:8px 0 6px}
.stack i{display:block;height:100%}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--text-dim)}
.legend span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--c);margin-right:5px}
.two{display:flex;gap:10px}.two>div{flex:1}
.btn{margin-bottom:8px}
.btn-line{background:var(--panel);color:var(--text);border:1px solid var(--border)}
.tip{padding:8px 0;border-top:1px solid var(--border);font-size:14px;line-height:1.4}
.card>.tip:first-of-type,.card>h2+.tip{border-top:0}
.fld label{display:block;font-size:13px;color:var(--text-dim);margin:8px 0 3px;text-align:left}
.fld .form-control{margin:0}
.dialog-box{text-align:left;max-height:88vh;overflow:auto}
.dialog-box h3{margin-bottom:8px}
.pill{font-size:11px;padding:2px 7px;border-radius:9px;border:1px solid var(--border);color:var(--text-dim);margin-left:4px}
.container{padding-bottom:100px}
</style>
</head>
<body>
<div class="container">
  <h1>💰 Бюджет — просто</h1>
  <div class="monthbar">
    <button id="prev" aria-label="Предыдущий месяц">‹</button>
    <div class="ttl" id="ttl"></div>
    <button id="next" aria-label="Следующий месяц">›</button>
  </div>
  <div id="app"></div>
</div>


<nav class="tabbar"><div class="in">
  <a href="today.html"><span>🏠</span>Сегодня</a>
  <a href="index.html"><span>📦</span>Учёт</a>
  <a href="fin.html"><span>💼</span>Финансы</a>
  <a href="budget-simple.html" class="active"><span>💰</span>Бюджет</a>
  <a href="cash.html"><span>🛵</span>Скутер</a>
  <a href="stats.html"><span>📈</span>Отчёты</a>
  <a href="plan.html"><span>📋</span>План</a>
  <a href="settings.html"><span>⚙</span>Настройки</a>
</div></nav>

<script src="js/lib/storage.js"></script>
<script src="js/lib/ui.js"></script>
<script src="js/lib/notify.js"></script>
<script src="js/lib/guard.js"></script>
<script src="js/lib/theme.js"></script>
<script src="js/lib/pin.js"></script>
<script src="js/lib/backup.js"></script>
<script src="js/domain/state.js"></script>
<script src="js/domain/migrate.js"></script>
<script>Schema.run();</script>
<script src="js/domain/selectors.js"></script>
<script src="js/domain/tariff.js"></script>
<script src="js/domain/finance-api.js"></script>
<script>
try { Theme.init(); } catch (e) {}
/* Простой бюджет: без лимитов и режимов. Все расчёты — Calc.budget (selectors.js).
   Доход − обязательные платежи − откладываю = на жизнь; из этого вычитаем уже потраченное; остаток делим на дни. */
const esc = UI.esc, fmt = UI.fmt, $ = id => document.getElementById(id);
const MONTHS = ["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"];
const curYm = () => UI.date.month();
let ym = curYm();
const ymTitle = m => MONTHS[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
const sg = v => (v < 0 ? "−" : "") + fmt(Math.abs(Math.round(v)));
const line = (t, v, cls, sub) => `<div class="row"><div>${t}${sub ? `<div class="mut">${sub}</div>` : ""}</div><b class="${cls || ""}">${v}</b></div>`;
function render() {
  $("ttl").textContent = ymTitle(ym);
  const B = Calc.budget(ym), isCur = ym === curYm(), isFuture = ym > curYm();
  const spentLiving = Math.round((B.income - B.fixedPlan - B.cfg.save - B.availLeft) * 100) / 100;
  const live = B.income - B.fixedPlan - B.cfg.save;
  let h = "";
  if (B.income <= 0) {
    h += `<div class="card"><h2>Нет данных о доходе</h2><div class="mut">Чтобы посчитать, нужна зарплата за месяц. Откройте подробный бюджет → «⚙ Параметры» и задайте её, либо подождите, пока в «Учёте» появятся рабочие дни.</div></div>`;
  } else if (isCur) {
    const d = B.daysLeft > 0 ? Math.floor(Math.max(0, B.availLeft) / B.daysLeft) : 0;
    h += `<div class="card" style="text-align:center"><div class="mut">Можно тратить в день</div>
      <div class="big ${B.availLeft < 0 ? "r" : "g"}" style="font-size:44px">${B.availLeft < 0 ? "0" : fmt(d)}</div>
      <div class="mut">${B.availLeft < 0 ? "Деньги на месяц уже превышены на " + fmt(-B.availLeft) + " лей" : "осталось " + fmt(Math.round(B.availLeft)) + " лей на " + B.daysLeft + " дн."}</div></div>`;
  } else {
    h += `<div class="card" style="text-align:center"><div class="mut">${isFuture ? "План месяца" : "Итог месяца"}: на жизнь после платежей</div><div class="big ${live < 0 ? "r" : "g"}" style="font-size:36px">${sg(live)}</div></div>`;
  }
  h += `<div class="card"><h2>Как это считается</h2>
    ${line("💵 Доходы месяца", sg(B.income), "", esc(B.sal.src) + " " + fmt(B.sal.v) + (B.otherIncome ? " + прочие " + fmt(B.otherIncome) : ""))}
    ${line("➖ Обязательные платежи", sg(-B.fixedPlan), "", "кредиты, карты, ломбард, регулярные, обязательные задачи Плана")}
    ${line("➖ Откладываю", sg(-B.cfg.save))}
    ${line("＝ На жизнь за месяц", sg(live), live < 0 ? "r" : "g")}
    ${line("➖ Уже потрачено", sg(-spentLiving), "", "траты без обязательных платежей")}
    ${line("＝ Осталось", sg(B.availLeft), B.availLeft < 0 ? "r" : "g")}
  </div>`;
  const pay = [];
  B.fixed.forEach(x => pay.push([x.title, x.plan, x.left <= 0 ? "✅ оплачено" : "осталось " + fmt(x.left)]));
  B.mand.forEach(x => pay.push(["📌 " + x.name, x.plan, x.left <= 0 ? "✅" : "осталось " + fmt(x.left)]));
  B.regs.filter(x => !x.inLimit && x.plan > 0).forEach(x => pay.push([x.title, x.plan, x.note]));
  B.planItems.forEach(x => pay.push(["📋 " + x.title, x.left, x.sec || "из Плана"]));
  if (pay.length) h += `<div class="card"><h2>Что входит в платежи</h2>${pay.map(p => line(esc(p[0]), fmt(p[1]), "", esc(p[2] || ""))).join("")}
    <div class="row" style="border-top:2px solid var(--border);font-weight:700"><div>Итого</div><b>${fmt(B.fixedPlan)}</b></div></div>`;
  const D = B.dups || [];
  h += `<button class="btn ${D.length ? "btn-primary" : "btn-line"}" onclick="checkDups()">🔍 Проверить двойные платежи${D.length ? " (" + D.length + ")" : ""}</button><div id="dups"></div>`;
  h += `<a class="btn btn-line" href="budget.html" style="display:block;text-align:center;text-decoration:none">Подробный бюджет (лимиты, параметры) →</a>`;
  $("app").innerHTML = h;
}
function checkDups() {
  const D = Calc.budget(ym).dups || [];
  $("dups").innerHTML = D.length ? `<div class="card"><h2>⚠️ Найдено двойных платежей: ${D.length}</h2>` + D.map(d =>
    `<div class="row" style="display:block"><div><b>${esc(d.title)}</b> — ${fmt(d.amount)}</div><div class="mut">уже есть в платежах: ${esc(d.with)} — ${fmt(d.withAmount)}${Math.abs(d.amount - d.withAmount) > 1 ? ". Суммы разные: проверьте, какая верна." : ""}</div>
      <button class="btn btn-line" style="margin:6px 0 0" onclick="fixDup(${JSON.stringify(String(d.id)).replace(/"/g, "&quot;")}, '${d.pm}')">Исключить «${esc(d.title)}»</button></div>`).join("") + `</div>`
    : `<div class="card"><h2>✅ Двойных платежей не найдено</h2><div class="mut">Каждый платёж учтён один раз.</div></div>`;
}
function fixDup(id, pm) { try { FinanceAPI.planTaskBudget(pm, id, "off"); } catch (e) { return Notify.error(e.message || String(e)); } render(); checkDups(); }
$("prev").onclick = () => { ym = UI.date.shift(ym, -1); render(); };
$("next").onclick = () => { ym = UI.date.shift(ym, 1); render(); };
render();
</script>
</body>
</html>
