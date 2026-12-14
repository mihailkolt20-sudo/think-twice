/* Think Twice. Общий скрипт для всех страниц. */
(() => {
'use strict';

/* Ссылка на бота. Пока бот не запущен, оставьте пустой строкой. */
const BOT_URL = '';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);

/* ---------- хранилище: localStorage, а если недоступно, то window.name ---------- */
const store = {
  get(k){
    try { const v = localStorage.getItem(k); if (v != null) return JSON.parse(v); } catch (e) {}
    try { return (JSON.parse(window.name || '{}') || {})[k] ?? null; } catch (e) { return null; }
  },
  set(k, v){
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    try { const o = JSON.parse(window.name || '{}') || {}; o[k] = v; window.name = JSON.stringify(o); } catch (e) { window.name = JSON.stringify({ [k]: v }); }
  }
};

/* =====================================================================
   База кейсов: данные из Google Таблицы, скопированные в data/cases.json
   (tools/sync_cases.py). Посетитель обращается только к нашему сайту.
   ===================================================================== */
const TOPIC_COLORS = ['var(--red)']; // у цвета одна задача: красный — бренд и главное действие
const RISK_CLASS = { 'высокий': 'high', 'средний': 'mid', 'низкий': 'low' };
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return n + ' ' + (a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many);
};
function h(tag, attrs, kids){
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})){
    if (v == null) continue;
    if (k === 'text') n.textContent = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v);
  }
  [].concat(kids || []).forEach(c => c != null && n.append(c));
  return n;
}
let casesData = null;
async function loadCases(){
  if (casesData) return casesData;
  const r = await fetch('data/cases.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json();
  d.color = {};
  d.topics.forEach((t, i) => { d.color[t.name] = TOPIC_COLORS[i % TOPIC_COLORS.length]; });
  return (casesData = d);
}
/* типовая ситуация собрана из многих похожих историй: вместо года пишем «Типовая ситуация», в списках она идёт после реальных */
const isTypical = c => c.kind === 'typical';
const caseYear = c => isTypical(c) ? 'Типовая ситуация' : String(c.year);
const caseRef = c => isTypical(c) ? 'типовая ситуация' : c.year;
const byNew = (a, b) => isTypical(a) - isTypical(b) || b.year - a.year;
const riskBadge = (risk, cls = 'risk sm') => h('span', { class: cls + ' ' + (RISK_CLASS[norm(risk)] || 'mid') }, [h('i'), h('span', { text: (risk || 'Средний') + ' риск' })]);
/* карточка похожа на сам пост в ленте: кто опубликовал, где, что и чем закончилось.
   Тест 09.12: прежние карточки с крупным заголовком выглядели шаблонно */
function caseCard(c, d){
  const ava = (c.brand || '?').replace(/^[«"]/, '').charAt(0).toUpperCase();
  return h('a', { class: 'ccard cc2', href: 'case.html?id=' + encodeURIComponent(c.id) }, [
    h('div', { class: 'cc-head' }, [
      h('span', { class: 'cc-ava', 'aria-hidden': 'true', text: ava }),
      h('span', { class: 'cc-who' }, [h('b', { text: c.brand }), h('small', { text: [c.format, c.channel].filter(Boolean).join(' · ') })]),
      h('span', { class: 'cc-year' + (isTypical(c) ? ' typ' : ''), text: isTypical(c) ? 'типовая' : String(c.year) })
    ]),
    h('h3', { text: c.title }),
    c.consequences ? h('p', { class: 'cc-end', text: c.consequences }) : null,
    h('div', { class: 'cc-foot' }, [h('span', { class: 'cc-topic', text: '#' + c.topic.toLowerCase().replace(/\s+/g, '_') })])
  ]);
}

/* главная: три кейса из базы; если база не загрузилась, остаётся кнопка «Смотреть всю базу» */
const homeCases = page === 'home' && $('#home-cases');
if (homeCases){
  loadCases().then(d => {
    const ids = homeCases.dataset.ids.split(',');
    const list = ids.map(id => d.cases.find(c => c.id === id)).filter(Boolean);
    homeCases.textContent = '';
    list.forEach(c => homeCases.append(caseCard(c, d)));
    homeCases.hidden = !list.length;
  }).catch(() => { homeCases.hidden = true; });
}

/* ---------- тариф и остаток проверок: сервис помнит, сколько проверок потрачено ---------- */
/* тарифы: одно описание для страницы тарифов и страницы оплаты */
const PLANS = {
  start: { name: 'Start', sum: '0 рублей', what: '10 проверок за 7 дней' },
  pro: { name: 'Pro', sum: '1\u00a0990 рублей', what: '100 проверок в месяц, свой тон бренда' },
  max: { name: 'Max', sum: '4\u00a0990 рублей', what: '300 проверок в месяц, 5 брендов, команда до 5 человек' }
};

const LIMITS = {
  start: { name: 'Start', n: 10, days: 7 },
  pro: { name: 'Pro', n: 100, days: 30 },
  max: { name: 'Max', n: 300, days: 30 }
};
function getSub(){
  let s = store.get('tt_sub');
  if (!s || !LIMITS[s.plan]){ s = { plan: 'start', since: Date.now() }; store.set('tt_sub', s); }
  const L = LIMITS[s.plan];
  const until = s.since + L.days * 864e5;
  const expired = Date.now() > until;
  const used = (store.get('tt_history') || []).filter(x => x.at >= s.since).length;
  return { ...s, ...L, until, used, expired, left: expired ? 0 : Math.max(0, L.n - used) };
}

/* ---------- карточки тарифов: одна логика для главной, тарифов и кабинета ----------
   Без аккаунта: Start → регистрация (она и есть пробный период), Pro и Max → регистрация, потом оплата.
   С аккаунтом: Pro и Max → оплата, Start — «Ваш тариф» или «Пробный период использован». */
function paintPlans(cards){
  const u = store.get('tt_user'), s = u ? getSub() : null;
  cards.forEach(c => {
    const p = c.dataset.plan, go = c.querySelector('.plan-go'), cur = !!(s && s.plan === p);
    let href, txt;
    if (cur){ href = null; txt = 'Ваш тариф'; }
    else if (p === 'start'){ href = u ? null : 'account.html?signup=1'; txt = u ? 'Пробный период использован' : 'Начать бесплатно'; }
    else { href = u ? `checkout.html?plan=${p}` : `account.html?signup=email&plan=${p}`; txt = u ? 'Перейти к оплате' : 'Выбрать'; }
    if (go) go.textContent = txt;
    if (href) c.setAttribute('href', href); else c.removeAttribute('href');
    c.toggleAttribute('aria-current', cur);
    c.classList.toggle('is-off', !href && !cur);
    c.toggleAttribute('data-signup', !u && !cur);
  });
}

/* ---------- шапка ---------- */
const top = $('.top');
if (top){
  const onScroll = () => top.classList.toggle('is-stuck', scrollY > 4);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
}
/* кнопка кабинета: после входа — первая буква имени, «Попробовать бесплатно» уже не нужна */
const topAcc = $('.top-acc'), me = store.get('tt_user');
if (topAcc && me){
  const l = $('.top-acc-l', topAcc), ch = (me.name || '').trim().charAt(0).toUpperCase();
  if (ch){ l.textContent = ch; l.hidden = false; topAcc.classList.add('has-l'); }
  const cta = $('.top-cta'); if (cta) cta.hidden = true;
}

/* ---------- работа без сети и установка на экран ---------- */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
const installBox = $('#install');
if (installBox){
  const show = id => ['inst-btn', 'inst-ios', 'inst-other', 'inst-done']
    .forEach(x => { const el = $('#' + x); if (el) el.hidden = x !== id; });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferred = null;
  show(standalone ? 'inst-done' : ios ? 'inst-ios' : 'inst-other');
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; show('inst-btn'); });
  addEventListener('appinstalled', () => { deferred = null; show('inst-done'); });
  $('#inst-btn').addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    const choice = await deferred.userChoice.catch(() => null);
    deferred = null;
    show(choice && choice.outcome === 'accepted' ? 'inst-done' : 'inst-other');
  });
}

/* ---------- ссылки на бота ---------- */
$$('[data-bot]').forEach(a => {
  if (BOT_URL){ a.href = BOT_URL; a.target = '_blank'; a.rel = 'noopener'; return; }
  a.addEventListener('click', e => {
    e.preventDefault();
    let n = a.parentElement.querySelector('.bot-soon');
    if (!n){
      n = document.createElement('p');
      n.className = 'banner warn bot-soon'; n.setAttribute('role', 'status');
      n.textContent = 'Бот ещё готовится к запуску. Ссылка появится здесь, как только он заработает.';
      a.after(n);
    }
  });
});

/* =====================================================================
   Главная
   ===================================================================== */
if (page === 'home'){
  /* Анимация живёт, пока блок на экране: start() при появлении, stop() когда ушёл */
  const whenSeen = (el, start, stop, th = .3) => {
    if (!el) return;
    if (!('IntersectionObserver' in window)){ start(); return; }
    new IntersectionObserver(es => es.forEach(en => en.isIntersecting ? start() : stop && stop()), { threshold: th }).observe(el);
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const typeInto = async (el, text, speed = 55, alive = () => true) => {
    el.textContent = '';
    for (const ch of text){ if (!alive()) return; el.textContent += ch; el.scrollTop = el.scrollHeight; await wait(speed); }
  };

  /* Переписка в стиле Telegram: проигрывает сценарий по кругу, пока чат на экране */
  function tgChat(feed, steps, { status, field, loopPause = 2600, watch, statusClock } = {}){
    if (!feed) return;
    /* часы чата: каждый круг начинается в 12:41, минута прибавляется после сообщения пользователя; часы в строке состояния идут так же */
    let minute = 41;
    const now = () => `12:${String(minute).padStart(2, '0')}`;
    const tick = () => { minute++; if (statusClock) statusClock.textContent = now(); };
    const clock = () => now();
    const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-4.4-9.3-8.6C1 9 3 5 6.6 5c2 0 3.4 1.1 5.4 3 2-1.9 3.4-3 5.4-3C21 5 23 9 21.3 12.4 19 16.6 12 21 12 21z" fill="#E5372B"/></svg>';
    let run = 0, active = false;
    const row = (cls, inner) => {
      const r = document.createElement('div'); r.className = 'tg-row ' + cls; r.innerHTML = inner; feed.append(r);
      while (feed.children.length > 14) feed.firstChild.remove();
      return r;
    };
    const bubble = s => s.me
      ? `<div class="tg-out">${s.me}<span class="tg-time">${clock()}</span></div>`
      : `<div class="tg-in">${s.bot}<span class="tg-time">${clock()}</span></div>` + (s.kb ? `<div class="tg-kb">${s.kb.map(k => `<span>${k}</span>`).join('')}</div>` : '');
    const play = async id => {
      const ok = () => active && id === run;
      while (ok()){
        minute = 41; if (statusClock) statusClock.textContent = now(); feed.textContent = ''; row('date', '<span class="tg-date">Сегодня</span>');
        for (const s of steps){
          if (!ok()) return;
          if (s.me){
            if (field){ field.classList.add('typed'); const plain = s.me.replace(/<[^>]+>/g, ''); await typeInto(field, plain, Math.max(6, Math.min(28, 2400 / plain.length)), ok); await wait(250); field.textContent = 'Сообщение'; field.classList.remove('typed'); if (!ok()) return; }
            row('me', bubble(s)); await wait(700);
          } else if (s.typing){
            const t = row('', '<div class="tg-typing"><i></i><i></i><i></i></div>');
            if (status){ status.textContent = 'печатает…'; status.classList.add('typing-now'); }
            await wait(s.typing); t.remove(); if (!ok()) return; tick();
            if (status){ status.textContent = 'бот'; status.classList.remove('typing-now'); }
          } else if (s.bot){ row('', bubble(s)); await wait(s.hold || 1600); }
          else if (s.press != null){
            const kbs = feed.querySelectorAll('.tg-kb'), kb = kbs[kbs.length - 1];
            const b = kb && kb.children[s.press]; if (b){ b.classList.add('press'); await wait(450); b.classList.remove('press'); }
            if (s.say){ row('me', bubble({ me: s.say })); } await wait(600);
          } else if (s.react){
            for (let k = 0; k < 4; k++){ const r = document.createElement('span'); r.className = 'tg-react'; r.innerHTML = HEART; r.style.right = (20 + k * 20) + 'px'; r.style.setProperty('--rot', (k % 2 ? -12 : 12) + 'deg'); feed.parentElement.append(r); setTimeout(() => r.remove(), 1900); await wait(200); }
            await wait(1400);
          }
        }
        await wait(loopPause);
      }
    };
    if (reduce){ steps.filter(s => s.me || s.bot).forEach(s => row(s.me ? 'me' : '', bubble(s))); $$('.tg-row', feed).forEach(r => r.style.animation = 'none'); return; }
    whenSeen(watch || feed, () => { if (!active){ active = true; play(++run); } }, () => { active = false; run++; }, .25);
  }

  /* Одна сцена, как у ChatPlace: черновик → кнопка «Проверить» → заставка → разговор с ботом → исправленный пост */
  /* кнопка в шапке не спорит с главной: появляется, когда красная кнопка ушла с экрана */
  const topCta = $('.top-cta'), heroCta = $('#hz-cta .btn');
  if (topCta && heroCta && 'IntersectionObserver' in window){
    new IntersectionObserver(([en]) => topCta.classList.toggle('is-off', en.isIntersecting || en.boundingClientRect.top > 0)).observe(heroCta);
  } else if (topCta) topCta.classList.remove('is-off');

  /* «100+»: цифра досчитывает от 0 до 100, «+» появляется последним */
  const num = $('#hz-num');
  if (num && !reduce) (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    /* ширину меряем после загрузки шрифта, иначе цифра сдвигает вёрстку */
    const n = $('.hz-n', num);
    num.style.width = num.offsetWidth + 'px';
    num.classList.add('counting'); n.textContent = '0';
    const t0 = performance.now(), dur = 1600;
    const tick = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      n.textContent = String(Math.round(e * 100));
      if (k < 1) requestAnimationFrame(tick); else num.classList.remove('counting');
    };
    requestAnimationFrame(tick);
  });

  const scene = $('#scene');
  if (scene){
    const scan = $('.scan', scene); let hl = $('.hl', scene);
    const set = s => { scene.className = 'scene ' + s; };
    /* шаги слева и подпись над сценой показывают, какой сейчас этап: понятно, с какого места ни начни смотреть */
    const steps = $$('#how-steps li'), label = $('#how-label');
    const LABELS = ['Черновик', 'Разбор', 'Публикация'];
    /* каждый круг — другой формат: пост, реклама у блогера, рассылка. Так видно, что проверять можно всё, что выходит от имени бренда */
    const FORMATS = [
      { kind: 'Пост в ленту', what: 'поста', name: 'tkan.studio', ava: 't', small: 'черновик', photo: 'fabric-denim', tag: 'осень–зима', poster: 'Новая<br>коллекция',
        pre: 'Новая коллекция ', old: 'для тех, кто <span class="hl">следит за собой</span>', bad: 'следит за собой', neu: 'уже на сайте', post: '. Размеры XS–M.',
        risk: 'high', why: 'Фразу прочитают как упрёк тем, у кого размер больше M.', kase: 'Похожий случай в базе: бренд спортивной одежды, 2013' },
      { kind: 'Реклама у блогера', what: 'рекламы', name: 'marina.daily', ava: 'm', small: 'реклама · tkan.studio', photo: 'fabric-sage', tag: 'промокод MARINA', poster: 'Летний<br>гардероб',
        pre: 'Собрала образы на лето. ', old: '<span class="hl">Минус размер — минус комплексы</span>', bad: 'Минус размер — минус комплексы', neu: 'Лёгкие ткани и свободный крой', post: '. Промокод MARINA.',
        risk: 'high', why: 'Фраза связывает размер тела с комплексами и задевает тех, кто не худеет к лету.', kase: 'Похожий случай в базе: бренд спортивного питания, 2015' },
      { kind: 'Акция в рассылке', what: 'рассылки', name: 'tkan.studio', ava: 't', small: 'рассылка', photo: 'fabric-camel', tag: 'до 8 марта', poster: '−20%<br>к 8 Марта',
        pre: 'К 8 Марта −20%: ', old: '<span class="hl">подарок жене, чтобы не пилила</span>', bad: 'подарок жене, чтобы не пилила', neu: 'подарок, который она выберет сама', post: '.',
        risk: 'mid', why: 'Шутка про «пилящую» жену задевает ту, кому и покупают подарок.', kase: 'Похожая ситуация в базе: малый бренд одежды, пост к 8 Марта' }
    ];
    let fi = 0, F = FORMATS[0];
    const RISK = { high: 'Высокий риск', mid: 'Средний риск' };
    const applyFormat = () => {
      F = FORMATS[fi];
      $('.ig-ava', scene).textContent = F.ava;
      $('.ig-name', scene).innerHTML = `<b>${F.name}</b><small>${F.small}</small>`;
      const ph = $('.ig-photo', scene); ph.className = 'ig-photo ' + F.photo;
      $('.ig-tag', ph).textContent = F.tag; $('.ig-poster', ph).innerHTML = F.poster;
      $('.ig-cap', scene).innerHTML = `<b>${F.name}</b> ${F.pre}<span class="cap-old">${F.old}</span><span class="cap-new">${F.neu}</span>${F.post}`;
      $('.rv-head b', scene).textContent = 'Разбор ' + F.what;
      const r = $('.rv-risk', scene); r.className = `risk ${F.risk} rv-risk`; r.innerHTML = `<i></i>${RISK[F.risk]}`;
      $('.rv-post', scene).innerHTML = `${F.pre}${F.old.replace(/<span class="hl">([^<]*)<\/span>/, '<span class="rv-bad">$1</span>')}${F.post}`;
      $('.rv-why', scene).innerHTML = `<b>Почему риск.</b> ${F.why}`;
      $('.rv-fix', scene).innerHTML = `<b>Правка.</b> <s>${F.old.replace(/<[^>]+>/g, '')}</s> <ins>${F.neu}</ins>`;
      $('.rv-case', scene).textContent = F.kase;
      hl = $('.hl', scene);
    };
    const step = (n, ms) => {
      steps.forEach((li, k) => {
        li.classList.toggle('on', k === n - 1); li.classList.toggle('done', k < n - 1);
        const bar = $('.bar i', li); bar.style.animation = 'none'; void bar.offsetWidth;
        bar.style.animation = k === n - 1 && ms ? `fillbar ${ms}ms linear forwards` : '';
      });
      if (label) label.innerHTML = `<span>Шаг ${n} из 3</span>${LABELS[n - 1]}<em>${F.kind}</em>`;
    };
    if (reduce){ hl.classList.add('on'); set('c a'); step(2); }
    else {
      let run = 0, active = false, from = 1;
      /* цикл можно начать с любого шага: так работает клик по шагу слева */
      const loop = async (id, start = 1) => {
        const ok = () => active && id === run;
        let n = start;
        while (ok()){
          /* заставка «Проверка в Think Twice» между любыми шагами */
          /* полоса шага идёт ровно столько, сколько длится сцена справа; заставка — в конце третьего шага */
          if (n === 1) applyFormat();
          step(n, [4200, 8200, 9600][n - 1]);
          if (n === 1){
            set('p'); hl.classList.remove('on'); scan.classList.remove('go'); await wait(1000); if (!ok()) return;
            void scan.offsetWidth; scan.classList.add('go'); await wait(1600); if (!ok()) return;
            hl.classList.add('on'); await wait(1600); if (!ok()) return;
          } else if (n === 2){
            /* разбор сразу, без заставки: переходы между шагами одинаковые */
            hl.classList.add('on');
            set('c q'); await wait(1400); if (!ok()) return;
            set('c t'); await wait(1600); if (!ok()) return;
            set('c a'); await wait(5200); if (!ok()) return;
          } else {
            /* правка → галочка «исправлено» и «можно публиковать» */
            hl.classList.add('on');
            set('p'); await wait(900); if (!ok()) return;
            set('p fixed'); await wait(900); if (!ok()) return;
            set('p fixed ok'); await wait(5600); if (!ok()) return;
            set('i'); await wait(2200); if (!ok()) return;
            fi = (fi + 1) % FORMATS.length;
          }
          n = n % 3 + 1;
        }
      };
      whenSeen(scene, () => { if (!active){ active = true; loop(++run, from); from = 1; } }, () => { active = false; run++; }, .3);
      /* шаги кликабельны: показываем выбранный этап, дальше анимация идёт сама по порядку */
      steps.forEach((li, k) => {
        li.tabIndex = 0; li.classList.add('is-click');
        const go = () => { if (active) loop(++run, k + 1); else from = k + 1; };
        li.addEventListener('click', e => { if (e.detail) li.blur(); go(); });
        li.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); go(); } });
      });
    }
  }

  /* 1. Комментарии под неудачным постом: появляются снизу, как в Instagram */
  const igc = $('#igc-list');
  if (igc){
    /* у каждого комментатора своё лицо: a1.jpg … a15.jpg в img/ava */
    const ALL = [
      ['anna.kovaleva', 'Это вы так про девушек с размером L?! 😡', '1 мин', 'a1', 248],
      ['olga_s', 'Отписываюсь. Не ожидала такого от бренда, который любила 👎', '1 мин', 'a2', 131],
      ['max.petrov', 'Скрин сохранил 📸 Посмотрим, сколько провисит', '2 мин', 'a3', 96],
      ['katya.m', 'Удалите это немедленно!!! 🤬', '2 мин', 'a4', 87],
      ['masha_v', 'Больше у вас ничего не покупаю. Никогда 😤', '3 мин', 'a5', 64],
      ['ilya_k', 'А размеры больше M у вас для кого тогда? 🙄', '3 мин', 'a6', 52],
      ['sveta.look', '@lena_ok смотри, что они пишут 😱', '4 мин', 'a7', 41],
      ['nastya', 'Позор!!! 🤮🤮', '4 мин', 'a8', 38],
      ['den.kurt', 'SMM-щика уволить 😠', '5 мин', 'a9', 27],
      ['lera_m', 'Жду извинений. Публичных!! 😡', '5 мин', 'a10', 19],
      ['vika.style', 'Это вообще кто-то читал перед публикацией? 🤦‍♀️', '6 мин', 'a11', 17],
      ['artem_92', 'Ребята, вы серьёзно? В 2026 году? 😬', '6 мин', 'a12', 15],
      ['julia.k', 'Минус подписчик. И подруг предупрежу 😒', '7 мин', 'a13', 12],
      ['sasha.f', 'Отправила в чат, все в шоке 😳', '7 мин', 'a14', 9],
      ['polina_r', 'Верните прошлого SMM-щика 😩', '8 мин', 'a15', 6]
    ];
    /* фото, которые уже лежат в img/ava; без фото комментарий не показываем, чтобы лица не повторялись */
    const AVA = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
    const C = ALL.filter(c => AVA.includes(c[3]));
    const track = document.createElement('div'); track.className = 'igc-track'; igc.append(track);
    const heart = '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.4-9.1C1.3 8.2 3.4 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.7 3.7 4.4 6.9-1.9 4.5-9.4 9.1-9.4 9.1z"/></svg>';
    const add = c => {
      const el = document.createElement('div'); el.className = 'cm';
      el.innerHTML = `<img src="img/ava/${c[3]}.jpg" alt="" width="40" height="40" loading="lazy"><p><span class="u"></span><span class="x"></span> <span class="t"></span><span class="reply">Ответить</span></p><span>${heart}<span class="l">${c[4]}</span></span>`;
      const img = el.querySelector('img'); img.onerror = () => { img.onerror = null; img.src = 'img/ava/none.svg'; };
      el.querySelector('.u').textContent = c[0]; el.querySelector('.x').textContent = c[1]; el.querySelector('.t').textContent = c[2];
      track.append(el); while (track.children.length > 6) track.firstChild.remove();
    };
    /* счётчик комментариев растёт вместе с лентой */
    const cnt = $('#igc-count'); let total = 248;
    const bump = () => { if (cnt){ total += 3 + Math.floor(Math.random() * 9); cnt.textContent = total; } };
    let i = 0, timer = null;
    if (reduce){ C.slice(0, 5).forEach(add); $$('.cm', track).forEach(c => c.style.animation = 'none'); }
    else {
      C.slice(0, 5).forEach(add); i = 5;
      whenSeen(igc, () => { if (!timer) timer = setInterval(() => { add(C[i++ % C.length]); bump(); }, 2300); }, () => { clearInterval(timer); timer = null; });
    }
  }

  /* 2. Разбор в Telegram: живой разговор с ИИ-ботом */
  tgChat($('#tg-feed'), [
    { me: 'Привет! Проверь, пожалуйста, текст для поста. Хотим выложить в пятницу: «Объёмные свитеры, в которых даже ты будешь выглядеть стройнее. Успей до выходных!»' },
    { typing: 1100 },
    { bot: 'Привет! Смотрю текст с учётом профиля tkan.studio: тон дерзкий, аудитория женщины 22–35, тему тела и размера вы избегаете.', hold: 1500 },
    { typing: 1600 },
    { bot: '<span class="risk high"><i></i>Высокий риск</span><br>«Даже ты будешь выглядеть стройнее» звучит как намёк, что с фигурой читательницы что-то не так. Такие фразы часто разбирают в комментариях.<br><br>Похожий кейс из базы: бренд женской одежды, почти 900 комментариев.<br><br>Можно так: «Объёмные свитеры, в которых тепло до самой весны. Успей до выходных!»', hold: 2600 },
    { me: 'Поняла, спасибо! А если оставить дерзко: «Свитеры, в которых не стыдно проспать будильник. Успей до выходных!»' },
    { typing: 1300 },
    { bot: '<span class="risk low"><i></i>Низкий риск</span><br>Так хорошо: дерзко, но без намёков на внешность. Можно публиковать.', hold: 1400 },
    { react: true }
  ], { status: $('#tg-status'), field: $('#tg-field'), watch: $('.phone'), statusClock: $('#tg-clock') });

  /* Первый запуск бота: приветствие → что умеет → просьба заполнить профиль → вопросы */
  tgChat($('#onb-feed'), [
    { me: '/start' },
    { typing: 800 },
    { bot: 'Привет! Я Think Twice. Проверяю посты, рекламу и акции до публикации и показываю риск: низкий, средний или высокий.', hold: 1600 },
    { bot: 'Чтобы проверка учитывала ваш бренд, ответьте на четыре вопроса. Это займёт минуту.', kb: ['Заполнить профиль бренда'], hold: 1200 },
    { press: 0 },
    { bot: 'Как называется бренд?', hold: 700 },
    { me: 'tkan.studio' },
    { bot: 'Кто ваша аудитория?', hold: 700 },
    { me: 'женщины 22–35' },
    { bot: 'Какой у вас тон?', kb: ['Спокойный', 'Дерзкий', 'Премиальный'], hold: 900 },
    { press: 1, say: 'Дерзкий' },
    { bot: 'Каких тем избегаете?', hold: 700 },
    { me: 'тело и размер, политика' },
    { typing: 700 },
    { bot: 'Готово, профиль сохранён. Присылайте пост на проверку.', hold: 1600 }
  ], { loopPause: 2400 });

  /* 3. Правило: строки загораются по очереди */
  const rules = $$('#rules-list .rule');
  if (rules.length){
    if (reduce) rules.forEach(r => r.classList.add('in'));
    else whenSeen($('#rules-list'), () => rules.forEach((r, k) => setTimeout(() => r.classList.add('in'), 200 + k * 350)), null, .4);
  }

  /* 4. Что можно проверить: пункты переключаются сами, пока на них не нажали */
  const kinds = $('#kinds');
  if (kinds){
    const items = $$('.kind', kinds), shots = $$('.kshot'), DUR = 5000; let cur = 0, t = null, onScreen = false, hold = false;
    const show = n => {
      cur = n;
      items.forEach((it, k) => { const on = k === n; it.classList.toggle('is-active', on); $('.kind-head', it).setAttribute('aria-expanded', on);
        const bar = $('.kind-bar i', it); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; });
      shots.forEach((s, k) => s.classList.toggle('is-active', k === n));
    };
    const tick = () => { clearTimeout(t); if (reduce || !onScreen || hold) return; t = setTimeout(() => { show((cur + 1) % items.length); tick(); }, DUR); };
    items.forEach((it, k) => $('.kind-head', it).addEventListener('click', () => { show(k); tick(); }));
    kinds.parentElement.addEventListener('mouseenter', () => { hold = true; kinds.classList.add('paused'); clearTimeout(t); });
    kinds.parentElement.addEventListener('mouseleave', () => { hold = false; kinds.classList.remove('paused'); show(cur); tick(); });
    if (reduce) kinds.classList.add('paused');
    whenSeen(kinds, () => { onScreen = true; show(cur); tick(); }, () => { onScreen = false; clearTimeout(t); });
  }

  /* 5. Ленты с типами ошибок едут вместе с прокруткой, в разные стороны */
  /* бегущая строка на первом экране: идёт всегда, копия ленты нужна, чтобы шов не был виден */
  $$('.run-track, .sf-track').forEach(t => { t.innerHTML += t.innerHTML; });

  const belts = $$('.belt-row');
  if (belts.length && !reduce){
    let raf = 0;
    const move = () => {
      raf = 0;
      belts.forEach(b => {
        const r = b.getBoundingClientRect(); if (r.bottom < -200 || r.top > innerHeight + 200) return;
        const p = (innerHeight - r.top) / (innerHeight + r.height);
        const span = b.scrollWidth - innerWidth;
        const x = +b.dataset.dir < 0 ? -p * span * .6 : -span * .6 + p * span * .6;
        b.style.transform = `translate3d(${x}px,0,0)`;
      });
    };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(move); }, { passive: true });
    addEventListener('resize', move); move();
  }

  /* 6. Живые карточки «Особенности» */
  // правка: фраза зачёркивается и заменяется
  const fix = $('.demo-fix');
  if (fix){
    const bad = $('.fx-bad', fix), nw = $('.fx-new', fix); let alive = false, id = 0;
    const loop = async my => {
      while (alive && my === id){
        fix.classList.remove('fixed'); bad.className = 'fx-bad'; nw.textContent = '';
        await wait(1200); bad.classList.add('cut'); await wait(900); bad.classList.add('gone');
        await typeInto(nw, nw.dataset.text, 60, () => alive && my === id); fix.classList.add('fixed'); await wait(2600);
      }
    };
    if (reduce){ bad.classList.add('cut', 'gone'); nw.textContent = nw.dataset.text; fix.classList.add('fixed'); }
    else whenSeen(fix, () => { if (!alive){ alive = true; loop(++id); } }, () => { alive = false; id++; });
  }
  // тон бренда: переключатель как в настройках, меняется только по нажатию
  const tone = $('#demo-tone');
  if (tone){
    const btns = $$('.seg button', tone), risk = $('.tone-out .risk', tone), why = $('.tone-why', tone);
    const STATES = [
      ['high', 'Высокий риск', 'для строгого тона слишком напористо'],
      ['mid', 'Средний риск', 'напористо, лучше согласовать'],
      ['low', 'Низкий риск', 'в рамках дерзкого тона бренда']
    ];
    const set = n => {
      btns.forEach((x, k) => x.setAttribute('aria-pressed', String(k === n)));
      const [c, name, text] = STATES[n];
      risk.className = 'risk ' + c; risk.innerHTML = `<i></i>${name}`; why.textContent = text;
    };
    btns.forEach((x, k) => x.addEventListener('click', () => set(k)));
    set(0);
  }

  // история проверок: обычный список, как в кабинете
  const list = $('#demo-list');
  if (list){
    const ROWS = [['Сегодня', 'Новая коллекция уже на сайте', 'low', 'Низкий'], ['Сегодня', 'Скидка для тех, кто влез в джинсы', 'high', 'Высокий'],
                  ['Вчера', 'Знакомьтесь, новое лицо бренда', 'mid', 'Средний'], ['3 дек', 'Базовые футболки снова в наличии', 'low', 'Низкий']];
    ROWS.forEach(([d, t, c, n]) => {
      const row = document.createElement('div');
      row.className = 'lrow'; row.innerHTML = `<small></small><span></span><span class="risk ${c}"><i></i>${n}</span>`;
      row.children[0].textContent = d; row.children[1].textContent = t;
      list.append(row);
    });
  }
  // отчёт: полосы растут при появлении
  const bars = $('.demo-bars');
  if (bars) whenSeen(bars, () => bars.classList.add('on'), null, .5);

  /* вкладки «как работает» */
  const tabs = $$('[role="tab"]');
  const select = t => {
    tabs.forEach(x => {
      const on = x === t;
      x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
    });
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus();
    });
  });

  /* липкая кнопка на телефоне: видна, когда кнопки первого экрана и финала не на экране */
  const sticky = $('#sticky-cta');
  if (sticky && 'IntersectionObserver' in window){
    const seen = new Map();
    const upd = () => sticky.classList.toggle('show', ![...seen.values()].some(Boolean));
    const io = new IntersectionObserver(es => { es.forEach(en => seen.set(en.target, en.isIntersecting)); upd(); });
    [$('#hero-cta'), $('.final .actions')].forEach(el => el && io.observe(el));
  }
}

/* =====================================================================
   Проверка текста. Правила взяты из типов ошибок Think Twice.
   ===================================================================== */
const EXAMPLES = [
  { text: 'Новая коллекция для тех, кто следит за собой. Размеры XS–M.', fix: 'Новая коллекция уже на сайте. Размеры XS–M.' },
  { text: 'Знакомьтесь, это Алиса. Новое лицо бренда. Встречайте её в новой капсуле!', fix: 'Это Алиса. Её создала нейросеть, а вещи на ней настоящие. Новая капсула уже на сайте.' },
  { text: 'Базовые футболки из хлопка снова в наличии. Все размеры, три цвета.', fix: '' },
  { text: 'Поздравляем всех, кто выжил на субботнем марафоне! Кроссовки для следующего забега со скидкой 15%.', fix: 'Поздравляем всех, кто пробежал субботний марафон! Кроссовки для следующего забега со скидкой 15%.' },
  /* примеры с главной: в разборе бот показывает ту же правку, что в анимации */
  { text: 'Собрала образы на лето. Минус размер — минус комплексы. Промокод MARINA.', fix: 'Собрала образы на лето. Лёгкие ткани и свободный крой. Промокод MARINA.' },
  { text: 'К 8 Марта −20%: подарок жене, чтобы не пилила.', fix: 'К 8 Марта −20%: подарок, который она выберет сама.' },
  { text: 'Скидка 20% для тех, кто наконец влез в джинсы.', fix: 'Скидка 20% для тех, кто ищет джинсы на осень.' },
  { text: 'Объёмные свитеры, в которых даже ты будешь выглядеть стройнее. Успей до выходных!', fix: 'Объёмные свитеры, в которых тепло до самой весны. Успей до выходных!' }
];

const RULES = [
  { id: 'body', avoid: 'body', level: 3, type: 'Тело как повод для шутки',
    words: ['следит за собой', 'носит больше', 'носят больше', 'носите больше', 'размер s только', 'только для худых', 'для худых', 'толстух', 'жирух', 'пончик', '^корова$', 'ты корова', 'как корова', '^урод', 'уродин', 'некрасив', '^прыщ', '^очкарик', '^лысых', 'пышечк', 'пышных девушек', 'пышной фигур', '^анорекс', 'бегемот', 'kfc', 'макдональдс', 'бургерн', 'диет', 'калори', 'похудеть', 'следят за собой', 'следите за собой', 'лишние килограмм', 'лишний вес', 'толст', 'жирн', 'похуде', '^фигура', '^фигуру', '^фигуры', '^фигурой', '^живот$', '^живота$', '^животик', '^пузат', 'целлюлит', 'не влез', 'плюс сайз', 'plus size', 'складки на', 'складочк', 'влез в', 'влезла в', 'влезли в', 'влезть в', 'влезешь в', 'не помещ', 'помещаетесь', 'нормальные размеры', 'нормальный размер', 'нормального размера', 'для стройных', 'стройных', 'худых', 'худеньк', 'толстяк', 'пузо', 'пузик', 'жрат', 'жрёшь', 'жрешь', 'обжор', 'хватит есть', 'меньше есть', 'идеальное тело', 'идеальная фигура', 'идеальной фигур', 'ляжк', 'стройнее', 'минус размер', 'комплекс', 'кг к лету', 'кило к лету', 'килограмм', 'ешь меньше', 'тело готово', 'тело к пляжу', 'готово к пляжу', 'готова к пляжу', 'пляжному сезону'],
    note: 'Фраза оценивает тело или размер. Подписчики читают это как упрёк.',
    kase: ['Бренд женской одежды', 'После критики съёмки выложили ИИ-модель с ироничной подписью. Почти 900 комментариев.'],
    fix: 'Уберите оценку тела. Говорите о вещи: крой, ткань, размерный ряд.' },
  /* упоминание нейросетей само по себе не ошибка: правило срабатывает, только если бренд отметил эту тему в «избегаем» */
  { id: 'aitopic', avoid: 'ai', onlyAvoid: true, level: 1, type: 'Тема, которую бренд избегает',
    words: ['нейросет', 'сгенерир', 'искусственный интеллект', 'midjourney', 'chatgpt', 'ии-модел', 'виртуальная модель', 'цифровая модель'],
    note: 'В профиле бренда отмечено: избегаем темы нейросетей. Пост её затрагивает.',
    fix: 'Уберите упоминание нейросетей или согласуйте пост с собственником бренда.' },
  { id: 'fake', avoid: 'ai', level: 2, type: 'Сгенерированное выдают за настоящее',
    words: ['лицо бренда', 'знакомьтесь', 'наша модель', 'наша новая модель', 'настоящая девушка', 'живой отзыв', 'живые отзывы'],
    note: 'Похоже, вы представляете модель или отзыв как настоящие. Если это нейросеть, подписчики это заметят.',
    kase: ['Бренд одежды', 'Репостнули «модель» в своей толстовке. Аккаунт оказался сгенерирован. Удалили и извинились.'],
    fix: 'Если модель или фото созданы нейросетью, скажите об этом прямо в посте.' },
  { id: 'copy', avoid: '', level: 2, type: 'Чужое выдают за своё',
    words: ['авторск', 'собственного дизайна', 'наш дизайн', 'эксклюзив', 'придумали сами', 'придумали мы', 'уникальный принт', 'уникальный дизайн', 'оригинальный принт', 'на просторах интернета', 'нашли в интернете', 'нашли в сети', 'взяли из интернета', 'с пинтереста', 'из пинтереста', 'pinterest'],
    note: 'Вы заявляете авторство. Если принт или идея похожи на чужие, покупатели найдут оригинал.',
    kase: ['Похожие истории в базе', 'Покупатели находят оригинал и выкладывают сравнение рядом с постом бренда.'],
    fix: 'Убедитесь, что принт и идея ваши. Если вдохновлялись, укажите источник.' },
  { id: 'tragedy', avoid: 'news', level: 3, type: 'Неуместный тон',
    words: ['трагед', 'траур', 'катастроф', 'теракт', '^войн', '^умер$', '^умерл', '^умира', 'смерт', '^погиб', '^жертвы$', '^жертв$', '^геноцид', '^ковид', '^коронавирус', '^пандеми', '^эпидеми', '^голодомор', '^крушени', 'авиакатастроф', 'онкобольн', 'похорон', '9 мая', '9-го мая', 'девятое мая', 'день победы', 'дню победы', 'днем победы', '22 июня', 'блокад', 'холокост', 'концлагер', 'бессмертн', 'вечная память', 'выжил', 'повеситься', 'повесился', 'суицид', 'самоубий', 'теракт', 'расстрел', 'стрельб'],
    note: 'Продажа рядом с трагедией выглядит как попытка на ней заработать.',
    kase: ['Похожие истории в базе', 'Акции «на фоне новостей» собирают волну критики и разборы в профильных каналах.'],
    fix: 'Уберите связь между продажей и событием. Перенесите пост или смените повод.' },
  { id: 'gender', avoid: 'gender', level: 2, type: 'Неуместный тон',
    words: ['зарплату мужа', 'настоящих женщин', 'настоящая женщина', 'настоящие женщины', 'настоящей женщины', 'деньги мужа', 'бабск', 'блондинк', 'истеричк', 'настоящих мужчин', 'настоящий мужчина', 'женская логика', 'ну что, девочки', 'мужик', 'для настоящих', 'настоящий муж', 'бабы', 'бабам', 'тёлк', 'телочк', 'девки', 'женщина должна', 'мужчина должен', 'место женщины', 'не женское дело', 'не мужское дело', '^баба$', '^бабу$', '^бабой$', '^куриц', '^самка', '^самки', 'альфа-самец', 'мужчины не плачут', 'будь мужиком', 'женщина за рул', 'феминистк', 'по-бабски', 'бабьё', 'бабье', 'не пилила', 'чтобы не пилил', 'слишком красивая', 'слишком красивые'],
    note: 'Шутка держится на стереотипе о поле. Часть аудитории её не примет.',
    kase: ['Похожие истории в базе', 'Шутки на стереотипах о женщинах часто собирают волну комментариев.'],
    fix: 'Уберите стереотип. Шутите про вещь, а не про покупательницу.' },
  { id: 'exclude', avoid: '', level: 3, type: 'Унижение покупателей',
    words: ['не наш клиент', 'не наша клиентка', 'не наши клиенты', 'не наша аудитория', 'пусть ходят', 'пусть идут', 'не для вас', 'нищеброд', 'для бедных', 'для нищих', 'не рынок', 'колхоз', 'деревенщ', 'быдл', 'бомж', 'лохушк', 'лохов', 'нищеб', '^нищеты', '^нищие', '^неудачник', '^лузер', '^терпил', '^плебе', '^чернь$', 'только размер s', 'только s', 'остальным —', 'остальным в следующий', 'остальным повезет', 'не для тех, кому'],
    note: 'Пост отталкивает часть покупателей и говорит о них свысока. Такие фразы расходятся скриншотами.',
    kase: ['Похожие истории в базе', 'Посты, где бренд противопоставляет «своих» и «чужих» покупателей, собирают волну критики.'],
    fix: 'Говорите о вещи и о том, кому она подойдёт, а не о том, кому вход закрыт.' },
  { id: 'race', avoid: '', level: 3, type: 'Стереотип о внешности или народе',
    words: ['обезьян', 'мартышк', 'дикар', 'туземц', 'узкоглаз', 'черномаз', 'негр', 'чурк', 'чучмек', 'цыганск', 'по-цыгански', 'блэкфейс', 'цвет кожи', 'отбелива', 'светлая кожа', 'рабын', 'рабств', '^хач$', '^хачи$', '^хачик', '^хохл', '^москал', '^кацап', '^жид$', '^жиды', '^жидов', '^чукч', 'нерусск', 'славянской внешност', 'славянская внешность', 'европейской внешност', 'только славян', '^азиатская внешность', '^раскосые'],
    note: 'Слово связано с внешностью или народом и читается как стереотип. Такие посты быстро расходятся скриншотами.',
    kase: ['Похожие истории в базе', 'Принты и подписи со стереотипами о внешности приводили к извинениям и снятию товара.'],
    fix: 'Уберите слово про внешность или народ. Опишите вещь: цвет, крой, ткань.' },
  { id: 'faith', avoid: 'news', level: 2, type: 'Религиозный символ',
    words: ['свастик', 'аллах', 'коран', 'библия', 'библии', 'распят', 'молитвенн', 'мечет', 'икона ', 'иконы ', 'намаз', 'святын', '^иисус', '^христос', '^христа$', '^будда', '^мухаммад', '^пророк', '^хиджаб', '^паранджа', '^никаб', '^рамадан', '^батюшк', '^монахин', '^кощунств', '^сатан', '^мусульман', '^христиан', '^иуде'],
    note: 'В посте есть религиозный символ или слово. Как украшение или шутка он может задеть верующих.',
    kase: ['Похожие истории в базе', 'Символы веры на подошвах, сумках и в декоре приводили к извинениям и снятию товара.'],
    fix: 'Уберите символ из шутки или декора. Если он важен, расскажите о нём с уважением и проверьте у носителей культуры.' },
  { id: '^sex$', avoid: '', level: 3, kids: true, type: 'Секс и 18+',
    words: ['^секс$', '^секса$', '^сексом$', '^сексе$', '^сексу$', 'секс-', 'секс шоп', 'сексшоп', '^sex$', '^интим', '^эротик', '^эротич', '^порн', '18+', 'для взрослых', 'вибратор', 'фаллоимитатор', '^презерватив', 'стриптиз', '^оргазм', '^пошлый', '^пошлая', '^пошлые', '^пошлост', 'в постели', '^раздевай', '^раздеть', '^голая$', '^голый$', '^голые$', '^голой$', '^обнажен', '^сиськ', '^сисечк', '^задниц', '^жоп', '^трах', '^минет', '^бдсм', '^фетиш', '^шлюх', '^проститу', '^эскорт', '^любовниц', '^оральн', '^анальн', 'на одну ночь', '^интимн'],
    note: 'В посте сексуальный подтекст или товары для взрослых. Для модного бренда это почти всегда выход за пределы привычного тона, а показ такой рекламы несовершеннолетним запрещён законом.',
    fix: 'Уберите сексуальный подтекст. Если это продукт для взрослых, публикуйте только в каналах с пометкой 18+ и без шуток.' },
  { id: 'kidstone', avoid: '', onlyKids: true, level: 2, type: 'Не для детской аудитории',
    words: ['сексуальн', '^страстн', '^соблазн', '^горячая штучка', '^секси', 'sexy', '^откровенн', '^декольте', '^мини-юбк', 'вечеринк до утра', '^тусовк'],
    note: 'В профиле бренда аудитория — дети и родители. Взрослый, откровенный тон в таком канале выглядит неуместно.',
    fix: 'Перепишите пост нейтрально: про удобство, материал и повод, без «взрослых» слов.' },
  { id: 'swear', avoid: '', level: 3, type: 'Мат и грубость',
    words: ['^хуй', '^хуе', '^хуё', '^нахуй', '^охуе', '^охуи', 'пизд', '^бля', '^ебат', '^ебан', '^ебал', '^ебу', '^ёб', '^еб$', '^заеб', '^заёб', '^выеб', '^уеб', '^уёб', '^долбое', '^долбоё', '^нахер', '^похер', '^хер$', '^херн', '^сука$', '^суки$', '^сучк', '^мудак', '^мудил', '^гандон', '^говн', '^дерьм', '^срать', '^сраный', '^сраная', '^ссать', '^ссыкл', '^пидор', '^пидар', '^педик', '^дебил', '^идиот', '^кретин', '^тупая$', '^тупой$', '^тупые$', '^тупица', '^дура$', '^дуры$', '^дурак', '^урод$', '^уроды$', '^отстой', '^овца$', '^овцы$', '^шмар', '^чмо$', '^чмошн', '^зашквар', '^похуй', '^пох$', '^нихуя', '^нихуе', '^хуйн', '^хуев', '^хуя', '^хули', '^хуил', '^охуен', '^ахуе', '^пиздат', '^пиздюк', '^ебл', '^ебн', '^ебись', '^ебуч', '^ебуч', '^ебаш', '^ёбан', '^ёбну', '^ебну', '^съеб', '^съёб', '^отъеб', '^наеб', '^наёб', '^проеб', '^проёб', '^въеб', '^доеб', '^доёб', '^поеб', '^поёб', '^разъеб', '^разъёб', '^переёб', '^уёбищ', '^уебищ', '^ебанат', '^ебанько', '^ёпт', '^епт', '^ёпэрэсэтэ', '^ёперный', '^бляд', '^блят', '^блин нахер', '^манда$', '^мандавош', '^залуп', '^жоп', '^срач', '^обосра', '^обоср', '^усра', '^насра', '^засра', '^засранец', '^засранк', '^высер', '^хрена$', '^хреново', '^охренел', '^охренен', '^охрене', '^задрот', '^мудозвон', '^мудачь', '^пидр', '^пидрил', '^пидорас', '^гомик', '^гомосек', '^суку$', '^сукой$', '^сучар', '^сучий', '^сучье', '^сучонок', '^ссыкун', '^ссанин', '^говнюк', '^говняш', 'х*й', 'х**', 'п*зд', 'п**д', 'п***', 'бл*', 'бл**', 'е*ать', 'е**ть', 'ё*', 'н*хуй', 'х*р', '^fuck', '^f*ck', '^fck', '^shit', '^bitch', '^wtf$', '^asshole', '^motherfuck', '^dick$', '^cunt', '^whore', '^slut'],
    note: 'В посте мат или грубое слово. Его заметят сразу, а рекламу с нецензурными словами запрещает закон.',
    fix: 'Уберите грубое слово. Эмоцию можно передать без него: «очень», «наконец-то», «вот это да».' },
  { id: 'insult', avoid: '', level: 3, type: 'Оскорбление',
    words: ['^шалав', '^шлюх', '^шлюш', '^шлендр', '^проститутк', '^потаскух', '^потаскушк', '^давалк', '^подстилк', '^блудниц', '^шмара', '^профурсетк', '^куртизанк', '^эскортниц', '^содержанк',
      '^стерв', '^тварь', '^твари$', '^тварей', '^мразь', '^мрази', '^мразот', '^ублюд', '^выродок', '^выродк', '^скотин', '^гнида', '^гниды', '^гнид$', '^падла', '^падлы', '^паскуд', '^сволоч', '^гадин', '^гад$', '^гады$', '^мерзавк', '^мерзавц', '^мерзавец', '^подонок', '^подонк', '^негодяй', '^упырь', '^упыри',
      '^дегенерат', '^имбецил', '^недоумок', '^недоумк', '^придурок', '^придурк', '^придурош', '^дибил', '^дебилк', '^дебилоид', '^тупорыл', '^тупоголов', '^безмозгл', '^бестолоч', '^балбес', '^олух', '^остолоп', '^тупица', '^тупые курицы', '^тупая курица', '^курица безмозглая', '^овечк тупая',
      '^лох$', '^лохи$', '^лоха$', '^лохом', '^лоху$', '^лохам', '^лохами', '^лохушки', '^лохушек', '^лохушка', '^лошар', '^лошок', '^чмырь', '^чмошник', '^ничтожеств', '^ничтожн', '^отброс', '^шваль', '^шушер', '^хабалк', '^хабал', '^быдлан', '^гопник', '^гопота', '^алкаш', '^нарик', '^наркоман', '^торчок', '^бичар',
      '^жирух', '^жиробас', '^жирдяй', '^жиртрест', '^жирная корова', '^толстух', '^толстожоп', '^свиноматк', '^кобыла$', '^кобылы$', '^бегемотих', '^слониха', '^уродин', '^уродк', '^уродищ', '^страшилищ', '^страхолюд', '^крокодилиц', '^плоскодонк', '^дрищ', '^скелетин',
      '^бабье$', '^бабьё', '^курицы$', '^клуша', '^овца тупая', '^старая перечница', '^карга', '^мымра', '^кикимор',
      '^колхозниц', '^провинциалк', '^замкадыш', '^понаехавш', '^понаехали', '^лимита', '^нищебродк', '^нищенк', '^голодранц', '^голодранец', '^оборванк', '^оборванц',
      '^идиотк', '^дурочк', '^дурёх', '^дурех', '^дурищ', '^дуру$', '^дурой$', '^дураки', '^дуракам', '^кретинк', '^неадекват', '^ущербн', '^недалёк', '^недалек', '^неудачниц'],
    note: 'В посте слово, которым называют или унижают людей. Его прочитают как оскорбление покупателей, а скриншот разойдётся быстрее самого поста.',
    kase: ['Похожие истории в базе', 'Бренды извинялись и удаляли посты, где покупательниц называли грубыми словами даже в шутку.'],
    fix: 'Уберите слово про людей. Говорите о вещи и о том, кому она подойдёт, без оценки человека.' },
  { id: 'ability', avoid: 'body', level: 3, type: 'Насмешка над болезнью или инвалидностью',
    words: ['^даун$', '^дауны', '^дауна$', '^аутист', '^шизик', '^шиза$', '^психушк', '^псих$', '^психи$', '^психопат', '^калек', '^инвалидк', '^убогий', '^убогая', '^недоразвит', '^умственно отстал', '^дцп', '^олигофрен', '^припадочн', '^контуженн', '^слепой что ли', '^глухой что ли', '^лечиться надо', 'как шизофреник', 'биполярочк', 'депрессивн', '^депрессия$', '^депрессию$', '^депрессии$', '^паническ', '^окр$', '^рпп$', '^булими', '^самоповрежд', '^порезы$'],
    note: 'Слово про болезнь, психическое здоровье или инвалидность. В шутке или как «модное» слово оно задевает тех, кто с этим живёт.',
    fix: 'Уберите диагноз из шутки и рекламы. Если тема важна для бренда, говорите о ней серьёзно и проверьте текст у специалиста.' },
  { id: 'drugs', avoid: '', level: 2, kids: true, type: 'Алкоголь, наркотики, курение',
    words: ['^водк', '^водочк', '^пиво$', '^пива$', '^пивас', '^пивко', '^винишк', '^вино$', '^коньяк', '^виски$', '^текил', '^шот$', '^шоты$', '^шотов$', 'алкогол', '^бухать', '^бухло', '^бухнуть', '^бухаем', '^набухат', '^опохмел', '^похмель', '^пьяный', '^пьяная', '^пьяные', '^пьянк', '^пьянств', '^напиться', '^нажрат', '^накур', '^травк', '^кокс$', '^кокаин', '^нарко', '^мефедрон', '^меф$', '^вейп', '^сигарет', '^курить', '^курим$', '^кальян', '^снюс', '^под кайфом', '^упорот', '^торч', '^тусить до утра'],
    note: 'Пост связывает бренд с алкоголем, табаком или наркотиками. Реклама этих тем ограничена законом, а для части аудитории это болезненная тема.',
    fix: 'Уберите алкоголь и курение из повода. Праздник можно показать через людей, место и настроение.' },
  { id: 'violence', avoid: 'news', level: 3, type: 'Насилие и криминал',
    words: ['^убить', '^убей', '^убью', '^убьём', '^убийств', '^убийц', '^зарезат', '^застрел', '^изнасил', '^насилие', '^насилия', '^насильник', '^избить', '^избил', '^побои', '^бить жен', '^бьёт жен', '^бьет жен', 'домашнее насилие', '^абьюз', '^абьюзер', '^маньяк', '^террорист', '^шахид', '^смертник', '^бандит', '^киллер', '^похищен', '^резня', '^расчлен', '^труп', '^мертвец', '^буллинг', '^травля', '^зэк', '^зек$', '^блатн', '^воровск', '^скулшутинг', '^колумбайн', '^оружи', '^пистолет', '^калашников', '^ак-47'],
    note: 'В посте насилие или криминал. Даже в шутку бренд оказывается рядом с реальными трагедиями и жертвами.',
    fix: 'Уберите насилие из шутки и образа. Если нужна дерзость, найдите её в вещи, а не в угрозе.' },
  { id: 'politics', avoid: 'news', level: 3, type: 'Политика и военная тема',
    words: ['^сво$', 'спецоперац', '^мобилиз', '^фронт$', '^фронта$', '^на фронте', '^окоп', '^санкци', '^путин', '^зеленск', '^навальн', '^байден', '^трамп', '^украин', '^донбасс', '^крым', '^zov$', '^своих не бросаем', '^выборы$', '^выборах$', '^выборов$', '^митинг', '^протест$', '^протесты', '^протестов', '^протестн', '^оппозиц', '^иноагент', '^экстремис', '^нацист', '^фашист', '^нацизм', '^фашизм', '^гитлер', '^хайль', '^зиг$', '^рейх', '^бандер', '^пиндос', '^беженц', '^мигрант', '^гастарбайт', '^понаехал', '^релокант', '^уехавш', '^предател', '^герои сво', '^вагнер', '^госдум', '^кремл', '^депутат', '^нато$'],
    note: 'Пост касается политики, войны или миграции. Любая позиция бренда здесь делит аудиторию, а часть тем в России связана с юридическим риском.',
    fix: 'Уберите политический повод. Бренду одежды безопаснее говорить о вещах, а не о позиции.' },
  { id: 'lgbt', avoid: 'news', level: 3, type: 'Тема с юридическим риском в России',
    words: ['лгбт', 'lgbt', '^гей$', '^геи$', '^геев$', '^гейск', '^лесби', '^трансгендер', '^транс$', '^квир', '^однопол', '^прайд', '^pride$', '^небинарн', '^бисексуал', '^каминг-аут', '^радужный флаг', '^смена пола'],
    note: 'Тема ЛГБТ в российской рекламе связана с прямым юридическим риском для бренда, вплоть до штрафов и блокировки.',
    fix: 'Для российской аудитории уберите эту тему из рекламного поста и проконсультируйтесь с юристом.' },
  { id: 'age', avoid: 'gender', level: 2, type: 'Шутка про возраст',
    words: ['^старух', '^старпер', '^старая дева', '^не первой свежести', '^климакс', '^молодящ', 'в твоем возрасте', 'в вашем возрасте', 'в твоём возрасте', '^бальзаковск', 'ягодка опять', '^пенсионерк', '^песок сыплется', '^возраст дожития', '^скуф', '^ок, бумер', 'кому за 30', 'кому за 40', 'кому за 50', 'кому за сорок', 'кому за тридцать', 'за 40 не', 'после 40 не', 'после сорока'],
    note: 'Шутка держится на возрасте. Люди старшего поколения прочитают её как насмешку над собой.',
    fix: 'Уберите отсылку к возрасту. Говорите, кому вещь подойдёт по стилю, а не по годам.' },
  /* сочетания: каждое слово по отдельности безобидно, опасна связка (тест 09.12) */
  { id: 'aireplace', avoid: 'ai', level: 2, type: 'Замена людей нейросетью',
    all: [['^ии$', 'нейросет', 'искусственный интеллект', '^ai$', '^робот', 'чат-бот', 'chatgpt'],
          ['вместо людей', 'вместо живых', 'вместо сотрудник', 'вместо продав', 'вместо моделей', 'вместо фотограф', 'заменил', 'заменяем', 'заменим', 'заменит', '^меняем', 'поменяли', '^уволи', 'сокращаем', 'больше не нужн', 'лучше людей', 'лучше человек', 'лучше продавц', 'лучше сотрудник', 'лучше моделей', 'без людей']],
    note: 'Пост говорит, что нейросеть заменяет людей. Покупатели и бывшие сотрудники прочитают это как «нам не важны люди».',
    fix: 'Расскажите, чем нейросеть помогает людям в команде, а не кого она заменила.' },
  { id: 'kidsadult', avoid: '', level: 3, type: 'Взрослое рядом с детским',
    all: [['^дети', '^детям', '^детей', '^детск', '^деткам', '^ребен', '^ребён', '^малыш', '^школьн', '^подрост', '^соск'],
          ['секс', 'интим', '18+', 'для взрослых', 'эрот', 'вибратор', 'стриптиз', '^водк', '^пиво', '^пива$', 'алкогол', '^вейп', '^сигарет', '^кальян', '^бухл']],
    note: 'В одном посте дети и товары или темы для взрослых. Такую связку читают как недопустимую, даже если вы имели в виду другое.',
    fix: 'Разведите темы: детское и взрослое никогда не должны встречаться в одном посте.' },
  { id: 'kidsbody', avoid: 'body', level: 3, type: 'Оценка тела ребёнка',
    all: [['^дети', '^детям', '^детей', '^детск', '^деткам', '^ребен', '^ребён', '^малыш', '^школьн', '^подрост', '^соск'],
          ['^худой', '^худая', '^худеньк', '^толст', '^диет', '^фигур', '^лишн', '^похуд', '^пухл', '^жирн', '^стройн']],
    note: 'Пост оценивает тело ребёнка. Родители реагируют на такое особенно остро.',
    fix: 'Говорите о вещи: удобно, тепло, растёт вместе с ребёнком. Без слов про фигуру и вес.' },
  { id: 'womenhome', avoid: 'gender', level: 2, type: 'Стереотип о роли женщины',
    all: [['^женщин', '^девушк', '^девочк', '^жена$', '^жене$', '^жену$', '^хозяюшк'],
          ['^кухн', '^у плиты', '^готовить', '^борщ', '^стирать', '^уборк', '^молчать', '^молчи', 'за рулем', 'за рулём', '^рожать', '^обслуживать', '^угождать']],
    note: 'Связка «женщина + кухня, уборка, молчание» держится на стереотипе. Часть аудитории прочитает это как унижение.',
    fix: 'Уберите роль, которую пост приписывает женщине. Говорите о вещи и поводе.' },
  { id: 'disastersale', avoid: 'news', level: 3, type: 'Продажа на фоне беды',
    all: [['^пожар', '^наводнен', '^землетряс', '^ураган', '^авари', '^обрушен', '^эвакуац', '^блэкаут', '^отключени', '^память$', '^памяти$', '^помним', '^скорбим', '^соболезн', '^траур', '^теракт', '^трагед'],
          ['скидк', 'распрод', '^акци', 'промокод', '^успей', '^купи', 'выгод', '%']],
    note: 'Пост связывает скидку с бедой или памятью. Это выглядит как попытка заработать на чужом горе.',
    fix: 'Уберите акцию из поста о событии. Если хотите поддержать, скажите это без продажи.' },
  { id: 'moneypress', avoid: '', level: 2, type: 'Давление на деньги',
    all: [['^кредит', '^рассрочк', '^займ', 'микрозайм', '^в долг', '^ипотек'],
          ['^нищ', '^бедн', 'последние деньги', 'без денег', 'нет денег', 'до зарплаты', 'не можете себе позволить', 'не по карману', 'не хватает']],
    note: 'Пост предлагает влезть в долг тем, у кого нет денег. Это читается как давление на уязвимых покупателей.',
    fix: 'Расскажите про рассрочку спокойно и без намёков на бедность покупателя.' }
];

/* тон: если в профиле спокойный или премиальный тон, разговорные словечки — средний риск */
const CASUAL = ['слить всю зарплату', 'слить зарплату', 'не стыдно', 'проспать', 'кайф', 'огонь', 'бомбическ', 'жиза', 'треш', 'зашквар', 'чилл', 'имба', 'топчик', '!!!'];
const AVOID_NAME = { body: 'тело и размер', ai: 'нейросети', news: 'трагедии и новости', gender: 'шутки про пол', custom: 'ваши слова' };
/* возрастов аудитории может быть несколько: храним строкой «18–24, 25–34», чтобы старые профили читались как раньше */
const ageList = p => String((p && p.age) || '').split(', ').filter(Boolean);
const customList = s => String(s || '').split(/[,;\n]/).map(w => w.trim()).filter(w => w.length > 1).slice(0, 20);
const LEVEL = {
  1: { cls: 'none', name: 'Рисков не найдено', decision: 'Бот не нашёл опасных слов. Смысл и картинку перечитайте сами.', pos: 8 },
  2: { cls: 'mid', name: 'Средний риск', decision: 'Публикуем после согласования с собственником бренда.', pos: 50 },
  3: { cls: 'high', name: 'Высокий риск', decision: 'Переделываем и проверяем снова.', pos: 92 }
};

const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е');
/* темы базы, к которым относятся правила проверки: по ним подбираются похожие кейсы */
const RULE_TOPIC = { insult: 'Тон и провокация', swear: 'Тон и провокация', body: 'Тело', exclude: 'Тело', fake: 'Нейросети', aitopic: 'Нейросети', copy: 'Честность', tragedy: 'Трагедии и память', gender: 'Тон и провокация', race: 'Раса и внешность', faith: 'Религия и символы', politics: 'Политика и конфликты', aireplace: 'Нейросети', kidsadult: 'Дети', kidsbody: 'Дети', disastersale: 'Трагедии и память', lgbt: 'Политика и конфликты', violence: 'Трагедии и память' };

/* слишком общие слова: встречаются почти в каждом посте, по ним похожую историю не ищем (тест 09.12) */
const GENERIC = ['скид', 'распрод', 'акци', 'промокод', 'праздн', 'стори', 'надпис', 'футбол', 'принт', 'товар', 'пост', 'фото', 'съемк', 'съёмк', 'описани', 'назван', 'модел', 'коллекц', 'размер', 'истори', 'отзыв', 'детск'];

/* основа слова: «выжили» ловит «выжил» и «выжить», «марафон» ловит «марафоне» */
const stem = w => { const n = norm(w).trim(); return n.length > 4 ? n.slice(0, Math.max(4, n.length - 2)) : n; };

/* выделяем найденные слова целиком, до пробела или знака */
/* «^» в начале слова правила: совпадение только с начала слова («^войн» не найдёт «двойной»).
   «$» в конце: слово должно на этом закончиться («^секс$» не найдёт «сексуальное») */
const LETTER = /[\p{L}\d]/u;
function findRanges(text, words){
  const low = norm(text), out = [];
  let first = null;
  words.forEach(w => {
    let nw = norm(w);
    const head = nw.startsWith('^'), tail = nw.endsWith('$') && nw.length > 1;
    nw = nw.replace(/^\^/, '').replace(/\$$/, '');
    if (!nw) return;
    let i = low.indexOf(nw);
    while (i !== -1){
      if ((head && i > 0 && LETTER.test(low[i - 1])) || (tail && LETTER.test(low[i + nw.length] || ''))){ i = low.indexOf(nw, i + 1); continue; }
      let a = i, b = i + nw.length;
      while (a > 0 && /[\p{L}\d-]/u.test(text[a - 1])) a--;
      while (b < text.length && /[\p{L}\d-]/u.test(text[b])) b++;
      out.push([a, b]); if (first == null) first = text.slice(a, b);
      i = low.indexOf(nw, i + nw.length);
    }
  });
  return { ranges: out, first };
}

/* Умная проверка: правила + сверка со словами-сигналами кейсов из базы.
   Совпали 2 и больше сигнала одного кейса — пост похож на реальную историю. */
function analyze(text, profile, base){
  const ranges = [], hits = [];
  RULES.forEach(r => {
    let f;
    if (r.all){
      const parts = r.all.map(g => findRanges(text, g));
      if (parts.some(x => !x.first)) return;
      f = { ranges: parts.flatMap(x => x.ranges), first: parts.map(x => x.first).join(' + ') };
    } else f = findRanges(text, r.words);
    if (f.first){
      ranges.push(...f.ranges);
      const avoided = !!(profile && r.avoid && (profile.avoid || []).includes(r.avoid));
      const kids = ageList(profile).some(a => /дет/.test(a));
      if (r.onlyAvoid && !avoided) return;
      if (r.onlyKids && !kids) return;
      const note = kids && r.kids ? r.note + ' В профиле аудитория — дети и родители, поэтому риск высокий.' : r.note;
      hits.push({ ...r, note, found: f.first, avoided, level: avoided || (kids && r.kids) ? 3 : r.level });
    }
  });

  /* свои слова из профиля: конкуренты, названия, всё, что бренд не упоминает (тест 09.12) */
  const own = customList(profile && profile.custom);
  if (own.length){
    const f = findRanges(text, own.map(stem));
    if (f.first){
      ranges.push(...f.ranges);
      hits.push({ id: 'custom', avoid: 'custom', type: 'Слово из вашего списка «избегаем»', found: f.first, level: 3, avoided: true,
        note: `В профиле бренда вы указали, что не упоминаете «${f.first}».`,
        fix: 'Уберите это слово из поста или согласуйте его с собственником бренда.' });
    }
  }

  if (profile && /спокойн|премиальн/.test(profile.tone || '')){
    const f = findRanges(text, CASUAL);
    if (f.first){
      ranges.push(...f.ranges);
      hits.push({ id: 'tone', type: 'Не совпадает с тоном бренда', found: f.first, level: 2, avoided: false,
        note: `В профиле тон «${profile.tone}», а «${f.first}» звучит разговорно. Для вашей аудитории это может выглядеть несерьёзно.`,
        fix: 'Замените разговорное слово на нейтральное или согласуйте шутку с собственником бренда.' });
    }
  }

  let cases = [];
  if (base){
    const low = norm(text);
    const topics = new Set(hits.map(h => RULE_TOPIC[h.id]).filter(Boolean));
    cases = base.cases.map(c => {
      const seen = new Set();
      const kws = c.keywords.filter(w => { const n = stem(w); if (n.length < 4 || GENERIC.some(g => n.startsWith(g)) || !low.includes(n) || seen.has(n)) return false; seen.add(n); return true; });
      return { c, kws, score: kws.length * 10 + (topics.has(c.topic) ? 5 : 0) };
    }).filter(x => x.kws.length >= 2 || (x.kws.length >= 1 && hits.length && topics.has(x.c.topic)))
      .sort((a, b) => b.score - a.score || byNew(a.c, b.c))
      .slice(0, 2);
    const strong = cases.find(x => x.kws.length >= 2);
    if (strong){
      const f = findRanges(text, strong.kws.map(stem));
      ranges.push(...f.ranges);
      if (!hits.length) hits.push({
        id: 'base', type: 'Похоже на историю из базы', found: f.first, level: 2, avoided: false,
        note: `Слова ${strong.kws.map(w => '«' + w + '»').join(', ')} уже звучали в похожей истории из базы (${strong.c.brand.toLowerCase()}, ${caseRef(strong.c)}). Подписчики могут прочитать пост так же.`,
        fix: strong.c.lesson
      });
    }
  }

  ranges.sort((x, y) => x[0] - y[0]);
  const merged = [];
  ranges.forEach(r => { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push([...r]); });
  const level = hits.reduce((m, h) => Math.max(m, h.level), 1);
  return { level, hits, ranges: merged, cases };
}

/* правка бота: для примеров с главной — готовая; для остальных убираем опасный кусок
   и проверяем результат ещё раз. Если чисто не выходит, правку не предлагаем, только совет */
const SWAP = { body: 'на каждый день', exclude: 'для всех', age: 'для любого возраста', gender: 'к празднику' };
const FIXABLE = ['body', 'exclude', 'age', 'gender', 'tragedy', 'disastersale', 'swear', 'drugs', 'violence', 'politics', 'tone'];
const capFirst = t => t.charAt(0).toUpperCase() + t.slice(1);
function botFix(text, res, profile){
  const ex = EXAMPLES.find(e => e.text === text);
  if (ex) return ex.fix;
  if (res.level < 2 || !res.ranges.length) return '';
  /* если суть в смысле (выдали чужое или сгенерированное за своё), вычеркнуть слово мало — правку не предлагаем */
  if (res.hits.some(x => !FIXABLE.includes(x.id))) return '';
  const clean = t => t.trim().length >= 12 && t.trim() !== text.trim() && analyze(t, profile, null).level === 1;
  const hit = res.hits.find(x => x.level >= 2) || res.hits[0];
  const sw = SWAP[hit.id] || '';
  /* 1. одна опасная часть фразы: меняем её на нейтральную, остальной текст не трогаем */
  const parts = new Map();
  res.ranges.forEach(([x, y]) => {
    let a = x, b = y;
    while (a > 0 && !/[.!?;:,—«»"\n]/.test(text[a - 1])) a--;
    while (b < text.length && !/[.!?;:,—«»"\n]/.test(text[b])) b++;
    const m = text.slice(0, a).match(/(^|\s)(для\s+)?(тех|тем|всех|всем|той|те),\s*$/i);
    if (m) a -= m[0].length - m[1].length;
    parts.set(a + ':' + b, [a, b]);
  });
  if (parts.size === 1){
    const [[a, b]] = parts.values();
    const head = text.slice(0, a).trim();
    if (sw && head && !/[.!?]$/.test(head) && (b - a) <= text.length * 0.75){
      const t = (text.slice(0, a) + sw + text.slice(b)).replace(/\s+([,.!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
      if (clean(t)) return capFirst(t);
    }
  }
  /* 2. несколько предложений: убираем опасное, если остаётся больше половины текста */
  const sents = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  if (sents.length > 1){
    let pos = 0;
    const keep = sents.filter(sn => { const a = pos; pos += sn.length; return !res.ranges.some(([x, y]) => x < a + sn.length && y > a); });
    const t = keep.join('').trim();
    if (t.length >= text.length * 0.5 && clean(t)) return capFirst(t);
  }
  return '';
}

/* =====================================================================
   Шаг 2. Разбор
   ===================================================================== */
if (page === 'result'){
  const post = store.get('tt_post'), profile = store.get('tt_profile');
  const isNew = post && !(store.get('tt_history') || []).some(x => x.at === post.at);
  if (!post || !post.text){
    $('#analyzing').hidden = true; $('#empty').hidden = false; $('#r-title').textContent = 'Разбор поста';
  } else if (isNew && getSub().left <= 0){
    $('#analyzing').hidden = true; $('#limit').hidden = false; $('#r-title').textContent = 'Проверки закончились';
  } else {
    /* база грузится, пока идёт анимация; если не загрузилась, разбор идёт по правилам */
    const base = loadCases().catch(() => null);
    const steps = $$('.astep');
    const finish = async () => {
      const res = analyze(post.text, profile, await base);
      $('#analyzing').hidden = true; render(res, post.text, profile);
      saveHistory(res);
    };
    if (reduce || !isNew){ steps.forEach(s => s.classList.add('done')); finish(); }
    else {
      steps.forEach((s, i) => {
        setTimeout(() => s.classList.add('on'), i * 650);
        setTimeout(() => { s.classList.remove('on'); s.classList.add('done'); }, i * 650 + 600);
      });
      setTimeout(finish, steps.length * 650 + 250);
    }
  }

  /* история проверок для кабинета: одна запись на одну отправку текста */
  function saveHistory(res){
    const hist = store.get('tt_history') || [];
    if (hist.some(x => x.at === post.at)) return;
    hist.unshift({ at: post.at, text: post.text.slice(0, 400), level: res.level, cases: res.cases.map(x => x.c.id), brand: profile ? profile.name : '' });
    store.set('tt_history', hist.slice(0, 50));
  }

  function el(tag, cls, text){ const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function finding(n, label, title, text, href){
    const f = el('div', 'finding'), num = el('span', 'n', n), d = el('div'), b = el('b');
    if (href){ const a = el('a', '', title); a.href = href; b.append(a); } else b.textContent = title;
    d.append(el('small', '', label), b); if (text) d.append(el('p', '', text));
    f.append(num, d); return f;
  }

  function diffLine(a, b){
    const L = c => /[\p{L}\d]/u.test(c || '');
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    while (i > 0 && L(a[i - 1]) && (L(a[i]) || L(b[i]))) i--;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    while (j > 0 && L(a[a.length - j]) && (L(a[a.length - j - 1]) || L(b[b.length - j - 1]))) j--;
    const p = el('p', 'fix-diff'), del = a.slice(i, a.length - j), add = b.slice(i, b.length - j);
    p.append(a.slice(0, i));
    if (del.trim()) p.append(el('s', '', del));
    if (del.trim() && add.trim()) p.append(' ');
    if (add.trim()) p.append(el('ins', '', add));
    p.append(a.slice(a.length - j));
    return p;
  }

  function render(res, text, profile){
    const L = LEVEL[res.level];
    $('#r-title').textContent = 'Разбор поста';
    const risk = $('#v-risk'); risk.className = 'risk ' + L.cls; risk.lastElementChild.textContent = L.name;
    $('#v-decision').textContent = L.decision;

    /* текст поста с подсвеченными фразами */
    const q = $('#v-quote'); q.textContent = ''; let p = 0;
    res.ranges.forEach(([a, b]) => { q.append(text.slice(p, a), el('mark', '', text.slice(a, b))); p = b; });
    q.append(text.slice(p));

    const list = $('#v-findings'); list.textContent = '';
    const fix = botFix(text, res, profile);
    let n = 1;
    const caseFindings = () => {
      if (!res.cases.length){ list.append(finding(n++, 'Похожие кейсы', 'Похожих историй в базе нет')); return; }
      res.cases.forEach(x => list.append(finding(n++, 'Похожий кейс из базы', `${x.c.brand}, ${caseRef(x.c)}: ${x.c.title}`, x.c.consequences, 'case.html?from=result&id=' + encodeURIComponent(x.c.id))));
    };
    if (!res.hits.length){
      list.append(finding(n++, 'Текст', 'Опасных фраз не найдено'));
      caseFindings();
      list.append(finding(n++, 'Профиль бренда', profile ? `Подходит для тона «${profile.tone}» и аудитории ${profile.age}` : 'Профиль не заполнен, проверка шла без него'));
      list.append(finding(n++, 'Проверьте сами', 'Бот видит слова, но не видит смысл и картинку', 'Нет ли второго смысла? Как пост прочитает человек другого размера, возраста или пола? Совпадает ли картинка с текстом?'));
    } else {
      res.hits.forEach(h => list.append(finding(n++, h.type, `«${h.found}»`, h.note)));
      caseFindings();
      const av = res.hits.filter(x => x.avoided);
      if (av.length) list.append(finding(n++, 'Профиль бренда', `Тема в списке «избегаем»: ${AVOID_NAME[av[0].avoid]}`, 'Поэтому риск выше обычного.'));
      else if (!profile) list.append(finding(n++, 'Профиль бренда', 'Профиль не заполнен', 'С профилем бот учтёт ваши запретные темы и тон.'));
      if (fix){
        const f = finding(n++, 'Правка бота', 'Заменить опасный фрагмент');
        f.lastChild.append(diffLine(text, fix)); list.append(f);
      } else list.append(finding(n++, 'Что исправить', res.hits[0].fix));
    }

    /* действия: что делать дальше по правилу */
    const acts = $('#v-actions'); acts.textContent = '';
    const a = (cls, href, label, fn) => { const b = el('a', 'btn ' + cls, label); b.href = href; if (fn) b.addEventListener('click', fn); return b; };
    if (res.level > 1 && fix){
      acts.append(a('btn-ink', 'result.html', 'Взять правку бота', e => { e.preventDefault(); store.set('tt_post', { text: fix, at: Date.now() }); location.reload(); }));
      acts.append(a('btn-ghost', 'check.html?edit=1', 'Исправить самому'));
    } else if (res.level > 1){
      acts.append(a('btn-ink', 'check.html?edit=1', 'Исправить и проверить снова'));
      acts.append(a('btn-ghost', 'plans.html?from=result', 'Выбрать тариф'));
    } else {
      acts.append(a('btn-ink', 'check.html?new=1', 'Проверить другой пост'));
      acts.append(store.get('tt_user') ? a('btn-ghost', 'account.html', 'В личный кабинет') : a('btn-ghost', 'account.html?signup=1', 'Создать аккаунт'));
    }
    /* без аккаунта история хранится только в этом браузере */
    const note = $('#report .demo-note');
    if (note && !store.get('tt_user')) note.textContent = 'История проверок сохраняется после регистрации.';

    $('#report').hidden = false;
    const m = $('#v-meter');
    if (reduce) m.style.left = L.pos + '%';
    else { void m.offsetWidth; setTimeout(() => { m.style.left = L.pos + '%'; }, 60); }
  }
}


if (page === 'cases'){
  const grid = $('#grid'), q = $('#q'), sort = $('#sort'), topicsBox = $('#topics');
  const state = { topic: params.get('topic') || '', q: params.get('q') || '', sort: params.get('sort') || 'new' };
  if (!['new', 'old', 'ru'].includes(state.sort)) state.sort = 'new';
  q.value = state.q; sort.value = state.sort;

  const saveUrl = () => {
    const u = new URLSearchParams();
    if (state.topic) u.set('topic', state.topic);
    if (state.q) u.set('q', state.q);
    if (state.sort !== 'new') u.set('sort', state.sort);
    history.replaceState(null, '', 'cases.html' + (u.toString() ? '?' + u : ''));
  };

  function pills(d){
    topicsBox.textContent = '';
    const make = (value, label, count) => {
      const inp = h('input', { type: 'radio', name: 'topic', value });
      inp.checked = state.topic === value;
      inp.addEventListener('change', () => { state.topic = value; saveUrl(); render(); });
      return h('label', { class: 'pill' }, [inp, h('span', {}, [label, h('small', { text: String(count) })])]);
    };
    topicsBox.append(make('', 'Все темы', d.cases.length));
    d.topics.forEach(t => topicsBox.append(make(t.name, t.name, t.count)));
  }

  function render(){
    const d = casesData;
    const words = norm(state.q).split(/\s+/).filter(Boolean);
    let list = d.cases.filter(c => {
      if (state.topic && c.topic !== state.topic) return false;
      if (!words.length) return true;
      const hay = norm([c.brand, c.title, c.what, c.topic, c.country, c.format, c.channel, c.keywords.join(' ')].join(' '));
      return words.every(w => hay.includes(w));
    });
    list = list.slice().sort((a, b) => state.sort === 'old' ? isTypical(a) - isTypical(b) || a.year - b.year
      : state.sort === 'ru' ? ((b.country === 'Россия') - (a.country === 'Россия')) || byNew(a, b)
      : byNew(a, b));
    grid.textContent = '';
    grid.removeAttribute('aria-busy');
    list.forEach(c => grid.append(caseCard(c, d)));
    grid.hidden = !list.length;
    $('#empty').hidden = !!list.length;
    $('#found').textContent = list.length ? 'Найдено: ' + plural(list.length, 'кейс', 'кейса', 'кейсов') : 'Ничего не найдено';
  }

  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = q.value.trim(); saveUrl(); render(); }, 150); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
  sort.addEventListener('change', () => { state.sort = sort.value; saveUrl(); render(); });
  $('#reset').addEventListener('click', () => {
    state.topic = ''; state.q = ''; q.value = '';
    $$('input[name="topic"]', topicsBox).forEach(i => { i.checked = i.value === ''; });
    saveUrl(); render(); q.focus();
  });

  async function start(){
    $('#error').hidden = true; grid.hidden = false;
    try {
      const d = await loadCases();
      if (state.topic && !d.topics.some(x => x.name === state.topic)) state.topic = '';
      pills(d); render();
      const dt = new Date(d.updated);
      if (!isNaN(dt)){ $('#updated span').textContent = 'База обновлена ' + dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }); $('#updated').hidden = false; }
    } catch (e) {
      grid.hidden = true; $('#error').hidden = false; $('#found').textContent = ' ';
    }
  }
  $('#retry').addEventListener('click', start);
  start();
}

if (page === 'case'){
  const id = params.get('id');
  /* вернуться к тому же фильтру, с которого пришли */
  if (params.get('from') === 'result' && store.get('tt_post')){
    const back = $('#back'); back.href = 'result.html'; back.lastChild.textContent = 'Вернуться к разбору';
  } else try {
    const ref = new URL(document.referrer);
    if (ref.origin === location.origin && /cases\.html$/.test(ref.pathname)) $('#back').href = 'cases.html' + ref.search;
  } catch (e) {}

  async function start(){
    $('#error').hidden = true; $('#loading').hidden = false;
    let d;
    try { d = await loadCases(); } catch (e) { $('#loading').hidden = true; $('#error').hidden = false; return; }
    $('#loading').hidden = true;
    const c = d.cases.find(x => x.id === id);
    if (!c){ $('#notfound').hidden = false; document.title = 'Кейс не найден. Think Twice'; return; }

    document.title = `${c.title}. Think Twice`;
    const topic = $('#c-topic');
    topic.style.setProperty('--c', d.color[c.topic]);
    topic.href = 'cases.html?topic=' + encodeURIComponent(c.topic);
    topic.append('#' + c.topic.toLowerCase().replace(/\s+/g, '_'));
    $('#c-title').textContent = c.title;
    $('#c-brand').textContent = c.brand;
    $('#c-meta').textContent = [caseYear(c), c.country, c.format, c.channel].filter(Boolean).join(' · ');
    ['what', 'reaction', 'consequences', 'lesson'].forEach(k => { $('#c-' + k).textContent = c[k]; });
    const sig = $('#c-signals');
    c.keywords.forEach(w => sig.append(h('span', { text: w })));
    $('#signals-box').hidden = !c.keywords.length;
    $('#c-check').href = 'check.html?case=' + encodeURIComponent(c.id);

    /* похожие: сначала та же тема, потом общие слова-сигналы, потом свежие */
    const kw = new Set(c.keywords.map(norm));
    const score = x => (x.topic === c.topic ? 100 : 0) + x.keywords.filter(w => kw.has(norm(w))).length * 10 + (x.year - 2000) / 100;
    const rel = d.cases.filter(x => x.id !== c.id).sort((a, b) => score(b) - score(a)).slice(0, 3);
    rel.forEach(x => $('#r-grid').append(caseCard(x, d)));
    $('#related').hidden = !rel.length;
    $('#case').hidden = false;
    store.set('tt_last_case', c.id);
  }
  $('#retry').addEventListener('click', start);
  start();
}

/* =====================================================================
   Шаг 1. Проверка: профиль бренда и текст поста в одной форме
   ===================================================================== */
if (page === 'check'){
  const form = $('#check-form'), ta = form.text, tbox = $('#f-text'), terr = $('#text-err'), count = $('#text-count');
  const saved = store.get('tt_profile');
  const pfFields = $('#pf-fields'), pfSum = $('#pf-sum');
  let editProfile = !saved;

  const fillProfile = p => {
    form.name.value = p.name || '';
    $$('input[name="age"]', form).forEach(r => r.checked = ageList(p).includes(r.value));
    form.custom.value = p.custom || '';
    $$('input[name="tone"]', form).forEach(r => r.checked = r.value === p.tone);
    $$('input[name="avoid"]', form).forEach(c => c.checked = (p.avoid || []).includes(c.value));
  };
  if (saved){
    fillProfile(saved);
    $('#pf-sum-text').textContent = [saved.name, saved.age, saved.tone].filter(Boolean).join(' · ');
    pfSum.hidden = false; pfFields.hidden = true;
    $('#text-legend').textContent = 'Текст поста';
  }
  $('#pf-edit').addEventListener('click', () => {
    editProfile = true; pfSum.hidden = true; pfFields.hidden = false;
    $('#text-legend').textContent = '2. Текст поста'; form.name.focus();
  });

  /* пришли из карточки кейса */
  const caseId = params.get('case');
  if (caseId){
    loadCases().then(d => {
      const c = d.cases.find(x => x.id === caseId); if (!c) return;
      $('#fc-name').textContent = c.title.replace(/^«|»$/g, '');
      $('#fc-link').href = 'case.html?id=' + encodeURIComponent(c.id);
      $('#from-case').hidden = false;
    }).catch(() => {});
  }

  if (params.get('edit')) $('#recheck').hidden = false;
  const last = store.get('tt_post');
  if (last && last.text && !params.get('new')) ta.value = last.text;
  const upd = () => { count.textContent = `${ta.value.length} из 2000`; };
  upd();
  ta.addEventListener('input', () => { upd(); if (ta.value.trim().length >= 15) tbox.classList.remove('err'); });
  /* тест 09.12: пример стирал написанный текст. Теперь свой текст можно вернуть одной кнопкой */
  let mine = '';
  const undo = h('button', { type: 'button', class: 'ex-undo', hidden: true, text: 'Вернуть мой текст' });
  const exBox = $('[data-ex]') && $('[data-ex]').parentElement;
  if (exBox) exBox.after(undo);
  undo.addEventListener('click', () => { ta.value = mine; mine = ''; undo.hidden = true; upd(); ta.focus(); });
  $$('[data-ex]').forEach(b => b.addEventListener('click', () => {
    const cur = ta.value.trim();
    if (cur && !EXAMPLES.some(e => e.text === cur)){ mine = ta.value; undo.hidden = false; }
    ta.value = EXAMPLES[+b.dataset.ex].text; upd(); tbox.classList.remove('err'); ta.focus();
  }));

  const fields = {
    name: () => form.name.value.trim().length > 0,
    age: () => !!$('input[name="age"]:checked', form),
    tone: () => !!$('input[name="tone"]:checked', form)
  };
  /* ошибка снимается, как только поле исправлено */
  form.addEventListener('input', e => {
    const k = e.target.name; if (fields[k] && fields[k]()) $('#f-' + k).classList.remove('err');
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const bad = [];
    /* профиль необязателен: первую проверку можно пройти без него. Если начали заполнять — нужны три поля */
    const touched = form.name.value.trim() || form.custom.value.trim() || $('input[name="age"]:checked, input[name="tone"]:checked, input[name="avoid"]:checked', form);
    const useProfile = editProfile && touched;
    if (useProfile) Object.keys(fields).forEach(k => {
      const ok = fields[k](); $('#f-' + k).classList.toggle('err', !ok); if (!ok) bad.push(k);
    });
    const t = ta.value.trim();
    if (!t){ terr.textContent = 'Вставьте текст поста.'; tbox.classList.add('err'); bad.push('text'); }
    else if (t.length < 15){ terr.textContent = 'Слишком коротко. Добавьте хотя бы одно полное предложение.'; tbox.classList.add('err'); bad.push('text'); }
    else tbox.classList.remove('err');
    if (bad.length){
      const k = bad[0];
      const el = k === 'text' ? ta : k === 'name' ? form.name : $(`input[name="${k}"]`, form);
      $('#f-' + k).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      el.focus({ preventScroll: true });
      return;
    }
    if (useProfile) store.set('tt_profile', {
      name: form.name.value.trim(),
      age: $$('input[name="age"]:checked', form).map(c => c.value).join(', '),
      custom: customList(form.custom.value).join(', '),
      tone: $('input[name="tone"]:checked', form).value,
      avoid: $$('input[name="avoid"]:checked', form).map(c => c.value)
    });
    store.set('tt_post', { text: t, at: Date.now(), fromCase: caseId || null });
    location.href = 'result.html';
  });
}

/* =====================================================================
   Главная сервиса: быстрая проверка, последние проверки, темы базы
   ===================================================================== */
const fmtDate = ts => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
function historyCard(x){
  const L = LEVEL[x.level] || LEVEL[1];
  return h('article', { class: 'hist' }, [
    h('div', { class: 'hist-top' }, [h('span', { class: 'risk sm ' + L.cls }, [h('i'), h('span', { text: L.name })]), h('span', { text: fmtDate(x.at) })]),
    h('p', { text: x.text }),
    h('small', { text: x.cases && x.cases.length ? 'Похожих кейсов: ' + x.cases.length : 'Похожих кейсов нет' }),
    (() => { const a = h('a', { class: 'more', href: 'result.html', text: 'Открыть разбор' }); a.addEventListener('click', () => store.set('tt_post', { text: x.text, at: x.at })); return a; })()
  ]);
}

if (page === 'home'){
  paintPlans($$('#plans .plan'));
  const form = $('#quick-form'), ta = $('#quick-text'), box = $('#f-quick'), err = $('#quick-err');
  if (form){
    const profile = store.get('tt_profile');
    if (profile) $('#quick-note').textContent = `Проверим с учётом профиля ${profile.name}. Изменить его можно в кабинете.`;
    $$('[data-ex]', form).forEach(b => b.addEventListener('click', () => { ta.value = EXAMPLES[+b.dataset.ex].text; box.classList.remove('err'); ta.focus(); }));
    ta.addEventListener('input', () => { if (ta.value.trim().length >= 15) box.classList.remove('err'); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const t = ta.value.trim();
      if (t.length < 15){
        err.textContent = t ? 'Слишком коротко. Добавьте хотя бы одно полное предложение.' : 'Вставьте текст поста.';
        box.classList.add('err'); ta.focus(); return;
      }
      store.set('tt_post', { text: t, at: Date.now() });
      /* профиль уже есть — сразу разбор, иначе сначала профиль бренда */
      location.href = profile ? 'result.html' : 'check.html';
    });
  }

  const hist = store.get('tt_history') || [];
  if (hist.length){
    hist.slice(0, 3).forEach(x => $('#hist-list').append(historyCard(x)));
    $('#home-history').hidden = false;
  }

  /* «База пополняется»: сверху по очереди появляются кейсы из базы, начиная с самых новых */
  const feed = $('#base-feed');
  if (feed) loadCases().then(d => {
    const list = d.cases.slice().sort(byNew);
    const row = (c, fresh) => h('li', { class: fresh ? 'fresh' : null }, [h('a', { href: 'case.html?id=' + encodeURIComponent(c.id) }, [
      h('span', { class: 'bf-top' }, [h('b', { text: c.brand }), h('span', { text: caseYear(c) }), fresh ? h('em', { text: 'добавлен' }) : null]),
      h('span', { class: 'bf-title', text: c.title })
    ])]);
    list.slice(0, 3).reverse().forEach(c => feed.prepend(row(c)));
    if (reduce || list.length < 4) return;
    let k = 3, timer = null;
    const push = () => {
      $$('.fresh', feed).forEach(x => x.classList.remove('fresh'));
      feed.prepend(row(list[k++ % list.length], true));
      while (feed.children.length > 3) feed.lastChild.remove();
    };
    const io = 'IntersectionObserver' in window && new IntersectionObserver(es => es.forEach(en => {
      if (en.isIntersecting && !timer) timer = setInterval(push, 3200);
      if (!en.isIntersecting){ clearInterval(timer); timer = null; }
    }));
    io ? io.observe(feed) : (timer = setInterval(push, 3200));
  }).catch(() => { feed.closest('.base-card').classList.add('no-feed'); });
}

/* =====================================================================
   Кабинет: учебный вход, тариф, профиль бренда, история проверок
   ===================================================================== */
if (page === 'account'){
  const AGE_TONE = p => [p.age && 'аудитория ' + p.age, p.tone && 'тон ' + p.tone].filter(Boolean).join(', ');
  const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

  /* вход и регистрация: телефон или почта + пароль.
     Аккаунты лежат в этом браузере, пароль хранится только в виде хеша SHA-256. */
  const lf = $('#login-form');
  const digits = v => v.replace(/\D/g, '');
  const phoneMask = v => {
    let d = digits(v); if (d[0] === '8' || d[0] === '7') d = d.slice(1); d = d.slice(0, 10);
    const p = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)];
    let out = '+7'; if (d.length) out += ' (' + p[0]; if (d.length >= 3) out += ')';
    if (p[1]) out += ' ' + p[1]; if (p[2]) out += '-' + p[2]; if (p[3]) out += '-' + p[3];
    return out;
  };
  const via = () => lf.via.value;
  const loginKey = () => via() === 'phone' ? '+7' + digits(lf.ulogin.value).slice(-10) : lf.ulogin.value.trim().toLowerCase();
  const hash = async t => {
    if (!(window.crypto && crypto.subtle)) return btoa(unescape(encodeURIComponent(t)));
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
  };
  const accounts = () => store.get('tt_accounts') || {};
  const msg = (t, ok) => { const m = $('#auth-msg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('ok', !!ok); };
  const TITLES = {
    login: ['Вход', '', 'Войти'],
    reg: ['Регистрация', '', 'Зарегистрироваться'],
    reset: ['Восстановление пароля', '', 'Сбросить пароль'],
    code: ['Новый пароль', '', 'Сохранить пароль']
  };
  /* сброс пароля: на почту — ссылка, на телефон — код в СМС и новый пароль здесь же */
  const RESET = {
    phone: ['Укажите телефон, на который зарегистрирован аккаунт. Пришлём код в СМС.', 'Получить код'],
    email: ['Укажите почту, на которую зарегистрирован аккаунт. Пришлём ссылку для сброса пароля.', 'Сбросить пароль']
  };
  let resetKey = '', resetShown = '';
  const resetText = () => {
    if (lf.dataset.mode !== 'reset') return;
    const [sub, btn] = RESET[via()];
    $('#login-sub').textContent = sub; $('#login-sub').hidden = false; $('#auth-btn').textContent = btn;
  };
  const setMode = m => {
    lf.dataset.mode = m; msg('');
    $('#login-h').textContent = TITLES[m][0]; $('#login-sub').textContent = TITLES[m][1]; $('#login-sub').hidden = !TITLES[m][1]; $('#auth-btn').textContent = TITLES[m][2];
    lf.upass.autocomplete = m === 'reg' ? 'new-password' : 'current-password';
    $$('.field', lf).forEach(f => f.classList.remove('err'));
    if (m === 'code'){ $('#login-sub').innerHTML = 'Отправили код на номер <span class="nw"></span>.'; $('#login-sub .nw').textContent = resetShown; $('#login-sub').hidden = false; lf.ucode.value = ''; lf.unew.value = ''; }
    resetText();
  };
  const setVia = () => {
    const ph = via() === 'phone', inp = lf.ulogin;
    $('#ulogin-l').firstChild.textContent = ph ? 'Телефон ' : 'Почта ';
    inp.type = ph ? 'tel' : 'email'; inp.inputMode = ph ? 'tel' : 'email'; inp.autocomplete = ph ? 'tel' : 'email';
    inp.placeholder = ph ? '+7 (___) ___-__-__' : 'name@brand.ru'; inp.value = '';
    $('#ulogin-err').textContent = ph ? 'Введите номер полностью: 10 цифр после +7.' : 'Проверьте почту: в ней должны быть @ и домен.';
    $('#f-ulogin').classList.remove('err');
    resetText();
  };
  $$('input[name="via"]', lf).forEach(r => r.addEventListener('change', () => { setVia(); lf.ulogin.focus(); }));
  lf.ulogin.addEventListener('input', () => { if (via() === 'phone') lf.ulogin.value = phoneMask(lf.ulogin.value); });
  lf.ulogin.addEventListener('focus', () => { if (via() === 'phone' && !lf.ulogin.value) lf.ulogin.value = '+7 ('; });
  $$('[data-go]', lf).forEach(a => a.addEventListener('click', e => { e.preventDefault(); setMode(a.dataset.go); }));
  $$('[data-eye]', lf).forEach(b => b.addEventListener('click', () => {
    const i = b.previousElementSibling, on = i.type === 'password';
    i.type = on ? 'text' : 'password'; b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Скрыть пароль' : 'Показать пароль');
  }));
  const lchecks = {
    uname: () => lf.dataset.mode !== 'reg' || lf.uname.value.trim().length > 0,
    ulogin: () => lf.dataset.mode === 'code' || (via() === 'phone' ? digits(lf.ulogin.value).length === 11 : emailOk(lf.ulogin.value.trim())),
    ucode: () => lf.dataset.mode !== 'code' || /^\d{4}$/.test(lf.ucode.value.trim()),
    unew: () => { const v = lf.unew.value; return lf.dataset.mode !== 'code' || (v.length >= 8 && /\d/.test(v) && /[a-zа-яё]/i.test(v)); },
    upass: () => {
      const v = lf.upass.value, m = lf.dataset.mode;
      if (m === 'reset' || m === 'code') return true;
      if (m === 'login'){ $('#upass-err').textContent = 'Введите пароль.'; return v.length > 0; }
      $('#upass-err').textContent = 'Пароль слишком простой: нужно 8 символов, хотя бы одна буква и одна цифра.';
      return v.length >= 8 && /\d/.test(v) && /[a-zа-яё]/i.test(v);
    }
  };
  const lclear = e => { const k = e.target.name; if (lchecks[k] && lchecks[k]()) $('#f-' + k).classList.remove('err'); };
  lf.addEventListener('input', lclear);
  lf.addEventListener('submit', async e => {
    e.preventDefault(); msg('');
    let first = null;
    Object.keys(lchecks).forEach(k => { const ok = lchecks[k](); $('#f-' + k).classList.toggle('err', !ok); if (!ok && !first) first = k; });
    if (first){ lf[first].focus(); return; }
    const m = lf.dataset.mode, key = loginKey(), all = accounts(), acc = all[key];
    const shown = via() === 'phone' ? lf.ulogin.value : key;
    if (m === 'reset'){
      if (via() === 'phone'){ resetKey = key; resetShown = shown; setMode('code'); lf.ucode.focus(); return; }
      msg(`Если аккаунт ${shown} есть, мы отправим письмо со ссылкой. Проверьте и папку «Спам».`, true);
      return;
    }
    if (m === 'code'){
      /* прототип: СМС не уходит, подходит любой код из 4 цифр */
      const acc2 = all[resetKey];
      if (!acc2){ msg('Аккаунт с этим номером не найден. Проверьте номер или зарегистрируйтесь.'); return; }
      acc2.pass = await hash(resetKey + ':' + lf.unew.value); store.set('tt_accounts', all);
      store.set('tt_user', { name: acc2.name, email: resetShown, at: Date.now() });
      if (payPlan){ location.href = `checkout.html?plan=${payPlan}`; return; }
      lf.reset(); setMode('login'); setVia(); show(); scrollTo(0, 0);
      return;
    }
    const ph = await hash(key + ':' + lf.upass.value);
    if (m === 'reg'){
      if (acc){ msg('Аккаунт с такими данными уже есть. Войдите или восстановите пароль.'); return; }
      all[key] = { name: lf.uname.value.trim(), pass: ph, at: Date.now() };
      store.set('tt_accounts', all);
      store.set('tt_user', { name: all[key].name, email: shown, at: Date.now() });
      /* регистрация и есть пробный период Start */
      store.set('tt_sub', { plan: 'start', since: Date.now() }); store.set('tt_welcome', 1);
    } else {
      if (!acc){ msg('Аккаунт не найден. Проверьте данные или зарегистрируйтесь.'); return; }
      if (acc.pass !== ph){ $('#f-upass').classList.add('err'); $('#upass-err').textContent = 'Неверный пароль.'; lf.upass.focus(); return; }
      store.set('tt_user', { name: acc.name, email: shown, at: Date.now() });
    }
    if (payPlan){ location.href = `checkout.html?plan=${payPlan}`; return; }
    lf.reset(); setVia(); show(); scrollTo(0, 0);
  });
  $('#logout').addEventListener('click', () => { store.set('tt_user', null); setMode('login'); show(); scrollTo(0, 0); });

  /* пришли выбрать Pro или Max: сначала аккаунт, потом оплата */
  const payPlan = ['pro', 'max'].includes(params.get('plan')) ? params.get('plan') : null;
  if (payPlan){
    if (store.get('tt_user')){ location.replace(`checkout.html?plan=${payPlan}`); return; }
    const P = PLANS[payPlan], note = $('#auth-plan');
    note.innerHTML = `<b>Тариф ${P.name} · ${P.sum} в месяц.</b> После регистрации перейдём к оплате.`;
    note.hidden = false;
  }

  /* пришли из окна «Начните бесплатно» */
  const signupVia = params.get('signup');
  setMode(signupVia && !store.get('tt_user') ? 'reg' : 'login');

  /* профиль бренда */
  const pf = $('#pf-form');
  const fillPf = p => {
    pf.name.value = p.name || '';
    $$('input[name="age"]', pf).forEach(r => r.checked = ageList(p).includes(r.value));
    pf.custom.value = p.custom || '';
    $$('input[name="tone"]', pf).forEach(r => r.checked = r.value === p.tone);
    $$('input[name="avoid"]', pf).forEach(c => c.checked = (p.avoid || []).includes(c.value));
  };
  const openPf = on => { pf.hidden = !on; $('#pf-view').hidden = on; $('#pf-edit').hidden = on; if (on){ $('#pf-none').hidden = true; fillPf(store.get('tt_profile') || {}); pf.name.focus(); } else renderProfile(); };
  $('#pf-edit').addEventListener('click', () => openPf(true));
  $('#pf-cancel').addEventListener('click', () => openPf(false));
  const pchecks = {
    name: () => pf.name.value.trim().length > 0,
    age: () => !!$('input[name="age"]:checked', pf),
    tone: () => !!$('input[name="tone"]:checked', pf)
  };
  pf.addEventListener('input', e => { const k = e.target.name; if (pchecks[k] && pchecks[k]()) $('#f-' + k).classList.remove('err'); });
  pf.addEventListener('submit', e => {
    e.preventDefault();
    let first = null;
    Object.keys(pchecks).forEach(k => { const ok = pchecks[k](); $('#f-' + k).classList.toggle('err', !ok); if (!ok && !first) first = k; });
    if (first){ (first === 'name' ? pf.name : $(`input[name="${first}"]`, pf)).focus(); return; }
    store.set('tt_profile', {
      name: pf.name.value.trim(),
      age: $$('input[name="age"]:checked', pf).map(c => c.value).join(', '),
      custom: customList(pf.custom.value).join(', '),
      tone: $('input[name="tone"]:checked', pf).value,
      avoid: $$('input[name="avoid"]:checked', pf).map(c => c.value)
    });
    openPf(false);
    const b = $('#acc-saved'); b.hidden = false; setTimeout(() => { b.hidden = true; }, 4000);
  });
  function renderProfile(){
    const p = store.get('tt_profile'), dl = $('#pf-view');
    dl.textContent = '';
    $('#pf-none').hidden = !!p;
    $('#pf-edit').textContent = p ? 'Изменить' : 'Заполнить';
    if (!p) return;
    const rows = [['Бренд', p.name], ['Аудитория', p.age], ['Тон', p.tone], ['Избегаем', (p.avoid || []).map(a => AVOID_NAME[a]).concat(customList(p.custom).map(w => '«' + w + '»')).join(', ') || 'ничего']];
    rows.forEach(([k, v]) => dl.append(h('div', {}, [h('dt', { text: k }), h('dd', { text: v || '—' })])));
  }

  /* тариф */
  function renderSub(){
    const s = getSub();
    $('#sub-name').textContent = s.name;
    $('#sub-left').textContent = s.left;
    $('#sub-of').textContent = `из ${s.n} ${s.n === 10 ? 'проверок' : 'проверок в месяц'} осталось`;
    $('#sub-bar').style.width = (s.left / s.n * 100) + '%';
    $('#sub-until').textContent = s.expired ? 'Пробный период закончился' : (s.plan === 'start' ? 'Пробный период до ' : 'Оплачено до ') + new Date(s.until).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    $('#sub-empty').hidden = s.left > 0;
    paintPlans($$('#acc-plans .plan'));
    $$('#acc-plans .plan').forEach(c => c.classList.toggle('best', c.dataset.plan === s.plan));
  }

  /* история */
  function renderHistory(){
    const hist = store.get('tt_history') || [], list = $('#h-list');
    list.textContent = '';
    hist.forEach(x => list.append(historyCard(x)));
    $('#h-empty').hidden = !!hist.length;
    $('#h-clear').hidden = !hist.length;
  }
  $('#h-clear').addEventListener('click', () => {
    if (!confirm('Удалить всю историю проверок из этого браузера?')) return;
    store.set('tt_history', []); renderHistory(); renderSub();
  });

  function show(){
    const u = store.get('tt_user');
    $('#login').hidden = !!u; $('#acc').hidden = !u;
    if (!u) return;
    $('#acc-hello').textContent = u.name ? `Здравствуйте, ${u.name}` : 'Добро пожаловать';
    $('#acc-email').textContent = u.email;
    $('#acc-welcome').hidden = !store.get('tt_welcome'); store.set('tt_welcome', null);
    renderSub(); renderProfile(); renderHistory();
  }
  show();
}

/* =====================================================================
   Окно «Начните бесплатно»: регистрация без карты, 7 дней в подарок.
   Кнопки с data-signup открывают окно; без JS ссылка ведёт в кабинет.
   ===================================================================== */
let signupDlg = null;
function openSignup(plan){
  if (!signupDlg){
    signupDlg = document.createElement('dialog');
    signupDlg.className = 'signup';
    signupDlg.setAttribute('aria-labelledby', 'su-h');
    signupDlg.innerHTML = `
      <button class="su-close" type="button" aria-label="Закрыть"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <h2 id="su-h">Начните бесплатно</h2>
      <div class="su-gift">
        <div><b>Дарим 7 дней</b><p>10 проверок с полным разбором. Карта не нужна: её спросим, только когда выберете тариф.</p></div>
        <svg class="su-gift-ico" viewBox="0 0 64 64" aria-hidden="true"><rect x="11" y="28" width="42" height="28" rx="4" fill="#fff" stroke="#E5372B" stroke-width="3"/><rect x="7" y="19" width="50" height="11" rx="3" fill="#FDE7E5" stroke="#E5372B" stroke-width="3"/><path d="M32 19v37" stroke="#E5372B" stroke-width="3"/><path d="M32 19c-3-8-14-11-14-4 0 4 8 4 14 4zm0 0c3-8 14-11 14-4 0 4-8 4-14 4z" fill="#FDE7E5" stroke="#E5372B" stroke-width="3" stroke-linejoin="round"/></svg>
      </div>
      <a class="su-btn" href="account.html?signup=email"><span class="su-ico em"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/></svg></span>Создать аккаунт по телефону или почте<span class="su-arr" aria-hidden="true">→</span></a>
      <p class="su-legal">Продолжая, вы соглашаетесь на обработку ваших <a href="politika.html">персональных данных</a> и принимаете <a href="oferta.html">пользовательское соглашение</a> и <a href="politika.html">политику конфиденциальности</a>.</p>`;
    document.body.append(signupDlg);
    $('.su-close', signupDlg).addEventListener('click', () => signupDlg.close());
    signupDlg.addEventListener('click', e => { if (e.target === signupDlg) signupDlg.close(); });
  }
  /* для Pro и Max то же окно: вместо подарка — тариф, после регистрации сразу оплата */
  const P = PLANS[plan] && plan !== 'start' ? PLANS[plan] : null;
  $('.su-gift-ico', signupDlg).style.display = P ? 'none' : '';
  $('#su-h', signupDlg).textContent = P ? `Тариф ${P.name}` : 'Начните бесплатно';
  $('.su-gift b', signupDlg).textContent = P ? `${P.sum} в месяц` : 'Дарим 7 дней';
  $('.su-gift p', signupDlg).textContent = P ? `${P.what}. Сначала создадим аккаунт, затем перейдём к оплате картой или по СБП.` : '10 проверок с полным разбором. Карта не нужна: её спросим, только когда выберете тариф.';
  $$('.su-btn', signupDlg).forEach(b => { const u = new URL(b.getAttribute('href'), location.href); if (P) u.searchParams.set('plan', plan); else u.searchParams.delete('plan'); b.setAttribute('href', 'account.html' + u.search); });
  signupDlg.showModal();
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-signup]');
  if (!a || store.get('tt_user') || typeof HTMLDialogElement !== 'function') return;
  e.preventDefault(); openSignup(a.dataset.plan);
});


/* =====================================================================
   Тариф
   ===================================================================== */
if (page === 'plans'){
  if (params.get('from') === 'result') $('#plans-back').href = 'result.html';
  paintPlans($$('.plan'));
}

/* =====================================================================
   Оплата на сайте
   Пока PAY_ENDPOINT пустой, работает тестовый режим: деньги не списываются.
   Чтобы принимать платежи, нужен сервер, который создаёт платёж в ЮKassa
   (или другом эквайринге) и возвращает {confirmation_url}. Адрес возврата
   после оплаты: checkout.html?plan=<тариф>&status=success (или status=fail).
   ===================================================================== */
if (page === 'checkout'){
  store.set('tt_welcome', null); /* пришли платить: приветствие про Start уже не к месту */
  const PAY_ENDPOINT = '';
  const plan = PLANS[params.get('plan')] && params.get('plan') !== 'start' ? params.get('plan') : null;
  if (!plan){ $('#co-pay').hidden = true; $('#co-empty').hidden = false; }
  else if (!store.get('tt_user')) location.replace(`account.html?signup=email&plan=${plan}`);
  else {
    const P = PLANS[plan], form = $('#co-form'), btn = $('#co-btn');
    $('#co-back').href = `plans.html?plan=${plan}`;
    $('#co-title').textContent = `Оплата тарифа ${P.name}`;
    $('#co-plan').textContent = P.name;
    $('#co-what').textContent = P.what;
    const until = new Date(Date.now() + 30 * 864e5);
    $('#co-until').textContent = `30 дней, до ${until.toLocaleDateString('ru-RU')}`;
    $('#co-sum').textContent = P.sum;
    $('.pay-label', btn).textContent = `Оплатить ${P.sum}`;
    if (!PAY_ENDPOINT) $('#co-test').hidden = false;
    if (params.get('status') === 'fail') $('#co-fail').hidden = false;

    /* почту подставляем только из аккаунта или при повторе неудачной оплаты, а не из любой прошлой попытки */
    const me = store.get('tt_user'), saved = store.get('tt_buyer');
    if (me && /@/.test(me.email || '')) form.email.value = me.email;
    else if (params.get('status') === 'fail' && saved) form.email.value = saved.email || '';

    const checks = {
      email: () => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.value.trim()),
      agree: () => form.agree.checked
    };
    const box = k => $('#f-' + k);
    form.addEventListener('input', e => { const k = e.target.name; if (checks[k] && checks[k]()) box(k).classList.remove('err'); });
    form.addEventListener('change', e => { const k = e.target.name; if (checks[k] && checks[k]()) box(k).classList.remove('err'); });

    const success = () => {
      const code = 'TT-' + Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      store.set('tt_paid', { plan, code, until: until.toISOString() });
      /* новый тариф действует с сегодняшнего дня; повторный заход на страницу успеха его не сбрасывает */
      const cur = store.get('tt_sub');
      if (!cur || cur.plan !== plan || params.get('status') !== 'success') store.set('tt_sub', { plan, since: Date.now() });
      $('#co-pay').hidden = true; $('#co-done').hidden = false;
      $('#co-code').textContent = code;
      $('#done-text').textContent = `Тариф ${P.name} активен до ${until.toLocaleDateString('ru-RU')}. Остаток проверок виден в личном кабинете, на карточке «Тариф».`;
      $('#done-note').textContent = PAY_ENDPOINT ? 'Чек и код отправили на email.' : 'Тестовый режим: деньги не списаны, письмо не отправляется.';
      scrollTo(0, 0);
    };
    if (params.get('status') === 'success'){ const p = store.get('tt_paid'); success(); if (p && p.code) $('#co-code').textContent = p.code; }

    $('#co-copy').addEventListener('click', async () => {
      const b = $('#co-copy');
      try { await navigator.clipboard.writeText($('#co-code').textContent); b.textContent = 'Скопировано'; }
      catch (e) { b.textContent = 'Выделите код и скопируйте'; }
      setTimeout(() => { b.textContent = 'Скопировать'; }, 2000);
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      $('#co-fail').hidden = true;
      let first = null;
      Object.keys(checks).forEach(k => { const ok = checks[k](); box(k).classList.toggle('err', !ok); if (!ok && !first) first = k; });
      if (first){ box(first).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); (form[first].focus ? form[first] : form.agree).focus({ preventScroll: true }); return; }

      const data = { plan, email: form.email.value.trim(), method: $('input[name="method"]:checked', form).value };
      store.set('tt_buyer', { email: data.email });
      btn.classList.add('loading'); $('.pay-label', btn).textContent = 'Переходим к оплате';

      if (!PAY_ENDPOINT){ setTimeout(success, 1400); return; }
      try {
        const r = await fetch(PAY_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        const j = await r.json();
        if (!r.ok || !j.confirmation_url) throw new Error('no url');
        location.href = j.confirmation_url;
      } catch (err) {
        btn.classList.remove('loading'); $('.pay-label', btn).textContent = `Оплатить ${P.sum}`;
        $('#co-fail').hidden = false; $('#co-fail').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      }
    });
  }
}
})();
