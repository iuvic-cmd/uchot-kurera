/**
 * plan.js — логика страницы «План»: итоги месяца, фонды (кошельки), % от дохода, создание месяца, разбор чек-листа.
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
    function totals(P) {
        let plan = 0, fact = 0, left = 0, incPlan = 0, incFact = 0, hasInc = false, hasFund = false, saved = 0, pocketOut = 0;
        P.sections.forEach(sec => {
            const inc = isIncSec(sec), fund = isFundSec(sec), pf = secPayFrom(P, sec);
            if (inc) hasInc = true;
            if (fund) hasFund = true;
            sec.tasks.forEach(t => {
                const p = num(t.plan), f = isDone(t) ? p : 0;
                if (inc) { incPlan += p; incFact += f; return; }
                if (fund) { if (taskKind(t) === "in" && t.who !== "other") saved += f; return; }
                plan += p; fact += f;
                if (!isDone(t)) left += p;
                if (!pf) pocketOut += f;
            });
        });
        return { plan, fact, left, hasInc, hasFund, incPlan, incFact, balance: incPlan - plan,
            mine: { in: incFact, out: pocketOut, saved }, funds: fundList(P) };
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

    global.Plan = { MONTHS, num, addMonth, monthLabel, blankPlan, isIncSec, isFundSec, isExpSec, isDone, taskKind, secPayFrom,
        pctBase, applyPct, fundList, totals, stats, buildMonth, parseLine, parseTaskText, parseChecklist };
})(typeof window !== "undefined" ? window : globalThis);
