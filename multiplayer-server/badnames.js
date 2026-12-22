/* Names that are not allowed. A name is turned away when, after the usual disguises are undone (capitals, accents, 1337 spelling like f*ck / sh1t,
   spaces or dots between the letters, stretched letters like fuuuck), it contains one of these words.
   STRONG words are caught anywhere inside the name. WORDS are caught only as a whole word, so ordinary names that merely contain them are fine
   (Dickinson, Analise, Cocker, Hancock, Sussex, Essex, Raccoon, Spiccoli...). Add or remove words freely; keep them lowercase. */
const STRONG = [
    'fuck', 'fuk', 'fck', 'shit', 'cunt', 'bitch', 'bastard', 'asshole', 'arsehole', 'whore', 'slut', 'pussy', 'dildo', 'blowjob', 'handjob', 'rimjob', 'jizz', 'wank', 'twat', 'bollock', 'prick',
    'nigg', 'nigr', 'fagg', 'faget', 'tranny', 'retard', 'kike', 'rapist', 'molest', 'pedo', 'paedo', 'porn', 'hitler', 'nazi', 'jihad', 'cumshot', 'cumslut', 'motherfuck', 'dickhead', 'cocksuck', 'penis', 'vagina', 'scrotum', 'orgasm', 'masturbat', 'cunnilingus', 'fellatio', 'bukkake', 'incest', 'chinks', 'spics', 'wetback', 'beaner',
];
const WORDS = [
    'ass', 'arse', 'dick', 'cock', 'cum', 'tit', 'tits', 'titty', 'titties', 'anal', 'anus', 'sex', 'sexy', 'rape', 'raped', 'horny', 'milf', 'boner', 'clit', 'crap', 'piss', 'pissed', 'fag', 'dyke', 'homo', 'negro', 'chink', 'spic', 'paki', 'kys', 'nsfw', 'xxx', 'hoe', 'thot', 'jerkoff', 'handjob', 'slutty', 'whores', 'bitches', 'bitchy', 'wanker', 'wankers', 'tosser', 'bugger', 'shag', 'shagging', 'nude', 'nudes', 'naked', 'sperm', 'semen', 'taint', 'ballsack', 'coon', 'gook', 'nutsack', 'bdsm', 'kkk', 'isis',
];
const LEET = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '+': 't', '8': 'b', '9': 'g', '€': 'e', '£': 'l', '¡': 'i' };
const squash = s => s.replace(/(.)\1+/g, '$1');            // stretched letters: fuuuck -> fuck, shiiit -> shit
const norm = s => squash(String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[01!|34@5$7+89€£¡]/g, c => LEET[c]).replace(/[^a-z]/g, ''));
const STRONG_N = STRONG.map(squash), WORDS_N = new Set(WORDS.map(squash));

export function isBadName(raw) {
    const s = String(raw ?? '');
    const joined = norm(s);
    if (STRONG_N.some(w => joined.includes(w))) return true;
    if (WORDS_N.has(joined)) return true;
    const tokens = s.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9@$!|+€£¡]+/).filter(Boolean).map(norm).filter(Boolean);       // (BigDick -> Big, Dick)
    if (tokens.some(t => WORDS_N.has(t))) return true;
    const letters = s.toLowerCase().split(/[^a-z0-9@$!|+]+/).filter(Boolean);          // spaced-out letters: "f u c k" -> one word
    if (letters.length > 2 && letters.every(p => p.length === 1)) { const j = norm(letters.join('')); if (STRONG_N.some(w => j.includes(w)) || WORDS_N.has(j)) return true; }
    return false;
}
