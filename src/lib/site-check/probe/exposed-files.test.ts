import { describe, expect, it } from "vitest";

import type { Answer, ProbeFile } from "@/lib/site-check/probe/exposed-files";
import { classify, EXPOSED_FILES, PROBE_BYTES, SECURITY_TXT_FILES } from "@/lib/site-check/probe/exposed-files";

/** Every answer here is made up; no real site's file is used. The bytes are cut at the probe's cap, as the transport cuts them. */

const NOW = Date.parse("2026-12-21T12:00:00Z");
const fileOf = (path: string): ProbeFile => {
    const file = [...EXPOSED_FILES, ...SECURITY_TXT_FILES].find((entry) => entry.path === path);

    if (file === undefined) {
        throw new Error(`no probe file ${path}`);
    }

    return file;
};

const answer = (body: string | Buffer, overrides: Partial<Answer> = {}): Answer => {
    const bytes = (typeof body === "string" ? Buffer.from(body, "latin1") : body).subarray(0, PROBE_BYTES);

    return { bytes, headers: { "content-type": "text/plain" }, status: 200, truncated: false, ...overrides };
};

const HTML_ERROR = `<!doctype html><html><head><title>Seite nicht gefunden</title></head><body><h1>404</h1><p>Diese Seite gibt es nicht.</p></body></html>`;
const html = (body = HTML_ERROR, status = 200): Answer => answer(body, { headers: { "content-type": "text/html; charset=utf-8" }, status });

const verdictOf = (path: string, given: Answer, softNotFound?: Buffer) => classify(fileOf(path), given, NOW, softNotFound).outcome;

describe("the fixed list of paths", () => {
    it("holds at most 12 paths, each once, all absolute paths and no address of a site's own", () => {
        const paths = [...EXPOSED_FILES, ...SECURITY_TXT_FILES].map((file) => file.path);

        expect(paths.length).toBeLessThanOrEqual(12);
        expect(new Set(paths).size).toBe(paths.length);
        expect(paths.every((path) => path.startsWith("/") && !path.startsWith("//") && !path.includes("?"))).toBe(true);
        expect(paths).toStrictEqual([
            "/.git/HEAD",
            "/.svn/entries",
            "/.env",
            "/wp-config.php.bak",
            "/backup.zip",
            "/dump.sql",
            "/.DS_Store",
            "/uploads/",
            "/backup/",
            "/backups/",
            "/.well-known/security.txt",
            "/security.txt",
        ]);
    });
});

describe("an exposed file counts when its first bytes match its signature", () => {
    it.each([
        ["/.git/HEAD", "ref: refs/heads/main\n"],
        ["/.git/HEAD", "0123456789abcdef0123456789abcdef01234567\n"],
        ["/.git/HEAD", `${"0123456789abcdef".repeat(4)}\n`],
        ["/.svn/entries", "12\n\ndir\n"],
        ["/.svn/entries", "8\n\ndir\n0\n"],
        ["/.svn/entries", "10\n\n"],
        ["/.svn/entries", "12\n"],
        ["/.svn/entries", "12"],
        ["/.env", "APP_ENV=production\nDB_PASSWORD=hunter2\n"],
        ["/.env", "# Konfiguration\n\nexport APP_KEY=abc\n"],
        ["/.env", "db_host=localhost\ndb_user=root\n"],
        ["/.env", "DB_PASSWORD=s3cret\n"],
        ["/.env", "# Laravel\nAPP_KEY=base64:abc=\n"],
        ["/wp-config.php.bak", "<?php\n/**\n * The base configuration for WordPress\n *\n * The wp-config.php creation script uses this file"],
        ["/backup.zip", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])],
        ["/dump.sql", "-- MySQL dump 10.13  Distrib 8.0.33, for Linux (x86_64)\n"],
        ["/dump.sql", "-- PostgreSQL database dump\n"],
        ["/dump.sql", "--\n-- PostgreSQL database dump\n--\n\n-- Dumped from database version 16.2\n"],
        ["/dump.sql", "-- MariaDB dump 10.19  Distrib 10.11.6-MariaDB, for debian-linux-gnu (x86_64)\n"],
        ["/dump.sql", "/*M!999999\\- enable the sandbox mode */\n-- MariaDB dump 10.19\n"],
        ["/dump.sql", "/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;\n"],
        ["/dump.sql", "\n\n-- MySQL dump 10.13  Distrib 8.0.33\n"],
        ["/dump.sql", "-- phpMyAdmin SQL Dump\n-- version 5.2.1\n"],
        ["/dump.sql", "--\n-- PostgreSQL database cluster dump\n--\n"],
        ["/dump.sql", "-- Adminer 4.8.1 MySQL 8.0.33 dump\n\nSET NAMES utf8;\n"],
        ["/dump.sql", "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n"],
        ["/dump.sql", "BEGIN TRANSACTION;\nCREATE TABLE t (a);\n"],
        ["/.DS_Store", Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from("Bud1"), Buffer.alloc(40)])],
        ["/uploads/", '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2 Final//EN">\n<html>\n <head>\n  <title>Index of /uploads</title>\n </head>'],
        ["/uploads/", "<html><body><h1>Index of /uploads/</h1><pre>"],
        ["/backup/", "<html>\r\n<head><title>Index of /backup/</title></head>\r\n<body>\r\n<h1>Index of /backup/</h1>"],
        ["/backups/", "<html><head><title>Index of /backups/</title></head>"],
    ] as const)("%s", (path, body) => {
        expect(verdictOf(path, answer(body, { headers: { "content-type": path.endsWith("/") ? "text/html" : "application/octet-stream" } }))).toBe("found");
    });

    it("counts an answer to a range request (206) the same as a plain one", () => {
        expect(verdictOf("/.env", answer("APP_KEY=abc\n", { status: 206 }))).toBe("found");
    });

    it.each(["/.git/HEAD", "/.svn/entries", "/.env", "/wp-config.php.bak", "/backup.zip", "/dump.sql", "/.DS_Store", "/uploads/", "/backup/", "/backups/"])(
        "does not count an error page that answers 200 for %s",
        (path) => {
            expect(verdictOf(path, html())).toBe("absent");
        },
    );

    it("does not count a start page or a page that happens to say Index of", () => {
        expect(verdictOf("/uploads/", html("<html><head><title>Index of Services</title></head>"))).toBe("absent");
        expect(verdictOf("/uploads/", html("<html><head><title>Index of /downloads</title></head>"))).toBe("absent");
        expect(verdictOf("/uploads/", html("<html><head><title>Index of /uploads-neu</title></head>"))).toBe("absent");
    });

    it("does not count plain text that is not the file", () => {
        expect(verdictOf("/.git/HEAD", answer("Not found"))).toBe("absent");
        expect(verdictOf("/.env", answer("<html>Willkommen</html>"))).toBe("absent");
        expect(verdictOf("/.env", answer("Willkommen auf unserer Seite, hier ist alles in Ordnung."))).toBe("absent");
        expect(verdictOf("/dump.sql", answer("-- Kommentar ohne Dump"))).toBe("absent");
        expect(verdictOf("/backup.zip", answer("<html>PK\u0003\u0004</html>"))).toBe("absent");
        expect(verdictOf("/wp-config.php.bak", answer("<?php echo 'Hallo';"))).toBe("absent");
        expect(verdictOf("/.DS_Store", answer("Bud1 ist ein Kürzel"))).toBe("absent");
    });

    it("does not count a one-line answer that only looks like an environment file, or one served as HTML", () => {
        expect(verdictOf("/.env", answer("status=ok"))).toBe("absent");
        expect(verdictOf("/.env", answer("OK=1"))).toBe("absent");
        expect(verdictOf("/.env", answer("Sorry=the page does not exist\n", { headers: { "content-type": "text/html" } }))).toBe("absent");
        expect(verdictOf("/.env", answer("APP_ENV=production\n", { headers: { "content-type": "text/html; charset=utf-8" } }))).toBe("absent");
    });

    it("does not count a bare number or a short unrelated line for /.svn/entries and /.git/HEAD", () => {
        expect(verdictOf("/.svn/entries", answer("1\n"))).toBe("absent");
        expect(verdictOf("/.svn/entries", answer("12\n", { headers: { "content-type": "text/html" } }))).toBe("absent");
        expect(verdictOf("/.svn/entries", answer("7\n\ndir\n"))).toBe("absent");
        expect(verdictOf("/.git/HEAD", answer("0123456789abcdef\n"))).toBe("absent");
        expect(verdictOf("/.git/HEAD", answer(`${"0123456789abcdef".repeat(3)}\n`))).toBe("absent");
    });

    it.each([
        "Environment variables\n\nAPP_ENV=production\n",
        "OK\nVERSION=1.2.3\n",
        "This page explains .env files.\nExample:\nAPP_KEY=changeme\n",
        "Status: healthy\nBUILD_ID=8f3a\n",
    ])("does not count a text that mentions assignments after a first line that is none: %j", (body) => {
        expect(verdictOf("/.env", answer(body))).toBe("absent");
    });

    it("does not count a SQL file that is no dump, and does not hang on a long run of empty lines", () => {
        expect(verdictOf("/dump.sql", answer("SELECT 1;\n"))).toBe("absent");
        expect(verdictOf("/dump.sql", answer(`${"\n".repeat(PROBE_BYTES)}x`))).toBe("absent");
        expect(verdictOf("/dump.sql", answer(`${"--\n".repeat(60)}`))).toBe("absent");
    });

    it("counts a listing only when its title or heading names the folder, not text anywhere", () => {
        expect(verdictOf("/uploads/", html("<html><head><title>Fehler</title></head><body><p>Hier steht Index of /uploads in einem Absatz.</p>"))).toBe(
            "absent",
        );
        expect(verdictOf("/uploads/", html("<html><head><title>Index of /uploads</title></head>"))).toBe("found");
    });

    it("counts an answer that is the soft-404 page of the site as absent, whatever it holds", () => {
        const page = "APP_ENV=production\nDB_PASSWORD=hunter2\n";

        expect(verdictOf("/.env", answer(page), Buffer.from(page))).toBe("absent");
        expect(verdictOf("/.env", answer(page), Buffer.from("something else"))).toBe("found");
    });

    it("compares bytes, not characters: a soft 404 with an umlaut in its first bytes is still the same page", () => {
        const page = Buffer.from("APP_ENV=Prüfung\nDB=Größe\n", "utf8");

        expect(verdictOf("/.env", answer(page), page)).toBe("absent");
        expect(verdictOf("/.env", answer(page))).toBe("found");
    });

    it("reads a file that starts with a UTF-8 byte order mark by its first line", () => {
        const bom = (text: string): Buffer => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]);

        expect(verdictOf("/.env", answer(bom("APP_ENV=production\n")))).toBe("found");
        expect(verdictOf("/dump.sql", answer(bom("-- MySQL dump 10.13\n")))).toBe("found");
        expect(verdictOf("/.git/HEAD", answer(bom("ref: refs/heads/main\n")))).toBe("found");
    });
});

describe("an answer that is not a plain yes or no", () => {
    it.each(["/.git/HEAD", "/.env", "/backup.zip", "/uploads/"])("counts a redirect for %s as not exposed and does not follow it", (path) => {
        expect(verdictOf(path, answer("", { headers: { location: "/" }, status: 301 }))).toBe("absent");
        expect(verdictOf(path, answer("", { headers: { location: "https://other.test/.env" }, status: 302 }))).toBe("absent");
    });

    it.each([404, 410, 400, 405])("counts status %i as not there", (status) => {
        expect(verdictOf("/.env", answer("", { status }))).toBe("absent");
    });

    it.each([401, 403])("counts a %i for a file that must not be reachable as not reachable: the server does not hand it to the check", (status) => {
        expect(verdictOf("/.env", answer("Forbidden", { status }))).toBe("absent");
        expect(verdictOf("/.git/HEAD", html("<html><head><title>403 Forbidden</title></head><body><h1>Forbidden</h1></body></html>", status))).toBe("absent");
        expect(verdictOf("/.git/HEAD", html("<html><head><title>Access Denied</title></head>", status))).toBe("absent");
        expect(verdictOf("/.git/HEAD", html("", status))).toBe("absent");
        expect(verdictOf("/.git/HEAD", answer("", { headers: { "content-type": "application/json" }, status }))).toBe("absent");
    });

    it("does not test a 403 with an HTML body that is no plain error page: a firewall's page may show its title only after the bytes read", () => {
        const long = `<html><head>${'<meta name="x" content="y">'.repeat(12)}<title>Just a moment...</title></head>`;

        expect(classify(fileOf("/.env"), html(long, 403), NOW)).toMatchObject({ outcome: "not-tested", reason: "challenge-page" });
        expect(classify(fileOf("/.git/HEAD"), html("<html><body><p>Ihre Anfrage wurde blockiert.</p></body></html>", 403), NOW)).toMatchObject({
            outcome: "not-tested",
            reason: "challenge-page",
        });
    });

    it("does not test a 403 that is the challenge page of a firewall, which says nothing about the file", () => {
        const challenge = html("<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>", 403);

        expect(classify(fileOf("/.env"), challenge, NOW)).toMatchObject({ outcome: "not-tested", reason: "challenge-page" });
        expect(classify(fileOf("/.env"), { ...answer("blocked", { status: 403 }), headers: { "cf-mitigated": "challenge" } }, NOW)).toMatchObject({
            outcome: "not-tested",
            reason: "challenge-page",
        });
    });

    it.each([
        [429, "rate-limited"],
        [500, "error"],
        [502, "error"],
    ] as const)("does not test a path that answers %i: it says nothing about the file", (status, reason) => {
        expect(classify(fileOf("/.env"), answer("", { status }), NOW)).toMatchObject({ outcome: "not-tested", reason });
    });

    it("does not test a 503 with Retry-After and treats the rate limit as one", () => {
        expect(classify(fileOf("/.env"), answer("", { headers: { "retry-after": "120" }, status: 503 }), NOW)).toMatchObject({
            outcome: "not-tested",
            reason: "rate-limited",
        });
    });

    it("does not test the page of a bot challenge, which answers 200 and is no answer about the file", () => {
        const challenge = html("<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>");

        expect(classify(fileOf("/.env"), { ...challenge, headers: { ...challenge.headers, "cf-mitigated": "challenge" } }, NOW)).toMatchObject({
            outcome: "not-tested",
            reason: "challenge-page",
        });
    });
});

describe("the security.txt", () => {
    const TXT = "Contact: mailto:security@example.test\nExpires: 2027-12-31T23:59:00.000Z\n";

    it("is found with its fields when both are in the first bytes", () => {
        expect(classify(fileOf("/.well-known/security.txt"), answer(TXT), NOW)).toStrictEqual({
            facts: { contact: "present", expires: "valid" },
            outcome: "found",
        });
    });

    it("reads a date in the past as passed and a missing field of a whole file as missing", () => {
        expect(classify(fileOf("/security.txt"), answer("Contact: https://example.test/kontakt\nExpires: 2026-01-01T00:00:00Z\n"), NOW).facts).toStrictEqual({
            contact: "present",
            expires: "passed",
        });
        expect(classify(fileOf("/security.txt"), answer("Expires: 2027-12-31T23:59:00Z\n"), NOW).facts).toStrictEqual({ contact: "missing", expires: "valid" });
        expect(classify(fileOf("/security.txt"), answer("Contact: mailto:a@example.test\n"), NOW).facts).toStrictEqual({
            contact: "present",
            expires: "missing",
        });
    });

    it("says nothing of a field it did not see in a file that was cut", () => {
        const long = `# ${"Kommentar ".repeat(30)}\n${TXT}`;

        expect(classify(fileOf("/security.txt"), answer(long, { truncated: true }), NOW)).toMatchObject({
            facts: { contact: "unknown", expires: "unknown" },
            outcome: "found",
        });
        // A range answer is complete when its range reaches the end of the file.
        expect(
            classify(
                fileOf("/security.txt"),
                answer(TXT, {
                    headers: { "content-range": `bytes 0-${String(TXT.length - 1)}/${String(TXT.length)}`, "content-type": "text/plain" },
                    status: 206,
                }),
                NOW,
            ).facts,
        ).toStrictEqual({ contact: "present", expires: "valid" });
        expect(
            classify(fileOf("/security.txt"), answer(TXT, { headers: { "content-range": "bytes 0-199/900", "content-type": "text/plain" }, status: 206 }), NOW)
                .facts,
        ).toMatchObject({ contact: "present" });
    });

    it("does not read a date that the cut runs through", () => {
        const text = `Contact: mailto:security@example.test\n${"#".repeat(PROBE_BYTES - 38 - 9)}\nExpires: 2026-01-0`;

        expect(classify(fileOf("/security.txt"), answer(text, { truncated: true }), NOW).facts?.expires).toBe("unknown");
    });

    it("is not a security.txt when it is an HTML page or has none of its fields", () => {
        expect(verdictOf("/.well-known/security.txt", html())).toBe("absent");
        expect(verdictOf("/.well-known/security.txt", html("<html>Contact: x</html>"))).toBe("absent");
        expect(verdictOf("/.well-known/security.txt", answer("Hier gibt es nichts zu sehen."))).toBe("absent");
        expect(verdictOf("/.well-known/security.txt", answer("", { status: 404 }))).toBe("absent");
    });

    it("is not called missing when the file is there but served as an HTML page: not tested", () => {
        const served = answer("Contact: mailto:a@example.test\nExpires: 2999-01-01T00:00:00Z\n", { headers: { "content-type": "text/html" } });

        expect(classify(fileOf("/.well-known/security.txt"), served, NOW)).toMatchObject({ outcome: "not-tested", reason: "served-as-page" });
    });

    it("reads a long file that begins with valid fields by the fields it saw: found, with the other field unknown", () => {
        const long = `Contact: mailto:security@example.test\n# ${"x".repeat(300)}\nExpires: 2027-12-31T23:59:00Z\n`;

        expect(classify(fileOf("/.well-known/security.txt"), answer(long, { truncated: true }), NOW)).toStrictEqual({
            facts: { contact: "present", expires: "unknown" },
            outcome: "found",
        });
    });

    it("reads a clear-signed file", () => {
        expect(verdictOf("/.well-known/security.txt", answer(`-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\n${TXT}`))).toBe("found");
    });

    it("is not tested when it redirects (the file may be there, and a redirect is not followed) and not when it is refused", () => {
        expect(
            classify(fileOf("/.well-known/security.txt"), answer("", { headers: { location: "https://example.test/security.txt" }, status: 301 }), NOW),
        ).toMatchObject({ outcome: "not-tested", reason: "redirect-not-followed" });
        expect(classify(fileOf("/.well-known/security.txt"), answer("", { status: 403 }), NOW)).toMatchObject({
            outcome: "not-tested",
            reason: "access-refused",
        });
        expect(classify(fileOf("/security.txt"), answer("", { status: 401 }), NOW)).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
    });
});

describe("what a verdict holds", () => {
    it("is never a byte of the answer", () => {
        const secret = "S3CR3T-VALUE-0xDEADBEEF";
        const verdicts = [
            classify(fileOf("/.env"), answer(`APP_KEY=${secret}\n`), NOW),
            classify(fileOf("/.git/HEAD"), answer(`ref: refs/heads/${secret}\n`), NOW),
            classify(fileOf("/.well-known/security.txt"), answer(`Contact: mailto:${secret}@example.test\nExpires: 2027-12-31T23:59:00Z\n`), NOW),
        ];

        expect(JSON.stringify(verdicts)).not.toContain(secret);
        expect(verdicts.map((verdict) => verdict.outcome)).toStrictEqual(["found", "found", "found"]);
    });
});
