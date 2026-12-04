/**
 * state.js — Единый доступ ко всем данным приложения.
 * Только этот файл знает точные ключи (кроме настроек).
 */
(function (global) {
    const State = {
        // Настройки и профиль
        getSettings() { return AppStorage.get("settings", {}); },
        setSettings(s) { AppStorage.set("settings", s); },
        
        // Курьерские дни (объект вида { "2026-11-13": { type, night, ap, total, note } })
        getDays() { return AppStorage.get("days", {}); },
        setDays(d) { AppStorage.set("days", d); },
        
        // Смены и напарники
        getShift() { return AppStorage.get("shift", null); },
        setShift(s) { AppStorage.set("shift", s); },
        
        getRoster() { return AppStorage.get("roster", { A: {}, B: {} }); },
        setRoster(r) { AppStorage.set("roster", r); },
        
        // Тарифы (массив истории: [{ from, night, ap }])
        getTariff() { return AppStorage.get("tariff", [{ from: "2024-01-01", night: 74, ap: 54 }]); },
        setTariff(t) { AppStorage.set("tariff", t); },
        
        // Единый финансовый журнал (все операции: доходы, траты, переводы, долги)
        getOps() { return AppStorage.get("ops", []); },
        setOps(ops) { AppStorage.set("ops", ops); },
        
        // Кошельки (наличные, карта)
        getWallets() { return AppStorage.get("wallets", { "Наличные": 0, "Карта": 0 }); },
        setWallets(w) { AppStorage.set("wallets", w); },
        
        // Категории (трат и доходов)
        getCategories() { return AppStorage.get("categories", { expense: ["Продукты", "Транспорт", "Развлечения", "Жильё", "Коммуналка", "Связь", "Здоровье", "Одежда", "Кафе", "Прочее"], income: ["Зарплата", "Подарки", "Прочее"] }); },
        // Если вызывающий код не передал поле fixed (например, fin.html сохраняет только {expense, income}),
        // отметки «Обязательный платёж» не теряются.
        setCategories(c) {
            c = c || {};
            if (!Array.isArray(c.fixed)) {
                const old = AppStorage.get("categories", null);
                if (old && Array.isArray(old.fixed) && old.fixed.length) c = Object.assign({}, c, { fixed: old.fixed });
            }
            AppStorage.set("categories", c);
        },

        // «Обязательные платежи»: имена категорий трат (коммуналка, связь…), траты по которым не уменьшают «Можно в день»,
        // а учитываются в строке «Платежи» бюджета. Хранятся в categories.fixed = ["Коммуналка", ...].
        getFixedCats() {
            const c = AppStorage.get("categories", null);
            return c && Array.isArray(c.fixed) ? c.fixed.filter(x => typeof x === "string" && x) : [];
        },
        setFixedCats(list) {
            const c = Object.assign({}, this.getCategories());
            const uniq = Array.from(new Set((list || []).filter(x => typeof x === "string" && x)));
            if (uniq.length) c.fixed = uniq; else delete c.fixed;
            AppStorage.set("categories", c);
        },
        
        // Долги и цели
        

        // --- Скутер ---
        
        // Пробег (текущий и начальный)
        getScooter() { return AppStorage.get("scooter", { currentKm: 0, startKm: 0 }); },
        setScooter(s) { AppStorage.set("scooter", s); },
        
        // История обновлений пробега
        getMileageLog() { return AppStorage.get("mileage_log", []); },
        setMileageLog(l) { AppStorage.set("mileage_log", l); },
        
        // Заправки скутера
        getFuel() { return AppStorage.get("scooter_fuel", []); },
        setFuel(f) { AppStorage.set("scooter_fuel", f); },
        
        // Общие расходы на мойку/сервис (если понадобятся)
        getScooterExpenses() { return AppStorage.get("scooter_expenses", []); },
        setScooterExpenses(e) { AppStorage.set("scooter_expenses", e); },
        
        // Компоненты ТО (масло, фильтр и т.д.)
        getComponent(id) { return AppStorage.get("comp_" + id, { lastKm: 0, lastDate: "", intervalKm: 0, history: [] }); },
        setComponent(id, data) { AppStorage.set("comp_" + id, data); },
        
        // Официальные документы (техосмотр, налоги, страховка)
        getOfficial(id) { return AppStorage.get("official_" + id, { lastDate: "", nextDate: "", cost: 0, history: [] }); },
        setOfficial(id, data) { AppStorage.set("official_" + id, data); }
    };

    global.State = State;
})(window);
