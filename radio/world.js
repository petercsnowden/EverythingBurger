/* Where things are, for the two globes: stations to find by spinning, the places
 * the listener's own stations come from, and the shapes of the continents. */

/* Stations to land on. They aren't in anyone's list until they choose to keep one.
 * To add one, copy a line: the address and id come from radio-browser.info.
 * [id, name, short label, city, latitude, longitude, clock, stream, website, comes in pieces (HLS)] */
const FOUND = [
    ["9ceb61e8-5101-11e9-a4d7-52543be04c81", "WWOZ 90.7 FM", "WWOZ", "New Orleans", 30, -90.1, "America/Chicago", "https://www.wwoz.org/listen/hi", "https://www.wwoz.org/"],
    ["dd02972f-8d91-449d-8d64-bd636a4a9ed0", "KEXP 90.3 FM", "KEXP", "Seattle", 47.6, -122.3, "America/Los_Angeles", "https://kexp.streamguys1.com/kexp160.aac", "https://kexp.org/"],
    ["dea1fe48-18c6-457b-bd00-a4dd9a31f5b4", "WFMU 91.1 FM", "WFMU", "Jersey City", 40.7, -74.1, "America/New_York", "https://stream0.wfmu.org/freeform-128k.mp3", "https://wfmu.org/"],
    ["77de9942-838a-41cc-af8b-af981fb84cb4", "Radio UNAM", "UNAM", "Mexico City", 19.4, -99.1, "America/Mexico_City", "https://tv.radiohosting.online:9484/stream", "https://www.radio.unam.mx/"],
    ["07d4dba6-d821-4736-a95e-cc26b06e96df", "Fame 95 FM", "Fame", "Kingston", 18, -76.8, "America/Jamaica", "https://stream.zeno.fm/d5mn12bchkeuv", "https://www.1spotmedia.com/"],
    ["23477ac2-6774-4dd0-822e-a2ae0d9f24d1", "Metropolitana MPB", "MPB", "São Paulo", -23.6, -46.6, "America/Sao_Paulo", "https://ice.fabricahost.com.br/metropolitanampb", "https://metropolitanafm.com.br/"],
    ["f16e0797-3a46-42d1-8849-87adb2535769", "Nacional Rock 93.7", "93.7", "Buenos Aires", -34.6, -58.4, "America/Argentina/Buenos_Aires", "https://sa.mp3.icecast.magma.edge-access.net/sc_rad39", "https://www.radionacional.com.ar/nacionalrock/"],
    ["a3dbc189-d23e-4308-803f-5aad26432b8c", "NTS Radio", "NTS", "London", 51.5, -0.1, "Europe/London", "https://stream-relay-geo.ntslive.net/stream", "https://www.nts.live/"],
    ["651984cc-6982-434d-b6a0-e866b47a0692", "TSF Jazz", "TSF", "Paris", 48.9, 2.3, "Europe/Paris", "https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3", "https://www.tsfjazz.com/"],
    ["c6278de6-7df9-46f3-b674-06089c737359", "radioeins", "eins", "Berlin", 52.5, 13.4, "Europe/Berlin", "https://dispatcher.rndfnk.com/rbb/radioeins/live/mp3/mid", "https://www.radioeins.de/"],
    ["794cc597-df09-49e6-959c-2dfe1ffa98ff", "Power FM", "Power", "Istanbul", 41, 29, "Europe/Istanbul", "https://live.powerapp.com.tr/powerfmadver/mpeg/icecast.audio", "https://www.powerapp.com.tr/powerfm/"],
    ["b1d17829-6522-481b-bb5c-839c3fd44353", "Radio Hits 88.2", "88.2", "Cairo", 30, 31.2, "Africa/Cairo", "https://radiohits882.radioca.st/;", "http://radiohits882.com/"],
    ["95b1f36c-6a28-4c0e-bbfb-9b3e9ebe9cf4", "Dakar Musique", "Dakar", "Dakar", 14.7, -17.4, "Africa/Dakar", "https://stream.dakarmusique.com/", "https://radio.dakarmusique.com/"],
    ["fbb6eeb9-e895-4c69-ba15-9442b21dfb4d", "Rhythm 93.7 FM", "Rhythm", "Lagos", 6.5, 3.4, "Africa/Lagos", "https://rhythmfmlagos-atunwadigital.streamguys1.com/rhythmfmlagos", "https://rhythm937.com/"],
    ["4ec5158e-5204-4fad-a329-da356b4b0a05", "98.4 Capital FM", "98.4", "Nairobi", -1.3, 36.8, "Africa/Nairobi", "https://atunwadigital.streamguys1.com/capitalfm", "https://www.capitalfm.co.ke/fresh/"],
    ["8aaf34ac-10d3-4a0b-9822-3c5a7c4b75bb", "Bush Radio 89.5 FM", "89.5", "Cape Town", -33.9, 18.4, "Africa/Johannesburg", "https://zas4.ndx.co.za:9100/stream", "https://bushradio.wordpress.com/"],
    ["f6f1bdc4-a825-44c6-b361-e6b1ae5f0858", "Vividh Bharati", "Vividh", "Mumbai", 19.1, 72.9, "Asia/Kolkata", "https://d3hrxqn1tritdh.cloudfront.net/146ed6ec6dea5a24/146ed6ec6dea5a24.m3u8", "https://akashvani.gov.in/radio/live.php", 1],
    ["85ff4b3c-8688-4625-a138-8e5fb937ebaa", "Bangkok Community Radio", "BCR", "Bangkok", 13.8, 100.5, "Asia/Bangkok", "https://bcr.radiocult.fm/stream", "https://bangkokcommunityradio.com/"],
    ["2a81bde3-9c8f-44a7-8674-dd57510040f1", "VERTHI Indie & City Pop", "VERTHI", "Seoul", 37.6, 127, "Asia/Seoul", "https://radio.verthi.me/stream/kr-music.aac", "https://radio.verthi.me/?channel=kr-music"],
    ["c1792128-4c6a-4fd6-8f16-4115607c0f1b", "Retro-Ko Radio", "Retro", "Tokyo", 35.7, 139.7, "Asia/Tokyo", "https://radio.retroko.com/listen/retroko/radio.mp3", "https://www.retro-ko.com/"],
    ["5a64b928-5149-47fe-bebd-8ed5f09c43ac", "3MBS 103.5 FM", "3MBS", "Melbourne", -37.8, 145, "Australia/Melbourne", "https://playerservices.streamtheworld.com/api/livestream-redirect/3MBS.mp3", "https://3mbs.org.au/"],
    ["0df7ff35-422f-4599-be5d-b9d84599e0cb", "95bFM", "95bFM", "Auckland", -36.8, 174.8, "Pacific/Auckland", "https://streams.95bfm.com/stream95", "https://95bfm.com/"]
];

/* Leaves out the kind of stream this browser can't play. */
const hls = Boolean(document.createElement("audio").canPlayType("application/vnd.apple.mpegurl"));
export const WORLD = FOUND.filter((s) => hls || !s[9]).map(([id, name, dial, place, lat, lon, zone, stream, site, pieces]) => ({
    id: "rb:" + id, name, dial, place, stream, site, hls: Boolean(pieces), at: { place, lat, lon, zone }
}));

const ZONES = { E: "America/New_York", C: "America/Chicago", M: "America/Denver", Z: "America/Phoenix", P: "America/Los_Angeles", K: "America/Anchorage", H: "Pacific/Honolulu" };
const STATES = "Alabama 33,-87 C|Alaska 64,-150 K|Arizona 34,-112 Z|Arkansas 35,-92 C|California 36,-119 P|Colorado 39,-105 M|Connecticut 42,-73 E|Delaware 39,-75 E|Florida 28,-82 E|Georgia 33,-83 E|Hawaii 21,-157 H|Idaho 44,-115 M|Illinois 40,-89 C|Indiana 40,-86 E|Iowa 42,-94 C|Kansas 38,-98 C|Kentucky 38,-85 E|Louisiana 31,-92 C|Maine 45,-69 E|Maryland 39,-77 E|Massachusetts 42,-72 E|Michigan 43,-84 E|Minnesota 46,-94 C|Mississippi 33,-90 C|Missouri 38,-92 C|Montana 47,-110 M|Nebraska 41,-99 C|Nevada 39,-117 P|New Hampshire 43,-72 E|New Jersey 40,-75 E|New Mexico 34,-106 M|New York 42,-75 E|North Carolina 36,-79 E|North Dakota 47,-100 C|Ohio 40,-83 E|Oklahoma 35,-97 C|Oregon 44,-121 P|Pennsylvania 41,-78 E|Rhode Island 42,-71 E|South Carolina 34,-81 E|South Dakota 44,-100 C|Tennessee 36,-86 C|Texas 31,-98 C|Utah 39,-112 M|Vermont 44,-73 E|Virginia 37,-79 E|Washington 47,-121 P|West Virginia 39,-81 E|Wisconsin 44,-90 C|Wyoming 43,-107 M|District of Columbia 39,-77 E";
/* The middle of every country, by its two-letter code. */
const COUNTRIES = "AW13,-70 AF33,65 AO-12,19 AI18,-63 AX60,20 AL41,20 AD43,2 AE24,54 AR-34,-64 AM40,45 AS-14,-170 TF-49,69 AG17,-62 AU-27,133 AT47,13 AZ41,48 BI-3,30 BE51,4 BJ10,2 BF13,-2 BD24,90 BG43,25 BH26,51 BS24,-76 BA44,18 BL19,-63 SH-16,-6 BY53,28 BZ17,-89 BM32,-65 BO-17,-65 BQ12,-68 BR-10,-55 BB13,-60 BN5,115 BT28,91 BV-54,3 BW-22,24 CF7,21 CA60,-95 CC-12,97 CH47,8 CL-30,-71 CN35,105 CI8,-5 CM6,12 CD0,25 CG-1,15 CK-21,-160 CO4,-72 KM-12,44 CV16,-24 CR10,-84 CU22,-80 CW12,-69 CX-10,106 KY20,-80 CY35,33 CZ50,16 DE51,9 DJ12,43 DM15,-61 DK56,10 DO19,-71 DZ28,3 EC-2,-77 EG27,30 ER15,39 EH25,-13 ES40,-4 EE59,26 ET8,38 FI64,26 FJ-18,175 FK-52,-59 FR46,2 FO62,-7 FM7,158 GA-1,12 GB54,-2 GE42,44 GG49,-3 GH8,-2 GI36,-5 GN11,-10 GP16,-62 GM13,-17 GW12,-15 GQ2,10 GR39,22 GD12,-62 GL72,-40 GT16,-90 GF4,-53 GU13,145 GY5,-59 HK22,114 HM-53,73 HN15,-86 HR45,16 HT19,-72 HU47,20 ID-5,120 IM54,-4 IN20,77 IO-6,72 IE53,-8 IR32,53 IQ33,44 IS65,-18 IL31,35 IT43,13 JM18,-77 JE49,-2 JO31,36 JP36,138 KZ48,68 KE1,38 KG41,75 KH13,105 KI1,173 KN17,-63 KR37,128 XK43,21 KW30,46 LA18,105 LB34,36 LR7,-9 LY25,17 LC14,-61 LI47,10 LK7,81 LS-29,29 LT56,24 LU50,6 LV57,25 MO22,114 MF18,-64 MA32,-5 MC44,7 MD47,29 MG-20,47 MV3,73 MX23,-102 MH9,168 MK42,22 ML17,-4 MT36,15 MM22,98 ME43,19 MN46,105 MP15,146 MZ-18,35 MR20,-12 MS17,-62 MQ15,-61 MU-20,58 MW-13,34 MY3,113 YT-13,45 NA-22,17 NC-21,166 NE16,8 NF-29,168 NG10,8 NI13,-85 NU-19,-170 NL53,6 NO62,10 NP28,84 NR-1,167 NZ-41,174 OM21,57 PK30,70 PA9,-80 PN-25,-130 PE-10,-76 PH13,122 PW8,135 PG-6,147 PL52,20 PR18,-66 KP40,127 PT40,-8 PY-23,-58 PS32,35 PF-15,-140 QA26,51 RE-21,56 RO46,25 RU60,100 RW-2,30 SA25,45 SD15,30 SN14,-14 SG1,104 GS-54,-37 SJ78,20 SB-8,159 SL9,-11 SV14,-89 SM44,12 SO10,49 PM47,-56 RS44,21 SS7,30 ST1,7 SR4,-56 SK49,20 SI46,15 SE62,15 SZ-26,32 SX18,-63 SC-5,56 SY35,38 TC22,-72 TD15,19 TG8,1 TH15,100 TJ39,71 TK-9,-172 TM40,60 TL-9,126 TO-20,-175 TT11,-61 TN34,9 TR39,35 TV-8,178 TW24,121 TZ-6,35 UG1,32 UA49,32 UM19,167 UY-33,-56 US38,-97 UZ41,64 VA42,12 VC13,-61 VE8,-66 VG18,-65 VI18,-65 VN16,108 VU-16,167 WF-13,-176 WS-14,-172 YE15,48 ZA-29,24 ZM-15,30 ZW-20,30";

let places = null;
function readPlaces() {
    const cities = new Map(WORLD.map((s) => [s.place.toLowerCase(), s.at]));
    const states = new Map(STATES.split("|").map((text) => {
        const [, state, lat, lon, zone] = /^(.+) (-?\d+),(-?\d+) (\w)$/.exec(text);
        return [state.toLowerCase(), { lat: Number(lat), lon: Number(lon), zone: ZONES[zone] }];
    }));
    const countries = new Map();
    let names = null;
    try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch { /* an old phone */ }
    for (const text of COUNTRIES.split(" ")) {
        const [lat, lon] = text.slice(2).split(",").map(Number);
        const code = text.slice(0, 2);
        countries.set(code.toLowerCase(), { lat, lon });
        try { countries.set(names.of(code).toLowerCase(), { lat, lon }); } catch { /* fine */ }
    }
    return { cities, states, countries };
}
function lookUp({ place = "", country = "" }) {
    const { cities, states, countries } = places ??= readPlaces();
    const name = place.toLowerCase();
    return cities.get(name)
        || ((!country || country === "US") && states.get(name))
        || countries.get(country.toLowerCase())
        || countries.get(name);
}

/* { place, lat, lon, zone } for any station. One that doesn't say where it is
 * floats in the Atlantic, like the pirate ships did. */
export function whereIs(station) {
    const known = station.at || WORLD.find((s) => s.id === station.id)?.at;
    if (known) {
        return known;
    }
    const spot = lookUp(station);
    if (spot) {
        return { place: station.place, ...spot };
    }
    const n = station.slot || 0;
    return { place: station.place, lat: 34 - (n * 23) % 50, lon: -42 + (n * 7) % 16 };
}

/* The coastlines of the world (Natural Earth), as rings of points a tenth of a
 * degree apart. Two characters for east, two for south. */
export const COAST = "S0akSuauRxanS0ak.DQafC9agCjaWC8aUDQaf.VEaQVRaVVXakUPauTqaqUhaQVEaQ.MqZTNGZZMYZZMJZTMqZT.RbZKRYZWRBZZQiZYQaZRQ3ZMQ7Y7RJY1RbZK.AAbTAJbNA4bRBkbLDbbaFxbWFzbSEIbJEPa4DoavEmaxFQanExaeD3abDbaQDYaFEfaKFTaBFSZ2FfZ0HAZrJbZtKVZlKlZvMaZ1MfZxMHZpL7ZaNFZkODZhOMZaO0ZjPZZnPlZfQOZoRXZeRpZURbY9RnYhSSYKTGX9TMX_TIYDScYMSWYTSbYaR3YsSeZHSoZlSEZ1RGaCQEaDQnaPP9aUP8acQWanSza8TCbEUWa1Vca5VwayXqanXfadWkafWnaRZZZzZrZtZuZpZjZnZuZfahZNa-ZRbDZJcGZQdVY_d0ZIeOZAgXZFhIY9hbYxiKY-kpYWluYsmJYmm5YrnBY4muZDm7ZHmvZTnDZXnrY_oQY7pEYkpsYjp4YaqJYjrGYmrtYksMYUsuYht4YXu2YlvYYdxMYaxPYRxnYiy3YhzYYw0PYy1YZG24ZR2lZl2FZs1sZ-1raH13aS2OaY1aac1Gat2mbK3_bRAAbT.RiWeR9WnRUWvQdWURBWhRTWRRiWe.y2UczTUdzPU0y8U3yvUgy2Uc.3KUd3WUh3HU23LU727U-2yVP2lVW2LVS2OVH2xUy3BUe3KUd.3aTu3wT_4BT938UM30UL3gUl3bUh3dUT3SUP3bT63GTd3XTl3aTu.AAQq4DQu4KQoACQkAAQq.j9QMkAQhj5QhjfR9jOSEjAR-i5RhjERNjAQyjEQmjlQWj0P8j9QM.ykQOynQVyuQSy2QazARCzYRQzhRjzrRk0DSJ0ISd0DS5znTpzkT6y_UKyxUEyyT_ykUIyGUAx8TtxtToxuTcxgTlxqTNxYThxHTKwpS_v1TGviTOvdTXu3TYukTjuGTauNTAt1SJt6SNt2SEt-SLt2R4t9Ret-RluXRTvBRJvWQovfQvvbQqvxQSv_QOwYQawiQBw2P9wuP1w0PzxRP-xdP7xiQAxTQayCQ1yRQayVPyycP0ykQO.tGPItcPFuNPYuCPctDPSsmPJstO_tGPI.z4O7zmPDzTO9zlO2zsO7zzOuz7Ovz4O7.xFOQxIOgxTOmxbObxvOVyuOry8O7zMPBzIPOzrPuzPPpy8PVyvPQyaPhx3PVxoPYxzPNxrO6xBOnw6OtwwOgxBOawyOawhONw0OIxFOQ.vsN2vdOCu6OCvBOSvZOKvHOXvYO5vOO5vTOxvHOyvCOeu7Ohu8O7uyO6uzOnusOgu4N-vBN3vVN7vsN2.sqO_sfO_sKOurBNNrXNQr2NvsBNvsWODsSOLstOjsqO_.ujNyuuN7uiN8uROstWOhtLOJtRNwtgNxtiNptyNluXM_uwNOudNkujNy.v4Mwv5M8v2NFvyM7vuNAvuNMviNGvcM2vLM8vbMtveMyvvMqvuMiv4Mw.o0NGorNIonNAopMio6M5o0NG.vFLLvOLLvRLZvJLlvJL1vgL6vhMHvVL8u-L5vCLzu5Luu3Lgu7Lku_LLvFLL.QyK9RMLARdLKRFLMQ-LUQlLQQgLJQ1LJQqLAQyK9.PrKgQiK5P-K9QFK4P1KsPWKiO2KpPRKcPrKg.vEKgu_Kou5KYvHKHvMKKvEKg.yKIRyDIlxkIqxWI1xPIqwmIxwwI5wpJJweJKwgJBwWI3w2IixVIhxfIPxmIUx6IGyDHoyOHmyTH0yKIR.ynHKy1HIy3HTypHWygHgyQHZyLHkyAHkx-HayOHSyUG8ynHK.I1GfIfGcIHGQIEGIIeGNI1Gf.TXGJTQGSTxGYTuGfT1GdT6GpT1GxTqGwTqGmTeGvTYGvTfGqTVGoS3GoS4GfTKGJTZGATeGATXGJ.ykGJyvGaygGXyaGlyjG3ybGxyVG4yRFvybFkykGJ.bEF5akF-asFzanFpbFFcbPFibEF5.bqE6bfFEb0FDbpFUbzFVcNFzcZF1cSF-cWGDbUGQbOGObmGCbTF8beF5baFtbpFubrFobYFgbWFWbQFbbKFMbWE6bqE6.O0DzPnEHPJEDOxENOtEIOgEJOoEEOtDzO0Dz.Z3DrZ1DyaAD5ZNEJYkEEYuEAYYD7YqD2YVD0YrDsY6DzZ3Dr.AADSAzDkA5DtA2DlBRDnBlDwBLD2BGEBAQD2ANDvABDxAGD2AAD64QD632D-4KEO4IEV3REb2vEt2hEm1rEt1cE-1oFE1nFS1dFT1ZFb1dFf1MFl1IFw05Fy02F90oGG0aFa0fFM0oFC04E_1tEh11ES1JEn1BEa0nEe0OEu0WE1zxE4zxExziEvyWE2xPFhxuFqx_FmyNFxyOF6yBGgxuG1xNHSw_HYwzHTwDH2wXIUwTIlv5Isv1IVv9ITvnIHvtH4vjH1vDH_vOHwvIHrukH8ufIButIOvQINvRITvDIVuwInu6IsvLJHvFJRvNJavJJqurKPuPKgtcKutYK5tTK5tTKutFKrsrK-spLFtJLrtNL-tMMPskMusjMhsTMasKMKr4MGr6L-rxL-roMosONNsaN3r-NorxNDrhMwrfM2rkMSrULbrCLnq2Lkq3LOqaKgqRKgqPKqpuKtppK6o-LeorLlonMcoPM0nnLkneKunJKzm8Knm9KgmgKGlvKJlGKDk9J1krJ7kLJtj9JXjoJYkEKMkGKAkMKCkOKUkkKTk8J8lAKSlTKYleKllKK6lJLHkxLYkULgkSLojvL4i7MGizLciPKviJKXhiJrhlJdhbJwhMJZhtKVhrKdh5Koh_LKiRLli5MIizMPjGMckHMMkGMajlNaibOeiQOziMPFiSPIiQPZidPwigQXiTQrhkRKhrR1hOSFhKSkgiTMgKTXfqTXfMTge-TXe-TBegSTeXRhd-Q5d-QieRPvd_O2dgOPdqNldmNfddNUdDNZczNFcbNHb0NVbaNQa9NZauNUaMM7Z0MXZiMKZYLxZjLjZnLPZeKpZ4J9aoJZarI-bDIvbNIebyIkcXIWdnIOd3ITdvIyfHJVfRJOfRJCffI8gpJPg-JIhaJOhwIqhyIVhNIbgcIVgPIGgUH-gOH5gZHwgoHvgsHog_HphXHgiHHricHqipHgh3HAiPGrhmG1hzHBhbHIhNG_hVG3g7GygoHDgdHagoHpgQHygBHrf1Htf8Hzf3H0fqHxf4ILfvIJfwIYfpIYfKHxfLHjeLG7eDG-eGHLfBHyexHwetH2ezH_epIIeiH0dhHIdJHVcnHVcmHhcQHqcFH7cJIBbzIVbcIVbSIdbHITavITawIFapIBawHsaqHWa4HPb1HSb6HMb8G4bbGkbaGdb4Geb1GSb-GXcVGPcYGHcuGAc3FxdZFtdgFodZFZddFJdyFDdvFLd1FPdoFZd1FoeFFjeVFqe4FffNFkfdFcfgFGfpFCf5FKf8E8fxE0grEsghEnftEufdElffEMgGD5f3DwfmDzfcD6feEAe6ERezEffEErewE5enFTeJFadwExdcE9dBE6c6EYdDESdxD_ecDefIDKfuDGf9C-giC8hBDDg0DGg_DMhJDJibDdijDoiYDthUDqhkDxhlEAh6EFh1D8h8D5iUD_icD8iWD1itDrjADvjFDoi7DWjXDajcDfjQDgjQDmjXDpkhDTkpDUkfDalUDTlfDZlrDTlgDNlmDJm1Dbm8DWmlDNmjC-m8CsneCsnWC6ngDEneDSnpDYnRDtncDun3DenxDZn1DSnoDMnwDCnjC6n1CznzCsn9Cxn5C7oEC8n_C1oQCxo3C3otCkpsChpkCbpwCVr4CIscB7s4CHtfCFt9COtOCetyCgt3CnuMCivYCqvZCjv-CkwOCqwTCwwNC0wpDAwzC2x_C5x3CwyFCszfCy0CDA0-C_1GDD1FDL1RDO2WDM2oDV20DS2sDL2xDH4CDOAADS.jzHnkAHxj4HyjxIAj0IMkEITkiISkjH-kXH0kZHrkrHqkhHfkYHpkVHYkJHVj_HGkaG_kaGvjzG0jbHGjzHn.AAC54QDAAAC5.N_DNN_DXOMDPOYDWOVDdOfDkOwDUOxDJPODLPbDQPUDbPbDgPHDsOuDqOfD8NkEYNaEjNVE3NkE4NtFJN7FHO2FbPRFdPTFvPpGEP2F2PqFhQLFPP3E4QDEtP7EVQmEUQ-EhRQEhRTE2RjE-SCEpSiFKSeFRTLFiTaFvTbF7SwGORwGORBGwRZGhR9GYSGGdR9GjSDG2ShG5SrGuSyG5R6HRRzHQRyHHSEG_RpHBRFHWRMHkQnHrQ5HrQkHsQbH_QVH5QZIEQRIQQMH9QNIHQGIGQNIJQTIgPbJKPnJ3PkKIPXKBPLJhO_JXO1JcOoJUOMJVOMJfOCJhNeJbNCJpM6JyM1KkNFLDNYLPNwLJN8LDOBKyOhKtOPLlO2LkPGLrPCMVPaMsPsMkQIMuQbMVQqMUQ6MIRBMLQ5MSQ7MpRCMhQ-MWRKMSRNMKReMaR_MfSdMZSVMcSYMhSoMmSpMuS5M0TNNITsNKUHNaUUNzUQOFUiOGUiOQUqOKVHOUVKOfV4OhWUO0WkO3WtPNWpPeWFQHV_Q3VvRfVkRqVKRuUsR9UjSHUfSjTuTcTWThTATXTQT1THUCS4UHSZUISbUbSVUeR9UfR-UpSNUuR8U3R4VGRnVMRkVTR4VcR0VlRVV_ReWQREWVRCWeQbWPQUVrQjVZQUVWQdVOQgU9QsVBQxUsQqUpQnU2QhU0QsUNQoT4Q-TIRKRKRIQ7Q9QyQQQWPqPMPbPBPaOzPqOfPeOaPfOPPnN8PzN2QFNeP6MxPsMrPjMzPoM5PfM8PdM2PFMwO2MfO1MkOvMhOvMVOdL_N4L5NVLiNCLnL9LNLpK9LrKuLkKgLDKELDJ8KmJiKVJIKMJGKNJWLCKaK8KgKmKNKlKAKJJvKSJmKFJcJzI6JSIqIsHxIxG9IpGiI5GkI-GtI8GaIOGIIKF5H9F0HLE_FJEjE-ElFAEsEbE0EmEfEEEyELE3ECE_DYFUCYFkDfFEDmE3C0E5C1EwCiEuCLEdCaENDAEGC5EADAD8CWEAB3DzCbDqC3DvCEDYC1DFDqC6GzDTH2DGH9DKIHDDIeDNIsDGItDOJJDKKIDTKVDYKHDdK9DcLHDiLSDdLIDZLODVLjDUMRDgMwDeMuDYM3DWNHDaNHDjNaDRNDDHNEC8NQC1NnC7N1DGNsDLN_DN.KSCpKNCtKxCvK9CqLOC3LTCzLMCpLfCpLqCtLzC-MWDIMFDNMLDRMIDULkDQKbDXJ_DQJzDIKkDEJtDDJoC_J_C7JeC4JtCtKSCp.QNCpPtCtPfCnP7CjQNCp.OmCoOuCvO3CnPRCiPiCtPgCzP-CsQjC7Q2C4RhDHRqDQRYDVSdDnSJD6RtDsRgDtRfDzR7EASBEKR-ERRYEHRyEZRCEPQcD9P_ECP2D-P9D3QkD1QvDfPyDGPbDLORDEOJDAOTC8OFC8OCCyOUClOuCiOmCo.McCiM6CiMzCqNDCuNBC3MnC6MHCvMcCtMRCmMcCi.NkCsNOCzNICmNXCfN_ChNkCs.JTC6I5C_IdC1IxCjInCdJwCeKFClJgCvJTC6.yzCQyrCYx2CaxiCTx0CLyzCQ.MvCFM3CJMyCWMHCQMGCJMvCF.LOCKLlCMLhCWKXCcKqCUJvCUKGCHLFCRK3CILACELOCK.lHDBkMC5kUCskoCkkfCik3Cak0CVmeCEm5CHlRCdkyCwk0C5lHDB.NVCBN0CEOMCQPdCPPqCXOXCcNsCYNdCJM9CENVCB.J-B8J1CHI7CLJhB9J-B8.MfB1LsB0L2BxLpBrMfB1.sjB1rqB5sFBrsmBxsjB1.e_BnffBufGByezCEenCEeSB-ebB7dwBne_Bn.gGBggaBjfuBqe2BhgGBg.rvBvq-BuqYBhrHBXryBmrvBv.OiBnOuBrN8B2NnB1NcBwNlBqNBBiNVBYNsBXOiBn.RbBFSdBMRjBVR5BVRABmQHBrQVBsQOBuQWBzPqCAP9CEPiCKOJCHOICCOaCAOVB5O2B9OYB0O1BrOjBhPWBfOcBfN0BRPvBFRbBF.X5BBY4BJXOBQYjBPYrBTYgBYZqBRaOBXZABiZXBjZDBwZDB8ZPCCYvCGZCCLZECUY5CUZGCdYwCeY8CiY4ClYcCnYpCyYQCxYrC5YuDBYdDDYJC6YMDAYADGYpDHXzDXXKDbWyDpV6D1VsEJVcERVgEZVWErUlEjUEEITsDkT2DYUFDVULDJTlDMToDAUGDCTaC3TlCuS-CRRbCLQ-CCRsB-QrB4R3BqR7BmRgBjSaBXSWBSUQBMVLBTU0BKVWBEX5BB";
