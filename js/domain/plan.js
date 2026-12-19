/**
 * plan.js — логика страницы «План»: итоги месяца, фонды (кошельки), % от дохода, создание месяца.
 * Чистые функции: данные передаются параметрами; DOM и хранилище не трогаются.
 *
 * Модель:
 *   План: { v:2, ym, month, goal, checkpoint, sections:[Блок] }
 *   Блок: { key, title, tasks:[Задача], income?:true  — блок доходов
 *                                      fund?:true    — фонд (кошелёк): взносы плюсуются, траты вычитаются
 *                                      payFrom?:key  — расходный блок платится из этого фонда (иначе из кармана)
 *                                      rec?:true     — задачи блока повторяются каждый месяц }
 *   Задача: { id, title, note, plan, done, pct?, pctBase?:"fact", kind?:"in"|"out", who?:"other" }
 *     kind/who — только у задач фонда: «взнос» / «трата»; who:"other" — взнос внёс другой человек (мой карман не трогает).
 * Правило одно: галочка = оплачено (факт = сумма плана), без галочки факт 0.
 */
(function (global) {
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const num = v => parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")) || 0;
    const addMonth = (ym, n) => {
        const [y, m] = ym.split("-").map(Number), d = new Date(y, m - 1 + n, 1);
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    };
    const monthLabel = ym => MONTHS[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
    const blankPlan = ym => ({ v: 2, ym, month: monthLabel(ym), goal: "", checkpoint: "", sections: [] });

    const isIncSec = s => !!s && !!s.income && !s.fund;
    const isFundSec = s => !!s && !!s.fund;
    const isExpSec = s => !!s && !s.fund && !s.income;
    const isDone = t => !!(t && t.done);
    const taskKind = t => t && t.kind === "out" ? "out" : "in";
    // Фонд, из которого платится расходный блок ("" — из кармана или фонда уже нет)
    function secPayFrom(P, sec) {
        if (!sec || !isExpSec(sec) || !sec.payFrom || !P) return "";
        return P.sections.some(f => f.fund && f.key === sec.payFrom) ? sec.payFrom : "";
    }

    // ---- % от дохода: сумма задачи = % × доходы месяца. mode: "plan" — запланированные, "fact" — полученные ----
    function pctBase(P, mode) {
        return P.sections.filter(isIncSec).flatMap(s => s.tasks)
            .reduce((a, t) => a + (mode === "fact" ? (isDone(t) ? num(t.plan) : 0) : num(t.plan)), 0);
    }
    // Пересчитывает суммы задач с процентом; true — если что-то изменилось
    function applyPct(P) {
        let changed = false;
        P.sections.forEach(s => s.tasks.forEach(t => {
            if (!(t.pct > 0)) return;
            const v = Math.round(pctBase(P, t.pctBase === "fact" ? "fact" : "plan") * t.pct / 100);
            if (num(t.plan) !== v) { t.plan = v; changed = true; }
        }));
        return changed;
    }

    // ---- Фонды: внесено (взносы) − потрачено (траты фонда + оплаченные задачи блоков «из фонда») ----
    function fundList(P) {
        const out = [];
        P.sections.forEach(s => {
            if (!isFundSec(s)) return;
            let inn = 0, outv = 0;
            s.tasks.forEach(t => { if (!isDone(t)) return; const v = num(t.plan); if (taskKind(t) === "in") inn += v; else outv += v; });
            P.sections.forEach(r => { if (secPayFrom(P, r) === s.key) r.tasks.forEach(t => { if (isDone(t)) outv += num(t.plan); }); });
            out.push({ key: s.key, title: s.title, inn, out: outv, bal: inn - outv });
        });
        return out;
    }

    // ---- Итоги плана ----
    // Расходы — только задачи расходных блоков (в т.ч. из фондов). Доходы и фонды в расходы не входят.
    // «Мои»: полученные доходы − то, что я заплатил из кармана − то, что я внёс в фонды сам.
    // balance (прогноз «останется»): доходы по плану − платежи из кармана по плану − мои взносы в фонды по плану − то, что фонд не покрывает (добирается из кармана).
    // Платежи из фонда сюда не входят — их покрывают взносы в этот фонд (иначе одни и те же деньги считались бы дважды).
    function totals(P) {
        let plan = 0, fact = 0, left = 0, incPlan = 0, incFact = 0, hasInc = false, hasFund = false, saved = 0, pocketOut = 0, savedPlan = 0, pocketPlan = 0;
        P.sections.forEach(sec => {
            const inc = isIncSec(sec), fund = isFundSec(sec), pf = secPayFrom(P, sec);
            if (inc) hasInc = true;
            if (fund) hasFund = true;
            sec.tasks.forEach(t => {
                const p = num(t.plan), f = isDone(t) ? p : 0;
                if (inc) { incPlan += p; incFact += f; return; }
                if (fund) { if (taskKind(t) === "in" && t.who !== "other") { saved += f; savedPlan += p; } return; }
                plan += p; fact += f;
                if (!isDone(t)) left += p;
                if (!pf) { pocketOut += f; pocketPlan += p; }
            });
        });
        return { plan, fact, left, hasInc, hasFund, incPlan, incFact, balance: incPlan - pocketPlan - savedPlan - fundShortfall(P).sum,
            mine: { in: incFact, out: pocketOut, saved }, funds: fundList(P) };
    }

    // Фонд, из которого платят больше, чем в него внесли (взносы своих и чужих), добирает недостающее из моего кармана.
    // Пример: «Долги людям» — фонд без взносов, а платёж Сырбу 2 640 — значит 2 640 уходят из кармана.
    function fundShortfall(P) {
        let sum = 0;
        const rows = [];
        P.sections.filter(isFundSec).forEach(f => {
            let inn = 0, outv = 0;
            f.tasks.forEach(t => { const v = num(t.plan); if (taskKind(t) === "in") inn += v; else outv += v; });
            P.sections.forEach(r => { if (secPayFrom(P, r) === f.key) r.tasks.forEach(t => { outv += num(t.plan); }); });
            const sh = Math.max(0, outv - inn);
            if (sh > 0) { sum += sh; rows.push({ key: f.key, title: f.title, short: sh }); }
        });
        return { sum, rows };
    }

    // ---- Бюджет из плана ----
    // Блок «Траты на жизнь»: sec.living === true или в названии есть «жизн».
    const isLivingSec = s => !!s && isExpSec(s) && (s.living === true || /жизн/i.test(String(s.title || "")));
    const nk = x => String(x || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    // spentByCat: { категория: потрачено за месяц } (без обязательных платежей). Каждая категория достаётся первой подходящей задаче.
    function budgetView(P, spentByCat) {
        const spent = Object.assign({}, spentByCat || {});
        let incPlan = 0, incFact = 0, payPlan = 0, payFact = 0, savedPlan = 0, savedFact = 0;
        const living = [];
        P.sections.forEach(sec => {
            const pf = secPayFrom(P, sec);
            sec.tasks.forEach(t => {
                const p = num(t.plan), f = isDone(t) ? p : 0;
                if (isIncSec(sec)) { incPlan += p; incFact += f; return; }
                if (isFundSec(sec)) { if (taskKind(t) === "in" && t.who !== "other") { savedPlan += p; savedFact += f; } return; }
                if (pf) return;
                if (isLivingSec(sec)) { living.push({ title: t.title, plan: p, done: isDone(t), src: String(t.src || "") }); return; }
                payPlan += p; payFact += f;
            });
        });
        const used = new Set();
        living.forEach(t => {
            const stem = nk(t.title).slice(0, 5), srcName = t.src.startsWith("cat:") ? nk(t.src.slice(4).split("|")[0]) : "";
            let sp = 0;
            Object.keys(spent).forEach(c => {
                if (used.has(c)) return;
                const k = nk(c);
                if ((srcName && k.includes(srcName)) || (stem.length >= 4 && k.includes(stem))) { used.add(c); sp += spent[c]; }
            });
            t.spent = Math.round(sp * 100) / 100; t.left = t.plan - t.spent;
        });
        const other = Object.keys(spent).filter(c => !used.has(c)).map(c => ({ name: c, spent: spent[c] })).sort((a, b) => b.spent - a.spent);
        const otherSum = other.reduce((a, x) => a + x.spent, 0);
        const livingPlan = living.reduce((a, t) => a + t.plan, 0);
        const livingSpent = living.reduce((a, t) => a + t.spent, 0) + otherSum;
        const sf = fundShortfall(P);
        const free = incPlan - payPlan - savedPlan - sf.sum - livingPlan;   // сколько остаётся после ВСЕГО по плану (в минусе — не хватает)
        return { hasLiving: living.length > 0, incPlan, incFact, payPlan, payFact, savedPlan, savedFact, shortfall: sf, living, other, otherSum,
            livingPlan, livingSpent, livingLeft: livingPlan - livingSpent, free };
    }

    // Кратко по плану (для списка месяцев): n задач, d сделано, p/f — расходы (план/оплачено)
    function stats(pl) {
        let n = 0, d = 0, p = 0, f = 0;
        (pl.sections || []).forEach(s => (s.tasks || []).forEach(t => {
            n++;
            if (isDone(t)) d++;
            if (isExpSec(s)) { const pp = num(t.plan); p += pp; if (isDone(t)) f += pp; }
        }));
        return { n, d, p, f };
    }

    // ---- Новый месяц ----
    // carry: true — перенести невыполненное; false — только блоки без задач; "clean" — чистый лист.
    // Повторяющиеся блоки (rec) приносят все задачи заново (не оплачены); фонды остаются всегда.
    // Основа — ближайший более ранний месяц из plans. plans не меняется: возвращается новый план.
    function buildMonth(plans, ym, carry, newId) {
        const P0 = blankPlan(ym);
        const prevKeys = Object.keys(plans || {}).filter(k => k < ym).sort();
        if (!prevKeys.length || carry === "clean") return P0;
        const prev = plans[prevKeys[prevKeys.length - 1]];
        prev.sections.forEach(s => {
            const keep = s.rec ? s.tasks : (carry ? s.tasks.filter(t => !isDone(t)) : []);
            const tasks = keep.map(t => {
                const o = { id: newId(), title: t.title, note: t.note || "", plan: num(t.plan), done: false };
                if (t.kind) o.kind = t.kind;
                if (t.who) o.who = t.who;
                if (t.pct > 0) { o.pct = t.pct; if (t.pctBase === "fact") o.pctBase = "fact"; }
                if (carry && !s.rec) o.from = prev.ym;
                return o;
            });
            if (tasks.length || s.rec || s.fund || carry === false) {
                const ns = { key: s.key, title: s.title, income: !!s.income, fund: !!s.fund, rec: !!s.rec, tasks };
                if (s.payFrom) ns.payFrom = s.payFrom;
                P0.sections.push(ns);
            }
        });
        return P0;
    }

    global.Plan = { MONTHS, num, addMonth, monthLabel, blankPlan, isIncSec, isFundSec, isExpSec, isDone, taskKind, secPayFrom,
        pctBase, applyPct, fundList, fundShortfall, isLivingSec, budgetView, totals, stats, buildMonth };
})(typeof window !== "undefined" ? window : globalThis);
