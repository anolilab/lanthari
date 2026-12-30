# GitHub Advisory Database

`library-advisories.generated.json` in this folder is derived from the GitHub Advisory Database, read through OSV.dev.

- Source: https://github.com/github/advisory-database, served by https://osv.dev
- Licence: Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/
- Read on 2026-12-29.

## Changes made

The file is a modified, reduced copy. `scripts/update-library-advisories.mjs` keeps, for the npm packages of `page-libraries.ts`, only the
identifier (the CVE number where there is one) and the affected version ranges of each advisory. It drops advisories that are withdrawn or
of low severity and every other field, and sorts the result. Run `node scripts/update-library-advisories.mjs` to refresh it. New advisories
reach the check only that way, and a refresh can add findings, so it needs a new ruleset version.
