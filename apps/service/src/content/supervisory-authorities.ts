/**
 * German data protection supervisory authorities and a coarse lookup from a postal code or a city name. The lookup is an
 * orientation only: a postal code prefix can span two states and the official authority depends on the responsible body,
 * not on the address alone. Every entry links to the authority's official website; names are the official German names.
 */

type StateId = "bb" | "be" | "bw" | "by" | "hb" | "he" | "hh" | "mv" | "ni" | "nw" | "rp" | "sh" | "sl" | "sn" | "st" | "th";

type AuthorityId = StateId | "bund";

interface Authority {
    id: AuthorityId;
    /** The official German name of the authority. */
    name: string;
    state: string;
    website: string;
}

const AUTHORITIES: ReadonlyArray<Authority> = [
    { id: "bw", name: "Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg", state: "Baden-Württemberg", website: "https://www.baden-wuerttemberg.datenschutz.de/" },
    { id: "by", name: "Bayerisches Landesamt für Datenschutzaufsicht (BayLDA)", state: "Bayern", website: "https://www.lda.bayern.de/" },
    { id: "be", name: "Berliner Beauftragte für Datenschutz und Informationsfreiheit", state: "Berlin", website: "https://www.datenschutz-berlin.de/" },
    { id: "bb", name: "Die Landesbeauftragte für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg", state: "Brandenburg", website: "https://www.lda.brandenburg.de/" },
    { id: "hb", name: "Die Landesbeauftragte für Datenschutz und Informationsfreiheit der Freien Hansestadt Bremen", state: "Bremen", website: "https://www.datenschutz.bremen.de/" },
    { id: "hh", name: "Der Hamburgische Beauftragte für Datenschutz und Informationsfreiheit", state: "Hamburg", website: "https://www.datenschutz-hamburg.de/" },
    { id: "he", name: "Der Hessische Beauftragte für Datenschutz und Informationsfreiheit", state: "Hessen", website: "https://www.datenschutz.hessen.de/" },
    { id: "mv", name: "Der Landesbeauftragte für Datenschutz und Informationsfreiheit Mecklenburg-Vorpommern", state: "Mecklenburg-Vorpommern", website: "https://www.datenschutz-mv.de/" },
    { id: "ni", name: "Die Landesbeauftragte für den Datenschutz Niedersachsen", state: "Niedersachsen", website: "https://www.lfd.niedersachsen.de/" },
    { id: "nw", name: "Die Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen", state: "Nordrhein-Westfalen", website: "https://www.ldi.nrw.de/" },
    { id: "rp", name: "Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Rheinland-Pfalz", state: "Rheinland-Pfalz", website: "https://www.datenschutz.rlp.de/" },
    { id: "sl", name: "Die Landesbeauftragte für Datenschutz und Informationsfreiheit Saarland", state: "Saarland", website: "https://www.datenschutz.saarland.de/" },
    { id: "sn", name: "Die Sächsische Datenschutzbeauftragte", state: "Sachsen", website: "https://www.datenschutz.sachsen.de/" },
    { id: "st", name: "Der Landesbeauftragte für den Datenschutz Sachsen-Anhalt", state: "Sachsen-Anhalt", website: "https://www.datenschutz.sachsen-anhalt.de/" },
    { id: "sh", name: "Die Landesbeauftragte für Datenschutz Schleswig-Holstein", state: "Schleswig-Holstein", website: "https://www.datenschutz.schleswig-holstein.de/" },
    { id: "th", name: "Der Thüringer Landesbeauftragte für den Datenschutz und die Informationsfreiheit", state: "Thüringen", website: "https://www.tlfdi.de/" },
];

/** The federal authority for federal bodies, which is not chosen by a postal code. */
const FEDERAL_AUTHORITY: Authority = {
    id: "bund",
    name: "Die Bundesbeauftragte für den Datenschutz und die Informationsfreiheit",
    state: "Bund (und bestimmte Unternehmen)",
    website: "https://www.bfdi.bund.de/",
};

/** First two digits of a German postal code to the states that can contain them. Overlaps stay explicit. */
const PREFIX_STATES: Readonly<Record<string, ReadonlyArray<StateId>>> = {
    "01": ["sn"], "02": ["sn"], "03": ["bb"], "04": ["sn"], "06": ["st"], "07": ["th"], "08": ["sn"], "09": ["sn"],
    "10": ["be"], "11": ["be"], "12": ["be"], "13": ["be"], "14": ["be", "bb"], "15": ["bb"], "16": ["bb"], "17": ["bb", "mv"], "18": ["mv"], "19": ["mv", "bb"],
    "20": ["hh"], "21": ["hh", "sh"], "22": ["hh"], "23": ["sh"], "24": ["sh"], "25": ["sh"], "26": ["ni", "hb"], "27": ["ni", "hb"], "28": ["hb"], "29": ["ni"],
    "30": ["ni"], "31": ["ni"], "32": ["nw"], "33": ["nw"], "34": ["he"], "35": ["he"], "36": ["he", "th"], "37": ["ni", "he", "th"], "38": ["ni"], "39": ["st"],
    "40": ["nw"], "41": ["nw"], "42": ["nw"], "43": ["nw"], "44": ["nw"], "45": ["nw"], "46": ["nw"], "47": ["nw"], "48": ["nw"], "49": ["ni"],
    "50": ["nw"], "51": ["nw"], "52": ["nw"], "53": ["nw"], "54": ["rp"], "55": ["rp"], "56": ["rp"], "57": ["rp", "nw"], "58": ["nw"], "59": ["nw"],
    "60": ["he"], "61": ["he"], "62": ["he"], "63": ["he", "by"], "64": ["he"], "65": ["he"], "66": ["sl"], "67": ["rp"], "68": ["rp", "he"], "69": ["bw"],
    "70": ["bw"], "71": ["bw"], "72": ["bw"], "73": ["bw"], "74": ["bw"], "75": ["bw"], "76": ["bw"], "77": ["bw"], "78": ["bw"], "79": ["bw"],
    "80": ["by"], "81": ["by"], "82": ["by"], "83": ["by"], "84": ["by"], "85": ["by"], "86": ["by"], "87": ["by"], "88": ["bw", "by"], "89": ["bw", "by"],
    "90": ["by"], "91": ["by"], "92": ["by"], "93": ["by"], "94": ["by"], "95": ["by"], "96": ["by"], "97": ["by"], "98": ["th"], "99": ["th"],
};

/** A selection of cities, enough for the common cases. The state selector and the postcode cover the rest. */
const CITY_STATES: Readonly<Record<string, StateId>> = {
    aachen: "nw", augsburg: "by", berlin: "be", bielefeld: "nw", bochum: "nw", bonn: "nw", braunschweig: "ni", bremen: "hb", bremerhaven: "hb",
    chemnitz: "sn", cottbus: "bb", darmstadt: "he", dortmund: "nw", dresden: "sn", duisburg: "nw", düsseldorf: "nw", erfurt: "th", essen: "nw",
    flensburg: "sh", frankfurt: "he", freiburg: "bw", fürth: "by", gelsenkirchen: "nw", gera: "th", göttingen: "ni", hagen: "nw", halle: "st",
    hamburg: "hh", hamm: "nw", hannover: "ni", heidelberg: "bw", heilbronn: "bw", herne: "nw", hildesheim: "ni", ingolstadt: "by", jena: "th",
    kaiserslautern: "rp", karlsruhe: "bw", kassel: "he", kiel: "sh", koblenz: "rp", koln: "nw", konstanz: "bw", krefeld: "nw", leipzig: "sn",
    leverkusen: "nw", lübeck: "sh", ludwigshafen: "rp", lüneburg: "ni", magdeburg: "st", mainz: "rp", mannheim: "bw", marburg: "he", mönchengladbach: "nw",
    mülheim: "nw", mühlheim: "he", münchen: "by", münster: "nw", neubrandenburg: "mv", nürnberg: "by", oberhausen: "nw", offenbach: "he", oldenburg: "ni",
    osnabrück: "ni", passau: "by", pforzheim: "bw", potsdam: "bb", regensburg: "by", rostock: "mv", saarbrücken: "sl",
    schwerin: "mv", siegen: "nw", solingen: "nw", stuttgart: "bw", trier: "rp", tübingen: "bw", ulm: "bw", wiesbaden: "he", wolfsburg: "ni",
    wuppertal: "nw", würzburg: "by",
};

/** Lower-case forms with umlauts written as `ae`, `oe` and `ue`, so `Köln` and `Koeln` match. */
const fold = (value: string): string => value.trim().toLowerCase().replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss").normalize("NFD").replaceAll(/\p{M}/gu, "");

const CITY_LOOKUP: ReadonlyMap<string, StateId> = new Map(
    Object.entries(CITY_STATES).flatMap(([city, state]) => {
        const folded = fold(city);
        const plain = folded.replaceAll("ae", "a").replaceAll("oe", "o").replaceAll("ue", "u");

        return [
            [folded, state] as const,
            [plain, state] as const,
        ];
    }),
);

interface AuthorityLookup {
    authorities: Authority[];
    input: "city" | "none" | "plz";
}

const byId = (id: StateId): Authority | undefined => AUTHORITIES.find((authority) => authority.id === id);

const lookupAuthority = (query: string): AuthorityLookup => {
    const value = query.trim();

    if (value === "") {
        return { authorities: [], input: "none" };
    }

    if (/^\d{5}$/u.test(value)) {
        const states = PREFIX_STATES[value.slice(0, 2)] ?? [];
        const authorities = states.map(byId).filter((authority): authority is Authority => authority !== undefined);

        return { authorities, input: "plz" };
    }

    const folded = fold(value);
    const state = CITY_LOOKUP.get(folded) ?? CITY_LOOKUP.get(folded.replaceAll("ae", "a").replaceAll("oe", "o").replaceAll("ue", "u"));
    const authority = state === undefined ? undefined : byId(state);

    return authority === undefined ? { authorities: [], input: "none" } : { authorities: [authority], input: "city" };
};

export { AUTHORITIES, FEDERAL_AUTHORITY, lookupAuthority };
export type { Authority, AuthorityId, AuthorityLookup, StateId };
