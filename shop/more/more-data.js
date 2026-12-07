/*
 *   Sweaters (and anything else under "more"), set up like shirts-data.js.
 *
 *   id          unique, e.g. "sweater1"
 *   title
 *   description
 *   price
 *   colors      design.colors({ colorName: [frame numbers] }), the first image is the thumbnail
 *   sizes       defaults to S-XL, use [] for items without sizes
 *   swatch      "blue" | "orange" | "black"
 *
 *   Images:  assets/shop/mockups/sweaters/<folder>/<stem><5-digit frame>.webp
 *   e.g.     design("doodler", "doodler") + frame 1
 *            = assets/shop/mockups/sweaters/doodler/doodler00001.webp
 *   Color names come from PALETTE in shirts-catalog.js.
 */

(function () {
    "use strict";

    var FOLDER = "assets/shop/mockups/more clothing/";
    var EXT = ".webp"
    var PALETTE = window.SHOP_SHIRT_CATALOG.PALETTE;

    function design(folder, stem) {
        function colors(map) {
            return Object.keys(map).map(function (id) {
                return {
                    id: id,
                    label: id.replace(/-/g, " "),
                    hex: PALETTE[id] || "#e7dacb",
                    images: map[id].map(function (frame) {
                        var number = typeof frame === "string" ? frame : ("0000" + frame).slice(-5);
                        return FOLDER + folder + "/" + stem + number + EXT;
                    })
                };
            });
        }

        return { colors: colors };
    }

    function sweater(spec) {
        return {
            id: spec.id,
            title: spec.title,
            description: spec.description || "",
            price: spec.price,
            colors: spec.colors,
            images: spec.images,
            sizes: spec.sizes || ["S", "M", "L", "XL"],
            swatch: spec.swatch || "blue"
        };
    }

    var stork_distressed_sweater = design("stork distressed sweater", "stork_distressed_sweater");
    var house_jean_jacket = design("house jean jacket", "house_jean_jacket");
    var lion_knit_sweater = design("lion sweater", "lion_knit_sweater");
    var adrienbrody_knit_sweater = design("adrien brody sweater", "adrienbrody_knit_sweater");
    var squiggles_knit_sweater = design("squiggles sweater", "squiggles_knit_sweater");
    var ppe_knit_sweater = design("ppe sweater", "ppe_knit_sweater");
    var house_knit_sweater = design("house sweater", "house_knit_sweater");
    var stork_knit_sweater = design("stork sweater", "stork_knit_sweater");

    window.SHOP_MORE = [

        sweater({
            id: "sweater1",
            title: "stork distressed sweater",
            description: "",
            price: 45,
            swatch: "blue",
            colors: stork_distressed_sweater.colors({
                red: [6, 5],
                blue: [4, 3],
                black: [2, 1]
            })
        }),

         sweater({
            id: "sweater2",
            title: "house jean jacket",
            description: "",
            price: 45,
            swatch: "orange",
            colors: house_jean_jacket.colors({
                blue: [2, 1]
            })
        }),

         sweater({
            id: "sweater3",
            title: "lion knit sweater",
            description: "",
            price: 45,
            swatch: "black",
            colors: lion_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),
    
         sweater({
            id: "sweater4",
            title: "adrien brody knit sweater",
            description: "",
            price: 45,
            swatch: "black",
            colors: adrienbrody_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),

         sweater({
            id: "sweater5",
            title: "squiggles knit sweater",
            description: "",
            price: 45,
            swatch: "black",
            colors: squiggles_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),

        sweater({
            id: "sweater6",
            title: "purple people knit sweater",
            description: "",
            price: 45,
            swatch: "blue",
            colors: ppe_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),

        sweater({
            id: "sweater7",
            title: "house knit sweater",
            description: "",
            price: 45,
            swatch: "orange",
            colors: house_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),
        
        sweater({
            id: "sweater8",
            title: "stork knit sweater",
            description: "",
            price: 45,
            swatch: "black",
            colors: stork_knit_sweater.colors({
                apricot: [2, 1]
            })
        }),
    ];
})();
 