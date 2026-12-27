# Software licensing review

**Draft for the rights holder. No new licence is granted by this document.** The current repository is public. Public access and a reusable software licence are different decisions. See [GitHub's licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository).

## Proposed scope

| Material | Proposed treatment |
| --- | --- |
| Original protocol specification, codecs, portable reference implementations and their standalone tests | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) for the exact paths in [protocol-kit.json](https://github.com/kafka-esq/the-forum/blob/main/packaging/protocol-kit.json). The build uses this same list to produce a separate, testable kit. |
| Remaining original application and service source, scripts, operator guides and tests | [AGPL-3.0-only](https://opensource.org/license/agpl-3.0) to keep network-facing modifications available to people using them. Section 13 describes the corresponding-source offer for modified network versions. |
| Bundled pages and executables | Retain notices for every incorporated component. Provide matching source, exact build scripts and installation information. Verify that the source offer reaches both network users and download recipients. |
| Original screenshots, illustrations, icons, PDFs and third-party material | Confirm origin, authorship, trademark limits and redistribution rights separately. A software licence on a directory cannot establish rights in every image. |
| Posts, identities, community data and user backups | Outside the proposed grant. Do not include them in code releases. |

The two software licences would cover different file sets. The proposal does not give a choice between licences for the same file. The kit manifest is the planned boundary. An independently implemented client need not import the reference application's source.

## Evidence and gaps

At the 2.11 baseline the GitHub connector returned 28 commits back to the initial constitution. The local working history uses the labels Common Room and Codex. Neither author strings nor repository ownership establish chain of title. Check any contributed work, employment or assignment terms, code generation inputs, artwork and copied material with the rights holder. The repository contains third-party notices. They must continue to accompany the relevant distributions.

| Input | Where terms are retained |
| --- | --- |
| qrcode-generator 2.0.4 and jsQR 1.4.0 | MIT and Apache-2.0 in [QR notices](qr-notices.md) and bundled client code |
| TweetNaCl.js 1.0.3 | Unlicense text in the browser bundle, dependency directory and relevant distribution notices |
| Node.js 26.15.1 in Linux x64 | Distribution licence and third-party notices copied as `NODE-LICENSE.txt` |
| Terminal forwarding | [aiohttp](https://github.com/aio-libs/aiohttp/blob/master/LICENSE.txt) and its dependencies are separately installed for the optional Python relay. No Python package wheels are bundled. Review exact distribution notices before including any of them. |
| Terminal transport and test environment | [Playwright Python](https://github.com/microsoft/playwright-python/blob/main/LICENSE) and [Chromium](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) are installed independently. Review the exact builds and bundled third-party terms before redistributing either. |
| Python cryptography and libsodium | External dependencies. See [cryptography terms](https://github.com/pyca/cryptography/blob/main/LICENSE) and [libsodium terms](https://github.com/jedisct1/libsodium/blob/master/LICENSE). Review again before redistribution. |

## Verify a beta archive

Each archive carries the same [status note](../packaging/RIGHTS.txt) and a copy of the proposed path list named `PROTOCOL-FILES.json`. Both are covered by its `SHA256SUMS`. Use the release record to match the archive to the tested build source. Start with a clean checkout of that revision and install the locked dependencies with `npm ci --ignore-scripts`. Verify the archive digest before extracting and checking its contents.

For example, from the checkout, with `KIT` pointing to the extracted protocol kit folder, run

```sh
(cd "$KIT" && sha256sum --check SHA256SUMS)
node packaging/check-notices.mjs protocol "$KIT"
```

The check compares the proposed list with the actual protocol kit, including its metadata files. It compares all non-Markdown implementation files to that checkout. Packaging rewrites some documentation links for readers outside the repository. For the other archives substitute `portable`, `website` or `linux` and use the matching folder. Those checks compare the shipped notices and the notices inside the browser source. The Linux comparison also requires the same official Node distribution used to compile it. These checks cannot establish ownership or grant permission.

## Before switching the licence on

1. Record rights-holder authorization for the exact scope. Resolve uncertain contributions or exclude them. Confirm the treatment of artwork and documentation.
2. Add the approved full licence texts, path-specific notices, package metadata and contributor guidance together. Remove pending-language consistently. Check derivative bundles and notices in the source, application, website, Linux archive and independent kit.
3. Ship corresponding source for the exact distributed version with reproducible build steps. Verify the source offer from the installed app and modified network services, including under offline operation. Document exclusions and third-party requirements. Preserve the rights statement alongside immutable release evidence.

The review is a preparation step. It cannot resolve ownership or substitute for the rights holder's decision.
