/**
 * notify.js — Всплывающие уведомления (тосты) и звуки (в стиле старой «аськи», синтезируются в браузере, файлов нет).
 */
(function (global) {

    // ---------- Звуки ----------
    const SKEY = "snd_on";
    let actx = null;
    const enabled = () => { try { return localStorage.getItem(SKEY) !== "0"; } catch (e) { return true; } };
    function ctx() {
        try {
            if (!actx) { const C = global.AudioContext || global.webkitAudioContext; if (!C) return null; actx = new C(); }
            if (actx.state === "suspended") actx.resume();
            return actx;
        } catch (e) { return null; }
    }
    // Один «голосовой» звук: пила через полосовой фильтр (форманта) с плавным изменением высоты
    function voice(c, t, f0, f1, dur, vol, formant) {
        const o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
        o.type = "sawtooth"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        fl.type = "bandpass"; fl.frequency.value = formant; fl.Q.value = 3;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(fl); fl.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    }
    function bell(c, t, f, dur, vol) {
        const o = c.createOscillator(), g = c.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    }
    const SOUNDS = {
        // «а-ох!» — как сообщение в ICQ: два коротких тона вниз
        uhoh(c, t) { voice(c, t, 520, 600, 0.09, 0.22, 900); voice(c, t + 0.1, 400, 300, 0.12, 0.22, 600); },
        // «цветочек» — контакт появился: три нотки вверх
        ok(c, t) { bell(c, t, 784, 0.16, 0.2); bell(c, t + 0.07, 988, 0.16, 0.2); bell(c, t + 0.14, 1319, 0.28, 0.2); },
        // ошибка — два низких тона
        err(c, t) { voice(c, t, 220, 200, 0.12, 0.2, 500); voice(c, t + 0.13, 180, 150, 0.16, 0.2, 400); }
    };
    function play(name) {
        if (!enabled() || !SOUNDS[name]) return;
        const c = ctx(); if (!c) return;
        try { SOUNDS[name](c, c.currentTime + 0.01); } catch (e) { /* звук не обязателен */ }
    }
    // Нижнее меню: звук при переходе. Страница перезагружается, поэтому переход чуть откладываем, чтобы звук успел прозвучать.
    document.addEventListener("click", ev => {
        const a = ev.target && ev.target.closest ? ev.target.closest(".tabbar a[href]") : null;
        if (!a || !enabled() || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
        const href = a.getAttribute("href");
        if (a.classList.contains("active") || !ctx()) return;
        ev.preventDefault();
        play("uhoh");
        setTimeout(() => { location.href = href; }, 230);
    }, true);
    function show(message, isError = false) {
        play(isError ? "err" : "ok");
        // Удаляем предыдущее, если висит
        const old = document.querySelector(".toast");
        if (old) old.remove();

        const el = document.createElement("div");
        el.className = "toast" + (isError ? " error" : "");
        el.innerText = message;
        
        document.body.appendChild(el);
        
        // Плавное появление (анимация в CSS)
        requestAnimationFrame(() => el.classList.add("show"));
        
        // Скрытие через 2.5 секунды
        setTimeout(() => {
            el.classList.remove("show");
            setTimeout(() => el.remove(), 300);
        }, 2500);
    }

    global.Notify = {
        show(msg) { show(msg, false); },
        error(msg) { show(msg, true); }
    };
    global.Sound = {
        play,
        isOn: enabled,
        set(v) { try { localStorage.setItem(SKEY, v ? "1" : "0"); } catch (e) { /* ничего */ } if (v) play("ok"); }
    };
})(window);