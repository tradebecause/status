import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from './expect.mjs';
import {
  ACTIONS_PAGE,
  ITEM_ID,
  KNOCK_CLASS,
  PAGE_QUIET_MINUTES,
  QUIET_MINUTES,
  decide,
  judge,
  knockPayload,
  knockText,
  lastCheckAt,
  runWatch,
  type FetchLike,
  type WatchState,
} from './src/watch.mjs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/**
 * The status watch. A quiet status page is told to the team once, before a trader sees it, and once when it checks
 * again. No network: the knock door is a fake fetch, and its address is made up. Run with node --test (Node 24).
 */
const DOOR = 'https://alarm.example';
const KEY = 'k-test-status-watch';
const now = new Date('2026-11-22T12:00:00Z');
const ago = (m: number) => new Date(now.getTime() - m * 60000).toISOString();
const line = (at: string) => JSON.stringify({ at, components: { website: 'operational' } });
const history = (...ats: string[]) => ats.map(line).join('\n') + '\n';

type Answer = { status: number; body?: unknown } | 'throw';
const DELIVERED: Answer = { status: 200, body: { delivered: true, statuses: [200] } };
function door(answer: Answer = DELIVERED) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (answer === 'throw') throw new Error(`socket hang up near ${KEY}`);
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
  };
  return { calls, fetchImpl };
}
async function watch(opts: { history: string | null; state?: Record<string, WatchState>; at?: Date; drill?: boolean; key?: string; answer?: Answer; pretendLast?: string }) {
  const d = door(opts.answer);
  const lines: string[] = [];
  const r = await runWatch({
    history: opts.history,
    state: opts.state ?? {},
    now: opts.at ?? now,
    drill: opts.drill ?? false,
    pretendLast: opts.pretendLast ?? null,
    knock: { base: DOOR, key: opts.key ?? KEY },
    fetchImpl: d.fetchImpl,
    log: (l) => lines.push(l),
  });
  return { ...r, calls: d.calls, lines, sent: d.calls.map((c) => JSON.parse(String(c.init?.body))) };
}

describe('the last check is read from the history', () => {
  it("N is 30 minutes, under the page's own 45", () => {
    expect(QUIET_MINUTES).toBe(30);
    expect(PAGE_QUIET_MINUTES).toBe(45);
    expect(QUIET_MINUTES).toBeLessThan(PAGE_QUIET_MINUTES);
  });
  it.skipIf(!existsSync(join(ROOT, 'status/src/build.mjs')))("the page's own threshold is the 45 the knock comes before", () => {
    expect(read('status/src/build.mjs')).toMatch(/const STALE_MS = 45 \* 60 \* 1000;/);
  });
  it('the last line is the last check', () => {
    expect(lastCheckAt(history(ago(50), ago(5)))).toBe(ago(5));
  });
  it('a torn last line falls back to the one before', () => {
    expect(lastCheckAt(history(ago(50), ago(5)) + '{"at":"2026-')).toBe(ago(5));
  });
  it('an empty history, or one with no readable time, has no last check', () => {
    expect(lastCheckAt('')).toBeNull();
    expect(lastCheckAt('{"at":"not a time"}\n')).toBeNull();
  });
});

describe('quiet is judged against the last check', () => {
  it('10 and 29 minutes are running; 30 exactly is not yet quiet', () => {
    expect(judge(ago(10), now).quiet).toBe(false);
    expect(judge(ago(29), now).quiet).toBe(false);
    expect(judge(ago(30), now).quiet).toBe(false);
  });
  it('31 minutes is quiet', () => {
    expect(judge(ago(31), now)).toEqual({ quiet: true, minutes: 31, lastAt: ago(31) });
  });
  it('never checked is quiet', () => {
    expect(judge(null, now)).toEqual({ quiet: true, minutes: null, lastAt: null });
  });
});

describe('once at onset, once at recovery', () => {
  const quiet = judge(ago(60), now);
  const running = judge(ago(5), now);
  it('the first quiet read owes an onset knock; a delivered onset is never repeated while it stays quiet', () => {
    const s = decide(null, quiet, now);
    expect(s.knock).toBe('onset');
    expect(decide({ ...s.next, knocked: true }, quiet, now).knock).toBeNull();
  });
  it('an undelivered onset is retried', () => {
    const s = decide(null, quiet, now);
    expect(decide({ ...s.next, knocked: false }, quiet, now).knock).toBe('onset');
  });
  it('checks running again owe one recovery knock; undelivered it is retried, delivered it is not repeated', () => {
    const r = decide({ ...decide(null, quiet, now).next, knocked: true }, running, now);
    expect(r.knock).toBe('recovery');
    expect(decide({ ...r.next, knocked: false }, running, now).knock).toBe('recovery');
    expect(decide({ ...r.next, knocked: true }, running, now).knock).toBeNull();
  });
  it('a healthy first read owes nothing', () => {
    expect(decide(null, running, now).knock).toBeNull();
  });
});

describe('a whole watch, against a fake knock door', () => {
  it('knocks once at onset across runs, and once at recovery', async () => {
    const first = await watch({ history: history(ago(60)) });
    expect(first.knock).toBe('onset');
    expect(first.exitCode).toBe(0);
    expect(first.calls.map((c) => c.url)).toEqual([`${DOOR}/api/v1/knock`]);
    expect(first.sent[0]).toMatchObject({ class: KNOCK_CLASS, item_id: ITEM_ID, link: ACTIONS_PAGE });
    expect(new Headers(first.calls[0]!.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);

    const later = new Date(now.getTime() + 15 * 60000);
    const second = await watch({ history: history(ago(60)), state: first.state, at: later });
    expect(second.calls).toEqual([]);

    const back = await watch({ history: history(later.toISOString()), state: second.state, at: later });
    expect(back.knock).toBe('recovery');
    expect(back.calls).toHaveLength(1);
    const after = await watch({ history: history(later.toISOString()), state: back.state, at: later });
    expect(after.calls).toEqual([]);
  });

  it('a knock accepted and routed nowhere did not land: a fault, remembered, and sent again on the next watch', async () => {
    const first = await watch({ history: history(ago(60)), answer: { status: 200, body: { delivered: false } } });
    expect(first.exitCode).toBe(1);
    expect(first.state.status!.knocked).toBe(false);
    expect(first.lines.join('\n')).toMatch(/landed nowhere/);
    const again = await watch({ history: history(ago(60)), state: first.state });
    expect(again.knock).toBe('onset');
    expect(again.calls).toHaveLength(1);
    expect(again.exitCode).toBe(0);
  });

  it('a recovery knock routed nowhere and retried still names when the quiet began, not when the checks came back', async () => {
    const at = (hhmm: string) => new Date(`2026-11-22T${hhmm}:00Z`);
    const quietAt = await watch({ history: history('2026-11-22T09:00:00Z'), at: at('10:00') });
    expect(quietAt.knock).toBe('onset');
    const back = await watch({ history: history('2026-11-22T10:58:00Z'), state: quietAt.state, at: at('11:00'), answer: { status: 200, body: { delivered: false } } });
    expect(back.knock).toBe('recovery');
    expect(back.sent[0]!.why).toContain('quiet since 10:00 UTC');
    const retried = await watch({ history: history('2026-11-22T11:10:00Z'), state: back.state, at: at('11:15') });
    expect(retried.knock).toBe('recovery');
    expect(retried.calls).toHaveLength(1);
    expect(retried.sent[0]!.why).toContain('quiet since 10:00 UTC');
    expect(retried.sent[0]!.why).not.toContain('quiet since 11:00 UTC');
  });

  it('with no knock key yet it says so, sends nothing, and owes the knock', async () => {
    const r = await watch({ history: history(ago(60)), key: '' });
    expect(r.calls).toEqual([]);
    expect(r.exitCode).toBe(1);
    expect(r.lines.join('\n')).toMatch(/KNOCK_KEY is not set yet/);
    expect(r.state.status!.knocked).toBe(false);
  });

  it('a refusal or a throw never prints the key', async () => {
    const refused = await watch({ history: history(ago(60)), answer: { status: 401, body: { error: `bad key ${KEY}` } } });
    const thrown = await watch({ history: history(ago(60)), answer: 'throw' });
    for (const r of [refused, thrown]) {
      expect(r.exitCode).toBe(1);
      expect(r.lines.join('\n')).not.toContain(KEY);
      expect(r.lines.join('\n')).toContain('[the key]');
    }
  });

  it('a page that has never checked is quiet, and says never', async () => {
    const r = await watch({ history: null });
    expect(r.knock).toBe('onset');
    expect(r.sent[0].headline).toMatch(/never/);
  });

  it('a drill says DRILL, knocks its own family, and keeps its state apart from the real watch', async () => {
    const real = await watch({ history: history(ago(60)) });
    const drill = await watch({ history: history(ago(5)), state: real.state, drill: true, pretendLast: ago(90) });
    expect(drill.knock).toBe('onset');
    expect(drill.sent[0].headline).toMatch(/^DRILL: /);
    expect(drill.sent[0].item_id).toBe(`${ITEM_ID}:drill`);
    expect(drill.state.status).toEqual(real.state.status);
    expect(drill.state['status:drill']!.state).toBe('quiet');
  });
});

describe('the words', () => {
  const quiet = judge(ago(60), now);
  const on = knockText('onset', quiet, null);
  it("the onset names the last check's time, the page's own 45 and where to look", () => {
    expect(on.headline).toContain('11:00 UTC, 60 minutes ago');
    expect(on.why).toContain('45 minutes');
    expect(on.why).toContain('status-relay.yml');
  });
  it("names the page's parts in trader words, and no vendor or stack", () => {
    expect(on.why).toContain('connecting your agent, signing in and your scorecard page');
    expect(on.headline + on.why).not.toMatch(/GitHub|Railway|Resend|Vercel|Clerk/);
  });
  it('carries no em dash, onset or recovery', () => {
    const rec = knockText('recovery', judge(ago(5), now), { state: 'quiet', since: ago(60), knocked: true });
    expect(on.headline + on.why + rec.headline + rec.why).not.toMatch(/—/);
    expect(rec.why).toContain('11:00 UTC');
  });
  it('a drill payload says it is a drill twice', () => {
    const p = knockPayload('onset', quiet, null, { drill: true });
    expect(p.headline).toMatch(/^DRILL: /);
    expect(p.why).toMatch(/^This is a drill/);
  });
});

describe('the command line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-status-watch-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const SCRIPT = join(ROOT, 'status/src/watch.mjs');
  const env = { PATH: process.env.PATH ?? '', KNOCK_KEY: '', KNOCK_API_BASE: '' };

  it('an unreadable history is a fault, never a knock, and writes no state', () => {
    const state = join(dir, 'unread.json');
    const r = spawnSync(process.execPath, [SCRIPT, state, '--history', join(dir, 'absent.jsonl')], { env, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAULT: the status history could not be read/);
    expect(r.stdout).not.toMatch(/knock \(/);
    expect(existsSync(state)).toBe(false);
  });

  it('a quiet history with no key yet: exits 1, and remembers the knock it owes', () => {
    const file = join(dir, 'checks.jsonl');
    writeFileSync(file, history('2026-01-01T00:00:00Z'));
    const state = join(dir, 'state.json');
    const r = spawnSync(process.execPath, [SCRIPT, state, '--history', file], { env, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/knock \(onset\)/);
    expect(JSON.parse(readFileSync(state, 'utf8')).status).toMatchObject({ state: 'quiet', knocked: false });
  });

  it('refuses to run with neither a history nor --never-checked', () => {
    const r = spawnSync(process.execPath, [SCRIPT, join(dir, 'x.json')], { env, encoding: 'utf8' });
    expect(r.status).toBe(2);
  });
});

describe('the workflow', () => {
  const wf = read('.github/workflows/status-watch.yml');
  it('runs on its schedule, and a scheduled run needs the same switch as the page', () => {
    expect(wf).toMatch(/^ {2}schedule:\n {4}- cron: "4,19,34,49 \* \* \* \*"/m);
    expect(wf).toContain("vars.STATUS_PAGE_ARMED == 'true'");
  });
  it("is started by the Mini's timer every 15 minutes (timer-status-watch), and that start needs the same switch (brief 7e46c2b7 step 4)", () => {
    expect(wf).toMatch(/^ {2}repository_dispatch:\n {4}types: \[timer-status-watch\]$/m);
    expect(wf).toContain("(github.event_name == 'schedule' || github.event_name == 'repository_dispatch') && vars.STATUS_PAGE_ARMED == 'true'");
  });
  it("runs on GitHub's machines, one at a time, never cutting off a running watch", () => {
    expect(wf).toMatch(/runs-on: ubuntu-latest/);
    expect(wf).toMatch(/concurrency:\n {2}group: status-watch\n {2}cancel-in-progress: false/);
    expect(wf).toMatch(/^permissions: \{\}$/m);
  });
  it('runs the watch under set +e, so a fault cannot fail the run on main', () => {
    expect(wf).toMatch(/set \+e\n\s+node status\/src\/watch\.mjs/);
    expect(wf).toMatch(/::warning::status-watch/);
    expect(wf).not.toMatch(/exit 1/);
  });
  it('reads the knock key and the door by name only, and starts nothing', () => {
    expect(wf).toContain('KNOCK_KEY: ${{ secrets.KNOCK_KEY }}');
    expect(wf).toContain('KNOCK_API_BASE: ${{ secrets.KNOCK_API_BASE }}');
    expect(wf).not.toMatch(/gh workflow run|dispatches|actions: write/);
  });
  it("tells a page that never checked from a history that could not be read", () => {
    expect(wf).toContain('git ls-remote --exit-code --heads origin status-data');
    expect(wf).toMatch(/"\$found" = 2[\s\S]*--never-checked/);
  });
});
