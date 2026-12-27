# Contributing to The Forum

Read the [constitution](CONSTITUTION.md), [component map](docs/components.md) and [licence scope](LICENSE) first. Describe the problem in terms of the person using the software. Include a small, reproducible test and explain how an older client, a disconnected member and someone who declines the feature are affected.

## Rights to contribute

Only submit work you have the right to contribute. Unless you explicitly say otherwise and a maintainer agrees in advance, contributions are offered under the applicable [licence for the affected paths](LICENSE). The [protocol list](packaging/protocol-kit.json) covers Apache-2.0 files. The remaining original software and guides use AGPL-3.0-only. Keep changes to those scopes distinguishable. A move between directories cannot grant new rights. Confirm permission before changing the list or moving material between the two scopes.

Preserve upstream notices. Identify the source, version and terms of any outside contribution. Keep artwork and third-party material separate. Never include private posts, profiles, keys or logs from real users. Use the [review guide](docs/review.md) for confidential findings.

## Reproduce a change

Use a fresh checkout with Node 24 and run the following commands.

```sh
npm ci --ignore-scripts
npm run build:web
node --test
```

Run the relevant [browser or terminal exercises](docs/review.md#reproduce-the-local-checks). Update generated files with the build scripts. If you distribute or host modifications, update the [source offer](docs/rights.md) to point to your exact version.
