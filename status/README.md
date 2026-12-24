# tradebecause status: the code

How the page is made. The repository's own README says what it is for.

- `src/lib.mjs`: the rules, as pure functions.
- `src/probe.mjs`: checks every part from outside and adds one line to `checks.jsonl`.
- `src/build.mjs`: builds the page from `checks.jsonl` and `past-incidents.json` into a folder of static files:
  `index.html`, `status.json` (the same truth for agents) and `feed.xml` (an updates feed of incidents).
- `src/brand.mjs`: the page's look, tradebecause's ivory and amber on navy, the light theme following the device.
- `src/frame.mjs`: the website's own bar and footer on the page. Each run reads them from a built page of the website
  (`/pricing`) before the build, so the two cannot drift; `site-frame.html` is the last one read, which a run uses when
  the website cannot be read, and a run that could not read it carries a warning saying why. Links lead to the website,
  the wordmark is the page's own lockup, and anything a bar and a footer do not need (a script, a style, an event
  handler, an image) is refused. The bar's menus are worked by a few lines of script here, and its CSS is copied from
  the website, so a website change that brings a new tag or a new look needs an edit here.
- `brand/fonts`: the three faces the page uses, each beside its licence (SIL Open Font License), copied next to the
  page when it is built so nothing is fetched from a font host when someone opens it.
- `src/notify.mjs`: the email notices, one when an incident opens and one when it is resolved, never one per check
  and never about the past, each with an unsubscribe link. What has been told is kept in `notified.json` beside
  `checks.jsonl`, written only after the email service accepted the send. With `--rehearse` it plays one incident on
  a test part that is not on the page, to a rehearsal list only.
- `src/publish.mjs`: hands each run's page to the host as a deployment of its own, under the commit that run added
  to the history, and is green only when the host says that deployment is live.
- `src/watch.mjs`: tells the team when the checks go quiet, once at onset and once at recovery.
- `past-incidents.json`: incidents from before the checks began. There are none.
- `test.mjs` and `watch.test.ts`: drive each rule red on a planted case.

Build it with `STATUS_BANNED_WORDS=<a,b> STATUS_CONNECTOR_ORIGIN=<https://...> STATUS_SITE_ORIGIN=<https://...> node
status/src/build.mjs <data-dir> <out-dir>`. Without both addresses, or without the list of words to keep off the page,
it builds nothing. `STATUS_SUBSCRIBE_URL`, the address that confirms an email, adds the subscribe box, but only while `STATUS_SUBSCRIBE_SHOWN` is
`true` (hidden for now).

## What runs it

The workflows in `.github/workflows`, on GitHub's hosted runners:

- `status.yml`: the checks, the notices, the build and the publish. Runs while the repository variable
  `STATUS_PAGE_ARMED` is `true`; publishes only while `STATUS_PAGE_PUBLISH` is `true`.
- `status-relay.yml`: starts the checks every ten minutes, while the page is armed.
- `status-watch.yml`: the watch, every fifteen minutes, while the page is armed.
- `status-rehearse.yml`: the rehearsal, by hand only.
- `test.yml`: the tests, on every push and pull request.

Repository variables: `STATUS_CONNECTOR_ORIGIN`, `STATUS_SITE_ORIGIN`, `STATUS_PAGE_URL`, `STATUS_EMAIL_FROM`,
`STATUS_BANNED_WORDS`, `STATUS_SUBSCRIBE_URL`, `STATUS_PAGE_ARMED`, `STATUS_PAGE_PUBLISH`.
Secrets: `RESEND_API_KEY` (a full-access key, which can read the lists and send to them), `KNOCK_KEY` and `KNOCK_API_BASE`.

## The parts and their checks

| Part | Checks |
|---|---|
| The website | the home page answers with a page that names its build (`tradebecause-build`) |
| Connecting your agent | `/health` answers `ok`; an unsigned call to `/mcp` is refused with the sign-in handshake; the connector says where agents sign in |
| Signing in | the sign-in server describes itself; the sign-in page, opened with no agent's request, draws its own page saying so |
| Your scorecard page | the website's `/scorecard` answers with the scorecard page |
