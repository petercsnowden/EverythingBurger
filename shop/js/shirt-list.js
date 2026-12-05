    (function () {
    "use strict";

    document.addEventListener("touchstart", function () {}, { passive: true });
    document.addEventListener("touchend", function () {}, { passive: true });
    document.addEventListener("touchcancel", function () {}, { passive: true });

    var grid = document.querySelector("[data-shirt-grid]");
    var data = window.SHOP_DATA;

    function shopPageUrl(page) {
        var path = window.location.pathname;
        if (path.indexOf("/shop/") === -1 && !path.endsWith("/shop")) {
            return "shop/" + page;
        }
        if (/\/shop\/(shirts|prints|more|cart)\//.test(path)) {
            return "../" + page;
        }
        return page;
    }

    function buildTile(item) {
        var tile = document.createElement("a");
        tile.className = "shirt-tile";
        tile.href = shopPageUrl("product.html?id=" + encodeURIComponent(item.id));

        var swatch = document.createElement("div");
        swatch.className = "shirt-tile__swatch shirt-tile__swatch--" + (item.swatch || "blue");
        swatch.setAttribute("aria-hidden", "true");

        var images = data && data.getImages ? data.getImages(item) : (item.images || []);

        /* Pick a random color; front and back come from the same one. */
        var material = data.getMaterialOptions(item)[0];
        var colors = data.getColorOptions(item).filter(function (color) {
            return data.isVariantAvailable(item, { color: color.id, material: material && material.id });
        });
        
        if (colors.length) {
            var picked = colors[Math.floor(Math.random() * colors.length)];
            images = data.resolveVariant(item, { color: picked.id, material: material && material.id }).images;
            tile.href += "&color=" + encodeURIComponent(picked.id);
        }

        if (images[0]) {
            var img1 = document.createElement("img");
            img1.className = "shirt-tile__img shirt-tile__img--1";
            img1.src = images[0];
            img1.alt = "";
            img1.loading = "lazy";
            swatch.appendChild(img1);
        }

        if (images[1]) {
            var img2 = document.createElement("img");
            img2.className = "shirt-tile__img shirt-tile__img--2";
            img2.src = images[1];
            img2.alt = "";
            img2.loading = "lazy";
            swatch.appendChild(img2);
        }

        var label = document.createElement("span");
        label.className = "shirt-tile__label";
        label.textContent = item.title;

        tile.appendChild(swatch);
        tile.appendChild(label);

                swatch.addEventListener("touchstart", function () {
            swatch.classList.add("is-touched");
        }, { passive: true });

        swatch.addEventListener("touchend", function () {
            swatch.classList.remove("is-touched");
        }, { passive: true });

        swatch.addEventListener("touchcancel", function () {
            swatch.classList.remove("is-touched");
        }, { passive: true });

        return tile;
    }

    if (grid && data && Array.isArray(data.items)) {
        var category = grid.getAttribute("data-category");
        var items = category
            ? data.items.filter(function (item) {
                return item.category === category;
            })
            : data.items;
        var fragment = document.createDocumentFragment();
        items.forEach(function (item) {
            fragment.appendChild(buildTile(item));
        });
        grid.appendChild(fragment);
    }

    /* Cart button count */
    function updateCartCount() {
        var badge = document.querySelector("[data-cart-count]");
        if (!badge || !window.EBCart) {
            return;
        }
        var count = window.EBCart.getCount();
        badge.textContent = count;
        badge.hidden = count === 0;
    }

    if (window.EBCart) {
        updateCartCount();
        window.EBCart.onChange(updateCartCount);
    }

})();
