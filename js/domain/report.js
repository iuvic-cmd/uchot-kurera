/**
 * report.js — расчёты для страницы «Отчёты» (экономика заказа, прогноз, ряды для графиков, категории).
 * Чистые функции поверх итогов месяца Calc.month(); DOM не трогают.
 */
(function (global) {
    const num = v => Number(v) || 0;
    const pad = n => String(n).padStart(2, "0");

    // Эффективность и экономика заказа. Рабочие расходы — топливо и скутер; быт в экономику заказа не входит.
    function economy(M) {
        const { salary, totalOrders, workDays, nightSum, apSum, fuelCost, maintCost } = M;
        const avgDay = workDays ? salary / workDays : 0;
        const avgOrder = totalOrders ? salary / totalOrders : 0;
        const workExp = fuelCost + maintCost, workNet = salary - workExp;
        const kpd = salary > 0 ? workNet / salary * 100 : 0;
        const nightPct = totalOrders > 0 ? Math.round(nightSum / totalOrders * 100) : null;
        const tips = [];
        if (salary > 0) {
            if (kpd < 40) tips.push("⚠ Низкий КПД, проверь расходы");
            else if (kpd >= 60) tips.push("✅ Отличный КПД!");
        }
        return {
            avgDay, avgOrder, workExp, workNet, kpd,
            fuelPerOrder: totalOrders ? fuelCost / totalOrders : 0,
            expPerOrder: totalOrders ? workExp / totalOrders : 0,
            netPerOrder: totalOrders ? workNet / totalOrders : 0,
            netPerDay: workDays ? workNet / workDays : 0,
            nightPct, mix: nightPct == null ? null : { night: nightSum, ap: apSum, nightPct, apPct: 100 - nightPct },
            tips: tips.join(" • ") || (salary > 0 ? "Держите курс!" : "—")
        };
    }

    // Заработок по месяцам (последние n, не позже nowYm; пустые месяцы пропускаются, кроме текущего)
    function monthlyTotals(days, nowYm, n) {
        const byMonth = {};
        Object.keys(days).forEach(k => { const m = k.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + num(days[k].total); });
        const keys = Object.keys(byMonth).filter(k => k <= nowYm && (byMonth[k] > 0 || k === nowYm)).sort().slice(-(n || 6));
        return { keys, values: keys.map(k => byMonth[k]) };
    }

    // Сколько дней каждого типа среди дней с работой
    function typeCounts(days, monthKeys) {
        const c = {};
        monthKeys.forEach(k => {
            const r = days[k];
            if (num(r.total) > 0 || num(r.night) + num(r.ap) > 0) { const t = r.type || "work"; c[t] = (c[t] || 0) + 1; }
        });
        return c;
    }

    const topDays = (days, monthKeys, n) => monthKeys.map(k => ({ date: k, total: num(days[k].total) }))
        .filter(d => d.total > 0).sort((a, b) => b.total - a.total).slice(0, n || 5);

    // Прогноз заработка за месяц: по среднему за день и по средним доходам типов дней. now — «сегодня».
    function forecast(ym, M, days, now) {
        const [y, mo] = ym.split("-").map(Number), m = mo - 1, dim = new Date(y, mo, 0).getDate();
        const curKey = now.getFullYear() * 12 + now.getMonth(), viewKey = y * 12 + m;
        const passedDays = viewKey < curKey ? dim : viewKey > curKey ? 0 : now.getDate();
        const remain = dim - passedDays, salary = M.salary;
        const byAvg = passedDays > 0 ? salary + (salary / passedDays) * remain : salary;
        const typeSum = {}, typeN = {};
        M.dayKeys.forEach(k => {
            const r = days[k], t = r.type || "work";
            if (num(r.total) > 0) { typeSum[t] = (typeSum[t] || 0) + num(r.total); typeN[t] = (typeN[t] || 0) + 1; }
        });
        const typeAvg = t => typeN[t] ? typeSum[t] / typeN[t] : 0;
        let byType = salary;
        for (let d = passedDays + 1; d <= dim; d++) {
            const ds = ym + "-" + pad(d), dow = new Date(y, m, d).getDay(), planned = days[ds];
            if (planned && num(planned.total) > 0) continue;   // уже учтено в salary
            const t = planned ? (planned.type || "work") : (dow === 0 || dow === 6 ? "weekend" : "work");
            byType += t === "weekend" ? 0 : typeAvg(t) || typeAvg("work");
        }
        return { salary, passedDays, daysInMonth: dim, byType, byAvg };
    }

    // Расходы по категориям, по убыванию
    function categoryTotals(expenseOps) {
        const cats = {};
        expenseOps.forEach(o => { const c = o.cat || "Без категории"; cats[c] = (cats[c] || 0) + Math.abs(num(o.amount)); });
        const list = Object.entries(cats).sort((a, b) => b[1] - a[1]);
        // subs: { категория: [[подкатегория, сумма], …] } — только для операций с подкатегорией; «без подкатегории» — остаток
        const subs = {};
        expenseOps.forEach(o => {
            if (!o.sub) return;
            const c = o.cat || "Без категории", m = subs[c] || (subs[c] = {});
            m[o.sub] = (m[o.sub] || 0) + Math.abs(num(o.amount));
        });
        Object.keys(subs).forEach(c => {
            const arr = Object.entries(subs[c]).sort((a, b) => b[1] - a[1]), rest = cats[c] - arr.reduce((a, [, v]) => a + v, 0);
            if (rest > 0.004) arr.push(["без подкатегории", rest]);
            subs[c] = arr;
        });
        return { list, total: list.reduce((a, [, v]) => a + v, 0), subs };
    }

    // Строка про начало журнала операций (чтобы не путать «нет расходов» и «журнал ещё не велся»)
    function journalNote(ym, opsList, ru) {
        const firstEver = opsList.map(o => String(o.data || o.date || "").slice(0, 10)).filter(Boolean).sort()[0] || "";
        if (!firstEver) return { firstEver, kind: null };
        if (ym < firstEver.slice(0, 7)) return { firstEver, kind: "before" };
        if (ym === firstEver.slice(0, 7) && firstEver.slice(8) !== "01") return { firstEver, kind: "partial" };
        return { firstEver, kind: null };
    }

    global.Report = { economy, monthlyTotals, typeCounts, topDays, forecast, categoryTotals, journalNote };
})(typeof window !== "undefined" ? window : globalThis);
