/* Home page: two overlapping photos from the museum's photo wall in the 3D experience. A new pair is picked at random each time the page loads.
   index.html needs this one line:   <script src="wall-cycle.js" defer></script>
   It builds its own box inside the .hero. If the wall is empty or the server can't be reached, nothing appears.

   Move or resize it with the numbers below (vw, like the rest of the home page). */
(function () {
    var SERVER = window.EB_MULTIPLAYER || 'https://everything-burger-multiplayer.petercsnowden.workers.dev';
    var LEFT = '8.5vw', TOP = '146vw', WIDTH = '30vw', Z = 45;     // (sits over the squiggle: above the explosion and the tree creature, under the cube)
    var LINK = 'https://shop.everythingburger.studio/3d/3d.html';      // where a click goes
    var HOW_MANY = 2;

    var hero = document.querySelector('.hero'); if (!hero) return;

    var css = document.createElement('style');
    css.textContent =
        '.wall-cycle{position:absolute;left:' + LEFT + ';top:' + TOP + ';width:' + WIDTH + ';z-index:' + Z + ';display:block;aspect-ratio:1/.85;-webkit-tap-highlight-color:transparent}' +
        '.wall-cycle[hidden]{display:none}' +
        '.wall-cycle img{position:absolute;width:62%;height:auto;display:block;background:#ddd;transition:transform .25s ease}' +
        '.wall-cycle img:nth-child(1){left:0;top:0;transform:rotate(-4deg);z-index:1}' +
        '.wall-cycle img:nth-child(2){left:38%;top:38%;transform:rotate(3deg);z-index:2}' +
        '.wall-cycle:hover img:nth-child(1){transform:rotate(-5deg) scale(1.02)}' +
        '.wall-cycle:hover img:nth-child(2){transform:rotate(4deg) scale(1.02)}';
    document.head.appendChild(css);

    var box = document.createElement('a');
    box.className = 'wall-cycle'; box.href = LINK; box.hidden = true;
    box.setAttribute('aria-label', 'Photos from the 3D museum wall. Click to visit the 3D experience.');
    hero.appendChild(box);

    fetch(SERVER + '/wall').then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
        if (!Array.isArray(list) || !list.length) return;
        for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
        list.slice(0, HOW_MANY).forEach(function (p) {
            var img = new Image(); img.alt = 'A photo taken in the 3D museum'; img.decoding = 'async';
            img.onerror = function () { img.remove(); if (!box.querySelector('img')) box.hidden = true; };
            img.src = SERVER + '/photo/museum/' + p.id;
            box.appendChild(img);
        });
        box.hidden = false;
    }).catch(function () { /* the server is asleep or offline: the home page just goes without */ });
})();
