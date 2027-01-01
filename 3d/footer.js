/*
 * Shared footer for every page.
 *
 * Put this file in the site root, next to index.html. On each page, the footer
 * is just an empty placeholder:
 *
 *     <footer class="site-footer" data-site-footer></footer>
 *
 * Add  data-brand  to also show the Everything Burger logo inside the footer
 * (the home page does this). Edit the contact details, links, or icon file
 * names below, and every page updates.
 */
(function () {
    "use strict";

    /* Icon files live in assets/images/. If the Letterboxd file is spelled
     * differently on your computer, fix the spelling here, once. */
    var ICONS = {
        instagram: "InstagramIcon.webp",
        youtube: "YoutubeIcon.webp",
        letterboxd: "LetterBoxdIcon.webp",
        brand: "EverythingBurgerText.svg"
    };

    var script = document.currentScript;
    var root = script && script.src ? script.src : window.location.href;
    var images = new URL("assets/images/", root).href;

    function img(name, alt, cls) {
        return '<img' + (cls ? ' class="' + cls + '"' : "") +
            ' src="' + images + name + '" alt="' + alt + '">';
    }

    function social(href, icon, alt) {
        return '<a class="social-btn" href="' + href +
            '" target="_blank" rel="noopener">' + img(icon, alt) + "</a>";
    }

    var markup =
        '<h2 class="site-footer__title">Contact</h2>' +
        '<div class="site-footer__info-row">' +
            '<div class="site-footer__details">' +
                "<p>petercsnowden@gmail.com</p>" +
                "<p>@peter.c.snowden</p>" +
                "<p>(731) 803-8263</p>" +
            "</div>" +
            '<div class="site-footer__circles" aria-hidden="true">' +
                '<svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg">' +
                    '<circle cx="88" cy="30" r="26" fill="#FF6031"/>' +
                    '<circle cx="58" cy="40" r="24" fill="#95D4F0"/>' +
                    '<circle cx="32" cy="50" r="22" fill="#000000"/>' +
                "</svg>" +
            "</div>" +
        "</div>" +
        '<a class="site-footer__guestbook" href="https://everythingburger.atabook.org/">Guest Book</a>' +
        '<div class="site-footer__socials">' +
            social("https://instagram.com/peter.c.snowden", ICONS.instagram, "Instagram") +
            social("https://www.youtube.com/@UnstableSmiles", ICONS.youtube, "YouTube") +
            social("https://letterboxd.com/smilie/", ICONS.letterboxd, "Letterboxd") +
        "</div>";

    var footers = document.querySelectorAll("[data-site-footer]");
    for (var i = 0; i < footers.length; i += 1) {
        var footer = footers[i];
        footer.innerHTML = markup;
        if (footer.hasAttribute("data-brand")) {
            footer.insertAdjacentHTML(
                "beforeend",
                img(ICONS.brand, "Everything Burger", "site-footer__brand")
            );
        }
    }
})();
