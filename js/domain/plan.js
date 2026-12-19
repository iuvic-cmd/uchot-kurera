/**
 * plan.js — логика страницы «План»: итоги месяца, факт задач, котёл/мои, разбор чек-листа, перенос на новый месяц.
 * Чистые функции: данные (план, операции, кошельки, долги) передаются параметрами; DOM и хранилище не трогаются.
 * План: { month, ym, goal, checkpoint, sections:[{key,title,income?,pot?,tasks:[{id,title,note,plan,fact,done,src,fin?,sc?,offPot?,carried?,from?}]}] }
 */
(function (global) {
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const MN = ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];
    const num = v => parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")) || 0;
    const isIncSec = s => Calc.isIncomeSection(s);          // блок доходов: флаг income или название «Доходы/Зарплата…»
    const isIncTask = (t, s) => Calc.isIncomeTask(t, s);    // + задачи-доходы (источник «зарплата»/«доходы») в любом блоке

    function ymFromLabel(label) {
        const low = String(label || "").toLowerCase();
        const i = MN.findIndex(m => low.includes(m));
        if (i < 0) return "";
        const y = (low.match(/20\d\d/) || [new Date().getFullYear()])[0];
        return y + "-" + String(i + 1).padStart(2, "0");
    }
    const addMonth = (ym, n) => {
        const [y, m] = ym.split("-").map(Number), d = new Date(y, m - 1 + n, 1);
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    };
    const monthLabel = ym => MONTHS[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
    const blankPlan = ym => ({ month: monthLabel(ym), ym, goal: "", checkpoint: "", sections: [{ key: "main", title: "📋 Мой план на месяц", tasks: [] }] });

    // ---- Факт задачи: автозадача берёт сумму из операций (Calc.autoFact), ручная — из поля fact ----
    const linkedCount = (t, ym, OPS) => OPS.filter(o => o.pt === ym + "|" + t.id).length;
    const isAuto = (t, ym, OPS) => (!!t.src && t.src !== "manual") || linkedCount(t, ym, OPS) > 0;
    const factOf = (t, ym, OPS) => isAuto(t, ym, OPS) ? Math.round(Calc.autoFact(t.src, ym, OPS, t.id)) : num(t.fact);
    const isDone = (t, ym, OPS) => !!(t.done || (isAuto(t, ym, OPS) && num(t.plan) > 0 && factOf(t, ym, OPS) >= num(t.plan)));

    // ---- Итоги плана: расходы (без блоков доходов), доходы, остаток, котёл и «мои» ----
    function totals(P, OPS, ext) {
        const cin = { mine: num(ext && ext.mine), pot: num(ext && ext.pot) };
        const ym = P.ym, sum = (arr, fn) => arr.reduce((a, t) => a + fn(t), 0), planOf = t => num(t.plan);
        // Факт для итогов: закрытая задача без факта (галочка, операции в журнале нет) считается оплаченной на сумму плана —
        // так же, как показывает строка («✓ 220»: факт или, если его нет, план).
        const f = t => { const v = factOf(t, ym, OPS); return isDone(t, ym, OPS) && !v ? planOf(t) : v; };
        const rows = P.sections.flatMap(s => s.tasks.map(t => ({ t, s, inc: isIncTask(t, s) })));
        const all = rows.filter(r => !r.inc).map(r => r.t), inc = rows.filter(r => r.inc).map(r => r.t);
        const plan = sum(all, planOf), fact = sum(all, f);
        const left = all.reduce((a, t) => {
            const auto = isAuto(t, ym, OPS), pp = num(t.plan), ff = f(t);
            return a + ((t.done || (auto && pp > 0 && ff >= pp)) ? 0 : Math.max(0, pp - ff));
        }, 0);
        const hasInc = P.sections.some(isIncSec) || inc.length > 0 || cin.mine !== 0, incPlan = sum(inc, planOf) + cin.mine + cin.pot, incFact = sum(inc, f) + cin.mine + cin.pot;
        const offPlan = sum(all.filter(t => t.offPot), planOf);
        const cash = arr => arr.filter(t => !t.offPot);
        const grp = (isInc, isPot) => rows.filter(r => r.inc === isInc && !!Calc.isPotSection(r.s) === isPot).map(r => r.t);
        return {
            plan, fact, diff: fact - plan, left, hasInc, incPlan, incFact, offPlan, balance: incPlan - (plan - offPlan),
            hasPotSection: P.sections.some(s => Calc.isPotSection(s)) || cin.pot !== 0, carryIn: cin,
            // «Потрачено» и «из»: платежи с кредитки (offPot) — не из ваших денег, в остаток котла и «моих» не входят
            pot: { in: sum(grp(true, true), f) + cin.pot, out: sum(cash(grp(false, true)), f), outPlan: sum(cash(grp(false, true)), planOf) },
            mine: { in: sum(grp(true, false), f) + cin.mine, out: sum(cash(grp(false, false)), f), outPlan: sum(cash(grp(false, false)), planOf) },
            sections: Object.fromEntries(P.sections.map(s => [s.key, { plan: sum(s.tasks, planOf), fact: sum(s.tasks, f) }]))
        };
    }


    // ---- Остаток прошлого месяца ----
    // Остаток = «мои: получено − потрачено» и «котёл: внесено − потрачено» (по факту) предыдущего месяца.
    // Цепочка: если у предыдущего месяца тоже включён перенос, его остаток уже включает остаток ещё более раннего.
    // Если в предыдущем месяце нет ни доходов, ни котла — переносить нечего (нули, from = null).
    const r2c = x => Math.round(x * 100) / 100;
    function carryPreview(plans, ym, OPS, depth) {
        const zero = { mine: 0, pot: 0, from: null };
        const pv = addMonth(ym, -1), Q = (plans || {})[pv];
        if (!Q || (depth || 0) > 24) return zero;
        const T = totals(Q, OPS, carryIn(plans, pv, OPS, (depth || 0) + 1));
        if (!T.hasInc && !T.hasPotSection) return zero;
        return { mine: T.hasInc ? r2c(T.mine.in - T.mine.out) : 0, pot: T.hasPotSection ? r2c(T.pot.in - T.pot.out) : 0, from: pv };
    }
    // Включённый перенос: нули, если у месяца переключатель выключен
    function carryIn(plans, ym, OPS, depth) {
        const P = (plans || {})[ym];
        return P && P.carry ? carryPreview(plans, ym, OPS, depth) : { mine: 0, pot: 0, from: null };
    }

    // Кратко по плану (для списка месяцев): n задач, d сделано, p/f — расходы (без доходов)
    function stats(pl, OPS) {
        let n = 0, d = 0, p = 0, f = 0;
        pl.sections.forEach(s => s.tasks.forEach(t => {
            const fa = factOf(t, pl.ym, OPS), pp = num(t.plan);
            n++;
            if (!isIncTask(t, s)) { p += pp; f += fa; }
            if (t.done || (isAuto(t, pl.ym, OPS) && pp > 0 && fa >= pp)) d++;
        }));
        return { n, d, p, f };
    }

    // Движение по кошельку-котлу за месяц ym. cfg = plan_cfg, wallets, ops = журнал операций
    function potWalletInfo(ym, cfg, wallets, ops) {
        const w = (cfg || {}).potWallet, ws = wallets || {};
        if (!w || !(w in ws)) return null;
        let inn = 0, out = 0;
        (ops || []).forEach(z => {
            if (!z || typeof z !== "object" || !String(z.data || "").startsWith(ym)) return;
            const s = +z.summa || 0, napr = String(z.napr || "");
            if (z.tip === "Доход") { if (z.koshel === w) inn += s; }
            else if (z.tip === "Перевод") { if (z.kuda === w) inn += s; if (z.koshel === w) out += s; }
            else if (z.tip === "Трата") { if (z.koshel === w) out += s; }
            else if (z.tip === "Кредит" || z.tip === "Ломбард" || z.tip === "Кредитка") { if (z.koshel === w && napr === "платёж") out += s; }
            else if (z.tip === "Долг") { if (z.koshel === w) { if (napr.includes("вернул я")) out += s; else if (napr.includes("вернули мне")) inn += s; } }
        });
        return { w, bal: +ws[w] || 0, inn, out };
    }

    // ---- Источник автофакта по названию задачи ----
    function detectSrc(title) {
        const l = String(title).toLowerCase();
        if (l.includes("ломбард")) return "lombard";
        if (l.includes("кредитк")) return "card";
        if (l.includes("кредит") || l.includes("consum")) return "credit";
        if (/бензин|топлив/.test(l)) return "cat:Топлив";
        return "manual";
    }
    // ctx = { debts: список долгов, categories: список категорий трат, ops: журнал }
    function smartSrc(title, ctx) {
        const base = detectSrc(title);
        if (base !== "manual") return base;
        const l = String(title).toLowerCase();
        if (/отда|верн|погас/.test(l)) {
            const names = ((ctx && ctx.debts) || []).map(d => String(d.kto || "").replace(/[^A-Za-zА-Яа-яЁё0-9 ]/g, "").trim()).filter(Boolean);
            const hit = names.find(n => { const x = n.toLowerCase(); return l.includes(x) || l.includes(x.slice(0, Math.max(4, x.length - 1))); });
            if (hit) return "debt:" + hit;
        }
        // Расходники скутера: категории появятся при записи замены в «Скутере»
        if (/колодк/.test(l)) return "cat:колодк";
        if (/ремен|ремн/.test(l)) return "cat:ремен";
        if (/(мопед|скутер)/.test(l) && /масл/.test(l)) return "cat:масл";
        if (/(мопед|скутер)/.test(l) && /фильтр/.test(l)) return "cat:фильтр";
        const cats = new Set((ctx && ctx.categories) || []);
        ((ctx && ctx.ops) || []).forEach(o => { if (o.tip === "Трата" && o.kat) cats.add(o.kat); });
        const STOP = new Set(["скутер", "машина", "оплата", "оплаты", "прочее", "прочие", "прочих", "прочий", "остаток", "остатки"]);
        for (const c of cats) {
            const w = String(c).toLowerCase().split(/[^a-zа-яё0-9]+/i).filter(x => x.length >= 5 && !STOP.has(x)).find(x => l.includes(x));
            if (w) return "cat:" + w;
        }
        return "manual";
    }

    // ---- «Добавить списком»: разбор текстового чек-листа ----
    function parseLine(line) {
        const s = line.trim();
        if (!s) return null;
        const m = s.match(/^(.*?)[\s\-–—:=~]*(\d[\d\s]*(?:[.,]\d+)?)\s*(?:лей|lei|mdl|l)?\s*$/i);
        if (m && m[1].trim()) return { title: m[1].trim(), plan: Math.round(num(m[2])) };
        return { title: s, plan: 0 };
    }
    // «Название — 1 080 (заметка)» -> {title, plan, note}; допускается «~» перед суммой
    function parseTaskText(s) {
        s = s.trim();
        const m = s.match(/^(.*?)\s+[—–-]\s+~?\s*(\d[\d\s]*(?:[.,]\d+)?)\s*(?:лей|лея|lei|mdl|l)?\s*(.*)$/i);
        if (m && m[1].trim()) {
            const note = (m[3] || "").replace(/^[\s(]+|[\s).]+$/g, "").trim();
            return { title: m[1].trim(), plan: Math.round(num(m[2])), note };
        }
        const p = parseLine(s);
        return { title: p.title, plan: p.plan, note: "" };
    }
    const HEAD_RE = /^[^A-Za-zА-Яа-яЁё0-9]*(?:#+\s*)?(?:шаг|блок|этап)\s*\d+/i;
    function parseChecklist(text) {
        const sections = [], loose = [];
        let cur = null;
        text.split(/\r?\n/).forEach(raw => {
            const line = raw.trim();
            if (!line) return;
            if (HEAD_RE.test(line)) {
                cur = { title: line.replace(/^#+\s*/, "").replace(/[:：]\s*$/, "").trim(), tasks: [] };
                sections.push(cur);
                return;
            }
            const m = line.match(/^(?:\[\s*([xх✓✔]?)\s*\]|[-•*▪]|\d+[.)])\s*(.+)$/i);
            if (m) {
                const t = parseTaskText(m[2]); t.done = !!m[1];
                (cur ? cur.tasks : loose).push(t);
            } else if (!cur || /\s[—–-]\s+~?\d/.test(line)) {
                // до первого блока каждая строка — задача; после него — только «Название — сумма»
                const t = parseTaskText(line); t.done = false;
                (cur ? cur.tasks : loose).push(t);
            }
        });
        return { sections, loose };
    }


    // ---- Повторяющиеся блоки (sec.rec): задачи подтягиваются в каждый новый месяц заново (факт 0, не закрыты) ----
    // Автозадачи из «Финансов»/«Скутера» (fin, sc) не копируются: они создаются сами. rid связывает копию с исходной задачей.
    const recable = t => !t.fin && !t.sc;
    const ridOf = t => t.rid || t.id;
    function recCopy(t, newId) {
        const nt = { id: newId(), rid: ridOf(t), title: t.title, note: t.note || "", plan: num(t.plan), fact: 0, done: false, src: t.src || "manual" };
        if (t.offPot) nt.offPot = true;
        if (t.dir) nt.dir = t.dir;
        if (t.pct > 0) { nt.pct = t.pct; if (t.pctBase === "fact") nt.pctBase = "fact"; }
        return nt;
    }
    // Добавляет в план P недостающие повторяющиеся задачи из prev; возвращает, сколько добавлено
    function applyRecurring(prev, P, newId) {
        let n = 0;
        (prev.sections || []).filter(s => s.rec).forEach(qs => {
            let ps = P.sections.find(x => x.key === qs.key) || P.sections.find(x => x.title === qs.title);
            if (!ps) {
                ps = { key: qs.key, title: qs.title, tasks: [] };
                if (qs.income !== undefined) ps.income = qs.income;
                if (qs.pot !== undefined) ps.pot = qs.pot;
                if (qs.mixed) ps.mixed = true;
                P.sections.push(ps);
            }
            ps.rec = true;
            const have = new Set(ps.tasks.map(ridOf));
            qs.tasks.filter(recable).forEach(t => { if (!have.has(ridOf(t))) { ps.tasks.push(recCopy(t, newId)); have.add(ridOf(t)); n++; } });
        });
        return n;
    }

    // ---- Перенос невыполненного на новый месяц ----
    // Побочный эффект: у переносимой задачи прошлого месяца ставится пометка carried. newId — генератор id.
    function carryTask(t, prev, OPS, newId) {
        if (t.fin || t.sc) return null;   // автозадачи создаются заново в новом месяце
        const p = num(t.plan), f = factOf(t, prev.ym, OPS);
        if (t.done || (p > 0 && f >= p)) return null;
        t.carried = true;
        const rest = p > 0 && f > 0 && f < p ? p - f : p;
        const nt = { id: newId(), title: t.title, note: t.note || "", plan: Math.round(rest), fact: 0, done: false, src: t.src || "manual", from: prev.ym };
        if (t.offPot) nt.offPot = true;
        if (t.dir) nt.dir = t.dir;
        if (t.pct > 0) { nt.pct = t.pct; if (t.pctBase === "fact") nt.pctBase = "fact"; }
        return nt;
    }
    function carryOver(prev, ym, withTasks, OPS, newId) {
        return {
            month: monthLabel(ym), ym,
            goal: prev.goal || "", checkpoint: prev.checkpoint || "", carry: !!prev.carry, recSynced: prev.sections.some(s => s.rec),
            sections: prev.sections.map(sec => {
                // повторяющийся блок: все задачи заново; иначе — только невыполненное
                const tasks = sec.rec ? sec.tasks.filter(recable).map(t => recCopy(t, newId))
                    : withTasks === false ? [] : sec.tasks.map(t => carryTask(t, prev, OPS, newId)).filter(Boolean);
                const ns = { key: sec.key, title: sec.title, tasks };
                if (sec.rec) ns.rec = true;
                if (sec.income !== undefined) ns.income = sec.income;
                if (sec.pot !== undefined) ns.pot = sec.pot;
                if (sec.mixed) ns.mixed = true;
                return ns;
            })
        };
    }

    // ---- Чистый лист: ни блоков с задачами, ни цели, ни переноса остатка; повторяющиеся блоки тоже не подтягиваются ----
    function cleanMonth(ym) {
        const P = blankPlan(ym);
        P.recSynced = true;   // иначе autoRecurring() подтянул бы повторяющиеся блоки из прошлого месяца
        return P;
    }

    // ---- Процент от дохода (напр. «откладывать 20%»): сумма задачи = % × мои доходы месяца ----
    // mode: "plan" — по запланированным доходам, "fact" — по полученным. Доходы котла (взносы) в базу не входят.
    function pctBase(P, OPS, mode) {
        const ym = P.ym;
        return P.sections.reduce((a, s) => Calc.isPotSection(s) ? a : a + s.tasks.reduce((b, t) => {
            if (!isIncTask(t, s)) return b;
            const pl = num(t.plan), f = factOf(t, ym, OPS);
            return b + (mode === "fact" ? (isDone(t, ym, OPS) && !f ? pl : f) : pl);
        }, 0), 0);
    }
    const pctAmount = (P, OPS, pct, mode) => Math.round(pctBase(P, OPS, mode) * num(pct) / 100);
    // Пересчитывает суммы задач с процентом. Закрытые задачи не трогает; если доходов пока нет — оставляет как есть.
    function applyPct(P, OPS) {
        let changed = false;
        const base = { plan: pctBase(P, OPS, "plan"), fact: pctBase(P, OPS, "fact") };
        P.sections.forEach(s => s.tasks.forEach(t => {
            if (!(t.pct > 0) || isDone(t, P.ym, OPS)) return;
            const b = base[t.pctBase === "fact" ? "fact" : "plan"];
            if (b <= 0) return;
            const v = Math.round(b * t.pct / 100);
            if (num(t.plan) !== v) { t.plan = v; changed = true; }
        }));
        return changed;
    }

    global.Plan = { MONTHS, cleanMonth, pctBase, pctAmount, applyPct, num, isIncSec, ymFromLabel, addMonth, monthLabel, blankPlan, isIncTask, linkedCount, isAuto, factOf, isDone, totals, stats, carryPreview, carryIn, applyRecurring,
        potWalletInfo, detectSrc, smartSrc, parseLine, parseTaskText, parseChecklist, carryTask, carryOver };
})(typeof window !== "undefined" ? window : globalThis);
