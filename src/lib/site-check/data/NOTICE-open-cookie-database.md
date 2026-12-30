# Open Cookie Database

`cookies.generated.json` in this folder is derived from the Open Cookie Database.

- Source: https://github.com/jkwakman/Open-Cookie-Database (file `open-cookie-database.csv`)
- Licence: Apache License, Version 2.0, https://github.com/jkwakman/Open-Cookie-Database/blob/master/LICENSE
- Copyright holder: the repository's LICENSE file is the unmodified Apache-2.0 text. Its appendix still reads
  "Copyright [yyyy] [name of copyright owner]", and neither the README nor `FUNDING.md` names a holder. This notice
  therefore names none. The database is maintained under the GitHub account `jkwakman`.
- Read on 2026-11-27.

## Changes made

The file is a modified, reduced copy. `scripts/update-cookie-db.mjs` keeps per entry only the cookie name or wildcard
pattern, the category, the retention text, and the data controller (the platform name when the controller is empty). It
drops the identifier, the description, the domain, the privacy links and every other column, removes exact duplicate
entries, and sorts the result. Run `node scripts/update-cookie-db.mjs` to refresh it.

## Licence

Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at
http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either
express or implied.
