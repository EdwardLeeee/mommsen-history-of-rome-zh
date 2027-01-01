"use strict";
// 講義的閱讀控制：各節收合、顯示設定、點術語或註解編號浮出的小視窗、課末的上一課／下一課連結。
// 設定只記在這台裝置的瀏覽器裡（localStorage），各課共用。
// 原始碼是這個檔；reader.js 由它編譯，不要直接改 reader.js：
//   npx -p typescript tsc --strict --target es2020 --lib es2020,dom reader.ts
// 每一課和目錄都在 <head> 裡、style.css 之後載入 reader.js（不加 defer），
// 讓顯示設定在畫面出現之前就生效。人名和術語直接從本課小卡取得。
// 存的是「關掉的項目」：設定面板裡沒勾的那些。
const PREFS_KEY = "history-" + document.documentElement.dataset.book + "-reader-hidden";
// 關掉 = 開頁時各節展開。
const FOLD_KEY = "fold";
// 每一項都可以關掉；勾選 = 顯示。關掉時 <html> 加上 hide-<key>，樣式在 style.css。
const OPTIONS = [
    ["notes", "白話註解（右欄）"],
    ["n", "正文裡的註解編號"],
    ["mark", "螢光標記"],
    ["bold", "粗體強調"],
    ["tags", "一句話標籤"],
    ["grc", "希臘原文"],
    ["en", "英文對照"],
    ["orig", "原註與補註"],
    ["diff", "譯文對照說明"],
];
// ---- 字級、外觀、註解和術語的顯示方式：每一項選一個 ----
const LOOK_KEY = "history-" + document.documentElement.dataset.book + "-reader-look";
const SIZES = [["小", 0.9], ["標準", 1], ["大", 1.15], ["特大", 1.3]];
const THEMES = [["跟系統", "auto"], ["淺色", "light"], ["深色", "dark"]];
const NOTE_MODES = [["直接顯示", "show"], ["點編號才看", "tap"]];
const TERM_MODES = [["點了看", "tap"], ["加寫外文", "write"], ["不標", "none"]];
const DARK = window.matchMedia("(prefers-color-scheme: dark)");
// 讀 localStorage 裡的一份 JSON；沒有、壞掉或瀏覽器不給讀，都當作沒有。
function readStore(key) {
    try {
        return JSON.parse(localStorage.getItem(key) ?? "null");
    }
    catch {
        return null;
    }
}
function writeStore(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    }
    catch {
        // 瀏覽器不讓存就算了，這一頁照樣生效。
    }
}
function loadLook() {
    const raw = (readStore(LOOK_KEY) ?? {});
    const known = (list, v, other) => list.find(([, x]) => x === v)?.[1] ?? other;
    return {
        size: known(SIZES, raw.size, 1),
        theme: known(THEMES, raw.theme, "auto"),
        notes: known(NOTE_MODES, raw.notes, "show"),
        terms: known(TERM_MODES, raw.terms, "tap"),
    };
}
function applyLook(look) {
    const root = document.documentElement;
    root.style.setProperty("--fs", String(look.size));
    root.dataset.theme = look.theme !== "auto" ? look.theme : DARK.matches ? "dark" : "light";
    root.classList.toggle("notes-tap", look.notes === "tap");
    root.classList.toggle("terms-write", look.terms === "write");
    root.classList.toggle("terms-none", look.terms === "none");
    for (const mark of document.querySelectorAll(".term")) {
        mark.tabIndex = look.terms === "none" ? -1 : 0;
        if (look.terms === "none") {
            mark.removeAttribute("role");
            mark.removeAttribute("aria-haspopup");
        }
        else {
            mark.setAttribute("role", "button");
            mark.setAttribute("aria-haspopup", "dialog");
        }
    }
}
function loadOff() {
    const list = readStore(PREFS_KEY);
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
}
function saveOff(off) {
    writeStore(PREFS_KEY, [...off]);
}
function applyHidden(off) {
    const root = document.documentElement;
    for (const [key] of OPTIONS)
        root.classList.toggle("hide-" + key, off.has(key));
}
// ---- 收合 ----
function setOpen(sec, open) {
    const body = sec.querySelector(":scope > .fold-body");
    const btn = sec.querySelector(":scope > h2 > .fold-btn");
    if (!body || !btn)
        return;
    sec.classList.toggle("open", open);
    if (open)
        body.removeAttribute("hidden");
    else
        body.setAttribute("hidden", "until-found"); // 瀏覽器的頁內搜尋仍找得到，找到就展開
    btn.setAttribute("aria-expanded", String(open));
}
// 有 h2 的 section 都可收合：收合時只留標題和緊接在後的「一句話」。
function buildFolds(startClosed) {
    let n = 0;
    for (const sec of document.querySelectorAll("section")) {
        const h2 = sec.firstElementChild;
        if (!(h2 instanceof HTMLHeadingElement) || h2.tagName !== "H2")
            continue;
        const gist = h2.nextElementSibling;
        const keepUntil = gist && gist.classList.contains("gist") ? gist : h2;
        const body = document.createElement("div");
        body.className = "fold-body";
        body.id = "fold-" + ++n;
        while (keepUntil.nextSibling)
            body.appendChild(keepUntil.nextSibling);
        sec.appendChild(body);
        body.addEventListener("beforematch", () => setOpen(sec, true));
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fold-btn";
        btn.setAttribute("aria-controls", body.id);
        while (h2.firstChild)
            btn.appendChild(h2.firstChild);
        h2.appendChild(btn);
        btn.addEventListener("click", () => setOpen(sec, !sec.classList.contains("open")));
        sec.classList.add("fold");
        setOpen(sec, !startClosed);
    }
    document.documentElement.classList.remove("fold-pending");
}
// 全部展開或收合，並讓讀者正在讀的那一節留在原位，畫面不跳走。
function setAllOpen(open) {
    const navBottom = document.querySelector("nav.toc")?.getBoundingClientRect().bottom ?? 0;
    const secs = [...document.querySelectorAll("section.fold")];
    const current = secs.filter((s) => s.getBoundingClientRect().top <= navBottom + 1).pop();
    const h2 = current?.querySelector(":scope > h2");
    const before = h2?.getBoundingClientRect().top;
    for (const sec of secs)
        setOpen(sec, open);
    if (h2 && before !== undefined) {
        // 收合時，標題若已捲出畫面，就把標題放回頂端。
        const want = open ? before : Math.max(before, navBottom);
        window.scrollBy({ top: h2.getBoundingClientRect().top - want, behavior: "instant" });
    }
}
// 連到收合區裡的錨點（目錄、本章地圖、註解編號、別課的連結）時，先展開那一節。
function reveal(id, scroll) {
    const target = document.getElementById(id);
    if (!target)
        return;
    for (let root = target; root; root = root.parentElement) {
        if (root instanceof HTMLDetailsElement)
            root.open = true;
    }
    const sec = target.closest("section.fold");
    if (sec && !sec.classList.contains("open"))
        setOpen(sec, true);
    if (scroll)
        target.scrollIntoView({ behavior: "instant" }); // 頁面設了 smooth，載入時的平滑捲動會被打斷
}
function idFromHash(hash) {
    try {
        return decodeURIComponent(hash.slice(1));
    }
    catch {
        return hash.slice(1);
    }
}
function wireAnchors() {
    document.addEventListener("click", (e) => {
        const a = e.target?.closest('a[href^="#"]');
        if (a)
            reveal(idFromHash(a.hash), false); // 展開後交給瀏覽器照常捲動
    }, true);
    window.addEventListener("hashchange", () => reveal(idFromHash(location.hash), true));
    if (location.hash)
        reveal(idFromHash(location.hash), true);
}
// ---- 顯示設定 ----
// 打開的面板不超過 bar 下方剩下的畫面；在頁首時導覽列還沒黏到頂端，位置比較低。
function fitPanel(panel, bar, most = 1) {
    const fit = () => {
        if (panel.hidden)
            return;
        const room = window.innerHeight - bar.getBoundingClientRect().bottom - 20;
        panel.style.maxHeight = Math.max(240, Math.min(room, window.innerHeight * most)) + "px";
    };
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return fit;
}
// 一排互斥的按鈕，選中的那顆 aria-pressed="true"。
function segment(name, choices, current, pick) {
    const row = document.createElement("div");
    row.className = "seg";
    const title = document.createElement("span");
    title.textContent = name;
    const group = document.createElement("div");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", name);
    for (const [label, value] of choices) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.setAttribute("aria-pressed", String(value === current));
        b.addEventListener("click", () => {
            for (const x of group.children)
                x.setAttribute("aria-pressed", String(x === b));
            pick(value);
        });
        group.appendChild(b);
    }
    row.append(title, group);
    return row;
}
// 放在課文的導覽列；名詞對照表沒有導覽列，放在頁首，只留字級和深淺色。
function buildPrefs(off, look) {
    const lesson = document.querySelector("nav.toc");
    const toc = lesson ?? document.querySelector("header.top");
    if (!toc)
        return;
    const wrap = document.createElement("div");
    wrap.className = "prefs";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "prefs-btn";
    btn.textContent = "顯示設定";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "prefs-panel");
    const panel = document.createElement("div");
    panel.className = "prefs-panel";
    panel.id = "prefs-panel";
    panel.hidden = true;
    const change = (part) => {
        Object.assign(look, part);
        applyLook(look);
        writeStore(LOOK_KEY, look);
    };
    panel.append(segment("字級", SIZES, look.size, (size) => change({ size })), segment("外觀", THEMES, look.theme, (theme) => change({ theme })));
    if (lesson) {
        panel.append(segment("註解", NOTE_MODES, look.notes, (notes) => change({ notes })), segment("名詞", TERM_MODES, look.terms, (terms) => change({ terms })), document.createElement("hr"));
        buildLessonPrefs(panel, off);
    }
    const fit = fitPanel(panel, wrap);
    const show = (open) => {
        panel.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        fit();
    };
    btn.addEventListener("click", () => show(panel.hidden !== false));
    document.addEventListener("click", (e) => {
        if (!panel.hidden && !wrap.contains(e.target))
            show(false);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !panel.hidden) {
            show(false);
            btn.focus();
        }
    });
    wrap.append(btn, panel);
    toc.appendChild(wrap);
}
// 只有課文才有的設定：收合，和每一項要不要顯示。
function buildLessonPrefs(panel, off) {
    const foldRow = document.createElement("label");
    const foldBox = document.createElement("input");
    foldBox.type = "checkbox";
    foldBox.checked = !off.has(FOLD_KEY);
    foldBox.addEventListener("change", () => {
        if (foldBox.checked)
            off.delete(FOLD_KEY);
        else
            off.add(FOLD_KEY);
        saveOff(off);
    });
    foldRow.append(foldBox, "開頁時各節收合");
    const allRow = document.createElement("div");
    allRow.className = "prefs-all";
    for (const [label, open] of [["全部展開", true], ["全部收合", false]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.addEventListener("click", () => setAllOpen(open));
        allRow.appendChild(b);
    }
    panel.append(foldRow, allRow, document.createElement("hr"));
    const boxes = new Map();
    const syncDisabled = () => {
        const n = boxes.get("n");
        if (n)
            n.disabled = off.has("notes"); // 註解欄關掉時，編號跟著隱藏
    };
    for (const [key, label] of OPTIONS) {
        const controls = { mark: ".src mark", tags: ".gist", grc: "details.grc", en: "details.en", orig: ".fn-orig", diff: ".diff", notes: ".nt", n: ".nt" };
        if (controls[key] && !document.querySelector(controls[key]))
            continue;
        const row = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !off.has(key);
        box.addEventListener("change", () => {
            if (box.checked)
                off.delete(key);
            else
                off.add(key);
            applyHidden(off);
            saveOff(off);
            syncDisabled();
        });
        boxes.set(key, box);
        row.append(box, label);
        panel.appendChild(row);
    }
    syncDisabled();
}
// ---- 本課目錄：導覽列的完整標題太長，收成一顆按鈕，點開才列出 ----
// 窄螢幕一律收起。寬螢幕在頁首整排列出，往下讀、導覽列黏到頂端之後才收起（nav.toc 加上 stuck）。
// 和 style.css 的窄螢幕規則同一個界線。
const NARROW = window.matchMedia("(max-width:860px)");
// 正在讀的那一節：開頭已經越過「閱讀線」的最後一節。閱讀線放在導覽列下方可見區域的三分之一處，
// 剛從目錄跳過去（標題停在導覽列下方一點）時也算在那一節。
function currentSection() {
    const navBottom = document.querySelector("nav.toc")?.getBoundingClientRect().bottom ?? 0;
    const line = navBottom + (window.innerHeight - navBottom) / 3;
    return [...document.querySelectorAll("section")]
        .filter((s) => s.getBoundingClientRect().top <= line)
        .pop();
}
// 跳到錨點時要讓出的高度（style.css 裡跳轉目標的 scroll-margin-top）：導覽列高度改變時跟著變。
// 寬螢幕在頁首整排展開的高度不算：一跳進正文，導覽列就收起了。
function trackNavHeight() {
    const nav = document.querySelector("nav.toc");
    if (!nav)
        return;
    const sync = () => {
        if (!NARROW.matches && !nav.classList.contains("stuck"))
            return;
        document.documentElement.style.setProperty("--nav-h", Math.ceil(nav.getBoundingClientRect().height) + "px");
    };
    sync();
    if (typeof ResizeObserver !== "undefined")
        new ResizeObserver(sync).observe(nav);
}
function buildToc() {
    const nav = document.querySelector("nav.toc");
    if (!nav)
        return;
    const links = [...nav.querySelectorAll(":scope > a[href]")];
    if (links.length === 0)
        return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toc-btn";
    btn.textContent = "本課目錄";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "toc-panel");
    const panel = document.createElement("div");
    panel.className = "toc-panel";
    panel.id = "toc-panel";
    panel.hidden = true;
    for (const a of links)
        panel.appendChild(a.cloneNode(true));
    const fit = fitPanel(panel, nav, 0.7);
    const show = (open) => {
        if (open) {
            // 標出正在讀的那一節
            const cur = currentSection();
            for (const a of panel.querySelectorAll("a")) {
                const sec = document.getElementById(idFromHash(a.hash))?.closest("section");
                const here = !!cur && sec === cur;
                a.classList.toggle("cur", here);
                if (here)
                    a.setAttribute("aria-current", "location");
                else
                    a.removeAttribute("aria-current");
            }
        }
        panel.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        fit();
    };
    btn.addEventListener("click", () => show(panel.hidden !== false));
    panel.addEventListener("click", (e) => {
        if (e.target?.closest("a"))
            show(false); // 跳過去之後收起清單
    });
    document.addEventListener("click", (e) => {
        if (!panel.hidden && !btn.contains(e.target) && !panel.contains(e.target))
            show(false);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !panel.hidden) {
            show(false);
            btn.focus();
        }
    });
    nav.prepend(btn);
    nav.appendChild(panel);
    // 寬螢幕：導覽列黏到頂端就收起，捲回頁首再整排展開。
    // mark 留在導覽列原本的位置，它碰到畫面頂端時導覽列就黏住了。
    // 收起後少掉的高度由 spacer 補回來，正文位置不動，畫面不會跳。
    // 不能改用導覽列的下邊距來補：它會和下一塊的上邊距合併，正文還是會移動，導覽列就在界線上反覆收起又展開。
    const mark = document.createElement("div");
    nav.before(mark);
    const spacer = document.createElement("div");
    nav.after(spacer);
    const setStuck = (stuck) => {
        if (stuck === nav.classList.contains("stuck"))
            return;
        if (stuck) {
            const full = nav.getBoundingClientRect().height;
            nav.classList.add("stuck");
            spacer.style.height = full - nav.getBoundingClientRect().height + "px";
        }
        else {
            show(false);
            nav.classList.remove("stuck");
            spacer.style.height = "";
        }
    };
    const update = () => setStuck(!NARROW.matches && mark.getBoundingClientRect().top <= 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    // 換了寬度，整排的行數可能不同，補回的高度要重算；清單開著就讓它繼續開著。
    let width = window.innerWidth;
    window.addEventListener("resize", () => {
        if (window.innerWidth === width)
            return;
        width = window.innerWidth;
        const wasOpen = !panel.hidden;
        setStuck(false);
        update();
        if (wasOpen && (NARROW.matches || nav.classList.contains("stuck")))
            show(true);
    });
}
// ---- 浮出的小視窗：點術語看解釋，點註解編號看註解 ----
// 寬螢幕開在點的位置旁邊；窄螢幕固定在畫面底部，正文留在原地。
function el(tag, className = "", ...children) {
    const node = document.createElement(tag);
    if (className)
        node.className = className;
    node.append(...children);
    return node;
}
function buildPeek() {
    const title = el("div", "peek-title");
    const shut = el("button", "peek-close", "×");
    shut.type = "button";
    shut.setAttribute("aria-label", "關閉");
    const body = el("div", "peek-body");
    const box = el("div", "peek", el("div", "peek-head", title, shut), body);
    box.hidden = true;
    box.tabIndex = -1;
    box.setAttribute("role", "dialog");
    document.body.appendChild(box);
    let from;
    const close = () => {
        if (box.hidden)
            return;
        const inside = box.contains(document.activeElement);
        box.hidden = true;
        from?.classList.remove("on");
        if (inside)
            from?.focus({ preventScroll: true }); // 鍵盤使用者回到剛才點的地方
        from = undefined;
    };
    const place = () => {
        if (!from || box.hidden)
            return;
        const a = from.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        if (NARROW.matches) {
            // 視窗在底部：點的字若會被蓋住，就把頁面往上推到剛好露出來
            const hidden = a.bottom + 16 - (window.innerHeight - b.height);
            if (hidden > 0)
                window.scrollBy({ top: hidden, behavior: "smooth" });
            return;
        }
        const below = a.bottom + 8 + b.height <= window.innerHeight;
        const top = below || a.top < b.height + 8 ? a.bottom + 8 : a.top - b.height - 8;
        const left = Math.max(12, Math.min(a.left, document.documentElement.clientWidth - b.width - 12));
        box.style.setProperty("--x", left + window.scrollX + "px");
        box.style.setProperty("--y", top + window.scrollY + "px");
    };
    const open = (target, heading, content) => {
        if (from === target)
            return close(); // 再點一次就收起
        from?.classList.remove("on");
        from = target;
        target.classList.add("on");
        title.textContent = heading;
        box.setAttribute("aria-label", heading);
        body.replaceChildren(...content);
        body.scrollTop = 0;
        box.hidden = false;
        place();
        box.focus({ preventScroll: true });
    };
    shut.addEventListener("click", close);
    document.addEventListener("click", (e) => {
        const t = e.target;
        if (box.hidden || !document.contains(t))
            return;
        if (box.contains(t) ? t.closest("a") : !from?.contains(t))
            close(); // 點旁邊，或點了小視窗裡的連結
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape")
            close();
    });
    // 手機：在標題列往下滑也能關
    let startY = 0;
    box.addEventListener("touchstart", (e) => { startY = e.touches[0].clientY; }, { passive: true });
    box.addEventListener("touchend", (e) => {
        if (NARROW.matches && body.scrollTop <= 0 && e.changedTouches[0].clientY - startY > 60)
            close();
    }, { passive: true });
    NARROW.addEventListener("change", close);
    return open;
}
// 只配對本課的人物與名詞。帝王、將領常與前人同名，跨課查找交給對照表。
function buildTerms(openPeek) {
    const cards = new Map();
    const ambiguous = new Set();
    for (const card of document.querySelectorAll(".card[id]")) {
        const name = card.querySelector("b")?.textContent ?? "";
        for (const alias of name.split(/[、；／]/)) {
            const key = alias.replace(/（[^）]*）$/u, "").trim();
            if (key.length < 2 || !/\p{Script=Han}/u.test(key))
                continue;
            if (cards.has(key) && cards.get(key) !== card)
                ambiguous.add(key);
            cards.set(key, card);
        }
    }
    for (const name of ambiguous)
        cards.delete(name);
    const keys = [...cards.keys()].sort((a, b) => b.length - a.length);
    if (!keys.length)
        return;
    const pattern = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gu");
    for (const section of document.querySelectorAll("section")) {
        const seen = new Set();
        for (const src of section.querySelectorAll(".src")) {
            const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
            const nodes = [];
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                if (!n.parentElement?.closest("a,button,sup,.sn,.la,svg,.fns,.term,code"))
                    nodes.push(n);
            }
            for (const n of nodes) {
                const frag = document.createDocumentFragment();
                let pos = 0;
                for (const hit of n.data.matchAll(pattern)) {
                    const word = hit[0];
                    if (seen.has(word))
                        continue;
                    seen.add(word);
                    const card = cards.get(word);
                    const name = el("span", "term", word);
                    frag.append(n.data.slice(pos, hit.index), name);
                    const orig = card.querySelector(".o")?.textContent;
                    if (orig && !/[、；／]/.test(card.querySelector("b").textContent ?? "")) {
                        frag.append(el("span", "term-en", "（" + orig + "）"));
                    }
                    pos = hit.index + word.length;
                }
                if (pos) {
                    frag.append(n.data.slice(pos));
                    n.replaceWith(frag);
                }
            }
        }
    }
    const show = (target) => {
        const key = target.textContent ?? "";
        const card = cards.get(key);
        if (!card || target.tabIndex < 0)
            return;
        const words = el("p", "peek-words");
        for (const span of card.querySelectorAll(".o, .gk"))
            words.append(span.cloneNode(true));
        const source = el("a", "", "本課小卡");
        source.href = "#" + card.id;
        const all = el("a", "", "查全書");
        all.href = "名詞對照表.html?q=" + encodeURIComponent(key);
        const body = [...card.querySelectorAll("p")].map((p) => p.cloneNode(true));
        openPeek(target, card.querySelector("b")?.textContent ?? key, [words, ...body, el("p", "peek-more", source, all)]);
    };
    document.addEventListener("click", (e) => {
        const target = e.target.closest(".term");
        if (target)
            show(target);
    });
    document.addEventListener("keydown", (e) => {
        const target = e.target.closest?.(".term");
        if (!target || target.tabIndex < 0 || !["Enter", " "].includes(e.key))
            return;
        e.preventDefault();
        show(target);
    });
}
// 讓原地圖留在原位，另在可捲動的對話框查看等比例放大的副本。
function buildMaps() {
    const maps = document.querySelectorAll("figure.gmapbox svg.gmap");
    if (!maps.length || typeof HTMLDialogElement === "undefined")
        return;
    const dialog = el("dialog", "atlas");
    if (!dialog.showModal)
        return;
    const title = el("strong", "atlas-title");
    const closer = el("button", "", "關閉");
    const smaller = el("button", "", "縮小");
    const larger = el("button", "", "放大");
    const area = el("div", "atlas-view");
    const controls = el("div", "atlas-bar", title, smaller, larger, closer);
    dialog.append(controls, area);
    document.body.append(dialog);
    let width = 0, minWidth = 0;
    const resize = (next) => {
        const x = (area.scrollLeft + area.clientWidth / 2) / Math.max(1, width);
        const y = (area.scrollTop + area.clientHeight / 2) / Math.max(1, width);
        width = Math.max(minWidth, Math.min(next, minWidth * 5));
        area.firstElementChild.style.width = width + "px";
        area.scrollLeft = x * width - area.clientWidth / 2;
        area.scrollTop = y * width - area.clientHeight / 2;
        smaller.disabled = width <= minWidth;
        larger.disabled = width >= minWidth * 5;
    };
    larger.onclick = () => resize(width * 1.4);
    smaller.onclick = () => resize(width / 1.4);
    closer.onclick = () => dialog.close();
    dialog.addEventListener("close", () => area.replaceChildren());
    for (const map of maps) {
        const launch = el("button", "zoom", "放大地圖");
        launch.setAttribute("aria-haspopup", "dialog");
        const open = () => {
            title.textContent = map.getAttribute("aria-label") || "地圖";
            dialog.setAttribute("aria-label", title.textContent);
            const copy = map.cloneNode(true);
            copy.removeAttribute("id");
            for (const node of copy.querySelectorAll("[id]"))
                node.removeAttribute("id");
            area.replaceChildren(copy);
            dialog.showModal();
            minWidth = area.clientWidth;
            width = minWidth;
            resize(Math.max(minWidth, map.viewBox.baseVal.width * 1.45));
            area.scrollTop = 0;
            area.scrollLeft = (width - minWidth) / 2;
            closer.focus();
        };
        launch.onclick = open;
        map.addEventListener("click", open);
        map.after(launch);
    }
}
// 註解編號：寬螢幕的註解就在右邊，標亮它、必要時才捲動；
// 窄螢幕，或設定成「點編號才看」時，在小視窗裡看，正文不動。
function buildNotes(openPeek) {
    const copy = (note) => {
        const inner = note.classList.contains("nt") ? note.lastElementChild ?? note : note;
        const box = inner.cloneNode(true);
        box.removeAttribute("id");
        box.classList.add("peek-text");
        for (const x of box.querySelectorAll("[id]"))
            x.removeAttribute("id");
        return [box];
    };
    // 作者原註與編者補註有獨立的方括號編號，點開時不離開所在段落。
    document.addEventListener("click", (e) => {
        const num = e.target.closest('sup.g a[href^="#"]');
        const note = num && document.getElementById(idFromHash(num.hash));
        if (!num || !note)
            return;
        e.preventDefault();
        openPeek(num, note.classList.contains("ed") ? "編者補註" : "原註", copy(note));
    });
    const inPeek = () => NARROW.matches || document.documentElement.classList.contains("notes-tap");
    document.addEventListener("click", (e) => {
        const num = e.target.closest('a.n[href^="#"]');
        const note = num && document.getElementById(idFromHash(num.hash));
        if (!num || !note)
            return;
        if (inPeek()) {
            e.preventDefault();
            openPeek(num, /^\d+$/.test(num.textContent ?? "") ? `註解 ${num.textContent}` : num.textContent ?? "", copy(note));
            return;
        }
        e.preventDefault();
        note.scrollIntoView({ block: "nearest", behavior: "smooth" });
        note.classList.remove("hit");
        requestAnimationFrame(() => note.classList.add("hit"));
    });
    document.addEventListener("animationend", (e) => e.target.classList.remove("hit"));
    // 整條都在講英譯差異的註解：關掉「英譯校對」時，連同正文裡的編號一起收起
    for (const note of document.querySelectorAll(".nt")) {
        const parts = [...note.querySelectorAll("p")];
        if (!parts.length || !parts.every((p) => p.querySelector(":scope > .diff")))
            continue;
        note.classList.add("diff-only");
        if (note.id)
            document.querySelector(`a.n[href="#${note.id}"]`)?.classList.add("diff-only");
    }
    const linked = new Set([...document.querySelectorAll("a.n")].map(a => idFromHash(a.hash)));
    // 沒有編號的補充註解：「點編號才看」時，在那一段的最後放一顆按鈕
    for (const row of document.querySelectorAll(".row")) {
        const extra = [...row.querySelectorAll(".nt")].filter((n) => !linked.has(n.id));
        const last = row.querySelector(".src > p:not(.fn-orig):last-of-type, .src > blockquote:last-child > p:last-child") ?? row.querySelector(".src");
        if (extra.length === 0 || !last)
            continue;
        const btn = el("button", "n-more", "＋補充");
        btn.type = "button";
        btn.addEventListener("click", () => openPeek(btn, "補充", extra.flatMap(copy)));
        last.appendChild(btn);
    }
}
// ---- 名詞對照表：輸入什麼，就只留下中、英、德文裡有那個字的列 ----
function buildFind() {
    const input = document.querySelector(".find");
    const none = document.querySelector(".none");
    if (!input || !none)
        return;
    const rows = [...document.querySelectorAll(".glossary tbody tr")];
    const query = new URLSearchParams(location.search).get("q");
    if (query)
        input.value = query;
    const count = document.querySelector(".result-count");
    const normalize = (s) => s.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "").replace(/ς/g, "σ");
    const words = rows.map((r) => normalize([...r.cells].slice(0, 2).map((c) => c.textContent).join(" ")));
    const find = () => {
        const want = normalize(input.value.trim());
        rows.forEach((r, i) => { r.hidden = !words[i].includes(want); });
        const matches = rows.filter((r) => !r.hidden).length;
        none.hidden = matches > 0;
        if (count)
            count.textContent = want && matches ? "找到 " + matches + " 張小卡" : "";
    };
    input.addEventListener("input", find);
    find(); // 按上一頁回來時，瀏覽器會留著剛才輸入的字
}
// ---- 課末導覽：複製頁首那一排，放在頁尾之前 ----
function buildEndNav() {
    const nav = document.querySelector("header.top .lessonnav");
    const footer = document.querySelector("footer");
    if (!nav || !footer)
        return;
    const copy = nav.cloneNode(true);
    copy.classList.add("end");
    footer.before(copy);
}
// ---- 啟動 ----
const offPrefs = loadOff();
const look = loadLook();
applyHidden(offPrefs);
applyLook(look);
DARK.addEventListener("change", () => applyLook(look));
// 目錄和名詞對照表在 <html> 上有 data-page；它們沒有要收合的節，也沒有導覽列。
const isLesson = !document.documentElement.dataset.page;
if (isLesson) {
    if (!offPrefs.has(FOLD_KEY))
        document.documentElement.classList.add("fold-pending");
    document.documentElement.classList.add("toc-js");
}
document.addEventListener("DOMContentLoaded", () => {
    if (!isLesson) {
        if (document.documentElement.dataset.page === "terms" || document.documentElement.dataset.page === "index") {
            buildPrefs(offPrefs, look);
            buildFind();
        }
        return;
    }
    buildFolds(!offPrefs.has(FOLD_KEY));
    buildToc();
    trackNavHeight();
    buildEndNav();
    const openPeek = buildPeek();
    buildTerms(openPeek);
    buildNotes(openPeek);
    buildMaps();
    buildPrefs(offPrefs, look);
    applyLook(look); // 頁面內容出現之後再套一次，術語才能用鍵盤選到
    wireAnchors();
});

/* Five-book library | generated by build.py */
window.ReadingBooks=[{"slug":"mommsen-history-of-rome-zh","name":"羅馬史","author":"蒙森","count":254,"lessons":[[0,"000-導論.html","導論：開讀之前"],[1,"001-前言.html","前言：譯者序與蒙森的說明"],[2,"002-第一卷第1章.html","第一卷第 1 章 引言：地中海世界與義大利（1.1.1–1.1.7）"],[3,"003-第一卷第2章之一.html","第一卷第 2 章（一） 義大利最早的移民：原始族系與印度日耳曼文化（1.2.1–1.2.15）"],[4,"004-第一卷第2章之二.html","第一卷第 2 章（二） 義大利最早的移民：希臘-義大利文化與兩個民族的分途（1.2.16–1.2.25）"],[5,"005-第一卷第3章.html","第一卷第 3 章 拉丁人的定居（1.3.1–1.3.16）"],[6,"006-第一卷第4章.html","第一卷第 4 章 羅馬的起源（1.4.1–1.4.17）"],[7,"007-第一卷第5章之一.html","第一卷第 5 章（一） 羅馬最初的政制：家、氏族與國王（1.5.1–1.5.17）"],[8,"008-第一卷第5章之二.html","第一卷第 5 章（二） 羅馬最初的政制：公民、元老院與國王（1.5.18–1.5.28）"],[9,"009-第一卷第6章.html","第一卷第 6 章 非公民與改革後的政制（1.6.1–1.6.20）"],[10,"010-第一卷第7章.html","第一卷第 7 章 羅馬在拉丁姆的霸權（1.7.1–1.7.12）"],[11,"011-第一卷第8章.html","第一卷第 8 章 翁布里亞-薩貝利族系——薩莫奈人的起源（1.8.1–1.8.4）"],[12,"012-第一卷第9章.html","第一卷第 9 章 伊特拉斯坎人（1.9.1–1.9.10）"],[13,"013-第一卷第10章之一.html","第一卷第 10 章（一） 義大利的希臘人——伊特拉斯坎人與迦太基人的海上霸權（1.10.1–1.10.12）"],[14,"014-第一卷第10章之二.html","第一卷第 10 章（二） 義大利的希臘人——伊特拉斯坎人與迦太基人的海上霸權（1.10.13–1.10.25）"],[15,"015-第一卷第11章.html","第一卷第 11 章 法律與司法（1.11.1–1.11.19）"],[16,"016-第一卷第12章之一.html","第一卷第 12 章（一） 宗教：羅馬的眾神與祭司（1.12.1–1.12.19）"],[17,"017-第一卷第12章之二.html","第一卷第 12 章（二） 宗教：祭祀的特質、外來的神與伊特拉斯坎宗教（1.12.20–1.12.31）"],[18,"018-第一卷第13章之一.html","第一卷第 13 章（一） 農業、手工業與商業：農民、份地與地主（1.13.1–1.13.11）"],[19,"019-第一卷第13章之二.html","第一卷第 13 章（二） 農業、手工業與商業：手工業與貿易（1.13.12–1.13.19）"],[20,"020-第一卷第14章之一.html","第一卷第 14 章（一） 度量與文字：度量衡與曆法（1.14.1–1.14.9）"],[21,"021-第一卷第14章之二.html","第一卷第 14 章（二） 度量與文字：字母與書寫（1.14.10–1.14.15）"],[22,"022-第一卷第15章之一.html","第一卷第 15 章（一） 藝術（1.15.1–1.15.15）"],[23,"023-第一卷第15章之二.html","第一卷第 15 章（二） 藝術（1.15.16–1.15.27）"],[24,"024-第二卷導論.html","第二卷導論"],[25,"025-第二卷第1章之一.html","第二卷第 1 章（一） 政制的變革——官員權力的限制（2.1.1–2.1.23）"],[26,"026-第二卷第1章之二.html","第二卷第 1 章（二） 政制的變革：百人團、元老院與貴族的統治（2.1.24–2.1.39）"],[27,"027-第二卷第2章之一.html","第二卷第 2 章（一） 保民官職與十人委員會：撤離聖山與保民官的誕生（2.2.1–2.2.15）"],[28,"028-第二卷第2章之二.html","第二卷第 2 章（二） 保民官職與十人委員會（2.2.16–2.2.27）"],[29,"029-第二卷第3章之一.html","第二卷第 3 章（一） 兩大等級的平等化與新貴族（2.3.1–2.3.15）"],[30,"030-第二卷第3章之二.html","第二卷第 3 章（二） 兩大等級的平等化與新貴族：貴族特權的終結、社會困苦與新的政府（2.3.16–2.3.30）"],[31,"031-第二卷第3章之三.html","第二卷第 3 章（三） 兩大等級的平等化與新貴族：官員、保民官與元老院的統治（2.3.31–2.3.44）"],[32,"032-第二卷第4章之一.html","第二卷第 4 章（一） 伊特拉斯坎勢力的衰落：海權消長與克爾特人南下（2.4.1–2.4.12）"],[33,"033-第二卷第4章之二.html","第二卷第 4 章（二） 伊特拉斯坎勢力的衰落：維伊陷落與高盧人攻佔羅馬（2.4.13–2.4.21）"],[34,"034-第二卷第5章之一.html","第二卷第 5 章（一） 羅馬征服拉丁人與坎帕尼亞人（2.5.1–2.5.13）"],[35,"035-第二卷第5章之二.html","第二卷第 5 章（二） 羅馬征服拉丁人與坎帕尼亞人（2.5.14–2.5.28）"],[36,"036-第二卷第6章之一.html","第二卷第 6 章（一） 義大利各族反抗羅馬的鬥爭（2.6.1–2.6.13）"],[37,"037-第二卷第6章之二.html","第二卷第 6 章（二） 義大利各族反抗羅馬的鬥爭（2.6.14–2.6.22）"],[38,"038-第二卷第7章之一.html","第二卷第 7 章（一） 皮洛斯與羅馬之戰，以及義大利的統一（2.7.1–2.7.11）"],[39,"039-第二卷第7章之二.html","第二卷第 7 章（二） 皮洛斯與羅馬之戰，以及義大利的統一（2.7.12–2.7.23）"],[40,"040-第二卷第7章之三.html","第二卷第 7 章（三） 皮洛斯的結局與羅馬的海上處境（2.7.24–2.7.41）"],[41,"041-第二卷第7章之四.html","第二卷第 7 章（四） 羅馬怎樣統治統一的義大利（2.7.42–2.7.53）"],[42,"042-第二卷第8章之一.html","第二卷第 8 章（一） 法律、宗教、軍制與農業（2.8.1–2.8.12）"],[43,"043-第二卷第8章之二.html","第二卷第 8 章（二） 商貿、大城市與這個時代的羅馬人（2.8.13–2.8.27）"],[44,"044-第二卷第9章之一.html","第二卷第 9 章（一） 藝術與學術：舞台、歷史撰述與羅馬上古史（2.9.1–2.9.18）"],[45,"045-第二卷第9章之二.html","第二卷第 9 章（二） 藝術與學術：法學、語言、建築與造型藝術（2.9.19–2.9.35）"],[46,"046-第三卷導論.html","第三卷導論"],[47,"047-第三卷第1章之一.html","第三卷第 1 章（一） 迦太基：腓尼基人與迦太基的海上帝國（3.1.1–3.1.17）"],[48,"048-第三卷第1章之二.html","第三卷第 1 章（二） 迦太基的政制、財力與軍力：和羅馬比一比（3.1.18–3.1.30）"],[49,"049-第三卷第2章之一.html","第三卷第 2 章（一） 第一次布匿戰爭開場：墨西拿、阿格里根圖姆與羅馬艦隊（3.2.1–3.2.12）"],[50,"050-第三卷第2章之二.html","第三卷第 2 章（二） 羅馬與迦太基爭奪西西里的戰爭（3.2.13–3.2.25）"],[51,"051-第三卷第2章之三.html","第三卷第 2 章（三） 羅馬與迦太基爭奪西西里的戰爭（3.2.26–3.2.39）"],[52,"052-第三卷第3章之一.html","第三卷第 3 章（一） 義大利擴展到它的天然疆界（3.3.1–3.3.10）"],[53,"053-第三卷第3章之二.html","第三卷第 3 章（二） 義大利擴展到它的天然疆界（3.3.11–3.3.20）"],[54,"054-第三卷第4章之一.html","第三卷第 4 章（一） 哈米爾卡與漢尼拔（3.4.1–3.4.11）"],[55,"055-第三卷第4章之二.html","第三卷第 4 章（二） 哈米爾卡與漢尼拔（3.4.12–3.4.23）"],[56,"056-第三卷第5章之一.html","第三卷第 5 章（一） 漢尼拔戰爭：到坎尼之役為止（3.5.1–3.5.12）"],[57,"057-第三卷第5章之二.html","第三卷第 5 章（二） 漢尼拔戰爭：到坎尼之役為止（3.5.13–3.5.21）"],[58,"058-第三卷第6章之一.html","第三卷第 6 章（一） 漢尼拔戰爭：從坎尼到札馬（3.6.1–3.6.11）"],[59,"059-第三卷第6章之二.html","第三卷第 6 章（二） 漢尼拔戰爭：從坎尼到札馬（3.6.12–3.6.19）"],[60,"060-第三卷第6章之三.html","第三卷第 6 章（三） 西庇阿征服西班牙與卡普阿的陷落（3.6.20–3.6.30）"],[61,"061-第三卷第6章之四.html","第三卷第 6 章（四） 梅陶羅河之役與西庇阿遠征非洲（3.6.31–3.6.45）"],[62,"062-第三卷第6章之五.html","第三卷第 6 章（五） 札馬之役與漢尼拔戰爭的結局（3.6.46–3.6.57）"],[63,"063-第三卷第7章之一.html","第三卷第 7 章（一） 波河流域、利古里亞與戰後的迦太基（3.7.1–3.7.10）"],[64,"064-第三卷第7章之二.html","第三卷第 7 章（二） 西方：從漢尼拔戰爭的和約到第三時期結束（3.7.11–3.7.20）"],[65,"065-第三卷第8章之一.html","第三卷第 8 章（一） 東方諸國與第二次馬其頓戰爭（3.8.1–3.8.17）"],[66,"066-第三卷第8章之二.html","第三卷第 8 章（二） 愛琴海的戰火與第二次馬其頓戰爭的頭兩年（3.8.18–3.8.33）"],[67,"067-第三卷第8章之三.html","第三卷第 8 章（三） 庫諾斯克法萊之役與希臘的自由（3.8.34–3.8.48）"],[68,"068-第三卷第9章之一.html","第三卷第 9 章（一） 與亞細亞的安條克之戰：戰爭的醞釀（3.9.1–3.9.11）"],[69,"069-第三卷第9章之二.html","第三卷第 9 章（二） 與亞細亞的安條克之戰：溫泉關、海戰與馬格尼西亞（3.9.12–3.9.25）"],[70,"070-第三卷第9章之三.html","第三卷第 9 章（三） 戰後的東方與兩位名將之死（3.9.26–3.9.37）"],[71,"071-第三卷第10章之一.html","第三卷第 10 章（一） 腓力的晚年與珀爾修斯的準備（3.10.1–3.10.10）"],[72,"072-第三卷第10章之二.html","第三卷第 10 章（二） 第三次馬其頓戰爭（3.10.11–3.10.24）"],[73,"073-第三卷第10章之三.html","第三卷第 10 章（三） 第三次馬其頓戰爭（3.10.25–3.10.33）"],[74,"074-第三卷第11章之一.html","第三卷第 11 章（一） 統治者與被統治者：新貴的形成與統治集團的封閉（3.11.1–3.11.11）"],[75,"075-第三卷第11章之二.html","第三卷第 11 章（二） 統治者與被統治者：新貴的統治、義大利屬民與行省（3.11.12–3.11.24）"],[76,"076-第三卷第11章之三.html","第三卷第 11 章（3） 統治者與被統治者（3.11.25–3.11.36）"],[77,"077-第三卷第11章之四.html","第三卷第 11 章（4） 改革派與煽動政治（3.11.37–3.11.51）"],[78,"078-第三卷第12章之一.html","第三卷第 12 章（一） 土地與資本的經營（3.12.1–3.12.12）"],[79,"079-第三卷第12章之二.html","第三卷第 12 章（二） 土地與資本的經營（3.12.13–3.12.27）"],[80,"080-第三卷第12章之三.html","第三卷第 12 章（三） 土地與資本的經營（3.12.28–3.12.39）"],[81,"081-第三卷第13章之一.html","第三卷第 13 章（一） 從祖先的面具到酒神的夜祭（3.13.1–3.13.14）"],[82,"082-第三卷第13章之二.html","第三卷第 13 章（二） 信仰與風俗：加圖的家風與希臘化的奢侈（3.13.15–3.13.23）"],[83,"083-第三卷第14章之一.html","第三卷第 14 章（一） 文學與藝術：學校、舞台與最早的羅馬詩人（3.14.1–3.14.15）"],[84,"084-第三卷第14章之二.html","第三卷第 14 章（二） 阿提卡新喜劇怎樣搬上羅馬舞台（3.14.16–3.14.23）"],[85,"085-第三卷第14章之三.html","第三卷第 14 章（三） 羅馬的舞台與三位喜劇詩人（3.14.24–3.14.29）"],[86,"086-第三卷第14章之四.html","第三卷第 14 章（四） 從喜劇的掌聲到羅馬自己的悲劇（3.14.30–3.14.43）"],[87,"087-第三卷第14章之五.html","第三卷第 14 章（五） 誰把羅馬的往事寫成了歷史？（3.14.44–3.14.64）"],[88,"088-第三卷第14章之六.html","第三卷第 14 章（六） 譯詩、寫史與收藏希臘雕像（3.14.65–3.14.77）"],[89,"089-第四卷導論.html","第四卷導論"],[90,"090-第四卷第1章之一.html","第四卷第 1 章（一） 西班牙的戰爭與失信的和約（4.1.1–4.1.11）"],[91,"091-第四卷第1章之二.html","第四卷第 1 章（二） 努曼提亞陷落，迦太基又被推向戰爭（4.1.12–4.1.20）"],[92,"092-第四卷第1章之三.html","第四卷第 1 章（三） 迦太基的抵抗與圍城（4.1.21–4.1.27）"],[93,"093-第四卷第1章之四.html","第四卷第 1 章（四） 迦太基的毀滅與兩個新行省（4.1.28–4.1.36）"],[94,"094-第四卷第1章之五.html","第四卷第 1 章（五） 科林斯的下場與帕加馬的遺產（4.1.37–4.1.45）"],[95,"095-第四卷第1章之六.html","第四卷第 1 章（六） 敘利亞、帕提亞與羅馬的海上難題（4.1.46–4.1.56）"],[96,"096-第四卷第2章之一.html","第四卷第 2 章（一） 盛世底下的衰敗，與奴隸的世界（4.2.1–4.2.8）"],[97,"097-第四卷第2章之二.html","第四卷第 2 章（二） 奴隸稱王，小農消失：改革的前夜（4.2.9–4.2.14）"],[98,"098-第四卷第2章之三.html","第四卷第 2 章（三） 提比略·格拉古：土地法過關，人死在棍棒下（4.2.15–4.2.24）"],[99,"099-第四卷第3章之一.html","第四卷第 3 章（一） 小西庇阿之死，蓋烏斯·格拉古登場（4.3.1–4.3.8）"],[100,"100-第四卷第3章之二.html","第四卷第 3 章（二） 蓋烏斯·格拉古的立法：拉攏商人，架空元老院（4.3.9–4.3.17）"],[101,"101-第四卷第3章之三.html","第四卷第 3 章（三） 蓋烏斯·格拉古敗亡：群眾只投票給自己（4.3.18–4.3.22）"],[102,"102-第四卷第4章之一.html","第四卷第 4 章（一） 貴族復辟與第二次西西里奴隸戰爭（4.4.1–4.4.13）"],[103,"103-第四卷第4章之二.html","第四卷第 4 章（二） 錫爾塔屠城，朱古達戰爭開打（4.4.14–4.4.25）"],[104,"104-第四卷第4章之三.html","第四卷第 4 章（三） 朱古達落網，馬略奪得兵權（4.4.26–4.4.34）"],[105,"105-第四卷第5章之一.html","第四卷第 5 章（一） 南高盧設省，北方各族登場（4.5.1–4.5.13）"],[106,"106-第四卷第5章之二.html","第四卷第 5 章（二） 辛布里人南下，阿勞西奧慘敗（4.5.14–4.5.21）"],[107,"107-第四卷第5章之三.html","第四卷第 5 章（三） 馬略殲滅條頓人和辛布里人（4.5.22–4.5.30）"],[108,"108-第四卷第6章之一.html","第四卷第 6 章（一） 農家統帥馬略和他的新軍隊（4.6.1–4.6.7）"],[109,"109-第四卷第6章之二.html","第四卷第 6 章（二） 馬略和兩個煽動家的聯盟（4.6.8–4.6.16）"],[110,"110-第四卷第6章之三.html","第四卷第 6 章（三） 薩圖爾尼努斯敗亡，小德魯蘇斯遇刺（4.6.17–4.6.25）"],[111,"111-第四卷第7章之一.html","第四卷第 7 章（一） 同盟者戰爭爆發（4.7.1–4.7.12）"],[112,"112-第四卷第7章之二.html","第四卷第 7 章（二） 同盟者戰爭第一年，羅馬連吃敗仗（4.7.13–4.7.25）"],[113,"113-第四卷第7章之三.html","第四卷第 7 章（三） 同盟者戰爭收尾，羅馬城裡埋下禍根（4.7.26–4.7.38）"],[114,"114-第四卷第7章之四.html","第四卷第 7 章（四） 蘇拉帶兵打進羅馬，馬略逃亡（4.7.39–4.7.48）"],[115,"115-第四卷第8章之一.html","第四卷第 8 章（一） 東方無人看管，本都出了米特里達梯（4.8.1–4.8.10）"],[116,"116-第四卷第8章之二.html","第四卷第 8 章（二） 米特里達梯擴張，羅馬被拖進戰爭（4.8.11–4.8.22）"],[117,"117-第四卷第8章之三.html","第四卷第 8 章（三） 米特里達梯席捲小亞細亞，蘇拉攻下雅典（4.8.23–4.8.35）"],[118,"118-第四卷第8章之四.html","第四卷第 8 章（四） 奧爾科邁諾斯之戰與達達諾斯和約（4.8.36–4.8.46）"],[119,"119-第四卷第9章之一.html","第四卷第 9 章（一） 秦納革命，馬略回來報復（4.9.1–4.9.11）"],[120,"120-第四卷第9章之二.html","第四卷第 9 章（二） 秦納的統治，蘇拉打回義大利（4.9.12–4.9.24）"],[121,"121-第四卷第9章之三.html","第四卷第 9 章（三） 科林門之戰，內戰與東方戰事收場（4.9.25–4.9.39）"],[122,"122-第四卷第10章之一.html","第四卷第 10 章（一） 蘇拉當上獨裁官：公敵名單、沒收土地與安置老兵（4.10.1–4.10.9）"],[123,"123-第四卷第10章之二.html","第四卷第 10 章（二） 蘇拉改組元老院和官制（4.10.10–4.10.17）"],[124,"124-第四卷第10章之三.html","第四卷第 10 章（三） 蘇拉的法庭、自治市和不聽話的將領（4.10.18–4.10.32）"],[125,"125-第四卷第10章之四.html","第四卷第 10 章（四） 蘇拉退位、去世，和蒙森的總評（4.10.33–4.10.42）"],[126,"126-第四卷第11章之一.html","第四卷第 11 章（一） 行省繳了多少，羅馬收到多少（4.11.1–4.11.13）"],[127,"127-第四卷第11章之二.html","第四卷第 11 章（二） 國庫的盈餘與羅馬人的生意（4.11.14–4.11.22）"],[128,"128-第四卷第11章之三.html","第四卷第 11 章（三） 資本家寡頭與他們的奢侈（4.11.23–4.11.33）"],[129,"129-第四卷第12章之一.html","第四卷第 12 章（一） 拉丁文、希臘文與哲學進羅馬（4.12.1–4.12.13）"],[130,"130-第四卷第12章之二.html","第四卷第 12 章（二） 沒人信的國教，擠滿人的外國神（4.12.14–4.12.27）"],[131,"131-第四卷第13章之一.html","第四卷第 13 章（一） 文學變得正確，也變得無力（4.13.1–4.13.6）"],[132,"132-第四卷第13章之二.html","第四卷第 13 章（二） 從鬧劇到諷刺詩，再到波利比烏斯的史書（4.13.7–4.13.14）"],[133,"133-第四卷第13章之三.html","第四卷第 13 章（三） 史書、學術與美術：創作衰退，研究興起（4.13.15–4.13.26）"],[134,"134-第五卷導論.html","第五卷導論"],[135,"135-第五卷第1章之一.html","第五卷第 1 章（一） 蘇拉死後：反對派點名，龐培與克拉蘇（5.1.1–5.1.9）"],[136,"136-第五卷第1章之二.html","第五卷第 1 章（二） 塞多留重起西班牙，雷必達在義大利造反（5.1.10–5.1.17）"],[137,"137-第五卷第1章之三.html","第五卷第 1 章（三） 雷必達戰敗，塞多留遇刺（5.1.18–5.1.34）"],[138,"138-第五卷第2章之一.html","第五卷第 2 章（一） 海盜的國家與提格拉尼斯的帝國（5.2.1–5.2.17）"],[139,"139-第五卷第2章之二.html","第五卷第 2 章（二） 圍城的人反被圍困，本都亡國（5.2.18–5.2.31）"],[140,"140-第五卷第2章之三.html","第五卷第 2 章（三） 盧庫魯斯遠征亞美尼亞，八年戰果一場空（5.2.32–5.2.50）"],[141,"141-第五卷第2章之四.html","第五卷第 2 章（四） 克里特陷落，斯巴達克斯起事（5.2.51–5.2.62）"],[142,"142-第五卷第3章之一.html","第五卷第 3 章（一） 龐培和克拉蘇聯手，拆掉蘇拉的政制（5.3.1–5.3.19）"],[143,"143-第五卷第3章之二.html","第五卷第 3 章（二） 龐培受命掃海又征東，元老院失勢（5.3.20–5.3.33）"],[144,"144-第五卷第4章之一.html","第五卷第 4 章（一） 龐培掃蕩海盜，一年收服兩王（5.4.1–5.4.13）"],[145,"145-第五卷第4章之二.html","第五卷第 4 章（二） 米特里達梯之死與敘利亞亂局（5.4.14–5.4.28）"],[146,"146-第五卷第4章之三.html","第五卷第 4 章（三） 龐培併吞敘利亞，重劃東方（5.4.29–5.4.42）"],[147,"147-第五卷第4章之四.html","第五卷第 4 章（四） 龐培建城，吹笛者買回王位（5.4.43–5.4.53）"],[148,"148-第五卷第5章之一.html","第五卷第 5 章（一） 加圖、民主派的清算與喀提林登場（5.5.1–5.5.15）"],[149,"149-第五卷第5章之二.html","第五卷第 5 章（二） 喀提林陰謀：土地法、兩次選舉與費蘇萊舉兵（5.5.16–5.5.26）"],[150,"150-第五卷第5章之三.html","第五卷第 5 章（三） 喀提林陰謀覆滅：十二月五日與皮斯托里亞（5.5.27–5.5.39）"],[151,"151-第五卷第6章之一.html","第五卷第 6 章（一） 龐培解散軍隊，凱撒乘虛而起（5.6.1–5.6.11）"],[152,"152-第五卷第6章之二.html","第五卷第 6 章（二） 凱撒任執政官，聯盟掌權（5.6.12–5.6.23）"],[153,"153-第五卷第7章之一.html","第五卷第 7 章（一） 征服西方的意義與凱撒到來前的高盧（5.7.1–5.7.15）"],[154,"154-第五卷第7章之二.html","第五卷第 7 章（二） 高盧的騎士、德魯伊和鬆散聯盟（5.7.16–5.7.31）"],[155,"155-第五卷第7章之三.html","第五卷第 7 章（三） 日耳曼人渡河，凱撒擊退赫爾維蒂人（5.7.32–5.7.45）"],[156,"156-第五卷第7章之四.html","第五卷第 7 章（四） 打退阿里奧維斯圖斯，征服高盧（5.7.46–5.7.60）"],[157,"157-第五卷第7章之五.html","第五卷第 7 章（五） 渡萊茵、跨海峽，高盧再起（5.7.61–5.7.73）"],[158,"158-第五卷第7章之六.html","第五卷第 7 章（六） 阿萊西亞決戰與維欽托利之死（5.7.74–5.7.89）"],[159,"159-第五卷第7章之七.html","第五卷第 7 章（七） 高盧平定與新的達契亞王國（5.7.90–5.7.104）"],[160,"160-第五卷第8章之一.html","第五卷第 8 章（一） 龐培管不住首都，克洛狄烏斯橫行街頭（5.8.1–5.8.12）"],[161,"161-第五卷第8章之二.html","第五卷第 8 章（二） 盧卡會議與君主制的成形（5.8.13–5.8.21）"],[162,"162-第五卷第8章之三.html","第五卷第 8 章（三） 米洛殺克洛狄烏斯，龐培獨掌執政官（5.8.22–5.8.34）"],[163,"163-第五卷第9章之一.html","第五卷第 9 章（一） 卡萊之敗：克拉蘇死在沙漠裡（5.9.1–5.9.12）"],[164,"164-第五卷第9章之二.html","第五卷第 9 章（二） 帕提亞退兵，龐培與凱撒走向決裂（5.9.13–5.9.27）"],[165,"165-第五卷第9章之三.html","第五卷第 9 章（三） 骰子已經擲出（5.9.28–5.9.41）"],[166,"166-第五卷第10章之一.html","第五卷第 10 章（一） 內戰開打前的盤點（5.10.1–5.10.15）"],[167,"167-第五卷第10章之二.html","第五卷第 10 章（二） 凱撒六十天拿下義大利（5.10.16–5.10.30）"],[168,"168-第五卷第10章之三.html","第五卷第 10 章（三） 西班牙不戰而下，庫里奧戰死阿非利加（5.10.31–5.10.47）"],[169,"169-第五卷第10章之四.html","第五卷第 10 章（四） 流亡的元老院，冬天的海峽（5.10.48–5.10.61）"],[170,"170-第五卷第10章之五.html","第五卷第 10 章（五） 狄拉奇烏姆的勝敗與法薩盧斯會戰（5.10.62–5.10.72）"],[171,"171-第五卷第10章之六.html","第五卷第 10 章（六） 法薩盧斯之後與龐培之死（5.10.73–5.10.87）"],[172,"172-第五卷第10章之七.html","第五卷第 10 章（七） 亞歷山大里亞的圍城與澤拉之戰（5.10.88–5.10.103）"],[173,"173-第五卷第10章之八.html","第五卷第 10 章（八） 塔普蘇斯與加圖之死（5.10.104–5.10.114）"],[174,"174-第五卷第11章之一.html","第五卷第 11 章（一） 凱撒的畫像，和兩場廢債鬧劇（5.11.1–5.11.10）"],[175,"175-第五卷第11章之二.html","第五卷第 11 章（二） 寬恕敵人，獨攬大權（5.11.11–5.11.23）"],[176,"176-第五卷第11章之三.html","第五卷第 11 章（三） 凱撒把王權請回來（5.11.24–5.11.36）"],[177,"177-第五卷第11章之四.html","第五卷第 11 章（四） 不靠軍隊的君主（5.11.37–5.11.50）"],[178,"178-第五卷第11章之五.html","第五卷第 11 章（五） 凱撒整頓財政和首都（5.11.51–5.11.64）"],[179,"179-第五卷第11章之六.html","第五卷第 11 章（六） 改造羅馬的藍圖，百萬富翁和乞丐的國家（5.11.65–5.11.74）"],[180,"180-第五卷第11章之七.html","第五卷第 11 章（七） 宴席、債務與凱撒的藥方（5.11.75–5.11.86）"],[181,"181-第五卷第11章之八.html","第五卷第 11 章（八） 高利貸法、分地和行省新政（5.11.87–5.11.103）"],[182,"182-第五卷第11章之九.html","第五卷第 11 章（九） 一個新的帝國國民（5.11.104–5.11.119）"],[183,"183-第五卷第11章之十.html","第五卷第 11 章（十） 凱撒留給帝國的法律、貨幣和曆法（5.11.120–5.11.129）"],[184,"184-第五卷第12章之一.html","第五卷第 12 章（一） 羅馬人拜什麼神，怎樣說話寫文章（5.12.1–5.12.14）"],[185,"185-第五卷第12章之二.html","第五卷第 12 章（二） 從羅馬的書店到龐培的劇場（5.12.15–5.12.23）"],[186,"186-第五卷第12章之三.html","第五卷第 12 章（三） 盧克萊修、卡圖盧斯和瓦羅（5.12.24–5.12.35）"],[187,"187-第五卷第12章之四.html","第五卷第 12 章（四） 羅馬人怎樣寫自己的歷史（5.12.36–5.12.46）"],[188,"188-第五卷第12章之五.html","第五卷第 12 章（五） 西塞羅、瓦羅和共和國的最後一頁（5.12.47–5.12.60）"],[189,"189-第八卷導論.html","第八卷導論"],[190,"190-第八卷蒙森的序.html","第八卷蒙森的序 隔了三十年，跳過兩卷寫行省（0.4.1–0.4.2）"],[191,"191-第八卷哈弗菲爾德的編者說明.html","第八卷哈弗菲爾德的編者說明 二十四年後的修訂者怎麼看這本書（0.5.1–0.5.3）"],[192,"192-第八卷導論原文.html","第八卷導論 帝國的成績要到行省去找（8.0.1–8.0.5）"],[193,"193-第八卷第1章之一.html","第八卷第 1 章（一） 奧古斯都關上北門（8.1.1–8.1.12）"],[194,"194-第八卷第1章之二.html","第八卷第 1 章（二） 阿爾卑斯山的道路，多瑙河與萊茵河的攻勢（8.1.13–8.1.21）"],[195,"195-第八卷第1章之三.html","第八卷第 1 章（三） 德魯蘇斯打到易北河，多瑙河流域大起事（8.1.22–8.1.31）"],[196,"196-第八卷第1章之四.html","第八卷第 1 章（四） 伊利里亞平定，瓦盧斯全軍覆沒（8.1.32–8.1.39）"],[197,"197-第八卷第1章之五.html","第八卷第 1 章（五） 放棄易北河，退回萊茵河（8.1.40–8.1.51）"],[198,"198-第八卷第2章.html","第八卷第 2 章 西班牙：駐軍、城市化與拉丁文壇（8.2.1–8.2.14）"],[199,"199-第八卷第3章之一.html","第八卷第 3 章（一） 高盧怎樣變成羅馬的（8.3.1–8.3.11）"],[200,"200-第八卷第3章之二.html","第八卷第 3 章（二） 高盧的部族區、里昂祭壇與克爾特語（8.3.12–8.3.21）"],[201,"201-第八卷第3章之三.html","第八卷第 3 章（三） 高盧的神祇、葡萄與學堂（8.3.22–8.3.30）"],[202,"202-第八卷第4章之一.html","第八卷第 4 章（一） 退到萊茵河：下日耳曼的邊境（8.4.1–8.4.11）"],[203,"203-第八卷第4章之二.html","第八卷第 4 章（二） 巴塔維人起事與高盧帝國（8.4.12–8.4.28）"],[204,"204-第八卷第4章之三.html","第八卷第 4 章（三） 右岸各族的沉寂與上日耳曼的邊牆（8.4.29–8.4.39）"],[205,"205-第八卷第4章之四.html","第八卷第 4 章（四） 邊牆內外，萊茵河右岸的得與失（8.4.40–8.4.49）"],[206,"206-第八卷第5章之一.html","第八卷第 5 章（一） 克勞狄烏斯征服不列顛與布狄卡起義（8.5.1–8.5.14）"],[207,"207-第八卷第5章之二.html","第八卷第 5 章（二） 北方的極限與兩道長城（8.5.15–8.5.29）"],[208,"208-第八卷第6章之一.html","第八卷第 6 章（一） 多瑙河邊界上的行省：雷蒂亞到潘諾尼亞（8.6.1–8.6.13）"],[209,"209-第八卷第6章之二.html","第八卷第 6 章（二） 色雷斯人與多瑙河左岸的鄰居（8.6.14–8.6.23）"],[210,"210-第八卷第6章之三.html","第八卷第 6 章（三） 德凱巴魯斯的挑戰與圖拉真征服達契亞（8.6.24–8.6.30）"],[211,"211-第八卷第6章之四.html","第八卷第 6 章（四） 馬科曼尼戰爭與哥德人的到來（8.6.31–8.6.44）"],[212,"212-第八卷第6章之五.html","第八卷第 6 章（五） 德西烏斯戰死，哥德人從陸海南下（8.6.45–8.6.55）"],[213,"213-第八卷第7章之一.html","第八卷第 7 章（一） 近鄰同盟、自由城市與尼祿的解放（8.7.1–8.7.12）"],[214,"214-第八卷第7章之二.html","第八卷第 7 章（二） 自由城市、行省議會與凋零的希臘（8.7.13–8.7.20）"],[215,"215-第八卷第7章之三.html","第八卷第 7 章（三） 普魯塔克與乞討度日的雅典（8.7.21–8.7.32）"],[216,"216-第八卷第7章之四.html","第八卷第 7 章（四） 賽會、榮銜與尼科波利斯（8.7.33–8.7.43）"],[217,"217-第八卷第7章之五.html","第八卷第 7 章（五） 馬其頓半是希臘，色雷斯要靠皇帝建城（8.7.44–8.7.53）"],[218,"218-第八卷第7章之六.html","第八卷第 7 章（六） 黑海邊的希臘城市與博斯普魯斯王國（8.7.54–8.7.60）"],[219,"219-第八卷第8章之一.html","第八卷第 8 章（一） 帝國治下的小亞細亞（8.8.1–8.8.13）"],[220,"220-第八卷第8章之二.html","第八卷第 8 章（二） 山裡的海盜，亞洲的高盧人（8.8.14–8.8.25）"],[221,"221-第八卷第8章之三.html","第八卷第 8 章（三） 皇帝神廟與城市的好勝心（8.8.26–8.8.33）"],[222,"222-第八卷第8章之四.html","第八卷第 8 章（四） 西狄馬的石墓與士麥那的講壇（8.8.34–8.8.45）"],[223,"223-第八卷第9章之一.html","第八卷第 9 章（一） 羅馬唯一的大鄰國帕提亞（8.9.1–8.9.11）"],[224,"224-第八卷第9章之二.html","第八卷第 9 章（二） 帕提亞的東西兩面，和第一次反攻（8.9.12–8.9.24）"],[225,"225-第八卷第9章之三.html","第八卷第 9 章（三） 安東尼的米底遠征與奧古斯都接手（8.9.25–8.9.32）"],[226,"226-第八卷第9章之四.html","第八卷第 9 章（四） 幼發拉底河邊的拉鋸：從奧古斯都到克勞狄烏斯（8.9.33–8.9.44）"],[227,"227-第八卷第9章之五.html","第八卷第 9 章（五） 科布羅出征亞美尼亞，蘭代亞之辱與尼祿時代的和約（8.9.45–8.9.55）"],[228,"228-第八卷第9章之六.html","第八卷第 9 章（六） 圖拉真打到波斯灣，哈德良全部退回（8.9.56–8.9.63）"],[229,"229-第八卷第9章之七.html","第八卷第 9 章（七） 幼發拉底河邊的百年拉鋸，薩珊王朝登場（8.9.64–8.9.71）"],[230,"230-第八卷第9章之八.html","第八卷第 9 章（八） 薩珊王朝興起與帕爾米拉登場（8.9.72–8.9.82）"],[231,"231-第八卷第9章之九.html","第八卷第 9 章（九） 皇帝被俘，帕爾米拉撐起東方（8.9.83–8.9.88）"],[232,"232-第八卷第9章之十.html","第八卷第 9 章（十） 芝諾比婭的興亡，東方邊界重劃（8.9.89–8.9.94）"],[233,"233-第八卷第10章之一.html","第八卷第 10 章（一） 敘利亞：總督、軍隊與希臘化的外衣（8.10.1–8.10.11）"],[234,"234-第八卷第10章之二.html","第八卷第 10 章（二） 安條克的享樂與敘利亞的工坊（8.10.12–8.10.20）"],[235,"235-第八卷第10章之三.html","第八卷第 10 章（三） 敘利亞商人走西方，希律開發沙漠邊（8.10.21–8.10.29）"],[236,"236-第八卷第10章之四.html","第八卷第 10 章（四） 納巴泰併入羅馬，沙漠邊緣蓋起石頭城（8.10.30–8.10.36）"],[237,"237-第八卷第11章之一.html","第八卷第 11 章（一） 沒有國家的教會，遍布各地的猶太人（8.11.1–8.11.12）"],[238,"238-第八卷第11章之二.html","第八卷第 11 章（二） 希律王朝與猶太地設省（8.11.13–8.11.26）"],[239,"239-第八卷第11章之三.html","第八卷第 11 章（三） 猶太行省與聖殿裡的皇帝像（8.11.27–8.11.32）"],[240,"240-第八卷第11章之四.html","第八卷第 11 章（四） 神像的陰影與起事前夜（8.11.33–8.11.38）"],[241,"241-第八卷第11章之五.html","第八卷第 11 章（五） 耶路撒冷的起事與毀滅（8.11.39–8.11.51）"],[242,"242-第八卷第11章之六.html","第八卷第 11 章（六） 聖殿毀後兩次大起事，猶太教從此改變（8.11.52–8.11.65）"],[243,"243-第八卷第12章之一.html","第八卷第 12 章（一） 元老不得踏入的行省（8.12.1–8.12.11）"],[244,"244-第八卷第12章之二.html","第八卷第 12 章（二） 王宮撤走以後的埃及（8.12.12–8.12.20）"],[245,"245-第八卷第12章之三.html","第八卷第 12 章（三） 紙草、玻璃與愛鬧事的亞歷山大里亞（8.12.21–8.12.30）"],[246,"246-第八卷第12章之四.html","第八卷第 12 章（四） 亞歷山大里亞的學者和埃及的南疆（8.12.31–8.12.38）"],[247,"247-第八卷第12章之五.html","第八卷第 12 章（五） 紅海兩岸：阿克蘇姆與南阿拉伯（8.12.39–8.12.47）"],[248,"248-第八卷第12章之六.html","第八卷第 12 章（六） 加盧斯兵敗葉門，埃及船直航印度（8.12.48–8.12.58）"],[249,"249-第八卷第13章之一.html","第八卷第 13 章（一） 北非這座島，和兩個茅利塔尼亞王國（8.13.1–8.13.11）"],[250,"250-第八卷第13章之二.html","第八卷第 13 章（二） 塔克法里納斯與沙漠邊疆（8.13.12–8.13.19）"],[251,"251-第八卷第13章之三.html","第八卷第 13 章（三） 阿非利加的語言、城市與地產（8.13.20–8.13.29）"],[252,"252-第八卷第13章之四.html","第八卷第 13 章（四） 羅馬的糧倉，拉丁教會的搖籃（8.13.30–8.13.39）"],[253,"253-第八卷附錄.html","第八卷附錄〈羅馬不列顛〉 修訂者的附錄〈羅馬不列顛〉（8.14.1–8.14.17）"]]}];
// 五書共用閱讀器。閱讀紀錄和筆記只保存在此瀏覽器。
(() => {
"use strict";
const books=window.ReadingBooks, root=document.documentElement;
if (!books) return;
const home=new URL('../../schopenhauer-fourfold-root-zh/library/',document.currentScript.src), base=new URL('../../',home);
const qs=(s,p=document)=>p.querySelector(s), all=(s,p=document)=>[...p.querySelectorAll(s)];
const book=books.find(b=>location.pathname.includes('/'+b.slug+'/'));
const library=root.dataset.page==='library';
if (!book&&!library) return;
const filename=decodeURIComponent(location.pathname.split('/').pop());
const idx=book?.lessons.findIndex(x=>x[1]===filename);
const prefix='study:1:';
const id=book?.slug+'/'+idx;
const storageWarning=()=>toast('瀏覽器無法儲存，請確認儲存空間及隱私設定。');
function read(key,fallback) {
  try {return JSON.parse(localStorage.getItem(prefix+key))??fallback} catch{return fallback}
}
function save(key,value) {
  try {localStorage.setItem(prefix+key,JSON.stringify(value));return true} catch {storageWarning();return false}
}
const historyList=()=>read('visits',[]);
const annotations=()=>read('notes',[]);
const cfg=read('look',{});
const node=(tag,cl='',...children)=>{
 const e=document.createElement(tag);if(cl)e.className=cl;
 e.append(...children.filter(c=>c!=null));return e;
};
const link=(content,url,cl='')=>{const e=node('a',cl,content);e.href=url;return e};
const button=(content,click,cl='')=>{const b=node('button',cl,content);b.type='button';b.onclick=click;return b};
const paths={book:"M2 4 Q7 2 12 6 Q17 2 22 4 V20 Q17 18 12 22 Q7 18 2 20Z M12 6V22",search:"M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10 M15 15L22 22",bookmark:"M5 3H19V22L12 17L5 22Z",note:"M13 4H3V21H20V12 M8 16L9 12L19 2L22 5L12 15Z",list:"M3 5H21M3 12H21M3 19H21",close:"M5 5L19 19M5 19L19 5",pin:"M12 22Q-2 7 12 2Q26 7 12 22 M15 9A3 3 0 1 0 9 9A3 3 0 1 0 15 9",arrow:"M9 5L16 12L9 19"};
function icon(name){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','sketch');
 svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);
 svg.append(path);return svg
}
function named(e,t){e.setAttribute('aria-label',t);e.title=t;return e}
function toast(text){
 const m=qs('.study-toast')||node('div','study-toast');
 m.setAttribute('role','status');m.textContent=text;document.body.append(m);
 clearTimeout(m.timer);m.timer=setTimeout(()=>m.remove(),3600)
}
const bookUrl=(b,f='目錄.html')=>new URL(b.slug+'/講義/'+f,base);
const homeUrl=(tab='')=>new URL('index.html'+(tab?'#'+tab:''),home);
const locate=(rec)=>{
 const b=books.find(t=>t.slug===rec.slug),url=bookUrl(b,b.lessons[rec.i][1]);
 url.hash=rec.at||'resume';return url;
};
const entry=(r)=>books.find(b=>b.slug===r.slug);
const info=(r)=>{const b=entry(r);return b.name+'　·　第 '+b.lessons[r.i][0]+' 課'};
function valid(r){return !!(r&&entry(r)?.lessons[r.i])}
function meter(pct){
 const track=node('progress','meter');track.max=100;track.value=pct;
 return named(track,'本課進度 '+pct+'%')
}
function bar(){
 const title=link(icon('book'),homeUrl(),'brand');title.append('我的書房');
 const find=named(link(icon('search'),homeUrl('search'+(!library&&book?'?book='+book.slug:'')),'tool'),'搜尋');
 const display=named(button('Aa',()=>{
  const [body]=modal('顯示設定');body.append(...appearance())
 },'tool type-btn'),'顯示設定');
 return node('div','study-head',title,find,display)
}
function palette(){
 if (cfg.color) root.dataset.theme=cfg.color==='auto'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):cfg.color==='black'?'dark':cfg.color;
 root.classList.toggle('pitch',cfg.color==='black');
 if(cfg.size)root.style.setProperty('--fs',cfg.size);
 root.style.setProperty('--leading',cfg.leading||'2.05');
 root.style.setProperty('--tracking',(cfg.tracking||0)+'em');
 root.style.setProperty('--measure',(cfg.measure||38)+'em');
 root.classList.toggle('immersion',!!cfg.immersive)
}
const tabs=[['','藏書'],['marks','書籤'],['notes','畫線與筆記'],['recent','紀錄']];
function nav(active){
 const n=node('nav','shelf-nav');
 for(const [k,name] of tabs){const a=link(name,homeUrl(k));if(k===active)a.setAttribute('aria-current','page');n.append(a)}
 return n
}
function modal(name){
 const d=node('dialog','study-dialog');const body=node('div','study-body');
 const close=named(button(icon('close'),()=>d.close(),'tool'),'關閉');
 d.append(node('div','panel-title',node('h2','',name),close),body);
 d.setAttribute('aria-label',name);d.onclick=e=>{if(e.target===d)d.close()};
 d.onclose=()=>d.remove();document.body.append(d);d.showModal();
 return [body,d]
}
function headline(text,aside=''){return node('div','headline',node('h1','',text),node('span','dim',aside))}
function askRemove(rec,done){
 const [body,d]=modal(rec.type==='mark'?'移除這個書籤？':'移除這筆畫線和筆記？');
 body.append(node('p','','移除後無法復原。'),node('div','spread',button('取消',()=>d.close(),'ctl'),button('移除',()=>{
   if(save('notes',annotations().filter(x=>x.uid!==rec.uid))){d.close();done()}
 },'ctl primary')))
}
function editor(r,done,editing=false){
 const [body,d]=modal(editing?'編輯筆記':'新增筆記');
 const field=node('textarea','note-field');field.value=r.note||'';field.rows=5;
 field.placeholder='寫下讀到這裡的想法…';named(field,'筆記內容');
 body.append(node('blockquote','quote',r.quote||r.title),field,node('small','dim','只保存在這個瀏覽器'),
 node('div','spread',button('取消',()=>d.close(),'ctl'),button('儲存筆記',()=>{
  const next={...r,note:field.value.trim(),time:Date.now()};
  if(save('notes',[next,...annotations().filter(x=>x.uid!==r.uid)])){d.close();done();toast('筆記已儲存')}
 },'ctl primary')));
 field.focus()
}
function resume(rec) {
 const b=entry(rec), lead=node('div','resume-text',
  node('div','kicker','上次讀到　／　'+b.author),node('h2','',b.name),
  node('div','resume-label','第 '+b.lessons[rec.i][0]+' 課　'+rec.title),
  node('div','progress-info',meter(rec.pct),node('small','dim',rec.pct+'%')));
 return node('div','resume',lead,link('接著讀　→',locate(rec),'ctl primary'))
}
function shelf(main,tab){
 const visits=historyList().filter(valid),ann=annotations().filter(valid);
 if(!tab){
  main.append(headline('藏書','5 部著作　·　742 課'),visits.length?resume(visits[0]):node('p','dim','選一本書開始。下次回來，可以從上次讀到的段落接著讀。'),nav(tab));
  const groups=node('div','shelf-groups');
  for(const [i,title] of ['哲學','歷史'].entries()){
   const section=node('section','shelf-group',node('h2','',title));
   books.forEach((b,k)=>{
    if((k<2)!==(i===0))return;
    const rec=visits.find(r=>r.slug===b.slug);
    const cover=node('span','spine',node('span','',['I','II','III','IV','V'][k]),node('span','sunburst'));
    cover.setAttribute('aria-hidden','true');cover.style.backgroundColor=['#314f4c','#874631','#3f5166','#71403e','#6e6043'][k];
    const detail=b.author+'　·　'+b.count+' 課'+(rec?'　·　讀到第 '+b.lessons[rec.i][0]+' 課':'');
    const a=link(cover,bookUrl(b),'volume');
    a.append(node('span','book-label',node('strong','',b.name),node('small','dim',detail)),icon('arrow'));
    section.append(a)
   });groups.append(section)
  }main.append(groups)
 }else{
  main.append(headline('我的閱讀'),nav(tab));
  const list=tab==='recent'?visits:ann.filter(r=>(r.type==='mark')===(tab==='marks'));
  if(!list.length){
   main.append(node('h2','empty-title',{marks:'還沒有書籤',recent:'尚無閱讀紀錄',notes:'還沒有畫線或筆記'}[tab]),node('p','dim',tab==='marks'?'閱讀時點頁首的書籤圖示，就能把段落存到這裡。':tab==='recent'?'開始閱讀後，這裡會顯示最近讀過的課。':'選取正文後，可以畫線或寫下筆記。'),link('回到藏書',homeUrl(),'ctl'))
  }
  for(const r of list){
   const jump=link(node('small','dim',info(r)),locate(r),'item-hit');
   jump.append(node('strong','',r.quote||r.title));
   if(r.note)jump.append(node('p','',r.note));
   if(tab==='recent')jump.append(meter(r.pct),node('small','dim','本課 '+r.pct+'%　'+new Date(r.time).toLocaleDateString('zh-TW')));
   const actions=node('div','row-actions');
   if(tab==='notes')actions.append(button('編輯',()=>editor(r,renderLibrary,true),'plain'));
   if(tab!=='recent')actions.append(button('移除',()=>askRemove(r,renderLibrary),'plain'));
   else actions.append(link('接著讀',locate(r),'plain'));
   main.append(node('article','saved-item',jump,actions))
  }
 }
 main.append(node('footer','study-foot','閱讀資料只儲存在這個瀏覽器。清除網站資料會移除紀錄、畫線和筆記。'))
}
let generation=0;
function select(label,opts,active){
 const s=named(node('select','ctl'),label);
 for(const [key,name] of opts){s.add(new Option(name,key));if(key===active)s.value=key}
 return s
}
function chunk(url){
 return new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=url;
  const remove=()=>{clearTimeout(timer);s.remove()};
  const timer=setTimeout(()=>{remove();reject(Error('timeout'))},18000);
  s.onload=()=>{remove();Array.isArray(s.payload)?resolve(s.payload):reject(Error('empty'))};
  s.onerror=()=>{remove();reject(Error('load'))};document.head.append(s)
 })
}
const kinds=['課名與章節','正文','註解','小卡','外文','導讀與練習'];
const fold=s=>s.replace(/\s+/gu,' ').trim().toLowerCase();
function search(main,args){
 main.append(headline('搜尋'));
 const q=named(node('input','query'),'搜尋文字');q.type='search';q.maxLength=160;q.value=(args.get('q')||'').slice(0,160);q.placeholder='輸入課名、人名、正文或註解';
 const scope=select('搜尋書籍',[['','全部書籍'],...books.map(b=>[b.slug,b.name])],args.get('book'));
 const type=select('搜尋內容',[['','全部內容'],...kinds.map((s,i)=>[String(i),s])],args.get('kind'));
 const feedback=node('p','feedback');feedback.setAttribute('role','status');
 const results=node('div','hits'),more=node('div','actions'),form=node('form','search-form',node('div','searchbox',q,named(button(icon('search'),null,'tool'),'開始搜尋')),node('div','actions',scope,type));
 qs('button',form).type='submit';main.append(form,feedback,results,more);
 let timer;
 const run=async()=>{
  if(!form.isConnected)return;
  const ticket=++generation;clearTimeout(timer);
  const want=fold(q.value),terms=new URLSearchParams();
  if(scope.value)terms.set('book',scope.value);
  if(type.value)terms.set('kind',type.value);
  if(want)terms.set('q',q.value.trim());
  try{history.replaceState(null,'','#search?'+terms)}catch{/* 部分瀏覽器不允許本機檔案更新網址。 */}
  results.replaceChildren();more.replaceChildren();
  if(!want){feedback.textContent='可搜尋課名、正文、註解、小卡與原文。';return}
  const found=[];let count=0,shown=0,failed=0;
  const show=(limit=shown+35)=>{
   const max=Math.min(found.length,limit);
   while(shown<max){
    const [b,i,sec,kind,str,at]=found[shown++];
    const l=b.lessons[i],url=bookUrl(b,l[1]);
    url.hash='hit='+encodeURIComponent(JSON.stringify([sec,kind,want,str.slice(Math.max(0,at-20),at+want.length+20)]));
    const a=link(node('small','dim',b.name+'　·　第 '+l[0]+' 課　·　'+kinds[kind]),url,'result');
    const snip=node('p','',at>30?'…':'',str.slice(Math.max(0,at-30),at),node('mark','',str.slice(at,at+want.length)),str.slice(at+want.length,at+want.length+53),str.length>at+want.length+53?'…':'');
    a.append(node('strong','',l[2]),snip);results.append(a)
   }
   more.replaceChildren();if(shown<found.length)more.append(button('顯示更多結果',()=>show(),'ctl'))
  };
  feedback.textContent='正在搜尋…';
  const targets=books.filter(b=>!scope.value||scope.value===b.slug);
  const total=targets.reduce((n,b)=>n+b.count,0);
  // 每批只載入三份索引，依卷次顯示結果。換關鍵字後不再排入舊搜尋。
  const files=targets.flatMap(b=>b.chunks.map(([name,size])=>[b,name,size]));
  for(let j=0;j<files.length;j+=3){
   const batch=files.slice(j,j+3).map(([b,name,size])=>
    chunk(new URL(b.slug+'/library-index/'+name,base)).then(data=>[b,size,data],()=>null));
   for(const pending of batch){
   const result=await pending;
   if(generation!==ticket)return;
   if(!result){failed++;continue}
   const [b,size,data]=result;
   for(const [i,rows] of data)for (const [sec,cat,text] of rows){
    if(type.value!==''&&cat!==Number(type.value))continue;
    const at=fold(text).indexOf(want);
    if(at>=0)found.push([b,i,sec,cat,text,at])
   }
   count+=size;
   if(shown<35||(shown<found.length&&!more.childElementCount))show(Math.max(35,shown));
   feedback.textContent='已搜尋 '+count+' / '+total+' 課　·　找到 '+found.length+' 段'
   }
  }
  if(generation!==ticket)return;
  if(!found.length&&!failed)feedback.textContent='找不到符合的內容。試試縮短關鍵詞，或換一種譯名。';
  if(failed){feedback.textContent='有 '+failed+' 份索引未能載入，目前顯示部分結果。';feedback.append(button('再試一次',run,'plain'))}
 };
 form.onsubmit=e=>{e.preventDefault();run()};
 scope.onchange=type.onchange=run;q.oninput=()=>{generation++;clearTimeout(timer);timer=setTimeout(run,410)};
 run();if(!q.value)q.focus()
}
function renderLibrary(){
 generation++;
 const main=qs('#library');main.replaceChildren(bar());
 const [tab,args]=location.hash.slice(1).split('?');if(tab==='search')search(main,new URLSearchParams(args));else shelf(main,tab);
 window.scrollTo(0,0)
}

function openParents(elm){
 for(let p=elm;p;p=p.parentElement){
  if(p.matches('details')) p.open=true;
  if(p.matches('section.fold'))setOpen(p,true)
 }
}
function go(elm,ratio=0,reveal=true){
 if(!elm)return;
 if(reveal)openParents(elm);
 const r=elm.getBoundingClientRect();
 window.scrollBy({top:r.top-82+ratio*r.height,behavior:'instant'});
 elm.classList.remove('found');requestAnimationFrame(()=>elm.classList.add('found'))
}
function accordion(title,...content){
 const summary=node('summary','',title);
 return node('details','chapter',summary,...content)
}
function catalog(){
 const header=qs('header.top'), visits=historyList().filter(r=>r.slug===book.slug&&valid(r));
 const prev=visits[0];const b=bar();
 qs('.prefs',header)?.remove();
 header.before(b);
 qs('h1',header).textContent=book.name;
 qs('.eyebrow',header).textContent=book.author+'　／　全書目錄';
 const box=node('div','actions',link('從第 '+book.lessons[0][0]+' 課開始',bookUrl(book,book.lessons[0][1]),'ctl primary'),link('搜尋全書',homeUrl('search?book='+book.slug),'ctl'),link('名詞對照表','名詞對照表.html','ctl'));
 const oldLinks=qs('.book-links',header);
 const jumps=oldLinks?all('a[href^="#"]',oldLinks):[];
 oldLinks?.remove();header.append(box);
 if(jumps.length)header.after(node('nav','volume-nav',...jumps));
 if(prev)header.append(resume(prev));
 const toggle=button('全部展開',()=>{
  const open=toggle.textContent==='全部展開';
  all('.outline details').forEach(d=>d.open=open);toggle.textContent=open?'全部收合':'全部展開'
 },'plain');
 const menu=node('div','outline',node('div','spread',node('b','dim','各卷與章節'),toggle));
 const how=all('.wrap>section').find(s=>!s.querySelector('div.map'));
 if(how){const d=accordion('怎麼讀');how.before(d);d.append(how)}
 const volumes=all('.wrap>section>h2').filter(h=>h.id!=='toc');
 const anchors=new Map();
 function labelVisit(anchor,rec,isLast){
  qs('.read-state',anchor)?.remove();
  anchor.href=locate(rec);
  anchor.append(node('small','read-state',(isLast?'接著讀':'讀到')+'　'+rec.pct+'%'));
  if(isLast)openParents(anchor)
 }
 let parent=menu;
 for(const item of all('.wrap>section>h2, .wrap>section>h3, .wrap>section>div.map')){
  if(volumes.includes(item)){
   parent=accordion(item.textContent);parent.id=item.id;item.removeAttribute('id');item.remove();menu.append(parent)
  }else if(item.matches('div.map')){
   const heading=item.previousElementSibling;
   if(!heading?.matches('h3'))continue;
   const ch=accordion(heading.textContent,item);ch.id=heading.id;heading.remove();
   parent.append(ch);
   for(const anchor of all('a',item)){
    const n=book.lessons.findIndex(l=>l[1]===decodeURIComponent(anchor.getAttribute('href')));
    const rec=visits.find(r=>r.i===n);
    anchors.set(n,anchor);
    if(rec)labelVisit(anchor,rec,prev===rec)
   }
  }
 }
 if(!prev&&menu.querySelector('details'))menu.querySelector('details').open=true;
 const target=qs('.volume-nav')||header;target.after(menu);
 const toc=qs('#toc');if(toc){toc.removeAttribute('id');menu.id='toc';toc.remove()}
 const jump=()=>{if(location.hash)go(document.getElementById(idFromHash(location.hash)))};
 window.addEventListener('hashchange',jump);jump();
 window.addEventListener('pageshow',e=>{
  if(!e.persisted)return;
  const current=historyList().filter(r=>r.slug===book.slug&&valid(r));
  qs('.resume',header)?.remove();
  if(current.length)header.append(resume(current[0]));
  for(const rec of current)if(anchors.has(rec.i))labelVisit(anchors.get(rec.i),rec,rec===current[0])
 });
 for(const anchor of all('.volume-nav a'))anchor.addEventListener('click',()=>{const d=document.getElementById(anchor.hash.slice(1));if(d)d.open=true})
}
function group(title,values,current,onSelect){
 const choices=node('div','choices');
 const row=node('div','setting',node('strong','',title),choices);
 for(const [name,k] of values){
  const btn=button(name,()=>{
   all('button',choices).forEach(x=>x.setAttribute('aria-pressed',String(x===btn)));onSelect(k)
  });
  btn.setAttribute('aria-pressed',String(current===k));choices.append(btn)
 }
 return row
}
function update(k,v){cfg[k]=v;save('look',cfg);palette()}
function appearance(){
 const sizes=library?[['小',.9],['標準',1],['大',1.15],['特大',1.3]]:SIZES;
 return [
  group('外觀',[['系統','auto'],['淺色','light'],['暖黑','dark'],['純黑','black']],cfg.color??(library?'auto':look.theme),v=>{
   if(!library){look.theme=v==='black'?'dark':v;writeStore(LOOK_KEY,look)}
   update('color',v)
  }),
  group('字級',sizes,cfg.size??(library?1:look.size),v=>{
   if(!library){look.size=v;writeStore(LOOK_KEY,look)}
   update('size',v)
  })
 ]
}
function lessonPage(){
 if(idx<0)return;
 const sections=all('.wrap > section');
 const folders=all('section.fold');
 const before=sections.filter(s=>!s.matches('.fold')&&s.querySelector('h3'));
 const mobile=matchMedia('(max-width:860px)');
 const header=qs('header.top'),nav=qs('nav.toc');
 const first=sections.find(s=>qs('.src',s))||folders[0];
 const number=book.lessons[idx][0];
 const title=book.lessons[idx][2];
 const record=historyList().find(r=>r.id===id);
 const currentMode=()=>read('mode-'+book.slug,'learn');
 const label={read:'純閱讀',learn:'學習',research:'研究'};
 const front=node('div','actions');
 const openText=button('直接讀正文　↓',()=>go(first),'ctl primary');
 const modeBtn=button(label[currentMode()]+'模式  ▾',()=>settings(),'ctl');
 front.append(openText,modeBtn);
 header.append(front);
 const menu=named(button(icon('list'),directory,'tool toc-link'),'本課目錄');
 menu.append('目錄');
 const homeLink=named(link(icon('book'),homeUrl(),'brand'),'書房');homeLink.append(node('span','','我的書房'));
 const crumb=link(book.name+'　／　第 '+number+' 課','目錄.html','crumb');
 const find=named(link(icon('search'),homeUrl('search?book='+book.slug),'tool'),'搜尋全書');
 const bookmark=named(button(icon('bookmark'),bookmarkHere,'tool'),'加入書籤');
 const write=named(button(icon('note'),()=>startNote(),'tool'),'寫筆記');
 const settingsButton=named(button('Aa',()=>settings(),'tool type-btn'),'顯示設定');
 const progress=meter(0);progress.classList.add('read-meter');
 const tools=node('div','reader-tools',homeLink,crumb,menu,find,bookmark,write,settingsButton,progress);
 header.before(tools);nav.hidden=true;
 for(const section of before){
  const heading=qs('h3',section);
  // Keep the glossary a separate action, even while the cards are collapsed.
  const glossary=qs('a.card-index',heading);
  glossary?.remove();
  const d=accordion(glossary?'名詞小卡':heading.textContent);
  const count=all('.card,svg.gmap',section).length;if(count)qs('summary',d).append('　'+count);
  const body=node('div','supplement');
  while(section.firstChild)body.append(section.firstChild);
  section.append(d);d.append(body);
  if(glossary){
   section.classList.add('with-index');
   section.append(glossary)
  }else heading.classList.add('in-supplement')
 }
 const intro=all('section>.chapter');
 function directory(){
  const [body,d]=modal('本課目錄');
  const current=position().sec;
  const own=new Set();
  for(const a of all(':scope > a',nav)){
   const href=a.getAttribute('href');
   if(!href||own.has(href))continue;
   own.add(href);
   if(href.startsWith('#')){
    const t=document.getElementById(decodeURIComponent(href.slice(1)));
    if(!t)continue;
    const dest=t.matches('section')?qs(':scope>.chapter',t)||t:t;
    const b=button(a.textContent,()=>{d.close();go(dest)},'dir-item');
    if(sections[current]===t.closest('section'))b.setAttribute('aria-current','true');
    body.append(b)
   }else body.append(link(a.textContent,href,'dir-item'))
  }
  if(!own.has('目錄.html'))body.append(link('全書目錄','目錄.html','dir-item'));
  if(!own.has('名詞對照表.html'))body.append(link('名詞對照表','名詞對照表.html','dir-item'))
 }
 const originalLook=readStore(LOOK_KEY);
 let defaultMobile=!originalLook?.notes&&read('mode-'+book.slug,'')==='';
 function applyMode(mode,manual){
  if(manual){
   save('mode-'+book.slug,mode);defaultMobile=false;
   for(const key of ['n','notes','en','grc','mark','diff','orig'])offPrefs.delete(key);
   if(mode==='read')for(const key of ['en','grc','mark','diff','orig'])offPrefs.add(key);
   look.terms=mode==='research'?'write':'tap';
   look.notes=mode==='read'||(mode==='learn'&&mobile.matches)?'tap':'show';
   saveOff(offPrefs);writeStore(LOOK_KEY,look);
   applyHidden(offPrefs);
   for(const d of all('details.en,details.grc'))d.open=mode==='research';
   for(const section of folders)setOpen(section,true);
   for(const d of intro)d.open=mode!=='read'&&!!qs('.gmapbox,.tl,table.flow',d);
   modeBtn.textContent=label[mode]+'模式  ▾';
  }else if(defaultMobile)look.notes=mobile.matches?'tap':'show';
  applyLook(look);palette()
 }
 applyMode(currentMode(),false);
 mobile.addEventListener('change',()=>{if(defaultMobile)applyMode(currentMode(),false)});
 if(currentMode()==='research')all('details.en,details.grc').forEach(d=>d.open=true);
 if(currentMode()!=='learn'&&!record)folders.forEach(s=>setOpen(s,true));
 function settings(){
  const [body,d]=modal('顯示設定');
  const control=(text,list,key,fallback)=>group(text,list,cfg[key]??fallback,v=>update(key,v));
  const immersive=button(cfg.immersive?'關閉':'開啟',()=>{
   update('immersive',!cfg.immersive);immersive.textContent=cfg.immersive?'關閉':'開啟';
   tools.classList.remove('tucked')
  },'ctl');
  body.append(group('閱讀模式',[['純閱讀','read'],['學習','learn'],['研究','research']],currentMode(),v=>applyMode(v,true)),
    ...appearance(),
    control('行距',[['緊密',1.75],['標準',2.05],['寬鬆',2.35]],'leading',2.05),
    control('字距',[['標準',0],['稍寬',.045],['寬',.09]],'tracking',0),
    control('正文寬度',[['窄',30],['標準',38],['寬',48]],'measure',38),
    node('div','spread',node('span','','沉浸閱讀'),immersive),
    button('更多顯示選項　›',()=>{d.close();advanced()},'dir-item'))
 }
 function advanced(){
  const [body,d]=modal('進階顯示設定');
  const persist=()=>{writeStore(LOOK_KEY,look);applyLook(look);palette()};
  body.append(group('註解',NOTE_MODES,look.notes,v=>{defaultMobile=false;look.notes=v;persist()}),
   group('名詞',TERM_MODES,look.terms,v=>{look.terms=v;persist()}));
  buildLessonPrefs(body,offPrefs);
  body.append(button('返回顯示設定',()=>{d.close();settings()},'plain'))
 }
 // 每段依課文順序編號。畫線由文字範圍重建，不寫入原始講義。
 const blocks=all('.wrap section :is(.src p,.notes .nt,.card,.box p,.gist,.en p,.grc p,.box li,.quiz p)').filter(e=>!e.closest('.card,.nt')||e.matches('.card,.nt'));
 blocks.forEach((el,n)=>el.dataset.block=n);
 const textNodes=(p)=>{
  const it=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);const out=[];
  for(let t=it.nextNode();t;t=it.nextNode())if(!t.parentElement.closest('button,.term-en,.n,.g,.sn,.k,.sref'))out.push(t);
  return out
 };
 const plain=p=>textNodes(p).map(n=>n.data).join('');
 function position(){
  const y=Math.min(window.innerHeight*.3,170);let active,sec=0;
  for(const [j,s] of sections.entries())if(s.getBoundingClientRect().top<=y)sec=j;
  for(const p of all('[data-block]',sections[sec])){
   const r=p.getBoundingClientRect();
   if(r.height&&r.bottom>80&&r.top<=y){active=p;break}
  }
  const r=(active||sections[sec]).getBoundingClientRect();
  const range=Math.max(1,root.scrollHeight-window.innerHeight);
  const pct=Math.min(100,Math.max(0,Math.round(scrollY/range*100)));
  const label=qs('h2,h3',sections[sec])?.textContent||title;
  return {slug:book.slug,id,i:idx,sec,block:active?+active.dataset.block:null,ratio:Math.min(1,Math.max(0,(82-r.top)/(r.height||1))),pct,title:label,time:Date.now()}
 }
 let timer,lastY=scrollY,touched=false,frame=0;
 const visit=()=>{
  if(!touched&&record)return;
  const here=position();
  const open=folders.map(s=>s.classList.contains('open'));
  const extras=all('section details:not(.prefs)').map(d=>d.open);
  save('state-'+id,{open,extras});save('visits',[here,...historyList().filter(r=>r.id!==id)].slice(0,742))
 };
 function updateProgress(){
  frame=0;
  const pct=Math.max(0,Math.min(100,Math.round(100*scrollY/Math.max(1,root.scrollHeight-innerHeight))));
  progress.value=pct;progress.setAttribute('aria-label','本課進度 '+pct+'%');
  if(Math.abs(scrollY-lastY)>7){
   tools.classList.toggle('tucked',!!cfg.immersive&&!draft&&scrollY>160&&scrollY>lastY&&!tools.contains(document.activeElement));lastY=scrollY
  }
 }
 function changed(){
  touched=true;clearTimeout(timer);timer=setTimeout(visit,480);
  if(!frame)frame=requestAnimationFrame(updateProgress)
 }
 window.addEventListener('scroll',changed,{passive:true});window.addEventListener('resize',updateProgress);
 document.addEventListener('click',e=>{if(e.target.closest('.fold-btn,summary,.setting,.prefs-all'))changed()});
 window.addEventListener('pagehide',()=>{clearTimeout(timer);visit()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)visit()});
 const unique=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const notes=()=>annotations().filter(x=>x.id===id);
 function markRecord(type,at){const r=position();return {...r,uid:unique(),at,type}}
 function bookmarkHere(){
  const r=markRecord('mark','');
  const old=notes().find(a=>a.type==='mark'&&a.sec===r.sec&&a.block===r.block);
  r.at='anchor='+r.uid;
  if(!old&&!save('notes',[r,...annotations()]))return;
  const [body,d]=modal(old?'這裡已有書籤':'已加入書籤');
  body.append(node('p','',info(r)),node('strong','',r.title),
   node('div','actions',link('查看書籤',homeUrl('marks'),'plain'),button('移除書籤',()=>{d.close();askRemove(old||r,()=>toast('已移除書籤'))},'plain')))
 }
 let draft,choosing=false,releaseTimer;
 const actions=node('div','writing-choice',button('畫線',()=>{
   if(!draft)return;
   if(save('notes',[draft,...annotations()])){draw();toast('已畫線');dismiss()}
  },'ctl primary'),button('寫筆記',()=>{if(draft)startNote()},'ctl'),button('取消',dismiss,'plain'));
 actions.setAttribute('role','group');actions.setAttribute('aria-label','選取文字');
 actions.hidden=true;tools.append(actions);
 function setDraft(value){
  draft=value;
  actions.hidden=!value;
  tools.classList.toggle('selecting',!!value);
  if(value)tools.classList.remove('tucked')
 }
 function dismiss(){
  clearTimeout(releaseTimer);choosing=false;
  setDraft(null);window.getSelection()?.removeAllRanges()
 }
 function startNote(){
  const r=draft||markRecord('note','');r.at='anchor='+r.uid;r.type='note';
  dismiss();editor(r,draw)
 }
 function selected(){
  const s=window.getSelection();
  if(!s||s.isCollapsed||!s.rangeCount)return;
  const range=s.getRangeAt(0);
  const get=n=>(n.nodeType===1?n:n.parentElement)?.closest('[data-block]');
  const p=get(range.startContainer),q=get(range.endContainer);if(!p||!q)return;
  const start=+p.dataset.block,end=+q.dataset.block;
  if(end<start)return;
  const selections=[];
  for(let j=start;j<=end;j++){
   const el=blocks[j];if(!el.getClientRects().length)continue;
   let a=0,b=0,offset=0,found=false;
   for(const t of textNodes(el)){
    if(range.intersectsNode(t)){
     if(!found)a=offset+(range.startContainer===t?range.startOffset:0);
     b=offset+(range.endContainer===t?range.endOffset:t.length);found=true
    }
    offset+=t.length
   }
   const quote=plain(el).slice(a,b);
   if(quote.trim())selections.push({j,a,b,quote})
  }
  if(!selections.length)return;
  const line=markRecord('line','');
  return {...line,at:'anchor='+line.uid,block:selections[0].j,sec:sections.indexOf(p.closest('section')),
   selections,quote:selections.map(r=>r.quote).join(' ')}
 }
 function syncSelection(){
  if(!choosing&&!qs('dialog[open]'))setDraft(selected())
 }
 // Safari may collapse the range between pressing a toolbar button and its click.
 actions.addEventListener('pointerdown',e=>{
  if(!e.target.closest('button'))return;
  clearTimeout(releaseTimer);choosing=true
 });
 actions.addEventListener('mousedown',e=>e.preventDefault());
 function release(){
  if(!choosing)return;
  clearTimeout(releaseTimer);
  releaseTimer=setTimeout(()=>{choosing=false;syncSelection()},400)
 }
 window.addEventListener('pointerup',release,true);
 window.addEventListener('pointercancel',release,true);
 document.addEventListener('selectionchange',syncSelection);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&draft)dismiss()});
 function draw(){
  for(const m of all('mark.personal'))m.replaceWith(...m.childNodes);
  for(const r of notes()){
   for(const piece of r.selections||[]){
    const el=blocks[piece.j];
    if(!el||plain(el).slice(piece.a,piece.b)!==piece.quote)continue;
    let off=0;
    for(const t of textNodes(el)){
     const a=Math.max(0,piece.a-off),b=Math.min(t.length,piece.b-off);off+=t.length;
     if(a>=b)continue;
     const range=document.createRange();range.setStart(t,a);range.setEnd(t,b);
     const m=node('mark','personal');m.dataset.uid=r.uid;range.surroundContents(m)
    }
   }
  }
 }
 document.addEventListener('click',e=>{
  const m=e.target.closest('mark.personal');if(!m||!window.getSelection()?.isCollapsed)return;
  const r=notes().find(a=>a.uid===m.dataset.uid);if(!r)return;
  e.preventDefault();e.stopPropagation();const [body,d]=modal(r.note?'我的筆記':'我的畫線');
  body.append(node('blockquote','quote',r.quote),node('p','',r.note||''),node('div','actions',
   button('編輯筆記',()=>{d.close();editor(r,draw,true)},'plain'),button('移除',()=>{d.close();askRemove(r,draw)},'plain')))
 },true);
 draw();

 // 地圖連結只採用本課 SVG 真的標出的地名，遇到同名則讓讀者選地圖。
 const maps=all('.gmapbox').filter(g=>qs('svg.gmap',g)&&qs('.zoom',g));
 const mapnames=new Map();
 maps.forEach((g,j)=>{
  for(const t of all('text.lab',g)){
   const k=t.textContent.trim();
   if(k.length<2)continue;
   if(!mapnames.has(k))mapnames.set(k,[]);
   if(!mapnames.get(k).includes(j))mapnames.get(k).push(j)
  }
 });
 const showPlace=(k,j)=>{
  const g=maps[j];qs('.zoom',g).click();
  const area=qs('.atlas-view'), t=all('.atlas-view text.lab').find(x=>x.textContent.trim()===k);
  if(!area||!t)return;
  t.classList.add('place-hit');
  const rect=t.getBoundingClientRect(),r=area.getBoundingClientRect();
  area.scrollLeft+=rect.left-r.left+rect.width/2-area.clientWidth/2;
  area.scrollTop+=rect.top-r.top+rect.height/2-area.clientHeight/2
 };
 const seenPlaces=new Set();
 for(const p of all('.src p:not(.fn-orig)')){
  const text=plain(p);
  const names=[...mapnames.keys()].filter(k=>!seenPlaces.has(k)&&text.includes(k)).sort((a,b)=>b.length-a.length);
  if(!names.length)continue;
  const group=node('div','place-links');
  for(const k of names){
   if(names.some(n=>n!==k&&n.includes(k)))continue;
   seenPlaces.add(k);
   const ids=mapnames.get(k);
   const open=()=>{
    if(ids.length===1)return showPlace(k,ids[0]);
    const [content,d]=modal(k+'　·　選擇地圖');
    for(const j of ids)content.append(button('地圖 '+(j+1)+'　'+(qs('svg',maps[j]).getAttribute('aria-label')||'').slice(0,40),()=>{d.close();showPlace(k,j)},'dir-item'))
   };
   const c=button(icon('pin'),open,'plain');c.append(k);group.append(c)
  }
  p.after(group)
 }
 const hitSelectors=['h2,h3,h4','.src p,.src li,.src tr,.src pre,.src .titlepage','.nt,.fn-orig','.card','.en p,.grc p,.en li,.en tr,.en pre,.en summary,.grc summary','.gist,p,li,summary,tr,figcaption,pre'];
 function showBlock(target){
  if(!target)return;
  const row=target.closest('.row');
  if(row&&target.closest('.nt'))row.classList.add('reveal-note');
  for(const parent of [target,...parents(target)])if(parent.matches('.fns,.en,.grc,.fn-orig,.nt,.diff-only,.eg'))parent.classList.add('reveal-hit')
 }
 function* parents(target){for(let n=target.parentElement;n;n=n.parentElement)yield n}
 function route(){
  const hash=location.hash.slice(1);
  if(hash.startsWith('hit=')){
   let values;try{values=JSON.parse(decodeURIComponent(hash.slice(4)))}catch{return}
   if(!Array.isArray(values))return;
   const [sec,kind,term,sample]=values;
   if(!Number.isInteger(sec)||!Number.isInteger(kind)||!hitSelectors[kind]||typeof term!=='string'||typeof sample!=='string')return;
   if(sec===-1){go(header);return}
   const s=sections[sec];if(!s)return;
   const possible=all(hitSelectors[kind],s);
   let target=possible.find(p=>fold(plain(p)).includes(fold(sample)))||possible.find(p=>fold(plain(p)).includes(fold(term)))||s;
   if(target.classList.contains('in-supplement'))target=target.closest('details');
   showBlock(target);go(target);target.classList.add('search-match')
  }else if(hash==='resume'||hash.startsWith('anchor=')){
   const r=hash==='resume'?historyList().find(t=>t.id===id):notes().find(a=>a.at===hash);
   if(!r)return;
   if(hash==='resume'){
    const state=read('state-'+id,{});
    folders.forEach((s,j)=>{if(typeof state.open?.[j]==='boolean')setOpen(s,state.open[j])});
    all('section details:not(.prefs)').forEach((d,j)=>{if(typeof state.extras?.[j]==='boolean')d.open=state.extras[j]})
   }
   const target=all('mark.personal').find(x=>x.dataset.uid===r.uid)||blocks[r.block]||sections[r.sec];
   showBlock(target);
   if(hash==='resume'&&r.pct===0&&r.block==null&&r.sec===0)window.scrollTo(0,0);
   else go(target,hash==='resume'?r.ratio:0,hash!=='resume'||r.block!=null)
  }else if(hash){
   let t;try{t=document.getElementById(decodeURIComponent(hash))}catch{return}
   if(t){showBlock(t);go(qs(':scope > .chapter',t)||t)}
  }
 }
 if(record&&!location.hash)front.prepend(link('接著讀　'+record.pct+'%',locate(record),'ctl'));
 document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');if(!a)return;
  const t=document.getElementById(a.hash.slice(1));
  if(t&&t.closest('.chapter'))openParents(t)
 },true);
 window.addEventListener('hashchange',route);
 window.addEventListener('pageshow',e=>{if(e.persisted)draw()});
 route();updateProgress();
 if(!record)visit()
}
function start(){
 root.classList.add('study');
 window.addEventListener('pageshow',e=>{if(e.persisted){Object.assign(cfg,read('look',{}));palette()}});
 if(library){
  if(!cfg.color)cfg.color='auto';
  renderLibrary();window.addEventListener('hashchange',renderLibrary);
  window.addEventListener('pageshow',e=>{if(e.persisted&&!location.hash.startsWith('#search'))renderLibrary()})
 }else if(root.dataset.page==='index')catalog();
 else if(root.dataset.page==='terms'){
  qs('header.top .prefs')?.remove();qs('header.top').before(bar())
 }
 else lessonPage();
 palette();
 matchMedia('(prefers-color-scheme: dark)').addEventListener('change',palette)
}
document.addEventListener('DOMContentLoaded',start,{once:true})
})();
