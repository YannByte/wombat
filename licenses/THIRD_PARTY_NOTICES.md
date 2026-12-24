# Third-party notices

Wombat's original code is licensed under [MIT](../LICENSE). Third-party components retain their original licenses; the root license does not relicense them.

- Node dependency notices: [license texts](node-dependencies.txt).
- [Harness² role prompts](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/prompts.py), [context](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/context.py), [prompt fields](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/core/spec.py) and [domain guidance](https://github.com/google-research/harness2/blob/6868817518876de8fd170c6a8354daca273b6191/harness2/benchmarks/workbuddy.py), Copyright 2026 Google LLC, adapted for Wombat under Apache License 2.0. The TypeScript entry in the linked license texts includes the Apache License 2.0 terms.
- Versions, declared licenses, and notice hashes: [inventory](../docs/dependency-licenses.json).
- GitHub Release archives also include the exact Node.js 26.4.0 distribution license as `lib/licenses/node-runtime.txt`; each platform export hashes that file together with the bundled runtime binary.

The inventory covers 104 installed Node packages (41 runtime). Node optional platform packages not installed here are recorded as unverified; their presence is not a platform support claim. Development dependencies are included conservatively.

Binary Node packages without their own license text retain the same-version upstream package notice.

Dependency updates require a license review and regeneration. Run `corepack pnpm licenses:generate`, then `corepack pnpm licenses:check`. Both read local metadata only; an incomplete dependency cache fails explicitly. No dependency installation, upgrade, or network download is performed by these commands.

This inventory records source declarations and notices, not a legal warranty or verification of all platform binaries.

## HarnessFix

[Diagnosis prompt passages](https://github.com/HarnessFix/HarnessFix/tree/64796fed146871e3b6f0e4d7b456fdf079409f4f/failure_analysis) used in the Diagnosis plugin.

MIT License

Copyright (c) 2026 HarnessFix contributors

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
