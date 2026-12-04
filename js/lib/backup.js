/**
 * backup.js — резервные копии, снимки перед опасными действиями, защита от автоочистки.
 * Нужен: storage.js (AppStorage). Данные приложения лежат в localStorage с префиксом uchot.v2.
 */
(function (global) {
    const PREFIX = "uchot.v2.";
    const INTERNAL = /^(snap_|backup_)/; // служебные ключи в копию не входят
    const pad = n => String(n).padStart(2, "0");
    const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };

    function collect() {
        const out = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith(PREFIX)) continue;
            const name = k.slice(PREFIX.length);
            if (INTERNAL.test(name)) continue;
            try { out[name] = JSON.parse(localStorage.getItem(k)); } catch (e) { out[name] = localStorage.getItem(k); }
        }
        // Данные, которые не удалось записать в localStorage и живут только в памяти
        if (global.AppStorage && AppStorage.memEntries) {
            const m = AppStorage.memEntries();
            Object.keys(m).forEach(name => { if (!INTERNAL.test(name)) out[name] = m[name]; });
        }
        return out;
    }

    // Значение -> литерал Python (компактно)
    function py(v) {
        if (v === null || v === undefined) return "None";
        if (v === true) return "True";
        if (v === false) return "False";
        if (typeof v === "number") return String(v);
        if (typeof v === "string") return "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + "'";
        if (Array.isArray(v)) return "[" + v.map(py).join(",") + "]";
        return "{" + Object.keys(v).map(k => py(k) + ":" + py(v[k])).join(",") + "}";
    }

    // Что не нужно хранить в файле копии (приложение восстановит само):
    //  • пустые автоматические дни графика (generated:true без заказов и заметки) — «Учёт» пересоздаёт их по графику смены;
    //  • scooter_undo — временный стек отмены.
    const AUTO = { help: 1, short: 1, work: 1, weekend: 1 };
    const slim = (name, v) => {
        if (name === "days" && v && typeof v === "object")
            return Object.fromEntries(Object.entries(v).filter(([, r]) => !(r && r.generated === true && AUTO[r.type] && !r.night && !r.ap && !r.total && !r.note)));
        return v;
    };

    function build(fmt) {
        const data = collect(), names = Object.keys(data).filter(k => k !== "scooter_undo").sort();
        names.forEach(k => { data[k] = slim(k, data[k]); });
        if (fmt === "json") {
            const o = {};
            names.forEach(k => o[PREFIX + k] = data[k]);
            return { text: JSON.stringify(o, null, 2), count: names.length, ext: "json", mime: "application/json" };
        }
        const lines = ["# Копия данных «Учёт» " + today()];
        names.forEach(k => lines.push(k + " = " + py(data[k])));
        return { text: lines.join("\n") + "\n", count: names.length, ext: "txt", mime: "text/plain" };
    }


    // ===== Копирование в буфер обмена =====
    // Запасной путь: скрытый textarea + document.execCommand('copy'). Нужен, когда navigator.clipboard недоступен
    // (небезопасный контекст, PWA на iOS, запрет разрешения) или вызов отклонён.
    function legacyCopy(text) {
        if (typeof document === "undefined" || !document.body || !document.createElement) return false;
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.setAttribute("aria-hidden", "true");
        ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none";
        document.body.appendChild(ta);
        let ok = false;
        try {
            ta.focus();
            ta.select();
            try { ta.setSelectionRange(0, text.length); } catch (e) {}   // iOS Safari: select() не выделяет весь текст
            ok = !!document.execCommand("copy");
        } catch (e) { console.warn("Backup.legacyCopy:", e); ok = false; }
        finally { try { ta.remove(); } catch (e) {} }
        return ok;
    }
    // true — скопировано, false — не вышло ни одним способом (исключений не бросает)
    async function copyText(text) {
        try {
            if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (e) { console.warn("Backup.copyText: navigator.clipboard отклонил запись, пробуем execCommand", e); }
        try { return legacyCopy(text); } catch (e) { return false; }
    }

    // ===== Разбор копии (импорт): Python-текст, JSON и старый формат «Финансов» =====
    function decodePyStr(v) {
        return v.replace(/\\([\s\S])/g, (m, c) => ({ n: "\n", t: "\t", r: "\r" })[c] || c);
    }
    function pyToJson(s) {
        let o = "", seg = "", i = 0;
        const flush = () => {
            o += seg.replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false").replace(/\bNone\b/g, "null").replace(/,(\s*[}\]])/g, "$1");
            seg = "";
        };
        while (i < s.length) {
            const c = s[i];
            if (c === "'" || c === '"') {
                flush();
                let j = i + 1, v = "";
                while (j < s.length && s[j] !== c) {
                    if (s[j] === "\\" && j + 1 < s.length) { v += s[j] + s[j + 1]; j += 2; } else v += s[j++];
                }
                o += JSON.stringify(decodePyStr(v));
                i = j + 1;
            } else { seg += c; i++; }
        }
        flush();
        return o;
    }
    const LEGACY_NAMES = { kohelki: "wallets", istorija: "ops" };
    function fromLegacy(data) {
        const g = n => data[PREFIX + n], out = {};
        Object.keys(data).forEach(k => {
            const n = k.slice(PREFIX.length);
            if (n === "kat_trat" || n === "kat_dohodov") return;
            out[PREFIX + (LEGACY_NAMES[n] || n)] = data[k];
        });
        if (g("kat_trat") || g("kat_dohodov")) out[PREFIX + "categories"] = { expense: g("kat_trat") || [], income: g("kat_dohodov") || [] };
        return out;
    }
    // -> { data: {"uchot.v2.ключ": значение}, failed: [ключи, которые не разобрались], legacy }
    function parseBackup(text) {
        const t = String(text).trim();
        const legacy = t.includes("# >>> ДАННЫЕ НАЧАЛО");
        const data = {}, failed = [];
        if (t.startsWith("{")) {
            const obj = JSON.parse(t);
            for (const k in obj) if (k.startsWith(PREFIX)) data[k] = obj[k];
            return { data, failed, legacy: false };
        }
        t.split(/\r?\n/).forEach(line => {
            const m = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
            if (!m) return;
            try { data[PREFIX + m[1]] = JSON.parse(pyToJson(m[2].trim())); }
            catch (e) { failed.push(m[1]); }
        });
        return { data: legacy ? fromLegacy(data) : data, failed, legacy };
    }

    // ===== Автокопия внутри телефона (IndexedDB): вторая копия на случай очистки localStorage =====
    // Записи: "latest" — последнее состояние; "d-ГГГГ-ММ-ДД" — по одной на день (хранятся 5 последних); "meta" — служебное.
    const IDB = "uchot-mirror", STORE = "copies", KEEP_DAYS = 5;
    const NOT_REAL = /^(schema|last_backup|scooter_undo|integrity_last)$/;
    const realCount = data => Object.keys(data).filter(k => !NOT_REAL.test(k) && !INTERNAL.test(k)).length;
    const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    function openDb() {
        return new Promise((res, rej) => {
            if (!global.indexedDB) return rej(new Error("IndexedDB недоступна"));
            const r = indexedDB.open(IDB, 1);
            r.onupgradeneeded = () => r.result.createObjectStore(STORE);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error("IndexedDB заблокирована"));
        });
    }
    async function idbGet(key) { const db = await openDb(); try { return await wrap(db.transaction(STORE, "readonly").objectStore(STORE).get(key)); } finally { db.close(); } }
    async function idbKeys() { const db = await openDb(); try { return await wrap(db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys()); } finally { db.close(); } }
    async function idbPut(key, val) { const db = await openDb(); try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(val, key); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { db.close(); } }
    async function idbDel(key) { const db = await openDb(); try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).delete(key); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { db.close(); } }
    const sigOf = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return h + ":" + str.length; };
    let saving = false;

    // Сохранить автокопию, если данные изменились. Пустые/почти пустые данные не пишем: они не должны затереть хорошую копию.
    async function autoSave() {
        if (saving) return false;
        saving = true;
        try {
            const data = collect();
            delete data.scooter_undo; delete data.last_backup;
            const n = realCount(data);
            if (n < 3) return false;
            const sig = sigOf(JSON.stringify(data));
            const latest = await idbGet("latest");
            if (latest && latest.sig === sig) return false;
            const rec = { at: new Date().toISOString(), count: n, sig, data };
            await idbPut("latest", rec);
            // Дневная копия: не перезаписываем сегодняшнюю, если данные резко уменьшились (больше чем вдвое)
            const dk = "d-" + today(), prev = await idbGet(dk);
            if (!prev || n >= prev.count * 0.5) await idbPut(dk, rec);
            const keys = (await idbKeys()).filter(k => /^d-/.test(k)).sort();
            for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) await idbDel(k);
            const meta = await idbGet("meta");
            if (meta && meta.reset) await idbPut("meta", Object.assign({}, meta, { reset: false }));
            return true;
        } catch (e) { console.warn("Backup.autoSave:", e); return false; }
        finally { saving = false; }
    }
    async function mirrorList() {
        try {
            const keys = (await idbKeys()).filter(k => k === "latest" || /^d-/.test(k));
            const out = [];
            for (const k of keys) { const r = await idbGet(k); if (r && r.data) out.push({ key: k, at: r.at, count: r.count }); }
            return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        } catch (e) { return []; }
    }
    // Возвращает данные из автокопии. Текущие данные сначала уходят в снимок для отката.
    async function restoreMirror(key) {
        const rec = await idbGet(key);
        if (!rec || !rec.data) throw new Error("Автокопия не найдена");
        if (realCount(collect()) > 0) Backup.snapshot();
        Object.keys(collect()).forEach(k => AppStorage.remove(k));
        Object.keys(rec.data).forEach(k => AppStorage.set(k, rec.data[k]));
        try { const m = await idbGet("meta"); await idbPut("meta", Object.assign({}, m, { reset: false })); } catch (e) {}
        return Object.keys(rec.data).length;
    }
    async function markReset() { try { const m = await idbGet("meta"); await idbPut("meta", Object.assign({}, m, { reset: true })); } catch (e) {} }

    // Данных нет, а автокопия есть (браузер почистил память) — предлагаем вернуть
    async function offerRestore() {
        try {
            if (realCount(collect()) > 0 || !document.body) return false;
            const meta = await idbGet("meta");
            if (meta && meta.reset) return false;
            const rec = await idbGet("latest");
            if (!rec || !rec.data || realCount(rec.data) < 3) return false;
            const ov = document.createElement("div");
            ov.setAttribute("style", "position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px");
            const when = new Date(rec.at).toLocaleString("ru-RU");
            ov.innerHTML = '<div style="background:var(--panel,#fff);color:var(--text,#000);border-radius:20px;padding:22px 18px;max-width:340px;width:100%;font:15px/1.45 -apple-system,sans-serif;text-align:center">' +
                '<div style="font-size:18px;font-weight:700;margin-bottom:8px">Данные не найдены</div>' +
                '<div style="margin-bottom:16px">Браузер мог очистить память приложения. Найдена автокопия от <b>' + when + '</b> (записей: ' + rec.count + '). Вернуть данные?</div>' +
                '<button id="arYes" style="width:100%;padding:13px;border:0;border-radius:12px;background:var(--accent,#007aff);color:#fff;font:600 16px inherit;margin-bottom:8px">♻ Восстановить</button>' +
                '<button id="arNo" style="width:100%;padding:13px;border:0;border-radius:12px;background:var(--border,#e5e5ea);color:var(--text,#000);font:600 16px inherit">Начать с нуля</button></div>';
            document.body.appendChild(ov);
            ov.querySelector("#arYes").onclick = async () => {
                try { await restoreMirror("latest"); location.reload(); } catch (e) { alert(e.message); }
            };
            ov.querySelector("#arNo").onclick = async () => { await markReset(); ov.remove(); };
            return true;
        } catch (e) { return false; }
    }
    function watch() {
        const run = () => { autoSave(); };
        document.addEventListener("visibilitychange", () => { if (document.hidden) run(); });
        global.addEventListener("pagehide", run);
        setInterval(run, 120000);
        // Небольшая пауза: сначала страница и миграции, потом проверка и сохранение
        setTimeout(async () => {
            const onSettings = /settings\.html/.test(location.pathname);
            const shown = onSettings ? false : await offerRestore();
            if (!shown) run();
        }, 1500);
    }

    const Backup = {
        format() { try { return localStorage.getItem("export_fmt") === "json" ? "json" : "py"; } catch (e) { return "py"; } },
        build,

        mark() { AppStorage.set("last_backup", new Date().toISOString()); },
        daysSince() {
            const v = AppStorage.get("last_backup", null);
            if (!v) return null;
            const t = new Date(v).getTime();
            return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 86400000));
        },

        // Скачать файл копии. Бросает Error, если данных нет.
        download(fmt) {
            const { text, count, ext, mime } = build(fmt || this.format());
            if (!count) throw new Error("Нет данных для копии");
            const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
            const a = document.createElement("a");
            a.href = url; a.download = "uchot-backup-" + today() + "." + ext;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            this.mark();
            return count;
        },

        // Скопировать копию данных в буфер. Возвращает { count, text }. Бросает Error, если данных нет или буфер недоступен
        // (текст в ошибке не теряется: err.text — его можно показать пользователю и скопировать вручную).
        async copy(fmt) {
            const { text, count } = build(fmt || this.format());
            if (!count) throw new Error("Нет данных для копии");
            if (!(await copyText(text))) {
                const e = new Error("Буфер обмена недоступен. Текст показан ниже — выделите и скопируйте его вручную");
                e.text = text; e.count = count;
                throw e;
            }
            this.mark();
            return { count, text };
        },
        copyText,

        // Снимок «на всякий случай» перед импортом или сбросом (один, последний).
        // Возвращает true, если снимок сохранён; false — если не хватило места.
        snapshot() {
            const data = collect(), key = PREFIX + "snap_last";
            const text = JSON.stringify({ at: new Date().toISOString(), count: Object.keys(data).length, data });
            try { localStorage.setItem(key, text); return true; } catch (e) {}
            try { localStorage.removeItem(key); localStorage.setItem(key, text); return true; }
            catch (e) { console.warn("Backup.snapshot:", e); return false; }
        },
        // Снимок перед опасным действием. Не вышло (мало места) — спрашиваем, продолжать ли без отката.
        // Единственное место с этой логикой: страницы вызывают Backup.ensureSnapshot().
        ensureSnapshot() {
            return this.snapshot() || confirm("Не удалось сохранить снимок для отката (мало места). Продолжить без него?");
        },
        snapshotInfo() {
            const s = AppStorage.get("snap_last", null);
            return s && s.data ? { at: s.at, count: s.count } : null;
        },
        // Возвращает данные из снимка. Текущие данные становятся новым снимком (повторный вызов вернёт всё обратно).
        restoreSnapshot() {
            const s = AppStorage.get("snap_last", null);
            if (!s || !s.data) throw new Error("Снимка нет");
            const cur = collect();
            Object.keys(cur).forEach(k => AppStorage.remove(k));
            Object.keys(s.data).forEach(k => AppStorage.set(k, s.data[k]));
            try { localStorage.setItem(PREFIX + "snap_last", JSON.stringify({ at: new Date().toISOString(), count: Object.keys(cur).length, data: cur })); } catch (e) {}
            return Object.keys(s.data).length;
        },

        parse: parseBackup,
        autoSave, mirrorList, restoreMirror, markReset, offerRestore,
        realCount() { return realCount(collect()); },

        // «Поделиться»: системное меню телефона (Файлы, iCloud, почта, мессенджер). Нет такой возможности — скачивается файл.
        async share(fmt) {
            const { text, count, ext, mime } = build(fmt || this.format());
            if (!count) throw new Error("Нет данных для копии");
            const name = "uchot-backup-" + today() + "." + ext;
            let file = null;
            try { file = new File([text], name, { type: mime }); } catch (e) {}
            if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file], title: "Копия «Учёт» " + today() }); this.mark(); return { shared: true, count }; }
                catch (e) { if (e && e.name === "AbortError") return { shared: false, cancelled: true, count }; throw e; }
            }
            this.download(fmt);
            return { shared: false, count };
        },

        // Просим браузер не удалять данные при нехватке места
        persist() {
            try { if (navigator.storage && navigator.storage.persist) return navigator.storage.persist().catch(() => false); } catch (e) {}
            return Promise.resolve(false);
        },
        isPersisted() {
            try { if (navigator.storage && navigator.storage.persisted) return navigator.storage.persisted().catch(() => false); } catch (e) {}
            return Promise.resolve(false);
        }
    };

    global.Backup = Backup;
    if (typeof document !== "undefined" && document.addEventListener) watch();
})(window);
