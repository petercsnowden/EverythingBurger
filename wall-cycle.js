/* Home page: a stack of overlapping polaroids that cycles through the photos hanging on the museum's photo wall in the 3D experience.
   Add this one line to index.html (anywhere near the other scripts):   <script src="wall-cycle.js" defer></script>
   It builds its own box inside the .hero, so nothing else on the page needs to change. If the wall is empty or the server can't be reached, nothing appears.

   Move or resize it with the four numbers below (they are in vw, like the rest of the home page). */
(function () {
    var SERVER = window.EB_MULTIPLAYER || 'https://everything-burger-multiplayer.petercsnowden.workers.dev';
    var LEFT = '12vw', TOP = '148vw', WIDTH = '22vw', Z = 45;     // (sits over the squiggle: above the explosion and the tree creature, under the cube)
    var EVERY = 3600;                 // milliseconds between photos
    var LINK = 'https://shop.everythingburger.studio/3d/museum.html';      // where a click goes
    var SHOW = 3;                     // how many polaroids are visible in the stack

    var hero = document.querySelector('.hero'); if (!hero) return;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    var css = document.createElement('style');
    css.textContent =
        '.wall-cycle{position:absolute;left:' + LEFT + ';top:' + TOP + ';width:' + WIDTH + ';z-index:' + Z + ';display:block;text-decoration:none;color:#000;aspect-ratio:1/1.05;-webkit-tap-highlight-color:transparent}' +
        '.wall-cycle[hidden]{display:none}' +
        '.wc-card{position:absolute;left:12%;top:4%;width:76%;padding:4.5% 4.5% 0;background:#fff;border:.28vw solid #000;box-shadow:.7vw .8vw 0 #000;' +
            'transform:translate(calc(var(--i) * 12%), calc(var(--i) * 9%)) rotate(var(--r));transform-origin:50% 60%;z-index:calc(10 - var(--i));opacity:1;' +
            'transition:transform .7s cubic-bezier(.3,1.3,.5,1), opacity .5s ease}' +
        '.wc-card.in{opacity:0}' +
        '.wc-card.out{transition:transform .65s ease-in, opacity .5s ease-in .1s;opacity:0;transform:translate(-55%, -18%) rotate(-24deg)}' +
        '.wc-card img{display:block;width:100%;aspect-ratio:var(--ar,4/3);object-fit:cover;background:#ddd;border:.15vw solid #000}' +
        '.wc-card span{display:block;padding:5% 0 6%;text-align:center;font-family:var(--font-body,"Averia Serif Libre",serif);font-size:max(1.9vw,11px);line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.wall-cycle:hover .wc-card:first-child,.wall-cycle:focus-visible .wc-card:first-child{filter:brightness(1.03)}' +
        '@media (prefers-reduced-motion: reduce){.wc-card,.wc-card.out{transition:none}}';
    document.head.appendChild(css);

    var box = document.createElement('a');
    box.className = 'wall-cycle'; box.href = LINK; box.hidden = true;
    box.setAttribute('aria-label', 'Photos from the 3D museum wall. Click to visit the museum.');
    hero.appendChild(box);

    var queue = [], seen = {}, cards = [], timer = null, visible = true, tilt = [-6, 3, -2, 5];

    function rand(a, b) { return a + Math.random() * (b - a); }
    function pull() {                                       // the next photo to show (the whole wall in a shuffled order, then again)
        if (!queue.length) {
            queue = Object.keys(seen).map(function (k) { return seen[k]; });
            for (var i = queue.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = queue[i]; queue[i] = queue[j]; queue[j] = t; }
        }
        return queue.pop();
    }
    function layout() { cards.forEach(function (c, i) { c.el.style.setProperty('--i', i); }); }
    function make(p, instant) {
        var el = document.createElement('div'); el.className = 'wc-card' + (instant ? '' : ' in');
        el.style.setProperty('--r', rand(-7, 7).toFixed(1) + 'deg'); el.style.setProperty('--i', SHOW);
        var img = new Image(); img.alt = 'A photo taken in the 3D museum by ' + p.name; img.decoding = 'async';
        img.onload = function () { if (img.naturalWidth) el.style.setProperty('--ar', img.naturalWidth + '/' + img.naturalHeight); };
        img.onerror = function () { delete seen[p.id]; var k = cards.findIndex(function (c) { return c.el === el; }); if (k >= 0) { cards.splice(k, 1); el.remove(); layout(); } };
        img.src = SERVER + '/photo/museum/' + p.id;
        var name = document.createElement('span'); name.textContent = p.name || '';
        el.append(img, name); box.appendChild(el);
        return { el: el, p: p };
    }
    function add(instant) {
        var p = pull(); if (!p) return;
        var c = make(p, instant); cards.push(c); layout();
        if (!instant) requestAnimationFrame(function () { requestAnimationFrame(function () { c.el.classList.remove('in'); }); });
    }
    function step() {
        if (!visible || document.hidden || Object.keys(seen).length < 2) return;
        var first = cards.shift();
        if (first) { first.el.classList.add('out'); setTimeout(function () { first.el.remove(); }, 800); }
        layout(); add(false);
    }
    function start() { if (!timer && !still) timer = setInterval(step, EVERY); else if (!timer && still) timer = setInterval(step, EVERY * 2); }

    function load() {
        fetch(SERVER + '/wall', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
            if (!Array.isArray(list)) return;
            var fresh = {}; list.forEach(function (p) { if (p && p.id) fresh[p.id] = p; });
            seen = fresh; queue = queue.filter(function (p) { return fresh[p.id]; });
            if (!list.length) { box.hidden = true; return; }
            box.hidden = false;
            if (!cards.length) { for (var i = 0; i < Math.min(SHOW, list.length); i++) add(true); }
            start();
        }).catch(function () { /* the server is asleep or offline: the home page just goes without */ });
    }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(box);
    load(); setInterval(function () { if (!document.hidden) load(); }, 120000);
})();
