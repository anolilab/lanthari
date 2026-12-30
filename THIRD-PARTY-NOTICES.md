# Third-party notices

Lanthari is licensed under [FSL-1.1-ALv2](LICENSE.md). This repository also contains code and data from other projects, some of it
changed. Those parts stay under their own licenses, listed here. Packages installed from npm are not part of this repository; each one
carries its license in its own package.

| Part                        | Where                                                                 | License                                                                              |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| dithercn                    | `apps/service/src/lib/dither`, `apps/service/src/components/dithercn` | MIT                                                                                  |
| shadcn/ui                   | `apps/service/src/components/ui`                                      | MIT                                                                                  |
| Lunora kits                 | the files listed in `apps/service/lunora/.lunora-registry.json`       | Apache-2.0                                                                           |
| Open Cookie Database        | `src/lib/site-check/data/cookies.generated.json`                      | Apache-2.0, see [the notice](src/lib/site-check/data/NOTICE-open-cookie-database.md) |
| GitHub Advisory Database    | `src/lib/site-check/data/library-advisories.generated.json`           | CC BY 4.0, see [the notice](src/lib/site-check/data/NOTICE-library-advisories.md)    |
| Library-Detector-for-Chrome | the version properties in `src/lib/site-check/data/page-libraries.ts` | MIT                                                                                  |

## dithercn

Source: <https://github.com/opencoredev/dithercn>

```text
MIT License

Copyright (c) 2026 Leo
Copyright (c) 2026 Shadcn Labs (startercn, which this project is based on)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## shadcn/ui

Source: <https://github.com/shadcn-ui/ui>

```text
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Lunora

Source: <https://github.com/anolilab/lunora>. Some files were changed for Lanthari.

Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at <http://www.apache.org/licenses/LICENSE-2.0>.

## Library-Detector-for-Chrome

Source: <https://github.com/johnmichel/Library-Detector-for-Chrome>. Most of the places in `page-libraries.ts` that hold a library's version
were taken from its `library/libraries.js`; the code that reads them is Lanthari's own.

```text
The MIT License (MIT)
Copyright (c) 2010-2016 Andrew Bredow, John Michel, and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
