# Publishing

Nothing here runs by itself: each step is started by the owner of the repository.

## The demo, with the guides and the package

`npm run build:site` builds a folder, `site/`, that any static host can serve, in any subfolder:

| Address                        | What                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `/`                            | The demo                                                                                     |
| `/llms.txt`, `/llms-full.txt`  | The guide for AI agents, and the same with every page inside                                 |
| `/skills/`, `/dist/index.d.ts` | The pages that `llms.txt` links to                                                           |
| `/superable-<version>.tgz`     | The package, for people who test it before it is on npm: `npm install https://<host>/<file>` |

The demo needs HTTPS for the webcam (every host below has it).

- **GitHub Pages:** in the repository's Settings, Pages, choose the source "GitHub Actions" (once). Then Actions, "Publish demo", "Run workflow".
- **Cloudflare Pages:** connect the repository; build command `npm run build:site`, output folder `site`. A subdomain such as `superable.example.com` is added under Custom domains.

## The package on npm

1. Set the version in `sdk/package.json`, run `npm install` so that the lock file follows, and run `npm run check`.
2. Look at what will be published: `npm pack --dry-run --workspace=sdk`. It must list `dist/index.js`, `dist/index.d.ts`, `llms.txt`, the three files in `skills/superable/` and `LICENSE`, and nothing from `src` or `test`.
3. Log in as a member of the npm account that owns the name, then publish. A version such as `0.1.0-alpha` needs a tag, so that `npm install superable` never picks it by itself:

```bash
npm publish --workspace=sdk --tag alpha
```

4. Tag the commit (`v0.1.0-alpha`) and push the tag.
