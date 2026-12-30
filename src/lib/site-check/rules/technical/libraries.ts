import type { Version } from "@/lib/site-check/vendors/library-advisories";
import { advisoriesOf, compareVersions, readVersion } from "@/lib/site-check/vendors/library-advisories";

/**
 * Front-end libraries that get a maintenance hint when the version is old. The version is the one the running page states
 * (`capture/page-libraries.ts`) or the one in the address the library is loaded from.
 * A version is old when a published advisory names it (`vendors/library-advisories.ts`) or it is below the threshold of a
 * profile here. The profiles are also the libraries looked for in addresses. Their list is deliberately short and every
 * entry names the release or support note its threshold rests on. A library in neither list is not judged; the absence of
 * a finding says nothing about the libraries' versions.
 */

interface LibraryProfile {
    /** The only major version that is this library, when another project has the same name in addresses. */
    major?: number;
    /** Name shown in the finding. */
    name: string;
    /** The token before the version in an address; `angular` is checked more narrowly, see `markerOf`. */
    token: string;
    /** True when the version is below the maintenance threshold of this library. */
    isOutdated: (version: readonly number[]) => boolean;
}

const atLeast = (version: Version, minimum: Version): boolean => compareVersions(version, minimum) >= 0;
const below = (version: Version, limit: Version): boolean => compareVersions(version, limit) < 0;

const PROFILES: ReadonlyArray<LibraryProfile> = [
    {
        // 3.5.0 fixed the cross-site scripting holes in htmlPrefilter and self-closing HTML tags (CVE-2020-11022, CVE-2020-11023).
        isOutdated: (version) => below(version, [3, 5, 0]),
        name: "jQuery",
        token: "jquery",
    },
    {
        // 3.4.1 and 4.3.1 fixed cross-site scripting holes in tooltip, popover and other plugins; 4.3.1 is the first fixed 4.x.
        isOutdated: (version) => below(version, [3, 4, 1]) || (atLeast(version, [4, 0, 0]) && below(version, [4, 3, 1])),
        name: "Bootstrap",
        token: "bootstrap",
    },
    {
        // AngularJS support ended in January 2022. Only the 1.x line is AngularJS; newer Angular is a different project.
        isOutdated: () => true,
        major: 1,
        name: "AngularJS",
        token: "angular",
    },
];

/** A version written as digits with at least one dot, for example `3.7.1` or `3.7`. */
const VERSION = "v?(\\d+\\.\\d+(?:\\.\\d+)?)";

const escapeToken = (token: string): string => token.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

const versionInQuery = (url: URL): string | undefined => {
    for (const key of ["ver", "version", "v"]) {
        const value = url.searchParams.get(key);

        if (value !== null && /^v?\d+\.\d+(?:\.\d+)?$/u.test(value)) {
            return value.replace(/^v/u, "");
        }
    }

    return undefined;
};

/**
 * The version of a library in one subresource address, or undefined when the address does not name this library with a
 * version. The version may sit directly after the name (`jquery-3.7.1.min.js`, `jquery@3.7.1`, `bootstrap/4.3.1/`) or in
 * the `ver`, `version` or `v` parameter of a file named after the library (`jquery.min.js?ver=3.7.1`). The parameter is often
 * a cache key of the site, so it counts only when `isQueryRead` says the page itself states no version.
 */
const versionOf = (address: string, token: string, base: string, isQueryRead: boolean): Version | undefined => {
    let url: URL;

    try {
        url = new URL(address, base);
    } catch {
        return undefined;
    }

    let path: string;

    try {
        path = decodeURIComponent(url.pathname).toLowerCase();
    } catch {
        path = url.pathname.toLowerCase();
    }

    if (!path.includes(token)) {
        return undefined;
    }

    // A different package whose name starts with the token: `jquery-ui`, `jquery-migrate`, `bootstrap-icons`, `angular-ui-router`.
    const extension = path.slice(path.indexOf(token) + token.length);

    if (/^[-_][a-z]/u.test(extension)) {
        return undefined;
    }

    const direct = new RegExp(String.raw`(?:^|[/@_.-])${escapeToken(token)}(?:js|\.js)?(?:[/@_.-]${VERSION})(?=[./?_@-]|$)`, "iu").exec(path);
    const version = direct?.[1] ?? (isQueryRead ? versionInQuery(url) : undefined);

    if (version === undefined) {
        return undefined;
    }

    return readVersion(version);
};

/** Whether `version` of the library is old: a published advisory names it, or its profile says so. */
const isOutdated = (library: string, version: string): boolean =>
    advisoriesOf(library, version).length > 0 || PROFILES.some((profile) => profile.name === library && profile.isOutdated(readVersion(version)));

/** The outdated library an address names, or undefined. `measured` holds the libraries the running page states a version for. */
const parseAddress = (address: string, base: string, measured: ReadonlySet<string> = new Set()): { library: string; version: string } | undefined => {
    for (const profile of PROFILES) {
        const version = versionOf(address, profile.token, base, !measured.has(profile.name));

        if (version !== undefined && (profile.major ?? version[0]) === version[0] && isOutdated(profile.name, version.join("."))) {
            return { library: profile.name, version: version.join(".") };
        }
    }

    return undefined;
};

export { isOutdated, parseAddress, PROFILES };
export type { LibraryProfile, Version };
