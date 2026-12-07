# tradebecause status

The code behind [status.tradebecause.com](https://status.tradebecause.com): whether tradebecause is working right
now, the last 90 days of each part, and every incident.

It runs here, apart from tradebecause itself, so the page stays up when tradebecause is down. Every ten minutes a
GitHub Action checks each part from outside (`status/src/probe.mjs`), adds one line to the history on the
`status-data` branch, and rebuilds a static page (`status/src/build.mjs`) that Pages serves.

The ten minutes do not rest on GitHub's scheduler, which runs a quiet repository's schedule only a few times a day.
A relay (`.github/workflows/status-relay.yml`) starts the checks every ten minutes and hands on to the next relay
before GitHub's six-hour limit. The schedules on both workflows are there to restart it.

## The rules the page keeps, each tested in `status/test.mjs`

- Every state comes from a real check, never from a hand.
- A day nobody checked is never drawn green.
- One failed check opens nothing. Two in a row open an incident, and two working checks in a row close it.
- If the checks go quiet, the top line says so instead of showing old states as current.
- Parts are named in trader words only, with no vendor or stack name.
- The page wears tradebecause's own look and carries it with it: nothing is loaded from another host when it is
  opened.
- The page is built when the checks run, so it asks again how old the last check is when someone opens it.
- Every publish is a deployment of its own, and it is green only once that deployment is the one being served
  (`status/src/publish.mjs`). A page that stops updating fails by name instead of reporting success.

## Email

Subscribers get one email when an incident opens and one when it is resolved (`status/src/notify.mjs`, after each
check). They join through tradebecause's confirm-by-email door, and every email carries a one-click unsubscribe. What
has been told is kept in `notified.json` on `status-data`, so nothing is sent twice. The `status-rehearse` workflow
plays one incident on a test part to a rehearsal list only.

The subscribe box is hidden for now (Neil, 7 Dec 2026: no paid email plan before launch). It shows only while the
repository variable `STATUS_SUBSCRIBE_SHOWN` is `true` and `STATUS_SUBSCRIBE_URL` names the door; setting that one
variable brings it back. Until then the page offers the updates feed and `status.json`.

## The watch

`status-watch` reads the history every fifteen minutes and tells the team once when the checks have gone quiet for
over 30 minutes, before the page says so at 45, and once when they run again (`status/src/watch.mjs`).

## Tests

`node status/test.mjs` (Node 20 or later, no dependencies) and `node --test status/watch.test.ts` (Node 24). The
`test` workflow runs both on every push and pull request.
