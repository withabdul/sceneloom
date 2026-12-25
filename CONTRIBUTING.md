# Contributing

Bug reports with a small scene are the most useful contribution.

## Setup

You need [Bun](https://bun.sh), Node.js 24 or newer, and FFmpeg in your `PATH`.

```sh
bun install
bun src/cli.ts render examples/hello
```

## Before a pull request

```sh
bun run typecheck
bun run test
bun run build
```

- Add a test that fails without your change.
- If you change drawing or layout, compare a frame of `examples/hello` and `examples/three-orbit` before and after.
- Express intent through names and small functions instead of comments.
- Keep files small. Split a file before it reaches about 600 lines.
- Do not edit `vendor/hyperframes-effects/effects.js` by hand. Build it with `tools/effects.ts`.
- When you support something new, update "What works" and "What does not work" in the README.

[docs/architecture.md](docs/architecture.md) explains where things are.

## License

Contributions are accepted under the [Apache-2.0](LICENSE) license.
