// nara-lang.js — لغة وحدة لكل شاشات NARA (de / ar / en).
// - لغة وحدة لكل الصفحات: المفتاح localStorage 'nara-lang'. بتختار من أي صفحة → كل الصفحات بنفس اللغة. كل جهاز بيحفظ اختياره لحاله.
// - كل اختيار بينكتب كمان بالمفاتيح القديمة (MIRRORS)، لأنو في ملفات بتقراها مباشرة.
// - data-section: بس للأجهزة القديمة: لحد أول اختيار جديد، كل قسم بيضل على لغته القديمة (LEGACY).
// - تاب تاني مفتوح: بيوصله التغيير لحاله (حدث 'nara-lang') بدون إعادة تحميل، كي ما تضيع طلبية مفتوحة.
// - العربي: لهجة شامية. الكلمات اللي ما بتترجم (أسماء شوارع، منتجات، Lieferando، BBQ، PIN، QR…) بتضل بحروف لاتينية.
// الاستعمال:
//   NARA_LANG.get()                         → 'de' | 'ar' | 'en'
//   NARA_LANG.set('ar')                     → بيحفظ وبيبعت حدث 'nara-lang'
//   NARA_LANG.t({de:'…', ar:'…', en:'…'})   → النص باللغة الحالية (الألماني إذا ناقص)
//   NARA_LANG.pick('Einzel / بدون منيو')    → لنصوص البيانات القديمة "ألماني / عربي": بيرجّع القسم المناسب
//   NARA_LANG.mountSwitcher(el)             → أزرار DE · ع · EN
(function () {
  const OK = ['de', 'ar', 'en'];
  const GLOBAL = 'nara-lang';
  const MIRRORS = ['nara-lang-app', 'nara.language', 'nara-language', 'nara-kasse-language', 'nara-kitchen-lang', 'flamo-guide-lang', 'nara_lang'];
  const LEGACY = {
    kasse: ['nara-kasse-language'],
    kitchen: ['nara-kitchen-lang', 'nara-kasse-language', 'nara.language', 'nara-lang-app'],
    guide: ['flamo-guide-lang', 'nara-kasse-language'],
    inventory: ['nara.language'],
    join: ['nara_lang'],
  };
  const me = document.currentScript;
  const section = (me && me.dataset && me.dataset.section) || (document.documentElement.dataset.langSection) || 'app';
  const KEYS = [GLOBAL].concat(LEGACY[section] || ['nara-lang-' + section]);
  const load = k => { try { const v = localStorage.getItem(k); return OK.includes(v) ? v : null; } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
  function read() {
    for (const k of KEYS) { const v = load(k); if (v) return v; }
    return 'de';
  }
  let cur = read();
  // صفحة كتبت المفتاح الموحّد لحاله → منكمّل المفاتيح القديمة
  if (load(GLOBAL)) for (const k of MIRRORS) if (load(k) !== cur) save(k, cur);
  function applyDir() {
    try { document.documentElement.lang = cur; document.documentElement.dir = cur === 'ar' ? 'rtl' : 'ltr'; } catch (e) { /* ignore */ }
  }
  const announce = () => { try { window.dispatchEvent(new CustomEvent('nara-lang', { detail: cur })); } catch (e) { /* ignore */ } };
  const api = {
    get: () => cur,
    section,
    set(l) {
      if (!OK.includes(l)) return;
      cur = l;
      for (const k of MIRRORS) save(k, l);
      save(GLOBAL, l);
      applyDir();
      announce();
    },
    t(d) { if (!d) return ''; return d[cur] != null ? d[cur] : (d.de != null ? d.de : (d.en || '')); },
    // "Einzel / بدون منيو" → de/en: "Einzel", ar: "بدون منيو"
    pick(s) {
      const str = String(s == null ? '' : s);
      const parts = str.split(' / ');
      if (parts.length < 2) return str;
      const ar = parts.find(p => /[؀-ۿ]/.test(p));
      const lat = parts.find(p => !/[؀-ۿ]/.test(p));
      return cur === 'ar' ? (ar || str) : (lat || str);
    },
    mountSwitcher(el, opts) {
      if (!el) return;
      const o = opts || {};
      const wrap = document.createElement('span');
      wrap.className = 'nara-lang-switch';
      wrap.style.cssText = o.style || 'display:inline-flex;gap:4px;align-items:center';
      for (const [code, label] of [['de', 'DE'], ['ar', 'ع'], ['en', 'EN']]) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.dataset.naraLang = code;
        b.style.cssText = o.buttonStyle || 'min-width:38px;height:34px;border-radius:9px;border:1px solid #0002;background:#fff;color:#1d2327;font-weight:800;cursor:pointer';
        if (code === cur) { b.style.background = '#1d2327'; b.style.color = '#fff'; }
        b.onclick = () => { api.set(code); if (o.reload !== false) location.reload(); };
        wrap.appendChild(b);
      }
      el.appendChild(wrap);
      return wrap;
    },
  };
  applyDir();
  window.NARA_LANG = api;
  // اللغة تغيّرت بتاب تاني
  window.addEventListener('storage', e => {
    if (e.key !== GLOBAL || !OK.includes(e.newValue) || e.newValue === cur) return;
    cur = e.newValue; applyDir(); announce();
  });
  // زر الرجوع: المتصفح ممكن يرجّع الصفحة من ذاكرته باللغة القديمة
  window.addEventListener('pageshow', e => { if (e.persisted && load(GLOBAL) && load(GLOBAL) !== cur) location.reload(); });
})();
