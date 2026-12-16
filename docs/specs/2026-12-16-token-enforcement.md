---
id: 2026-12-16-token-enforcement
tier: 2
status: accepted
quiet: no
paths:
  - .github/workflows/ci.yml
  - .stylelintrc.json
  - stylelint-suppressions.json
  - inline-baseline.json
  - scripts/build-tokens.mjs
  - scripts/design-gate.sh
  - .claude/settings.json
  - .pi/extensions/design-gate.ts
  - sites/*/tokens/*.json
---

# Design-token rules that agents cannot skip

## Problem

Observed on 2026-12-16 at `599312b`:

- `.stylelintrc.json` replaced the shared rule with a colour-only list. Spacing, font
  size and radius were unchecked. The shared config finds 573 violations in
  `src/**/*.{css,astro}` under the repo's own ignore list.
- No workflow ran `lint:css`. `deploy.yml` only builds.
- The lint glob was `src/**/*.css`, so the `<style>` blocks in four `.astro` files were
  never read. Stylelint cannot see `style={{ }}` props either: 28 literals in 5 files.
- `@lacrx/design-system` was `file:../design-system`. In CI that path does not exist, and
  `build-tokens.js` caught the import error and fell back to the committed `theme.css`
  without saying so. The lockfile held a v0.1.0 link.
- `token-manifest.json` carried a `generated` timestamp, so every build dirtied the tree and
  no staleness check was possible.
- No contrast pairs were declared. Declaring them showed ncyimby `text.muted` at 3.34:1 on
  the page and 3.02:1 on the surface, and stoside `text.muted` at 4.13:1 on the surface.
  AA needs 4.5:1.
- The CLAUDE.md rules were advisory. The research behind this change (report
  `2026-12-16-design-tokens-for-agent-built-frontends`) found written rules cut drift from
  30% to 7%, and a blocking check cut it to zero.

## Invariants

- **S1** WHEN a PR is opened or main is pushed, CI SHALL fail IF token files are invalid,
  a declared pair misses WCAG AA, or a committed `theme.css`, `token-manifest.json` or
  `TOKENS.md` differs from a fresh build.
- **S2** WHEN a PR adds a hardcoded colour, spacing, font-size, font-family or radius value
  to a stylesheet, an `.astro` `<style>` block or a style attribute under `src/`, CI SHALL
  fail. Values recorded in `stylelint-suppressions.json` and `inline-baseline.json` SHALL
  NOT fail. The skeleton loaders and `choropleth-3d-maplibre.module.css` are exempt in
  `.stylelintrc.json` `ignoreFiles`, because they mimic third-party map styles.
- **S3** `build:tokens` SHALL import `@lacrx/design-system` from the pinned v0.3.0 tarball
  and SHALL fail loudly if it cannot. Its output SHALL hold no timestamp.
- **S4** WHEN a Claude Code or pi agent tries to finish with a new violation in a file it
  changed, `scripts/design-gate.sh` SHALL exit 2 with the findings, and the harness SHALL
  send the agent back once. It SHALL NOT block a second time in the same prompt, and
  SHALL exit 0 when the changed files are clean.
- **S5** Every text/background pair the sites declare SHALL pass AA in the base theme.

## Blast radius

- **A false gate failure stops an agent once, then lets it finish.** The Claude hook skips
  when `stop_hook_active` is set. The pi extension retries once per settled prompt.
- **The muted text colour changes on both live sites.** ncyimby goes from #A07850 to
  #805A36 and stoside from #767676 to #696969. Both are darker, in the same hue. Captions
  and placeholders become easier to read. Nothing else references those primitives.
- **A suppression file grows by hand.** CLAUDE.md says never to, and a PR diff shows it.
  It is the honest cost of a baseline: the ratchet only holds if reviewers read that diff.
- **The pi extension loads only in a trusted project.** An untrusted session gets no gate,
  and CI still catches the violation at PR time.
- **Deploy now depends on the tarball.** `deploy.yml` is unchanged, and a red lint still
  blocks only a merge, not a CMS-triggered rebuild. But `npm run build` now runs
  `build:tokens`, which fails if the tarball is missing; the old script skipped silently.
  The repo is public and the tag is fixed, so an outage of github.com is the only risk.
- **Without `origin/main` the gate sees only uncommitted files.** It says so on stderr.
  CI still checks the committed work.
- **`yarn.lock` is deleted.** It pinned the old local path and disagreed with npm's lock.

## Verification

| Invariant | How |
|---|---|
| S1 | `.github/workflows/ci.yml` steps `validate:tokens`, `contrast:tokens`, `check:tokens`; `check:tokens` exited 1 on a planted extra line in `sites/ncyimby/TOKENS.md` (2026-12-16) |
| S2 | `.github/workflows/ci.yml` steps `lint:css`, `lint:inline`; a planted `padding: 13px` exited 2 both in a new CSS file and appended to the suppressed `walk-audit.module.css`; a planted `style={{ padding: "12px" }}` failed `lint:inline` |
| S3 | `package.json` devDependency is the v0.3.0 tarball; `scripts/build-tokens.mjs` imports at top level with no catch; two consecutive builds leave `git status` clean |
| S4 | A clean changed `.css` exits 0, and one with a space in its name is linted. Claude hook: planted violation gave exit 2, then exit 0 with `stop_hook_active: true`. pi: `pi -p -e .pi/extensions/design-gate.ts` with a planted violation showed one continuation with the findings, then `agent_settled` |
| S5 | `npm run contrast:tokens`: ncyimby 7 pairs, stoside 8 pairs pass |

## Rejected

- **Fix all 573 violations now.** Many, like 0.75rem padding, sit between scale steps, so
  each needs a design call, not a find-and-replace. The suppression baseline stops new
  debt today and lets the old debt shrink file by file.
- **Keep the colour-only override and widen it later.** That leaves spacing and type
  unchecked, which is where most of the drift is (padding 285, font-size 123).
- **Run the gate as a PreToolUse hook on every write.** It would fire mid-edit, between
  two writes that together are correct. Stop is the point where the work claims to be done.
- **Lint inside `deploy.yml`.** A CMS dispatch or the daily Meetup build would then fail on
  a lint finding no one introduced that day.
- **A lighter muted colour with a larger font size.** The tokens do not tie colour to
  size, so a muted caption at body size would fail. Darkening the colour is safe everywhere.
