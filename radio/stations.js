/* THE STATION LIST. This is the only file to touch when adding a station.
 *
 * Copy a block, change the values, done: it shows up in all three looks and on
 * the steering-wheel next/previous buttons, in this order.
 *
 *   id      short, unique, no spaces (used in links: /radio/?station=wyxr)
 *   name    full name, shown on the page and sent to the car
 *   dial    the big short label ("91.7", "NPR")
 *   place   city or network
 *   stream  the direct https:// audio address (.mp3 / .aac, not a web page)
 *   site    optional website; the station's name links to it
 *   at      optional spot on the globes: { place, lat, lon, zone }; without it, the
 *           globes go by `place`
 *   art     optional square picture; without one, a tile is drawn from `dial`
 *   color   optional "#rrggbb" for the Pals, Receipt, Stretch and Bounce looks;
 *           without one, each station gets the next color in line
 *   nowPlaying  where the song or show comes from:
 *     { type: "icy" }       titles sent inside the stream itself. Most stations
 *                           do this, so try it first for anything new.
 *     { type: "wyxr" }      WYXR's own playlist feed (song, album, cover, DJ)
 *     { type: "schedule" }  a weekly timetable, for stations that send no titles
 *     { type: "none" }      just show the station name
 */

const WEEKDAYS = "Mon Tue Wed Thu Fri";
const TUE_SAT = "Tue Wed Thu Fri Sat";
const WEEKEND = "Sat Sun";

export const STATIONS = [
    {
        id: "wyxr",
        name: "WYXR 91.7 FM",
        dial: "91.7",
        place: "Memphis",
        at: { place: "Memphis", lat: 35.1, lon: -90, zone: "America/Chicago" },
        site: "https://wyxr.org/",
        stream: "https://crosstown.streamguys1.com/live-website-aac",
        nowPlaying: { type: "wyxr" }
    },
    {
        id: "npr",
        name: "NPR Program Stream",
        dial: "NPR",
        place: "National",
        at: { place: "Washington", lat: 38.9, lon: -77, zone: "America/New_York" },
        site: "https://www.npr.org/",
        stream: "https://npr-ice.streamguys1.com/live.mp3",
        nowPlaying: {
            type: "schedule",
            timeZone: "America/New_York",
            /* [days, from hour, to hour, show]. 24-hour clock, Eastern time.
             * Hours that aren't listed show the station name. */
            week: [
                ["Mon", 0, 2, "Weekend Edition Sunday"],
                [TUE_SAT, 0, 2, "Morning Edition"],
                ["Sun", 0, 2, "Weekend Edition Saturday"],
                ["Mon Sun", 2, 4, "Weekend All Things Considered"],
                [TUE_SAT, 2, 4, "All Things Considered"],
                ["Mon " + TUE_SAT, 4, 5, "On Point"],
                ["Sun", 4, 5, "1A"],
                ["Mon Sun", 6, 8, "Weekend All Things Considered"],
                [TUE_SAT, 6, 8, "All Things Considered"],
                ["Mon Sun", 8, 9, "Fresh Air Weekend"],
                [TUE_SAT, 8, 9, "Fresh Air"],
                [WEEKDAYS, 9, 10, "1A"],
                ["Sat", 9, 10, "Bullseye"],
                ["Sun", 9, 10, "TED Radio Hour"],
                [WEEKDAYS, 10, 11, "On Point"],
                ["Sat", 10, 11, "Tech Nation"],
                ["Sun", 11, 12, "Snap Judgment"],
                [WEEKDAYS, 12, 14, "Morning Edition"],
                [WEEKEND, 12, 13, "Fresh Air Weekend"],
                [WEEKEND, 13, 14, "Wait Wait... Don't Tell Me!"],
                [WEEKDAYS, 14, 16, "1A"],
                ["Sat", 14, 16, "Weekend Edition Saturday"],
                ["Sun", 14, 16, "Weekend Edition Sunday"],
                [WEEKDAYS, 16, 17, "On Point"],
                ["Sat", 16, 17, "Bullseye"],
                ["Sun", 16, 17, "Snap Judgment"],
                ["Sat", 17, 18, "Tech Nation"],
                [WEEKDAYS, 18, 19, "Fresh Air"],
                [WEEKEND, 18, 19, "TED Radio Hour"],
                [WEEKDAYS, 19, 20, "1A"],
                [WEEKEND, 19, 20, "Fresh Air Weekend"],
                [WEEKDAYS, 20, 21, "On Point"],
                [WEEKEND, 20, 21, "Weekend All Things Considered"],
                [WEEKEND, 21, 22, "Wait Wait... Don't Tell Me!"],
                [WEEKDAYS, 22, 24, "All Things Considered"],
                [WEEKEND, 22, 24, "Weekend All Things Considered"]
            ],
            /* Podcast feeds, to add what the newest episode is about.
             * only / skip: which episode titles count. */
            episodes: {
                "Fresh Air": { feed: "https://feeds.npr.org/381444908/podcast.xml", skip: ["Fresh Air+", "Best Of:"] },
                "Fresh Air Weekend": { feed: "https://feeds.npr.org/381444908/podcast.xml", only: "Best Of:", skip: ["Fresh Air+"] },
                "TED Radio Hour": { feed: "https://feeds.npr.org/510298/podcast.xml" }
            }
        }
    }
];
