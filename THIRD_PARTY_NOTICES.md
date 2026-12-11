# Third-Party Notices

This project includes material from the third-party sources listed below. Each is used under its own license, reproduced or referenced here as that license requires. Our own code is proprietary (see `LICENSE`).

Card-data sources (opencard-db, credit-card-bonuses-api, us-credit-card-benefits, …) will be added here when they are first fetched and used (Phase 0, step 10).

---

## SecLists: common password list

- **Used for:** rejecting common passwords at sign-up/password change (`apps/api/src/app/security/data/common-passwords.txt`)
- **Source:** https://github.com/danielmiessler/SecLists
- **File:** `Passwords/Common-Credentials/10k-most-common.txt`
- **Commit used:** `d5bda8ae2d59ef644dec34d6da5e76f78d62f807`
- **Copyright:** Copyright (c) 2018 Daniel Miessler
- **License:** MIT (full text below; also at `apps/api/src/app/security/data/SECLISTS_LICENSE.txt`)
- **Changes made:** none (file copied verbatim)

```
MIT License

Copyright (c) 2018 Daniel Miessler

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
