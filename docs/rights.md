# Source code and licences

The rights holder confirmed authority and approved the following grants for The Forum 2.21.0 on 2026-12-27. The [licence file](../LICENSE) specifies their scope. Each file has its own terms. Earlier release notes describe their respective builds.

| What you want to use | Where to look |
| --- | --- |
| The protocol, reference implementations and associated tests | [Apache-2.0](../LICENSES/Apache-2.0.txt) covers the original material in the [46 listed files](../packaging/protocol-kit.json), including the Python terminal. The extracted kit names the same paths in `PROTOCOL-FILES.json`. Its adapted instructions use the same licence. |
| The Forum app, website, services and other original software and guides | [AGPL-3.0-only](../LICENSES/AGPL-3.0-only.txt) covers the other original software and written guides. Combined application builds retain the notices for the components they incorporate. |
| Artwork, screenshots, image assets, branding, icons or PDF publications | Excluded. Obtain permission or substitute your own, including any embedded graphics, before redistributing them. The kit can be used independently of the app’s graphics. |
| Conversations, personal data, login material or backups | Excluded. Never share a working folder as source. |
| Third-party components | Each keeps its own terms. See the table below. |

## Get the matching code

[2.22.3 volunteer trial source](https://github.com/kafka-esq/the-forum/tree/trial/peer-help) · [Build record and checksums](https://github.com/kafka-esq/the-forum/blob/main/RELEASES.md) · [Contribution policy](../CONTRIBUTING.md)

Choose **Source code and licences** on the welcome screen, in Settings or on the website board. Following the link opens GitHub and contacts that service. The offline app does not need GitHub to run. The standalone client carries licence texts in its HTML source. The website and Linux archives include a clean portable source ZIP in `source/`. The portable kit itself contains source, locked JavaScript dependencies, tests and build scripts.

For an offline rebuild, extract a fresh portable ZIP. With Node 24, Python 3.12 and a checksum tool, run these commands in its root.

```sh
sha256sum --check --quiet SHA256SUMS
node build.mjs
python3 packaging/build-portable.py
```

See the [Linux build instructions](../README.md) for the separate Node runtime and system tools. Keep the pristine ZIP. Do not distribute a directory you used to start a peer.

## When running a modified service

Offer every remote user the corresponding source of the modified version at no charge as required by [section 13](https://www.gnu.org/licenses/agpl-3.0.html#section13). Include modifications, build scripts and installation information as applicable. Keep attribution and licence notices and mark changes. Replace the upstream source address in `src/screen.js`, `build.mjs` and `board/index.html` with your own stable address. Update the associated tests and worksheet if you distribute it. Rebuild and check that the link works without signing in or disclosing a private session URL. Keep credentials, private data and administrative files out of the source offer. Serve only intended public files.

## Third-party software

| Input | Where terms are retained |
| --- | --- |
| qrcode-generator 2.0.4 and jsQR 1.4.0 | MIT and Apache-2.0 in [QR notices](qr-notices.md) and bundled client code |
| TweetNaCl.js 1.0.3 | Unlicense text in the browser bundle, dependency directory and relevant distribution notices |
| Node.js 26.15.1 in Linux x64 | Distribution licence and third-party notices copied as `NODE-LICENSE.txt` |
| Terminal forwarding | [aiohttp](https://github.com/aio-libs/aiohttp/blob/master/LICENSE.txt) and its dependencies are separately installed for the optional Python relay. No Python package wheels are bundled. Review exact distribution notices before including any of them. |
| Terminal transport and test environment | [Playwright Python](https://github.com/microsoft/playwright-python/blob/main/LICENSE) and [Chromium](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) are installed independently. Review the exact builds and bundled third-party terms before redistributing either. |
| Python cryptography and libsodium | External dependencies. See [cryptography terms](https://github.com/pyca/cryptography/blob/main/LICENSE) and [libsodium terms](https://github.com/jedisct1/libsodium/blob/master/LICENSE). Review again before redistribution. |

## Check an archive

Verify its digest against the release record first. In the extracted package, check `SHA256SUMS`. From a checkout of the same version with dependencies installed, run `node packaging/check-notices.mjs protocol /path/to/extracted-kit`. Use `portable`, `website` or `linux` for the other packages. The Linux check uses the same Node 26.15.1 distribution as the build. These checks compare the files to the release inputs. They cannot establish the rights to new contributions.
