// Запуск: node tests/run.js   (нужен только node, без зависимостей)
const assert = require("assert");
const { load, seed } = require("./env");

let passed = 0, failed = 0;
const pending = [];
function atest(name, fn) {
    pending.push(fn().then(() => { passed++; console.log("  ✓ " + name); },
        e => { failed++; console.log("  ✗ " + name + "\n      " + String(e.message).split("\n").join("\n      ")); }));
}
function test(name, fn) {
    try { fn(); passed++; console.log("  ✓ " + name); }
    catch (e) { failed++; console.log("  ✗ " + name + "\n      " + String(e.message).split("\n").join("\n      ")); }
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, (msg || "") + " ожидалось " + b + ", получено " + a);
// детерминированный генератор случайных чисел
function rng(seedN) { let s = seedN >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------- Деньги: базовые операции ----------
console.log("FinanceAPI");
test("трата и доход меняют баланс, отмена возвращает", () => {
    const e = load(); const api = e.win.FinanceAPI, St = e.win.State;
    api.receive({ wallet: "Наличные", amount: 1000, category: "Прочее" });
    const id = api.spend({ wallet: "Наличные", amount: 250.5, category: "Продукты" });
    near(St.getWallets()["Наличные"], 749.5);
    api.undo(id);
    near(St.getWallets()["Наличные"], 1000);
});
test("нельзя потратить больше, чем есть", () => {
    const e = load();
    assert.throws(() => e.win.FinanceAPI.spend({ wallet: "Наличные", amount: 5, category: "Прочее" }), /Недостаточно/);
});
test("перевод и конвертация", () => {
    const e = load(), api = e.win.FinanceAPI, St = e.win.State;
    api.receive({ wallet: "Наличные", amount: 1000, category: "Прочее" });
    api.transfer({ fromWallet: "Наличные", toWallet: "Карта", amount: 300 });
    near(St.getWallets()["Карта"], 300);
    api.walletAdd({ name: "USD", currency: "USD", rate: 17.5 });
    api.convert({ fromWallet: "Наличные", toWallet: "USD", amount: 175, received: 10 });
    near(St.getWallets()["USD"], 10); near(St.getWallets()["Наличные"], 525);
    assert.strictEqual(e.run("Integrity.check().issues.filter(i=>i.code==='wallet').length"), 0);
});

// ---------- Случайный прогон: баланс всегда сходится с журналом ----------
console.log("Случайные операции (баланс кошельков = журнал)");
function fuzz(seedN, steps) {
    const e = load(), api = e.win.FinanceAPI, St = e.win.State, AS = e.win.AppStorage, R = rng(seedN);
    api.walletAdd({ name: "Копилка" }); api.walletAdd({ name: "USD", currency: "USD", rate: 17.5 });
    AS.set("kartki", [{ id: 1, nazvanie: "Кредитка", limit: 20000, dolg: 5000, stavka: 9, den: 25, min: 500, koshel: "Карта", posl: "" }]);
    AS.set("kredity", [{ id: 1, nazvanie: "Кредит", plat: 1000, den: 10, stavka: 12, ostatok: 30000, koshel: "Карта", posl: "" }]);
    AS.set("lombard", [{ id: 1, nazvanie: "Займ", summa: 8000, ostatok: 8000 }]);
    AS.set("celi", { "Отпуск": { cel: 10000, nakopleno: 0, koshel: "Копилка" } });
    api.receive({ wallet: "Наличные", amount: 20000, category: "Зарплата" });
    api.receive({ wallet: "Карта", amount: 20000, category: "Зарплата" });
    const W = ["Наличные", "Карта", "Копилка"], opIds = [], stats = { ok: 0, err: 0, undo: 0 };
    const pick = a => a[Math.floor(R() * a.length)], amt = () => Math.round((R() * 900 + 1) * 100) / 100;
    const day = () => "2026-12-" + String(1 + Math.floor(R() * 28)).padStart(2, "0");
    const actions = [
        () => api.spend({ date: day(), wallet: pick(W), amount: amt(), category: pick(["Продукты", "Кафе", "Транспорт"]) }),
        () => api.receive({ date: day(), wallet: pick(W), amount: amt(), category: pick(["Подарки", "Прочее"]) }),
        () => api.transfer({ fromWallet: pick(W), toWallet: pick(W), amount: amt() }),
        () => api.convert({ fromWallet: pick(W), toWallet: "USD", amount: amt(), received: Math.round(R() * 50 * 100) / 100 + 1 }),
        () => api.convert({ fromWallet: "USD", toWallet: pick(W), amount: amt() / 50, received: amt() }),
        () => api.adjust({ wallet: pick(W), actual: Math.round(R() * 5000 * 100) / 100 }),
        () => api.payCard({ wallet: pick(W), cardId: 1, amount: amt() }),
        () => api.cardBuy({ cardId: 1, category: "Продукты", amount: amt() }),
        () => api.cardFee({ cardId: 1, amount: amt() / 10 }),
        () => api.cardCash({ cardId: 1, wallet: pick(W), amount: amt() }),
        () => api.payCredit({ creditId: 1, wallet: pick(W), amount: amt() }),
        () => api.payLombard({ wallet: pick(W), amount: amt(), mode: pick(["interest", "full"]) }),
        () => api.debtNew({ borrowed: R() < 0.5, person: "Иван", wallet: pick(W), amount: amt() }),
        () => { const d = (AS.get("dolgi", []) || []).filter(x => x.ostatok > 0); if (!d.length) throw new Error("нет долгов"); const x = pick(d); return api.debtPay({ debtId: x.id, wallet: pick(W), amount: Math.min(x.ostatok, amt()) }); },
        () => api.goalMove({ goal: "Отпуск", inn: R() < 0.6, wallet: pick(["Наличные", "Карта"]), amount: amt() })
    ];
    for (let i = 0; i < steps; i++) {
        try {
            if (opIds.length && R() < 0.25) { const id = opIds.splice(Math.floor(R() * opIds.length), 1)[0]; if (api.undo(id)) stats.undo++; }
            else { const id = pick(actions)(); if (id != null) opIds.push(id); stats.ok++; }
        } catch (err) { stats.err++; }
        const chk = e.run("Integrity.check()");
        const bad = chk.issues.filter(x => x.level === "error");
        if (bad.length) throw new Error("шаг " + i + ", seed " + seedN + ": " + bad.map(x => x.title + " — " + x.detail).join("; "));
    }
    return stats;
}
[1, 2, 3, 4, 5].forEach(sd => test("seed " + sd + ": 250 случайных операций и отмен", () => { const s = fuzz(sd, 250); assert.ok(s.ok > 50, "слишком мало успешных операций: " + JSON.stringify(s)); }));

// ---------- Зарплата по периодам ----------
console.log("Зарплата (периоды, налог)");
function salaryEnv() {
    const e = load("2026-12-01"), St = e.win.State;
    const days = {};
    days["2026-11-03"] = { type: "work", night: 1, ap: 1, total: 100 };
    days["2026-11-15"] = { type: "work", night: 0, ap: 0, total: 200 };   // последний день 1-го периода
    days["2026-11-16"] = { type: "work", night: 0, ap: 0, total: 300 };   // первый день 2-го
    days["2026-11-30"] = { type: "work", night: 0, ap: 0, total: 50 };
    St.setDays(days);
    return e;
}
test("граница периодов: 15-е в первом, 16-е во втором", () => {
    const s = salaryEnv().run("Calc.salary('2026-11')");
    assert.deepStrictEqual([s.periods[0].accrued, s.periods[1].accrued, s.accrued], [300, 350, 650]);
    assert.strictEqual(s.periods[0].to, 15); assert.strictEqual(s.periods[1].to, 30);
});
test("карта + нал, закрытие периода → налог = недостача", () => {
    const e = salaryEnv(), api = e.win.FinanceAPI;
    api.receive({ wallet: "Карта", amount: 200, category: "Зарплата", ref: { t: "salary", ym: "2026-11", p: 1, kind: "card" } });
    let s = e.run("Calc.salary('2026-11')");
    near(s.periods[0].due, 100); near(s.periods[0].tax, 0);
    api.receive({ wallet: "Наличные", amount: 80, category: "Зарплата", ref: { t: "salary", ym: "2026-11", p: 1, kind: "cash" } });
    e.run("Calc.setSalaryPeriodClosed('2026-11',1,true)");
    s = e.run("Calc.salary('2026-11')");
    near(s.periods[0].tax, 20); near(s.periods[0].due, 0); near(s.periods[0].card, 200); near(s.periods[0].cash, 80);
    near(s.due, 350, "2-й период остаётся к получению");
    near(e.run("Calc.month('2026-11').salaryTax"), 20);
});
test("старые получения без периода засчитываются сначала в 1-й период", () => {
    const e = salaryEnv();
    e.win.FinanceAPI.receive({ wallet: "Карта", amount: 400, category: "Зарплата", ref: { t: "salary", ym: "2026-11" } });
    const s = e.run("Calc.salary('2026-11')");
    near(s.periods[0].received, 300); near(s.periods[1].received, 100);
});
test("перенос получения в другой месяц: суммы и кошельки не меняются, периоды пересчитываются", () => {
    const e = salaryEnv(), api = e.win.FinanceAPI, St = e.win.State;
    const id = api.receive({ wallet: "Карта", amount: 300, category: "Зарплата", ref: { t: "salary", ym: "2026-12", p: 1, kind: "card" } });
    near(e.run("Calc.salary('2026-11')").periods[0].received, 0);
    const bal = St.getWallets()["Карта"];
    api.retagSalary(id, "2026-11");
    near(St.getWallets()["Карта"], bal);
    near(e.run("Calc.salary('2026-11')").periods[0].received, 300);
    near(e.run("Calc.salary('2026-12')").received, 0);
    assert.strictEqual(e.run("Integrity.check().errors"), 0);
    assert.throws(() => api.retagSalary(id, "2026/11"), /ГГГГ-ММ/);
    api.undo(id); near(St.getWallets()["Карта"], bal - 300);      // отмена работает и после переноса
});
test("чистый после налога = чистый − налог", () => {
    const e = salaryEnv(), api = e.win.FinanceAPI;
    api.receive({ wallet: "Карта", amount: 200, category: "Зарплата", ref: { t: "salary", ym: "2026-11", p: 1, kind: "card" } });
    api.receive({ wallet: "Наличные", amount: 80, category: "Зарплата", ref: { t: "salary", ym: "2026-11", p: 1, kind: "cash" } });
    e.run("Calc.setSalaryPeriodClosed('2026-11',1,true)");
    const M = e.run("Calc.month('2026-11')");
    near(M.salaryTax, 20); near(M.netAfterTax, M.net - 20);
});
test("закрытый месяц целиком: остаток 0", () => {
    const e = salaryEnv(); e.run("Calc.setSalaryClosed('2026-11', true)");
    near(e.run("Calc.salary('2026-11')").due, 0);
});

// ---------- План и тариф ----------
console.log("План, тариф");
test("в план месяца не входят блоки доходов", () => {
    const e = load("2026-12-01");
    e.win.AppStorage.set("plans", { "2026-12": { sections: [
        { key: "a", income: true, tasks: [{ id: "i1", title: "ЗП", plan: 1000, fact: 0, src: "manual" }] },
        { key: "b", tasks: [{ id: "t1", title: "Газ", plan: 300, fact: 100, src: "manual" }] }] } });
    const P = e.run("Calc.planSummary('2026-12')");
    assert.deepStrictEqual([P.plan, P.fact, P.left, P.count], [300, 100, 200, 1]);
});
test("тариф по датам", () => {
    const e = load();
    e.win.State.setTariff([{ from: "2026-01-01", night: 74, ap: 54 }, { from: "2026-08-31", night: 73, ap: 54 }]);
    assert.strictEqual(e.run("Tariff.getForDate('2026-08-30').night"), 74);
    assert.strictEqual(e.run("Tariff.getForDate('2026-08-31').night"), 73);
    near(e.run("Tariff.calcTotal('2026-09-01', 2, 3)"), 2 * 73 + 3 * 54);
});

// ---------- Копия и импорт ----------
console.log("Резервная копия");
function tricky() {
    const e = load(), api = e.win.FinanceAPI;
    api.receive({ wallet: "Наличные", amount: 5000, category: "Зарплата", note: "Иван's \"тест\"\nвторая строка\\слэш\tтаб 🛵" });
    api.spend({ wallet: "Наличные", amount: 12.34, category: "Кафе", note: "None True False ' \\ ," });
    e.win.AppStorage.set("plans", { "2026-12": { goal: "line1\nline2", sections: [{ key: "k", tasks: [{ id: "x", plan: 1.5, done: true, fact: null }] }] } });
    e.win.AppStorage.set("flags", { a: true, b: false, c: null, d: [1, 2.5, "x"], e: "" });
    e.win.State.setDays({ "2026-12-01": { type: "work", night: 1, ap: 2, total: 182, note: "заметка 'с кавычками'" } });
    return e;
}
["py", "json"].forEach(fmt => test("экспорт → импорт без потерь (" + fmt + ")", () => {
    const a = tricky(), text = a.win.Backup.build(fmt).text;
    const b = load(); const n = seed(b, text);
    assert.ok(n >= 4, "ключей: " + n);
    const strip = o => { const x = JSON.parse(JSON.stringify(o)); delete x.last_backup; return x; };
    const A = {}, B = {};
    a.win.AppStorage.keys().forEach(k => { A[k] = a.win.AppStorage.get(k); });
    b.win.AppStorage.keys().forEach(k => { B[k] = b.win.AppStorage.get(k); });
    delete A.schema; delete B.schema;
    assert.deepStrictEqual(strip(B), strip(A));
}));
test("старый формат «Финансов» (kohelki/istorija) разбирается", () => {
    const e = load();
    const txt = "# >>> ДАННЫЕ НАЧАЛО\nkohelki = {'Наличные':10}\nistorija = []\nkat_trat = ['А']\nkat_dohodov = ['Б']\n";
    const r = e.win.Backup.parse(txt);
    assert.ok(r.legacy);
    assert.strictEqual(JSON.stringify(r.data["uchot.v2.wallets"]), JSON.stringify({ "Наличные": 10 }));
    assert.strictEqual(JSON.stringify(r.data["uchot.v2.categories"]), JSON.stringify({ expense: ["А"], income: ["Б"] }));
});
test("снимок и откат возвращают данные", () => {
    const e = tricky(), B = e.win.Backup, AS = e.win.AppStorage;
    assert.strictEqual(B.snapshot(), true);
    const before = JSON.stringify(AS.get("ops"));
    AS.set("ops", []);
    B.restoreSnapshot();
    assert.strictEqual(JSON.stringify(AS.get("ops")), before);
});

// ---------- Проверка целостности ----------
console.log("Integrity");
test("чистые данные: расхождений нет", () => {
    const e = tricky(); const r = e.run("Integrity.check()");
    assert.strictEqual(r.errors, 0, JSON.stringify(r.issues));
});
test("ловит расхождение баланса, 'принять как исходные' его гасит и ловит новые", () => {
    const e = tricky(), St = e.win.State;
    const w = St.getWallets(); w["Наличные"] += 5; St.setWallets(w);
    let r = e.run("Integrity.check()");
    assert.strictEqual(r.issues.filter(i => i.code === "wallet").length, 1);
    e.run("Integrity.fix('base')");
    assert.strictEqual(e.run("Integrity.check().errors"), 0);
    const w2 = St.getWallets(); w2["Наличные"] += 1; St.setWallets(w2);
    assert.strictEqual(e.run("Integrity.check().issues.filter(i=>i.code==='wallet').length"), 1);
});
test("ловит дубли номеров и неверную сумму", () => {
    const e = tricky(), St = e.win.State, ops = St.getOps();
    ops.push(Object.assign({}, ops[0]));
    ops.push({ id: 999, data: "2026-12-01 10:00", tip: "Трата", summa: 0, koshel: "Наличные", kat: "Х" });
    St.setOps(ops);
    const codes = e.run("Integrity.check().issues.map(i=>i.code)");
    assert.ok(codes.includes("ops-dup") && codes.includes("ops-sum"), codes.join());
});
test("сумма дня не совпадает с тарифом — предупреждение с подсказкой, без автоправки", () => {
    const e = load(); e.win.State.setDays({ "2026-08-01": { type: "work", night: 4, ap: 28, total: 1808 } }); // тариф по умолчанию 74/54: 1808 верно
    assert.ok(!e.run("Integrity.check().issues.some(i=>i.code==='days')"));
    e.win.State.setTariff([{ from: "2026-05-05", night: 73, ap: 54 }]);
    const i = e.run("Integrity.check().issues.find(i=>i.code==='days')");
    assert.ok(i && /74/.test(i.detail) && i.fix === null, JSON.stringify(i));
});

// ---------- Миграции ----------
console.log("Миграции");
test("v1: старые операции приводятся к новому формату, повторный запуск ничего не ломает", () => {
    const e = load(), St = e.win.State;
    St.setOps([{ id: 1, kind: "expense", amount: -20, date: "2026-01-02", cat: "Кафе", wallet: "Наличные" }, { id: 2, kind: "income", amount: 50, date: "2026-01-03", cat: "Прочее", wallet: "Наличные" }]);
    e.run("Schema.run()");
    const a = JSON.stringify(St.getOps());
    assert.strictEqual(St.getOps()[0].tip, "Трата"); near(St.getOps()[0].summa, 20);
    e.run("Schema.run()");
    assert.strictEqual(JSON.stringify(St.getOps()), a);
});

test("v4: мёртвые ключи удаляются, бюджет после v3 сохраняется в budgets_m", () => {
    const e = load("2026-12-01"), AS = e.win.AppStorage;
    ["traty", "dohody", "debts", "goals"].forEach(k => AS.set(k, k === "debts" || k === "goals" ? [] : { "А": 5 }));
    AS.set("byudzhety", { "Кафе": 300 }); AS.set("budget_cfg", { salary: 5000, extra: 0, save: 0 });
    e.run("Schema.run()");
    ["traty", "dohody", "debts", "goals", "byudzhety", "budget_cfg"].forEach(k => assert.ok(!AS.has(k), k));
    assert.strictEqual(AS.get("budgets_m")["2027-01"].limits["Кафе"], 300);
    assert.ok(AS.has("backup_budget_pre_v3"));
    assert.strictEqual(AS.get("schema"), 6);
});

// ---------- Бюджет: задачи из Плана в платежах ----------
console.log("Бюджет и задачи Плана");
function budgetEnv(extraCfg) {
    const e = load("2026-12-03"), AS = e.win.AppStorage, St = e.win.State;
    AS.set("kredity", [{ id: 1, nazvanie: "Viktoria", plat: 1500, den: 10, stavka: 12, ostatok: 30000, koshel: "Карта", posl: "" }]);
    AS.set("budgets_m", { "2026-12": { limits: { "Топливо": 800 }, notes: {}, cfg: Object.assign({ salary: 20000, extra: 0, save: 0, salMode: "avg", extraMode: "none" }, extraCfg || {}) } });
    const T = (id, title, plan, o) => Object.assign({ id, title, plan, fact: 0, done: false, src: "manual" }, o || {});
    AS.set("plans", { "2026-12": { month: "Декабрь 2026", ym: "2026-12", goal: "", checkpoint: "", sections: [
        { key: "inc", title: "Доходы", income: true, tasks: [T("i1", "Зарплата", 9999)] },
        { key: "debts", title: "Шаг 3. Отдаем долги", tasks: [T("d1", "Славик", 3000, { src: "debt:Славик" }), T("d2", "Сырбу", 4300, { src: "debt:Сырбу" }), T("d3", "Готово", 700, { done: true })] },
        { key: "other", title: "Прочее", tasks: [T("o1", "Страховка", 500),
            T("f1", "🏛 Кредит: Viktoria", 1500, { src: "credit:Viktoria", fin: true }),
            T("f2", "Кредит Х вручную", 900, { src: "credit" }),
            T("c1", "Бензин", 600, { src: "cat:Топлив" })] }] } });
    St.setOps([{ id: 1, data: "2026-12-02 10:00", tip: "Долг", napr: "вернул я", kat: "Славик", summa: 1000, koshel: "Наличные" }]);
    return e;
}
test("по умолчанию выключено: платежи как раньше, задачи Плана не учитываются", () => {
    const e = budgetEnv(), B = e.run("Calc.budget('2026-12')");
    assert.strictEqual(B.cfg.planTasks, false); assert.strictEqual(B.planItems.length, 0); near(B.planSum, 0);
    near(B.fixedPlan, 1500);                                            // только кредит из «Финансов»
    near(B.free, 20000 - 1500 - 800);
});
test("включено: прибавляется остаток незакрытых задач, без дублей с кредитами и лимитами", () => {
    const e = budgetEnv({ planTasks: true }), B = e.run("Calc.budget('2026-12')");
    // Славик 3000−1000 (уже отдано) + Сырбу 4300 + Страховка 500 = 6800; доходы, выполненное, fin, credit и cat:Топлив (есть лимит) — не считаются
    near(B.planSum, 6800); assert.strictEqual(B.planItems.length, 3); assert.strictEqual(B.planSkipped.length, 3);
    assert.strictEqual(B.planItems.map(x => x.title).sort().join(), "Славик,Страховка,Сырбу");
    near(B.planItems.find(x => x.title === "Славик").left, 2000);
    near(B.fixedPlan, 1500 + 6800); near(B.free, 20000 - 1500 - 6800 - 800);
});
test("включено, но на «Бензин» лимита нет — задача считается (не внутри лимита)", () => {
    const e = budgetEnv({ planTasks: true });
    e.win.AppStorage.set("budgets_m", { "2026-12": { limits: {}, notes: {}, cfg: { salary: 20000, extra: 0, save: 0, salMode: "avg", extraMode: "none", planTasks: true } } });
    const B = e.run("Calc.budget('2026-12')");
    near(B.planSum, 6800 + 600); assert.strictEqual(B.planSkipped.length, 2);
});
test("нет плана на месяц или нет открытых задач — сумма 0, ошибок нет", () => {
    const e = budgetEnv({ planTasks: true }); e.win.AppStorage.set("plans", {});
    const B = e.run("Calc.budget('2026-12')"); near(B.planSum, 0); assert.strictEqual(B.planItems.length, 0); near(B.fixedPlan, 1500);
});
test("флаг хранится через FinanceAPI, не сбрасывается правкой других параметров и копируется в новый месяц", () => {
    const e = budgetEnv(), api = e.win.FinanceAPI;
    api.budgetConfigSet({ planTasks: true }, "2026-12");
    assert.strictEqual(e.run("Calc.budgetCfg('2026-12').planTasks"), true);
    api.budgetConfigSet({ save: 500 }, "2026-12");                        // другое поле — флаг остаётся
    assert.strictEqual(e.run("Calc.budgetCfg('2026-12').planTasks"), true); near(e.run("Calc.budgetCfg('2026-12').save"), 500);
    api.budgetCreate("2027-01", "2026-12");
    assert.strictEqual(e.run("Calc.budgetCfg('2027-01').planTasks"), true);
    api.budgetConfigSet({ planTasks: false }, "2026-12");
    assert.strictEqual(e.run("Calc.budgetCfg('2026-12').planTasks"), false);
    // старый бюджет без поля = выключено
    const BM = e.win.AppStorage.get("budgets_m"); delete BM["2026-12"].cfg.planTasks; e.win.AppStorage.set("budgets_m", BM);
    assert.strictEqual(e.run("Calc.budgetCfg('2026-12').planTasks"), false);
});

test("ручное решение по задаче: «учитывать» возвращает пропущенную, «не учитывать» исключает; причины пропуска видны", () => {
    const e = budgetEnv({ planTasks: true }), api = e.win.FinanceAPI;
    let B = e.run("Calc.budget('2026-12')");
    assert.ok(B.planSkipped.every(x => x.why && x.why.length > 3));
    assert.ok(B.planSkipped.some(x => /внутри лимита «Топливо»/.test(x.why)));
    api.planTaskBudget("2026-12", "c1", "on");                    // «Бензин» под лимитом — учесть всё равно
    B = e.run("Calc.budget('2026-12')");
    near(B.planSum, 6800 + 600); assert.ok(B.planItems.find(x => x.title === "Бензин").forced);
    api.planTaskBudget("2026-12", "o1", "off");                   // «Страховка» — не учитывать
    B = e.run("Calc.budget('2026-12')");
    near(B.planSum, 6300 + 600); assert.ok(B.planSkipped.find(x => x.title === "Страховка").manual);
    api.planTaskBudget("2026-12", "o1", null);                    // вернуть автоматику
    near(e.run("Calc.budget('2026-12').planSum"), 6800 + 600);
    assert.throws(() => api.planTaskBudget("2026-12", "нет", "on"), /не найдена/);
    assert.throws(() => api.planTaskBudget("2026-12", "o1", "x"), /Неизвестный/);
    assert.throws(() => api.planTaskBudget("2030-01", "o1", "on"), /Плана на этот месяц нет/);
});
test("«Можно в день»: при включённой настройке не больше, чем остаётся после платежей; при выключенной — как раньше", () => {
    const mk = on => { const e = budgetEnv({ planTasks: on, salary: 12000 }); return e.run("Calc.budget('2026-12')"); };
    const off = mk(false), on = mk(true);
    near(off.perDay, off.varLeft / off.daysLeft); assert.strictEqual(off.dayCapped, false);          // старое поведение
    // доход 12000 − платежи (1500 + 6800) − 0 − потрачено(0 по категориям) = 3700 < лимитов 800? нет: 3700 > 800 → без ограничения
    assert.strictEqual(on.dayCapped, false); near(on.perDay, on.varLeft / on.daysLeft);
    // доход меньше платежей и лимитов: остаётся 12000−8300 = 3700; поднимаем лимиты до 5000 → ограничение
    const e = budgetEnv({ planTasks: true, salary: 12000 });
    e.win.AppStorage.set("budgets_m", { "2026-12": { limits: { "Топливо": 5000 }, notes: {}, cfg: { salary: 12000, extra: 0, save: 0, salMode: "avg", extraMode: "none", planTasks: true } } });
    const c = e.run("Calc.budget('2026-12')");
    assert.strictEqual(c.dayCapped, true); near(c.availLeft, 12000 - 1500 - 6800 - 600 * 0); near(c.perDay, c.availLeft / c.daysLeft); assert.ok(c.perDay < c.perDayBase);
    // платежи больше дохода: на день 0
    e.win.AppStorage.set("budgets_m", { "2026-12": { limits: { "Топливо": 800 }, notes: {}, cfg: { salary: 3000, extra: 0, save: 0, salMode: "avg", extraMode: "none", planTasks: true } } });
    near(e.run("Calc.budget('2026-12').perDay"), 0);
});

// ---------- Общие помощники форм ----------
console.log("UI-помощники");
test("метка даты операции: сегодня/пусто → null, другой день → дата + текущее время", () => {
    const e = load("2026-12-03"), U = e.win.UI;
    assert.strictEqual(U.date.stamp(""), null);
    assert.strictEqual(U.date.stamp("2026-12-03"), null);
    assert.ok(/^2026-12-01 \d\d:\d\d$/.test(U.date.stamp("2026-12-01")));
});
test("варианты «В план месяца»: авто + прошлый … +2 месяца, учёт выбранного вне диапазона", () => {
    const e = load("2026-12-03"), U = e.win.UI;
    const o = U.planMonthOptions();
    assert.strictEqual(o.map(x => x[0]).join(), ",2026-11,2026-12,2027-01,2027-02");
    assert.strictEqual(o[2][1], "2026-12 · Декабрь");
    assert.strictEqual(U.planMonthOptions("2026-05").slice(-1)[0][0], "2026-05");
    assert.strictEqual(U.planMonthOptions("2027-01").length, 5);
});

// ---------- Отчёты ----------
console.log("Отчёты (Report)");
function reportEnv() {
    const e = load("2026-12-10"), St = e.win.State;
    const days = {
        "2026-11-05": { type: "work", night: 5, ap: 5, total: 600 }, "2026-12-01": { type: "work", night: 2, ap: 0, total: 200 },
        "2026-12-02": { type: "short", night: 1, ap: 0, total: 100 }, "2026-12-03": { type: "work", night: 3, ap: 1, total: 400 },
        "2026-12-20": { type: "work", night: 0, ap: 0, total: 0 } };
    St.setDays(days); return { e, days };
}
test("экономика заказа: КПД, на заказ, на день, подсказка", () => {
    const { e } = reportEnv();
    const M = { salary: 700, totalOrders: 12, workDays: 3, nightSum: 6, apSum: 6, fuelCost: 100, maintCost: 40 };
    const E = e.run("Report.economy(" + JSON.stringify(M) + ")");
    near(E.kpd, 80); near(E.workNet, 560); near(E.netPerOrder, 560 / 12); near(E.netPerDay, 560 / 3); near(E.avgOrder, 700 / 12);
    assert.strictEqual(E.mix.nightPct, 50); assert.ok(/Отличный/.test(E.tips));
    const E0 = e.run("Report.economy({salary:0,totalOrders:0,workDays:0,nightSum:0,apSum:0,fuelCost:0,maintCost:0})");
    assert.strictEqual(E0.mix, null); assert.strictEqual(E0.tips, "—"); near(E0.kpd, 0);
    assert.ok(/Низкий/.test(e.run("Report.economy({salary:100,totalOrders:1,workDays:1,nightSum:1,apSum:0,fuelCost:80,maintCost:0})").tips));
});
test("заработок по месяцам: только до текущего, пустые пропускаются, текущий с записями всегда", () => {
    const { e } = reportEnv();
    const r = e.run("Report.monthlyTotals(State.getDays(), '2026-12', 6)");
    assert.strictEqual(r.keys.join(), "2026-11,2026-12"); assert.strictEqual(r.values.join(), "600,700");
    assert.strictEqual(e.run("Report.monthlyTotals({'2027-01-02':{total:5}}, '2026-12', 6).keys.join()"), "");   // будущие месяцы отбрасываются
    assert.strictEqual(e.run("Report.monthlyTotals({'2026-12-02':{total:0}}, '2026-12', 6).keys.join()"), "2026-12");  // текущий — даже с нулём
});
test("типы дней и топ дней", () => {
    const { e } = reportEnv();
    const keys = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-20"];
    const c = e.run("Report.typeCounts(State.getDays(), " + JSON.stringify(keys) + ")");
    assert.strictEqual(c.work, 2); assert.strictEqual(c.short, 1);          // день без заказов и суммы не считается
    assert.strictEqual(e.run("Report.topDays(State.getDays(), " + JSON.stringify(keys) + ", 2).map(d=>d.date).join()"), "2026-12-03,2026-12-01");
});
test("прогноз: по среднему и по типам дней", () => {
    const { e, days } = reportEnv();
    const M = e.run("Calc.month('2026-12')");
    const F = e.run("Report.forecast('2026-12', Calc.month('2026-12'), State.getDays(), new Date())");
    assert.strictEqual(F.passedDays, 10); assert.strictEqual(F.daysInMonth, 31); near(F.salary, 700);
    near(F.byAvg, 700 + 70 * 21);                       // 70 в день × 21 оставшийся день
    assert.ok(F.byType > 700);
    // прошлый месяц: все дни прошли, прогноз = факт; будущий: 0 прошедших
    assert.strictEqual(e.run("Report.forecast('2026-11', Calc.month('2026-11'), State.getDays(), new Date()).passedDays"), 30);
    near(e.run("Report.forecast('2026-11', Calc.month('2026-11'), State.getDays(), new Date()).byAvg"), 600);
    assert.strictEqual(e.run("Report.forecast('2027-02', Calc.month('2027-02'), State.getDays(), new Date()).passedDays"), 0);
});
test("категории расходов по убыванию и пометка начала журнала", () => {
    const { e } = reportEnv();
    const r = e.run("Report.categoryTotals([{cat:'А',amount:-10},{cat:'Б',amount:-30},{amount:-5},{cat:'А',amount:-15}])");
    assert.strictEqual(JSON.stringify(r.list), JSON.stringify([["Б", 30], ["А", 25], ["Без категории", 5]])); near(r.total, 60);
    const ops = [{ data: "2026-11-15 10:00" }, { data: "2026-12-01 09:00" }];
    assert.strictEqual(e.run("Report.journalNote('2026-10', " + JSON.stringify(ops) + ").kind"), "before");
    assert.strictEqual(e.run("Report.journalNote('2026-11', " + JSON.stringify(ops) + ").kind"), "partial");
    assert.strictEqual(e.run("Report.journalNote('2026-12', " + JSON.stringify(ops) + ").kind"), null);
    assert.strictEqual(e.run("Report.journalNote('2026-12', []).kind"), null);
});

// ---------- Скутер ----------
console.log("Скутер (Scooter)");
test("addMonths: день обрезается по длине месяца, переход через год", () => {
    const S = load().win.Scooter;
    assert.strictEqual(S.addMonths("2026-01-31", 1), "2026-02-28");
    assert.strictEqual(S.addMonths("2028-01-31", 1), "2028-02-29");
    assert.strictEqual(S.addMonths("2026-11-15", 3), "2027-02-15");
    assert.strictEqual(S.addMonths("2026-03-31", -1), "2026-02-28");
});
test("calcDue: по пробегу и по сроку, первая замена, просрочка", () => {
    const S = load().win.Scooter, c = { interval: 3000 };
    // после замены на 10000 км, интервал 3000, сейчас 11000 → осталось 2000
    let d = S.calcDue(c, { lastKm: 10000, lastDate: "2026-06-01" }, { currentKm: 11000, startKm: 0 }, "2026-12-03");
    assert.strictEqual(d.kmLeft, 2000); assert.strictEqual(d.nextKm, 13000); assert.strictEqual(d.overdue, false); assert.strictEqual(d.first, false);
    near(d.frac, 1000 / 3000);
    // просрочка по км
    d = S.calcDue(c, { lastKm: 10000, lastDate: "2026-06-01" }, { currentKm: 13500, startKm: 0 }, "2026-12-03");
    assert.strictEqual(d.overdue, true); assert.ok(/просрочено на 500 км/.test(S.dueText(d, x => x)));
    // по сроку: каждые 6 мес. с 2026-06-01 → 2026-12-01, сегодня 12-03 → срок вышел
    d = S.calcDue(c, { lastKm: 10000, lastDate: "2026-06-01", intervalMonths: 6 }, { currentKm: 10100, startKm: 0 }, "2026-12-03");
    assert.strictEqual(d.nextDate, "2026-12-01"); assert.strictEqual(d.overdue, true); assert.ok(/срок вышел/.test(S.dueText(d, x => x)));
    // первая замена по данным покупки; без интервалов — «не задано»
    d = S.calcDue(c, { firstKm: 1000 }, { currentKm: 400, startKm: 0, purchaseDate: "2026-01-01" }, "2026-12-03");
    assert.strictEqual(d.first, true); assert.strictEqual(d.kmLeft, 600); assert.ok(/^Первая замена: /.test(S.dueText(d, x => x)));
    d = S.calcDue(c, {}, { currentKm: 400, startKm: 0 }, "2026-12-03");
    assert.strictEqual(d.configured, false); assert.ok(/Не задано/.test(S.dueText(d, x => x)));
    assert.ok(d.frac >= 0 && d.frac <= 1);
});
test("fuelStats: за месяц, от точки отсчёта, с покупки", () => {
    const S = load().win.Scooter;
    const fuels = [{ date: "2026-11-05", liters: 5, total: 150 }, { date: "2026-11-20", liters: 5, amount: 100 }, { date: "2026-12-01", liters: 4, total: 120 }];
    const deltas = [{ date: "2026-11-10", km: 100 }, { date: "2026-11-25", km: 100 }, { date: "2026-12-01", km: 50 }];
    const sc = raw => ({ currentKm: 1000, startKm: 400, raw });
    let r = S.fuelStats(sc({ fuelPeriod: "month", fuelMonth: "2026-11" }), fuels, deltas, "2026-12-03");
    near(r.liters, 10); near(r.cost, 250); near(r.km, 200); near(r.l100, 5); near(r.perKm, 1.25); near(r.avgPrice, 25); assert.strictEqual(r.label, "Ноябрь 2026");
    r = S.fuelStats(sc({ fuelPeriod: "base", fuelBase: { date: "2026-11-05" } }), fuels, deltas, "2026-12-03");
    near(r.liters, 9); near(r.km, 250);                 // заправки после 05.11; км с 06.11 по день последней заправки (01.12)
    r = S.fuelStats(sc({ fuelPeriod: "base", fuelBase: { date: "2026-12-01" } }), fuels, deltas, "2026-12-03");
    assert.strictEqual(r.km, 0); assert.ok(/ждём следующую/.test(r.label)); near(r.l100, 0);
    r = S.fuelStats(sc({}), fuels, deltas, "2026-12-03");
    assert.strictEqual(r.p, "all"); near(r.km, 600); near(r.liters, 14);
    r = S.fuelStats(sc({ fuelPeriod: "base", fuelBase: {} }), fuels, deltas, "2026-12-03");
    assert.strictEqual(r.p, "all");                     // точка отсчёта без даты → «с покупки»
});
test("missingDays: рабочие дни за 14 суток без пробега", () => {
    const S = load().win.Scooter;
    const days = { "2026-12-03": { night: 1, ap: 0, total: 70 }, "2026-12-02": { night: 0, ap: 0, total: 0 }, "2026-12-01": { night: 0, ap: 2, total: 0 }, "2026-11-10": { night: 2, ap: 0, total: 100 } };
    const m = S.missingDays(days, [{ date: "2026-12-01" }], "2026-12-03");
    assert.strictEqual(m.join(), "2026-12-03");          // 12-02 пустой, 12-01 уже с пробегом, 11-10 старше 14 суток
});
test("recalcLast: последняя запись истории детали и документа", () => {
    const S = load().win.Scooter;
    const comp = { history: [{ date: "2026-03-01", km: 5000 }, { date: "2026-09-01", km: 9000 }, { date: "2026-06-01", km: 7000 }] };
    S.recalcLast("comp", comp); assert.strictEqual(comp.lastKm, 9000); assert.strictEqual(comp.lastDate, "2026-09-01");
    const doc = { history: [{ date: "2025-01-01", nextDate: "2026-01-01", cost: 100 }, { date: "2026-01-02", nextDate: "2027-01-02", cost: 150 }] };
    S.recalcLast("doc", doc); assert.strictEqual(doc.nextDate, "2027-01-02"); assert.strictEqual(doc.cost, 150);
    const empty = { history: [] }; S.recalcLast("comp", empty); assert.strictEqual(empty.lastKm, 0); assert.strictEqual(empty.lastDate, "");
});

// ---------- План ----------
console.log("План (Plan)");
function planEnv() {
    const e = load("2026-12-03"), St = e.win.State;
    const plan = { month: "Декабрь 2026", ym: "2026-12", goal: "", checkpoint: "", sections: [
        { key: "inc", title: "Доходы", income: true, pot: true, tasks: [{ id: "i1", title: "Зарплата", plan: 5000, fact: 4000 }] },
        { key: "pot", title: "Котёл", pot: true, tasks: [{ id: "p1", title: "Газ", plan: 1000, fact: 300 }, { id: "p2", title: "Свет", plan: 500, fact: 0, done: true }] },
        { key: "my", title: "Мои", tasks: [{ id: "m1", title: "Кафе", plan: 400, fact: 100, offPot: true }, { id: "m2", title: "Ломбард", plan: 800, fact: 0, src: "lombard" }] }] };
    e.win.AppStorage.set("plans", { "2026-12": plan });
    St.setOps([{ id: 1, data: "2026-12-02 10:00", tip: "Ломбард", napr: "платёж", kat: "", summa: 300, koshel: "Наличные" }]);
    return { e, plan };
}
test("итоги: расходы без доходов, остаток, котёл и «мои», совпадает с Calc.planSummary", () => {
    const { e, plan } = planEnv();
    const T = e.run("Plan.totals(State_plan(), Calc.planOps())".replace("State_plan()", "AppStorage.get('plans')['2026-12']"));
    near(T.plan, 2700); near(T.fact, 300 + 500 + 100 + 300);   // «Свет» закрыт галочкой без факта = оплачен по плану (500) near(T.diff, T.fact - 2700);
    near(T.incPlan, 5000); near(T.incFact, 4000); near(T.offPlan, 400); near(T.balance, 5000 - (2700 - 400));
    near(T.pot.in, 4000); near(T.pot.out, 800); near(T.pot.outPlan, 1500); near(T.mine.in, 0); near(T.mine.out, 300); near(T.mine.outPlan, 800);   // «Кафе» с кредитки (offPot) в «моих» не считается assert.ok(T.hasInc && T.hasPotSection);
    near(T.sections.my.plan, 1200);
    const S = e.run("Calc.planSummary('2026-12')");
    near(S.plan, T.plan); near(S.fact, T.fact); near(S.left, T.left); assert.strictEqual(S.count, 4);
});
test("итоги Plan и Calc.planSummary не расходятся на случайных планах", () => {
    const e = load("2026-12-03"), St = e.win.State, R = rng(99);
    for (let i = 0; i < 60; i++) {
        const tasks = k => Array.from({ length: Math.floor(R() * 5) }, (_, j) => ({ id: "t" + k + j, title: "x", plan: Math.round(R() * 2000), fact: Math.round(R() * 2000), done: R() < .3, src: R() < .3 ? "lombard" : "manual", offPot: R() < .2 }));
        const plan = { ym: "2026-12", sections: [0, 1, 2].map(k => Object.assign({ key: "s" + k, title: "S", tasks: tasks(k) }, R() < .4 ? { income: true } : {})) };
        e.win.AppStorage.set("plans", { "2026-12": plan });
        St.setOps(Array.from({ length: 5 }, (_, j) => ({ id: j + 1, data: "2026-12-0" + (1 + j) + " 10:00", tip: "Ломбард", napr: "платёж", summa: 50 + j, koshel: "Наличные" })));
        const T = e.run("Plan.totals(AppStorage.get('plans')['2026-12'], Calc.planOps())"), S = e.run("Calc.planSummary('2026-12')");
        near(T.plan, S.plan, "plan#" + i); near(T.fact, S.fact, "fact#" + i); near(T.left, S.left, "left#" + i);
    }
});
test("разбор чек-листа: блоки, пункты, суммы, отметки, заметки", () => {
    const Pl = load().win.Plan;
    const r = Pl.parseChecklist("Шаг 1: Дом\n- Газ — 1 080 (по счётчику)\n[x] Свет ~ 300 лей\n2) Интернет: 150\nпросто текст\nШаг 2\n- Кредит — 2000");
    assert.strictEqual(r.sections.length, 2); assert.strictEqual(r.loose.length, 0);
    const t = r.sections[0].tasks;
    assert.strictEqual(JSON.stringify(t.map(x => [x.title, x.plan, x.done, x.note])), JSON.stringify([["Газ", 1080, false, "по счётчику"], ["Свет", 300, true, ""], ["Интернет", 150, false, ""]]));
    assert.strictEqual(r.sections[1].tasks[0].plan, 2000);
    const l = Pl.parseChecklist("Молоко 25\n- Хлеб");
    assert.strictEqual(l.sections.length, 0); assert.strictEqual(l.loose.length, 2); assert.strictEqual(l.loose[1].plan, 0);
});
test("источник по названию: ломбард, кредит, бензин, долги, расходники, категории", () => {
    const Pl = load().win.Plan, ctx = { debts: [{ kto: "Иван" }], categories: ["Коммуналка", "Прочее"], ops: [{ tip: "Трата", kat: "Подарки близким" }] };
    const g = t => Pl.smartSrc(t, ctx);
    assert.strictEqual(g("Платёж по ломбарду"), "lombard"); assert.strictEqual(g("Ломбард"), "lombard");
    assert.strictEqual(g("Кредитка Maib"), "card"); assert.strictEqual(g("Кредит Viktoria"), "credit"); assert.strictEqual(g("Бензин"), "cat:Топлив");
    assert.strictEqual(g("Отдать Ивану"), "debt:Иван"); assert.strictEqual(g("Колодки"), "cat:колодк"); assert.strictEqual(g("Скутер масло"), "cat:масл");
    assert.strictEqual(g("Коммуналка за месяц"), "cat:коммуналка");        // слово из названия категории траты
    assert.strictEqual(g("Подарки близким"), "cat:подарки");                        // категория есть только в журнале
    assert.strictEqual(g("Что-то своё"), "manual");
    assert.strictEqual(g("Прочее"), "manual");
});
test("перенос на новый месяц: невыполненное с остатком, выполненное и автозадачи — нет", () => {
    const { e, plan } = planEnv();
    let k = 0; const nid = () => "n" + (k++), OPS = e.run("Calc.planOps()");
    const next = e.win.Plan.carryOver(plan, "2027-01", true, OPS, nid);
    assert.strictEqual(next.ym, "2027-01"); assert.strictEqual(next.month, "Январь 2027");
    const by = Object.fromEntries(next.sections.map(s => [s.key, s]));
    assert.strictEqual(by.inc.income, true); assert.strictEqual(by.pot.tasks.length, 1);        // «Свет» выполнен — не переносится
    const gas = by.pot.tasks[0]; assert.strictEqual(gas.title, "Газ"); assert.strictEqual(gas.plan, 700); assert.strictEqual(gas.from, "2026-12");   // 1000 − факт 300
    assert.strictEqual(by.my.tasks.find(t => t.title === "Кафе").offPot, true);
    assert.strictEqual(plan.sections[1].tasks[0].carried, true);                                 // в прошлом месяце остаётся пометка
    assert.strictEqual(e.win.Plan.carryOver(plan, "2027-01", false, OPS, nid).sections.every(s => s.tasks.length === 0), true);
});
test("чистый лист: ни блоков с задачами, ни цели, ни повторов", () => {
    const P = load().win.Plan.cleanMonth("2027-01");
    assert.strictEqual(P.ym, "2027-01"); assert.strictEqual(P.month, "Январь 2027");
    assert.strictEqual(P.goal, ""); assert.strictEqual(P.checkpoint, ""); assert.strictEqual(!!P.carry, false);
    assert.strictEqual(P.sections.length, 1); assert.strictEqual(P.sections[0].tasks.length, 0);
    assert.strictEqual(P.recSynced, true);
});
test("кошелёк-котёл: приход и уход за месяц", () => {
    const Pl = load().win.Plan;
    const ops = [{ data: "2026-12-01 1", tip: "Доход", koshel: "Котёл", summa: 1000 }, { data: "2026-12-02 1", tip: "Трата", koshel: "Котёл", summa: 250 },
        { data: "2026-12-03 1", tip: "Перевод", koshel: "Карта", kuda: "Котёл", summa: 100 }, { data: "2026-11-30 1", tip: "Трата", koshel: "Котёл", summa: 999 }];
    const r = Pl.potWalletInfo("2026-12", { potWallet: "Котёл" }, { "Котёл": 850, "Карта": 5 }, ops);
    near(r.inn, 1100); near(r.out, 250); near(r.bal, 850);
    assert.strictEqual(Pl.potWalletInfo("2026-12", {}, { "Котёл": 1 }, ops), null);
    assert.strictEqual(Pl.potWalletInfo("2026-12", { potWallet: "Нет" }, { "Котёл": 1 }, ops), null);
});

// ---------- График смен ----------
console.log("График смен");
test("2 через 2: работа, работа, выходной, выходной (в т.ч. до первой даты)", () => {
    const e = load(), S = e.win.Schedule, first = "2026-05-03";
    const seq = ["2026-04-29", "2026-04-30", "2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06", "2026-05-07"].map(d => S.isWorkDay(d, first));
    assert.strictEqual(seq.join(), [true, true, false, false, true, true, false, false, true].join());
    assert.strictEqual(S.workDayIndex("2026-05-04", first), 1);
    assert.strictEqual(S.workDayIndex("2026-05-07", first), 2);
    assert.strictEqual(S.workDayIndex("2026-04-30", first), -1);
    assert.strictEqual(S.workDayIndex("2026-05-05", first), null);
});
test("ротация пар: за 7 рабочих «дней-пар» каждый номер попадает в короткий день 2 раза", () => {
    const e = load(), S = e.win.Schedule, cnt = {};
    S.PAIRS.forEach(p => p.forEach(n => { cnt[n] = (cnt[n] || 0) + 1; }));
    assert.deepStrictEqual(Object.values(cnt).map(Number).sort().join(), "2,2,2,2,2,2,2");
});
test("автогенерация: заполняет месяцы, не трогает дни с данными, пересчитывает пустые", () => {
    const e = load(), S = e.win.Schedule, shift = { firstWorkDay: "2026-12-01", myNumber: 1, offset: 0 }, now = new Date(2026, 11, 2, 12);
    const hist = [{ date: "2026-12-01", dayType: "work", nightOrders: 3, apOrders: 0, total: 222, generated: true },
        { date: "2026-12-05", dayType: "weekend", nightOrders: 0, apOrders: 0, total: 0, generated: true },
        { date: "2026-12-06", dayType: "work", nightOrders: 0, apOrders: 0, total: 0, generated: false }];
    const h = S.generate(hist, shift, null, now);
    const byDate = Object.fromEntries(h.map(d => [d.date, d]));
    assert.strictEqual(byDate["2026-12-01"].total, 222);               // заказы сохранены
    assert.strictEqual(byDate["2026-12-06"].generated, false);          // ручной день не тронут
    assert.strictEqual(h.length, new Set(h.map(d => d.date)).size);     // без дублей дат
    assert.ok(byDate["2026-10-15"] && byDate["2027-12-31"] && !byDate["2027-02-30"]);
    assert.strictEqual(byDate["2026-12-05"].dayType, S.autoType("2026-12-05", shift, null));
    // без настроенного графика ничего не добавляется
    assert.strictEqual(S.generate([], null, null, now).length, 0);
});


// ---------- Обязательные платежи (категории) и «Месяц бюджета» задачи ----------
console.log("Обязательные категории и месяц бюджета");
function mandEnv(fixed, limits, spent) {
    const e = load("2026-12-10"), AS = e.win.AppStorage, St = e.win.State;
    AS.set("budgets_m", { "2026-12": { limits, notes: {}, cfg: { salary: 20000, extra: 0, save: 0, salMode: "avg", extraMode: "none" } } });
    if (fixed) e.win.FinanceAPI.categoryFixedSet("Коммуналка", true);
    St.setOps(Object.keys(spent || {}).map((k, i) => ({ id: i + 1, data: "2026-12-05 10:00", tip: "Трата", kat: k, summa: spent[k], koshel: "Наличные" })));
    return e;
}
test("без флага категория — обычный лимит (как раньше)", () => {
    const e = mandEnv(false, { "Коммуналка": 1000, "Продукты": 2000 }, { "Коммуналка": 400 }), B = e.run("Calc.budget('2026-12')");
    assert.strictEqual(B.mand.length, 0); near(B.limitsSum, 3000); near(B.fixedPlan, 0);
    near(B.varLeft, 2600);
});
test("обязательная категория: лимит уходит из «Лимитов» в «Платежи», траты не уменьшают «Можно в день»", () => {
    const e = mandEnv(true, { "Коммуналка": 1000, "Продукты": 2000 }, { "Коммуналка": 400 }), B = e.run("Calc.budget('2026-12')");
    assert.strictEqual(B.cats.map(c => c.name).join(), "Продукты");
    near(B.limitsSum, 2000); near(B.mandPlan, 1000); near(B.fixedPlan, 1000);
    near(B.mand[0].fact, 400); near(B.mand[0].left, 600); near(B.payLeft, 600);
    near(B.varLeft, 2000); near(B.perDay, 2000 / B.daysLeft);           // 400 на коммуналку «Можно в день» не тронули
    near(B.free, 20000 - 1000 - 2000);                                   // распределение не изменилось
});
test("перерасход обязательной категории и категория без лимита: резерв не двоится, перерасход ограничивает доступное", () => {
    let e = mandEnv(true, { "Коммуналка": 1000 }, { "Коммуналка": 1300 }), B = e.run("Calc.budget('2026-12')");
    near(B.mand[0].left, 0); near(B.mand[0].over, 300); near(B.availLeft, 20000 - 1000 - 1300 + 1000);
    e = mandEnv(true, {}, { "Коммуналка": 500 }); B = e.run("Calc.budget('2026-12')");
    assert.strictEqual(B.mand.length, 1); near(B.mand[0].plan, 0); assert.strictEqual(B.noLimit.length, 0);
});
test("флаг переживает setCategories без поля fixed, переименование и удаление категории", () => {
    const e = mandEnv(true, {}, {}), St = e.win.State, api = e.win.FinanceAPI;
    St.setCategories({ expense: St.getCategories().expense.concat("Коммуналка"), income: ["Зарплата"] });     // как делает fin.html
    assert.strictEqual(JSON.stringify(St.getFixedCats()), JSON.stringify(["Коммуналка"]));
    api.categoryRename("expense", "Коммуналка", "ЖКХ");
    assert.strictEqual(JSON.stringify(St.getFixedCats()), JSON.stringify(["ЖКХ"]));
    api.categoryRemove("expense", "ЖКХ");
    assert.strictEqual(JSON.stringify(St.getFixedCats()), JSON.stringify([]));
});
test("v5: мусор в fixed и битый bm чистятся, остальное не трогается", () => {
    const e = load("2026-12-10"), AS = e.win.AppStorage;
    AS.set("categories", { expense: ["Коммуналка", "Связь"], income: [], fixed: ["Коммуналка", "Коммуналка", "Нет такой"] });
    AS.set("plans", { "2026-12": { ym: "2026-12", sections: [{ key: "a", title: "A", tasks: [{ id: "1", title: "x", plan: 5, bm: "кривой" }, { id: "2", title: "y", plan: 5, bm: "2027-01" }] }] } });
    e.run("Schema.run()");
    assert.strictEqual(JSON.stringify(AS.get("categories").fixed), JSON.stringify(["Коммуналка"]));
    const t = AS.get("plans")["2026-12"].sections[0].tasks;
    assert.ok(!("bm" in t[0])); assert.strictEqual(t[1].bm, "2027-01");
    AS.set("categories", { expense: ["А"], income: [] }); e.run("Schema.run()");              // старые данные без fixed не ломаются
    assert.strictEqual(JSON.stringify(AS.get("categories")), JSON.stringify({ expense: ["А"], income: [] }));
});
function bmEnv() {
    const e = load("2026-12-10"), AS = e.win.AppStorage, St = e.win.State;
    const T = (id, title, plan, o) => Object.assign({ id, title, plan, fact: 0, done: false, src: "manual" }, o || {});
    const cfg = { salary: 20000, extra: 0, save: 0, salMode: "avg", extraMode: "none", planTasks: true };
    AS.set("budgets_m", { "2026-12": { limits: {}, notes: {}, cfg }, "2027-01": { limits: {}, notes: {}, cfg } });
    AS.set("plans", { "2026-12": { month: "Декабрь 2026", ym: "2026-12", goal: "", checkpoint: "", sections: [{ key: "m", title: "План", tasks: [
        T("g", "Газ", 700, { bm: "2027-01" }), T("e", "Свет", 300), T("w", "Вода", 200, { bm: "2027-01", done: true })] }] } });
    St.setOps([]);
    return e;
}
test("«Месяц бюджета»: задача плана декабря с bm=январь идёт в бюджет января, не декабря; закрытая — нигде", () => {
    const e = bmEnv();
    let D = e.run("Calc.budget('2026-12')"), J = e.run("Calc.budget('2027-01')");
    assert.strictEqual(D.planItems.map(x => x.title).join(), "Свет"); near(D.planSum, 300);
    assert.strictEqual(J.planItems.map(x => x.title).join(), "Газ"); near(J.planSum, 700); assert.strictEqual(J.planItems[0].pm, "2026-12");
    near(J.fixedPlan, 700);
});
test("«Месяц бюджета»: частичная оплата в декабре уменьшает остаток января; оплачено полностью — не добавляется", () => {
    const e = bmEnv(), api = e.win.FinanceAPI;
    api.planTaskBudget("2026-12", "g", "on");                                   // ручной режим по-прежнему работает с месяцем плана
    const P = e.win.AppStorage.get("plans"); P["2026-12"].sections[0].tasks[0].fact = 200; e.win.AppStorage.set("plans", P);
    near(e.run("Calc.budget('2027-01').planSum"), 500);
    P["2026-12"].sections[0].tasks[0].done = true; e.win.AppStorage.set("plans", P);
    near(e.run("Calc.budget('2027-01').planSum"), 0);
});
test("planTaskBudgetMonth: ставит и снимает bm, проверяет формат", () => {
    const e = bmEnv(), api = e.win.FinanceAPI;
    api.planTaskBudgetMonth("2026-12", "e", "2027-02");
    near(e.run("Calc.budget('2027-02').planSum"), 0);                            // бюджета нет — но расчёт не падает
    assert.strictEqual(e.win.AppStorage.get("plans")["2026-12"].sections[0].tasks[1].bm, "2027-02");
    api.planTaskBudgetMonth("2026-12", "e", "");
    assert.ok(!("bm" in e.win.AppStorage.get("plans")["2026-12"].sections[0].tasks[1]));
    assert.throws(() => api.planTaskBudgetMonth("2026-12", "e", "янв"), /формат/);
    assert.throws(() => api.planTaskBudgetMonth("2026-12", "нет", "2027-01"), /не найдена/);
});

// ---------- Экспорт: копирование в буфер ----------
console.log("Экспорт");
atest("copyText: Clipboard API; при отказе — запасной путь через textarea + execCommand; иначе false", async () => {
    const e = load(), B = e.win.Backup;
    const mkDoc = ok => { const made = []; e.win.document = { body: { appendChild: n => made.push(n) }, createElement: () => ({ style: {}, setAttribute() {}, focus() {}, select() {}, setSelectionRange() {}, remove() {} }), execCommand: c => { made.push(c); return ok; } }; return made; };
    e.win.navigator.clipboard = { writeText: async t => { e.win.__copied = t; } };
    assert.strictEqual(await B.copyText("abc"), true); assert.strictEqual(e.win.__copied, "abc");
    e.win.navigator.clipboard = { writeText: async () => { throw new Error("NotAllowed"); } };
    let made = mkDoc(true); assert.strictEqual(await B.copyText("abc"), true); assert.ok(made.includes("copy"));
    e.win.navigator.clipboard = undefined; mkDoc(false);
    assert.strictEqual(await B.copyText("abc"), false);
});
atest("Backup.copy: нет данных — ошибка; буфер недоступен — ошибка с текстом копии для ручного копирования", async () => {
    const e = load(); e.win.navigator.clipboard = undefined; e.win.document = { body: null };
    await assert.rejects(() => e.win.Backup.copy("json"), /Нет данных/);
    e.win.AppStorage.set("settings", { a: 1 });
    await assert.rejects(() => e.win.Backup.copy("json"), err => /Буфер/.test(err.message) && /uchot\.v2\.settings/.test(err.text));
});


// ---------- Экспорт по темам ----------
console.log("Экспорт по темам");
function themed() {
    const e = load(), AS = e.win.AppStorage, api = e.win.FinanceAPI;
    AS.set("wallets", { "Наличные": 1000 });
    api.spend({ wallet: "Наличные", amount: 100, category: "Топливо (Скутер)", note: "5л" });
    api.spend({ wallet: "Наличные", amount: 50, category: "Продукты" });
    api.receive({ wallet: "Наличные", amount: 30, category: "Чаевые" });
    AS.set("scooter", { currentKm: 100 });
    AS.set("dolgi", [{ id: 1, kto: "Иван", napr: "Я должен", summa: 500, ostatok: 500 }]);
    AS.set("days", { "2026-12-01": { type: "work", night: 1, ap: 0, total: 74 } });
    return e;
}
["py", "json"].forEach(fmt => test("тема «Скутер»: только связанные ключи и операции (" + fmt + ")", () => {
    const e = themed(), r = e.win.Backup.build(fmt, "scooter");
    assert.strictEqual(r.count, 2);   // scooter + ops
    assert.ok(/scooter/.test(r.text) && !/dolgi|Иван|days/.test(r.text));
    assert.ok(/Топливо/.test(r.text) && !/Продукты/.test(r.text));
    assert.ok(/-scooter/.test(r.suffix));
}));
test("тема «Долги»: ключи долгов, без скутера и дней", () => {
    const e = themed(), r = e.win.Backup.build("py", "debts");
    assert.ok(/dolgi = /.test(r.text) && !/Топливо|days = |scooter = /.test(r.text));
});
test("тема без данных: count = 0; полный экспорт не меняется", () => {
    const e = themed();
    assert.strictEqual(e.win.Backup.build("py", "plan").count, 0);
    const full = e.win.Backup.build("py");
    assert.ok(/dolgi = /.test(full.text) && /scooter = /.test(full.text) && !/ЧАСТЬ/.test(full.text));
});
["py", "json"].forEach(fmt => test("частичная копия помечена и разбирается как part (" + fmt + ")", () => {
    const e = themed(), r = e.win.Backup.build(fmt, "scooter"), p = e.win.Backup.parse(r.text);
    assert.strictEqual(p.part, "scooter");
    assert.ok(p.data["uchot.v2.scooter"] && !p.data["uchot.v2.dolgi"]);
    assert.strictEqual(e.win.Backup.parse(e.win.Backup.build(fmt).text).part, null);
}));
test("слияние журнала: операции из файла заменяют одноимённые, остальные остаются", () => {
    const cur = [{ id: 1, summa: 10 }, { id: 2, summa: 20 }, { id: 3, summa: 30 }];
    const m = JSON.parse(JSON.stringify(themed().win.Backup.mergeOps(cur, [{ id: 2, summa: 99 }, { id: 4, summa: 40 }])));
    assert.deepStrictEqual(m.map(o => o.id + ":" + o.summa), ["1:10", "2:99", "3:30", "4:40"]);
});
atest("частичная копия не сбрасывает напоминание о полной копии", async () => {
    const e = themed(); e.win.navigator.clipboard = { writeText: async () => {} };
    await e.win.Backup.copy("py", "scooter");
    assert.strictEqual(e.win.AppStorage.get("last_backup", null), null);
    await e.win.Backup.copy("py");
    assert.ok(e.win.AppStorage.get("last_backup", null));
});

// ---------- Итоги Плана: доходы не входят в расходы ----------
console.log("Итоги Плана и доходы");
function incPlanEnv() {
    const e = load("2026-12-10"), AS = e.win.AppStorage;
    const T = (id, title, plan, o) => Object.assign({ id, title, plan, fact: 0, done: false, src: "manual" }, o || {});
    AS.set("plans", { "2026-12": { month: "x", ym: "2026-12", sections: [
        { key: "a", title: "Платежи", tasks: [T("1", "Газ", 700), T("2", "Свет", 300), T("5", "Премия", 900, { src: "salary" }), T("6", "Подработка", 400, { src: "inc:Подработка" })] },
        { key: "b", title: "💵 Доходы", tasks: [T("3", "Зарплата", 12000), T("4", "Аванс", 3000, { done: true, fact: 3000 })] },
        { key: "c", title: "Зарплата сотрудникам", income: false, tasks: [T("7", "Помощник", 500)] }
    ] } });
    e.win.State.setOps([]);
    return e;
}
test("блок без флага income, но с названием «Доходы», и задачи-доходы в расходном блоке не попадают в расходы", () => {
    const e = incPlanEnv(), T = e.run("Plan.totals(AppStorage.get('plans')['2026-12'], Calc.planOps())"), S = e.run("Calc.planSummary('2026-12')");
    near(T.plan, 700 + 300 + 500);                       // газ + свет + помощник (income:false задан явно)
    near(T.incPlan, 12000 + 3000 + 900 + 400);
    near(S.plan, T.plan); near(S.left, T.left);          // «Сегодня»/«Бюджет» и страница Плана считают одинаково
    assert.strictEqual(S.open.map(x => x.title).join(), "Газ,Свет,Помощник");
});
test("месяц-источник: перенос блока сохраняет явный income:false", () => {
    const e = incPlanEnv();
    const n = e.run("(function(){const P=AppStorage.get('plans')['2026-12'];return Plan.carryOver(P,'2027-01',false).sections.map(s=>[s.title,s.income])})()");
    assert.strictEqual(JSON.stringify(n.find(x => x[0] === "Зарплата сотрудникам")), JSON.stringify(["Зарплата сотрудникам", false]));
});

// ---------- Подкатегории (2 уровня) ----------
console.log("Подкатегории");
function subEnv() {
    const e = load("2026-12-10"), St = e.win.State;
    St.setWallets({ "Наличные": 5000 }); St.setCategories({ expense: ["Еда", "Транспорт"], income: ["Подработка"] }); St.setOps([]);
    return e;
}
test("subAdd/subRename/subRemove: проверки и перенос в операциях", () => {
    const e = subEnv(), api = e.win.FinanceAPI, St = e.win.State;
    api.subAdd("expense", "Еда", "Продукты"); api.subAdd("expense", "Еда", "Кафе");
    assert.throws(() => api.subAdd("expense", "Еда", "продукты"), /уже есть/);
    assert.throws(() => api.subAdd("expense", "Нет", "X"), /не найдена/);
    assert.throws(() => api.subAdd("expense", "Еда", "  "), /Пустое/);
    api.spend({ wallet: "Наличные", amount: 100, category: "Еда", sub: "Продукты" });
    api.spend({ wallet: "Наличные", amount: 50, category: "Еда", sub: "Нет такой" });          // неизвестная подкатегория отбрасывается
    let ops = St.getOps(); assert.strictEqual(ops[0].pod, "Продукты"); assert.ok(!("pod" in ops[1]));
    assert.strictEqual(e.run("Calc.ops().map(o => o.sub).join('|')"), "Продукты|");
    api.subRename("expense", "Еда", "Продукты", "Магазин");
    assert.strictEqual(St.getOps()[0].pod, "Магазин"); assert.strictEqual(St.getSubCats("expense")["Еда"].join(), "Магазин,Кафе");
    assert.throws(() => api.subRename("expense", "Еда", "Магазин", "кафе"), /уже есть/);
    api.subRemove("expense", "Еда", "Магазин");
    assert.ok(!("pod" in St.getOps()[0])); assert.strictEqual(St.getOps()[0].kat, "Еда"); assert.strictEqual(St.getSubCats("expense")["Еда"].join(), "Кафе");
});
test("подкатегории переживают setCategories без поля sub, переименование и удаление/слияние категорий", () => {
    const e = subEnv(), api = e.win.FinanceAPI, St = e.win.State;
    api.subAdd("expense", "Еда", "Кафе"); api.subAdd("expense", "Транспорт", "Кафе"); api.subAdd("expense", "Еда", "Рынок");
    api.spend({ wallet: "Наличные", amount: 10, category: "Еда", sub: "Кафе" });
    api.spend({ wallet: "Наличные", amount: 20, category: "Еда", sub: "Рынок" });
    St.setCategories({ expense: St.getCategories().expense, income: ["Подработка"] });          // как делает fin.html
    assert.strictEqual(St.getSubCats("expense")["Еда"].join(), "Кафе,Рынок");
    api.categoryRename("expense", "Еда", "Питание");
    assert.strictEqual(St.getSubCats("expense")["Питание"].join(), "Кафе,Рынок"); assert.ok(!St.getSubCats("expense")["Еда"]);
    assert.strictEqual(St.getOps()[1].pod, "Рынок");
    api.categoryRemove("expense", "Питание", "Транспорт");                                       // у «Транспорта» есть только «Кафе»
    const o = St.getOps(); assert.strictEqual(o[0].kat, "Транспорт"); assert.strictEqual(o[0].pod, "Кафе"); assert.ok(!("pod" in o[1]));
    assert.ok(!St.getSubCats("expense")["Питание"]);
});
test("доходы: подкатегории отдельно от расходов; opEdit меняет и сбрасывает подкатегорию", () => {
    const e = subEnv(), api = e.win.FinanceAPI, St = e.win.State;
    api.subAdd("income", "Подработка", "Курьер"); api.subAdd("expense", "Еда", "Кафе");
    api.receive({ wallet: "Наличные", amount: 200, category: "Подработка", sub: "Курьер" });
    api.spend({ wallet: "Наличные", amount: 30, category: "Еда", sub: "Кафе" });
    assert.strictEqual(St.getOps()[0].pod, "Курьер");
    const id = St.getOps()[1].id;
    api.opEdit({ id, category: "Еда", sub: "", amount: 30, wallet: "Наличные" }); assert.ok(!("pod" in St.getOps()[1]));
    api.opEdit({ id, category: "Еда", sub: "Кафе", amount: 30, wallet: "Наличные" }); assert.strictEqual(St.getOps()[1].pod, "Кафе");
    api.opEdit({ id, category: "Транспорт", amount: 30, wallet: "Наличные" }); assert.ok(!("pod" in St.getOps()[1]));   // у новой категории такой нет
});
test("v6: мусор в sub и «висячие» pod чистятся, обычные данные не трогаются", () => {
    const e = load("2026-12-10"), AS = e.win.AppStorage;
    AS.set("categories", { expense: ["Еда"], income: [], sub: { expense: { "Еда": ["Кафе", "Кафе", " "], "Нет": ["X"] } } });
    AS.set("ops", [{ id: 1, tip: "Трата", kat: "Еда", pod: "Кафе", summa: 1 }, { id: 2, tip: "Трата", kat: "Еда", pod: "Старое", summa: 1 }, { id: 3, tip: "Трата", kat: "Еда", summa: 1 }]);
    e.run("Schema.run()");
    assert.strictEqual(JSON.stringify(AS.get("categories").sub), JSON.stringify({ expense: { "Еда": ["Кафе"] } }));
    assert.strictEqual(AS.get("ops").map(z => z.pod || "-").join(), "Кафе,-,-");
});

test("блок «Общий котёл (10 000)» — это приход (взносы в котёл), а «из общего котла» — расход", () => {
    const e = load("2026-12-05");
    const sec = (title, plan) => ({ key: title, title, tasks: [{ id: "t" + plan, title: "x", plan, fact: 0, src: "manual" }] });
    const P = { ym: "2026-12", sections: [sec("💵 Общий котёл (10 000)", 10000), sec("🏠 Шаг 0. Оплата ЖКХ (из общего котла)", 7000)] };
    const t = e.win.Plan.totals(P, []);
    assert.strictEqual(t.incPlan, 10000);
    assert.strictEqual(t.plan, 7000);
});

test("покупка по кредитке: подкатегория, учёт в расходах месяца, правка категории без изменения долга", () => {
    const e = load("2026-12-05"), AS = e.win.AppStorage;
    AS.set("categories", { expense: ["Еда", "Дом"], income: [], sub: { expense: { "Еда": ["Продукты"] } } });
    AS.set("kartki", [{ id: 1, nazvanie: "Кредитка", limit: 1000, dolg: 100, stavka: 0, den: 1, min: 0 }]);
    AS.set("ops", []);
    const id = e.run("FinanceAPI.cardBuy({ date: '2026-12-05', cardId: 1, category: 'Еда', sub: 'Продукты', amount: 50, note: '' })");
    let z = AS.get("ops")[0];
    assert.strictEqual(z.pod, "Продукты");
    assert.strictEqual(AS.get("kartki")[0].dolg, 150);
    assert.strictEqual(e.run("Calc.month('2026-12').expenses"), 50);
    assert.strictEqual(e.run("Calc.ops()[0].sub"), "Продукты");
    e.run("FinanceAPI.cardOpEdit({ id: " + id + ", category: 'Дом', sub: '' })");
    z = AS.get("ops")[0];
    assert.strictEqual(z.kat, "Дом"); assert.ok(!("pod" in z));
    assert.strictEqual(AS.get("kartki")[0].dolg, 150);
});

test("стандартный набор: чистая установка содержит дерево; categoriesSeed добавляет недостающее и ничего не удаляет", () => {
    const e = load("2026-12-06"), AS = e.win.AppStorage;
    const d = e.run("State.getCategories()");
    assert.ok(d.expense.includes("🛒 Продукты") && d.sub.expense["🛒 Продукты"].length === 4);
    AS.set("categories", { expense: ["Моя", "🛒 Продукты"], income: [], sub: { expense: { "🛒 Продукты": ["Свой"] } } });
    const r = e.run("FinanceAPI.categoriesSeed()");
    const c = AS.get("categories");
    assert.ok(c.expense.includes("Моя") && c.expense.includes("🚌 Транспорт") && c.income.includes("💼 Зарплата"));
    assert.strictEqual(c.sub.expense["🛒 Продукты"][0], "Свой");
    assert.strictEqual(c.sub.expense["🛒 Продукты"].length, 5);
    assert.ok(r.categories === 9 + 3 - 0 && r.subs > 0);
    assert.strictEqual(JSON.stringify(e.run("FinanceAPI.categoriesSeed()")), JSON.stringify({ categories: 0, subs: 0 }));
});

test("отчёт по категориям: подкатегории и остаток «без подкатегории»", () => {
    const e = load("2026-12-06");
    const r = e.run(`JSON.stringify(Report.categoryTotals([
        { cat: "Еда", sub: "Кафе", amount: 30 }, { cat: "Еда", sub: "Кафе", amount: 10 }, { cat: "Еда", amount: 5 }, { cat: "Дом", amount: 7 }]))`);
    const o = JSON.parse(r);
    assert.strictEqual(JSON.stringify(o.list), JSON.stringify([["Еда", 45], ["Дом", 7]]));
    assert.strictEqual(JSON.stringify(o.subs), JSON.stringify({ "Еда": [["Кафе", 40], ["без подкатегории", 5]] }));
    assert.strictEqual(o.total, 52);
});

test("взносы в «Общий котёл (10 000)» считаются приходом котла, а не моим доходом (даже при pot:false)", () => {
    const e = load("2026-12-05");
    const T = (id, plan, fact) => ({ id, title: "x" + id, plan, fact, done: fact >= plan, src: "manual" });
    const P = { ym: "2026-12", sections: [
        { key: "a", title: "💵 Общий котёл (10 000)", pot: false, tasks: [T("1", 10000, 10000)] },
        { key: "b", title: "Оплата ЖКХ (из общего котла)", pot: true, income: false, tasks: [T("2", 8000, 700)] },
        { key: "c", title: "💼 Личный доход (не в общий котёл)", income: true, pot: false, tasks: [T("3", 16000, 16000)] }] };
    const t = e.win.Plan.totals(P, []);
    assert.strictEqual(t.pot.in, 10000);
    assert.strictEqual(t.pot.out, 700);
    assert.strictEqual(t.mine.in, 16000);
});

test("закрытая галочкой задача без операции считается оплаченной по плану (в т.ч. из котла)", () => {
    const e = load("2026-12-05");
    const P = { ym: "2026-12", sections: [
        { key: "a", title: "Оплата (из общего котла)", pot: true, income: false, tasks: [
            { id: "1", title: "Вода", plan: 600, fact: 600, done: true, src: "manual" },
            { id: "2", title: "Интернет", plan: 220, fact: 0, done: true, src: "manual" },
            { id: "3", title: "Газ", plan: 4000, fact: 0, done: false, src: "manual" }] }] };
    const t = e.win.Plan.totals(P, []);
    assert.strictEqual(t.pot.out, 820);
    assert.strictEqual(t.fact, 820);
});

// ---------- Месячный и годовой отчёты ----------
console.log("Отчёты: месяц и год");
function yearEnv() {
    const e = load("2026-12-10"), St = e.win.State, api = e.win.FinanceAPI;
    St.setDays({
        "2025-12-05": { type: "work", night: 2, ap: 2, total: 300 },
        "2026-01-10": { type: "work", night: 5, ap: 5, total: 1000 }, "2026-01-11": { type: "short", night: 1, ap: 0, total: 100 },
        "2026-03-02": { type: "work", night: 3, ap: 3, total: 600 }, "2026-12-01": { type: "work", night: 2, ap: 0, total: 200 } });
    api.receive({ wallet: "Наличные", amount: 500, category: "Чаевые", date: "2026-01-12" });
    api.spend({ wallet: "Наличные", amount: 200, category: "Продукты", date: "2026-01-15" });
    api.spend({ wallet: "Наличные", amount: 50, category: "Продукты", date: "2026-03-03" });
    return e;
}
test("годовой отчёт: итоги = сумме месяцев, лучший/худший месяц, активные месяцы", () => {
    const e = yearEnv(), R = e.run("Report.yearReport(2026)");
    assert.strictEqual(R.months.length, 12);
    near(R.T.salary, 1900); near(R.T.income, 500); near(R.T.expenses, 250); near(R.T.net, 2150);
    assert.strictEqual(R.T.totalOrders, 19); assert.strictEqual(R.activeN, 3);
    assert.strictEqual(R.best.ym, "2026-01"); assert.strictEqual(R.worst.ym, "2026-12");
    near(R.avgMonth, 1900 / 3);
    const sumNet = R.months.reduce((t, m) => t + m.M.net, 0); near(sumNet, R.T.net);
    assert.strictEqual(R.cats.list[0][0], "Продукты"); near(R.cats.total, 250);
});
test("годовой отчёт: сравнение с прошлым годом и пустой год", () => {
    const e = yearEnv(), R = e.run("Report.yearReport(2026)");
    assert.ok(R.hasPrev); near(R.prevYear.salary, 300);
    const c = R.cmp.find(x => x.key === "salary"); near(c.diff, 1600); assert.strictEqual(c.good, true);
    const ex = R.cmp.find(x => x.key === "expenses"); assert.strictEqual(ex.good, false);   // расходы выросли — это плохо
    const E = e.run("Report.yearReport(2030)"); assert.strictEqual(E.hasData, false); assert.strictEqual(E.activeN, 0); assert.strictEqual(E.best, null);
});
test("месячный отчёт: сравнение с прошлым месяцем, декабрь→январь через границу года", () => {
    const e = yearEnv(), R = e.run("Report.monthReport('2026-01')");
    assert.strictEqual(R.prevYm, "2025-12"); near(R.PM.salary, 300); near(R.M.salary, 1100);
    near(R.cmp.find(x => x.key === "net").cur, 1100 + 500 - 200);
    assert.strictEqual(e.run("Report.monthReport('2026-05').hasData"), false);
});
test("текст и CSV: ключевые цифры, BOM, десятичная запятая, экранирование", () => {
    const e = yearEnv(), f = e.run("(x) => String(Math.round(x))");
    const T = e.run("Report.yearText(Report.yearReport(2026))");
    assert.ok(/Отчёт за 2026 год/.test(T) && /Заработано: 1900/.test(T) && /Январь: 1100/.test(T.replace("январь", "Январь")));
    const M = e.run("Report.monthText(Report.monthReport('2026-01'))");
    assert.ok(/январь 2026/.test(M) && /Продукты: 200/.test(M));
    const csv = e.run("Report.yearCsv(Report.yearReport(2026))");
    assert.strictEqual(csv.charCodeAt(0), 0xFEFF); assert.ok(/ИТОГО;1900;500;250;2150/.test(csv));
    assert.ok(e.run("Report.monthCsv(Report.monthReport('2026-01'))").includes("Продукты;200"));
    const e2 = yearEnv(); e2.win.State.setOps(e2.win.State.getOps().concat([{ id: 999, tip: "Трата", kat: 'А;"Б"', summa: 7, baz: 7, data: "2026-03-04 10:00", kosh: "Наличные" }]));
    assert.ok(e2.run("Report.yearCsv(Report.yearReport(2026))").includes('"А;""Б""";7'));
});

// ---------- Валюты, связь со «Скутером», взнос котла ----------
console.log("Валюты и связи");
function curEnv() {
    const e = load("2026-12-10"), AS = e.win.AppStorage;
    AS.set("valyuty", { "USD кошелёк": "USD" }); AS.set("kursy", { USD: 17.5 });
    AS.set("wallets", { "Наличные": 1000, "USD кошелёк": 500 });
    return e;
}
test("opEdit не переносит трату на кошелёк другой валюты", () => {
    const e = curEnv(), api = e.win.FinanceAPI, St = e.win.State;
    const id = api.spend({ wallet: "Наличные", amount: 100, category: "Еда" });
    assert.throws(() => api.opEdit({ id, category: "Еда", amount: 100, wallet: "USD кошелёк" }), /другой валюте/);
    near(St.getWallets()["Наличные"], 900); near(St.getWallets()["USD кошелёк"], 500);
});
test("payCredit / payLombard / goalMove отказывают для кошелька не в леях", () => {
    const e = curEnv(), api = e.win.FinanceAPI, AS = e.win.AppStorage;
    AS.set("kredity", [{ id: 1, nazvanie: "К", plat: 100, ostatok: 5000, stavka: 10, den: 5, koshel: "Наличные" }]);
    AS.set("lombard", [{ id: 1, nazvanie: "Л", summa: 1000, ostatok: 1000 }]);
    AS.set("celi", { "Цель": { cel: 1000, nakopleno: 0, koshel: "Наличные" } });
    assert.throws(() => api.payCredit({ creditId: 1, wallet: "USD кошелёк", amount: 15 }), /в леях/);
    assert.throws(() => api.payLombard({ wallet: "USD кошелёк", amount: 15 }), /в леях/);
    assert.throws(() => api.goalMove({ goal: "Цель", inn: true, wallet: "USD кошелёк", amount: 15 }), /в леях/);
    near(e.win.State.getWallets()["USD кошелёк"], 500);
});
test("отмена траты на топливо в «Финансах» убирает и заправку в «Скутере»", () => {
    const e = curEnv(), api = e.win.FinanceAPI, AS = e.win.AppStorage, St = e.win.State;
    const opId = api.spend({ wallet: "Наличные", amount: 200, category: "Топливо (Скутер)", ref: { t: "fuel", id: "f1" } });
    AS.set("scooter_fuel", [{ id: "f1", date: "2026-12-10", liters: 7, price: 28.5, total: 200, wallet: "Наличные", opId }]);
    api.undo(opId);
    assert.strictEqual(St.getFuel().length, 0); near(St.getWallets()["Наличные"], 1000);
});
test("отмена траты по обслуживанию убирает строку истории", () => {
    const e = curEnv(), api = e.win.FinanceAPI, AS = e.win.AppStorage;
    const opId = api.spend({ wallet: "Наличные", amount: 90, category: "Скутер: Масло", ref: { t: "comp", id: "oil", hid: "h1" } });
    AS.set("comp_oil", { lastKm: 100, lastDate: "2026-12-10", intervalKm: 3000, history: [{ hid: "h1", km: 100, date: "2026-12-10", cost: 90, opId }] });
    api.undo(opId);
    const d = AS.get("comp_oil", null); assert.strictEqual(d.history.length, 0); assert.strictEqual(d.lastKm, 0);
});
test("Integrity: перевод между валютами, платёж в не-леях и трата-сирота ловятся", () => {
    const e = curEnv(), AS = e.win.AppStorage;
    AS.set("ops", [
        { id: 1, data: "2026-12-10 10:00", tip: "Перевод", summa: 10, koshel: "Наличные", kuda: "USD кошелёк" },
        { id: 2, data: "2026-12-10 10:00", tip: "Кредит", napr: "платёж", summa: 15, koshel: "USD кошелёк", kat: "К" },
        { id: 3, data: "2026-12-10 10:00", tip: "Трата", summa: 200, koshel: "Наличные", kat: "Топливо (Скутер)", ref: { t: "fuel", id: "нет" } }]);
    AS.set("scooter_fuel", []);
    const codes = e.run("Integrity.check().issues.map(i=>i.code)");
    ["cur-transfer", "cur-mdl", "ref-orphan"].forEach(c => assert.ok(codes.includes(c), "нет " + c + " в " + codes));
});
test("взнос в котёл не попадает в доходы месяца", () => {
    const e = curEnv(), api = e.win.FinanceAPI;
    api.receive({ wallet: "Наличные", amount: 800, category: "Перевод для коммунальных", addCategory: true });
    api.receive({ wallet: "Наличные", amount: 50, category: "Подработка" });
    api.receive({ wallet: "Наличные", amount: 700, category: "Перевод для комунальных", addCategory: true });
    near(e.run("Calc.month('2026-12').income"), 50);
});

Promise.all(pending).then(() => {
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed ? 1 : 0);
});
