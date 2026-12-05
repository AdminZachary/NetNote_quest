/**
 * End-to-end tests in the IWSDK emulator (IWER, emulating a Meta Quest 3).
 *
 *   npm run test:e2e            (starts its own dev server on port 8091)
 *   E2E_URL=https://localhost:8081/ npm run test:e2e   (uses the one already running)
 *
 * Drives the real app in Chromium: the desktop preview, then an immersive session with emulated
 * hands (pinch to read, pinch-and-drag one star onto another to connect, type the reason), and checks
 * that what was written survives a reload. Exit code 1 on any failure.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';

const PORT = 8091;
/** Set E2E_URL to test a dev server that is already running (one dev runtime per workspace). */
const URL_ = process.env.E2E_URL || `https://localhost:${PORT}/`;
const results = [];
let failed = false;

function check(name, ok, detail = '') {
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
}

async function launch() {
  const args = ['--ignore-certificate-errors', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  try {
    return await chromium.launch({ args });
  } catch {
    return chromium.launch({ args, executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' });
  }
}

async function ready(page, url = URL_ + '?notour&graph') {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.netnote?.library.vault, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
}

/** Point the right hand from just in front of the chest straight at a star. */
function aim(page, id) {
  return page.evaluate((id) => {
    const { app } = window.netnote;
    const hand = window.IWER_DEVICE.hands.right;
    const target = app.graph.worldPos(id);
    const V = target.constructor;
    const Q = app.graph.root.quaternion.constructor;
    const from = new V(0.15, 1.35, -0.25);
    hand.position.set(from.x, from.y, from.z);
    const q = new Q().setFromUnitVectors(new V(0, 0, -1), target.clone().sub(from).normalize());
    hand.quaternion.set(q.x, q.y, q.z, q.w);
  }, id);
}

const pinch = (page, v) => page.evaluate((v) => window.IWER_DEVICE.hands.right.updatePinchValue(v), v);
const state = (page) => page.evaluate(() => window.netnote.app.state);

/** First run: the language follows the system, and a tour walks through every feature once. */
async function firstRun(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page, URL_);
  check(
    'no language switch: the page follows the system language',
    !(await page.isVisible('[data-testid=language]')) && (await page.textContent('[data-testid=ws-new]')) === 'New note',
  );
  check('the first visit starts the tour', await page.isVisible('[data-testid=tour]'));
  const seen = [];
  for (let i = 0; i < 20 && (await page.isVisible('[data-testid=tour]')); i++) {
    const step = await page.evaluate(() => {
      const t = window.netnote.workspace.tour;
      const hole = document.querySelector('.nn-tour-hole').getBoundingClientRect();
      const card = document.querySelector('.nn-tour-card').getBoundingClientRect();
      const inside = card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight;
      return { i: t.index, title: document.querySelector('.nn-tour-card h2').textContent, lit: hole.width > 0, inside };
    });
    seen.push(step);
    await page.click('[data-testid=tour-next]');
    await page.waitForTimeout(150);
  }
  check(
    'the tour walks through every part (notes, writing, links, map, library, headset, hands), each card inside the window',
    seen.length >= 9 && seen.every((s) => s.inside) && seen.filter((s) => s.lit).length >= 8,
    seen.map((s) => s.title).join(' › '),
  );
  check('the tour opened a note so the writing step had something to show', !!(await page.evaluate(() => window.netnote.workspace.current)));
  await ready(page, URL_);
  check('once seen, the tour does not come back by itself', !(await page.isVisible('[data-testid=tour]')));
  await page.click('[data-testid=ws-tour]');
  await page.waitForTimeout(200);
  const again = await page.isVisible('[data-testid=tour]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('"Tour" plays it again, and Esc closes it', again && !(await page.isVisible('[data-testid=tour]')));
  check('no page errors (first run)', errors.length === 0, errors[0]);
  await ctx.close();
  // a Chinese system gets Chinese; an English one with Chinese as a second language stays English
  for (const [locale, want] of [
    ['zh-CN', '新建笔记'],
    ['en-GB', 'New note'],
  ]) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true, locale });
    const p = await c.newPage();
    await ready(p);
    const got = await p.textContent('[data-testid=ws-new]');
    check(`system language ${locale} shows the matching words`, got === want, got);
    await c.close();
  }
}

async function desktop(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  check(
    'the 2D workspace is shown, the library drawer tucked away',
    (await page.isVisible('[data-testid=workspace]')) && !(await page.isVisible('[data-testid=landing] [data-testid=import-zip]')),
  );
  const n = await page.evaluate(() => window.netnote.library.vault.notes.size);
  check('sample library is seeded on first run', n >= 30, `${n} notes`);
  await page.click('[data-testid=ws-library]');
  await page.waitForTimeout(400);
  check('"Library" opens the drawer (import, export, switch)', await page.isVisible('[data-testid=import-zip]'));
  await page.click('[data-testid=close-library]');
  // like any drawer: Esc, or a click anywhere else, puts it away
  const drawer = () => page.evaluate(() => window.netnote.landing.hidden);
  await page.click('[data-testid=ws-library]');
  await page.waitForTimeout(200);
  const opened = !(await drawer());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const escClosed = await drawer();
  await page.click('[data-testid=ws-library]');
  await page.waitForTimeout(200);
  await page.click('.nn-list', { position: { x: 30, y: 30 } });
  await page.waitForTimeout(150);
  check('the library drawer closes with Esc or a click outside it', opened && escClosed && (await drawer()));

  // write in a real text field: put the cursor in the middle and type there
  await page.click('[data-path="Walking.md"]');
  await page.waitForTimeout(200);
  check('a note opens in the middle', (await page.inputValue('[data-testid=ws-title]')) === 'Walking');
  const raw0 = await page.inputValue('[data-testid=ws-text]');
  const at = raw0.indexOf('\n', raw0.indexOf('# Walking')) + 1;
  await page.evaluate((at) => {
    const t = document.querySelector('[data-testid=ws-text]');
    t.focus();
    t.setSelectionRange(at, at);
  }, at);
  await page.keyboard.type('Typed from the desk. ');
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(() => window.netnote.library.vault.notes.get('Walking.md').raw);
  const fmLen = saved.length - (await page.inputValue('[data-testid=ws-text]')).length; // the folded front matter
  check(
    'typing anywhere in the note saves by itself (front matter kept)',
    saved.slice(fmLen + at, fmLen + at + 21) === 'Typed from the desk. ' && /^---\n[\s\S]*?\n---\n/.test(saved),
    saved.slice(fmLen + at - 5, fmLen + at + 25),
  );
  const props = await page.textContent('[data-testid=ws-props]').catch(() => '');
  check('front matter folds into one quiet line above the text', /^Properties: created /.test(props ?? ''), props);

  // [[ offers notes to link, Enter takes the highlighted one
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nSee [[Slee');
  await page.waitForTimeout(250);
  const chips = await page.$$eval('[data-testid=ws-link-pop] .nn-chip', (b) => b.map((x) => x.textContent));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(400);
  const linked = await page.evaluate(() => window.netnote.library.vault.notes.get('Walking.md').raw);
  check('typing [[ offers notes to link; Enter completes the link; Ctrl+S saves', chips.length > 0 && linked.includes(`See [[${chips[0]}]]`), chips.join(', '));

  // reading view: links are live
  await page.click('[data-testid=ws-read]');
  await page.waitForTimeout(200);
  await page.click(`.nn-read [data-link="${chips[0]}"]`);
  await page.waitForTimeout(300);
  check('in the reading view a link opens its note', (await page.inputValue('[data-testid=ws-title]')) === chips[0]);
  const side = await page.$$eval('[data-testid=ws-in] .nn-go b', (b) => b.map((x) => x.textContent));
  check('its connections show who links to it', side.includes('Walking'), side.slice(0, 5).join(', '));
  // a link can be taken away from the connections: one press asks, a second takes it (both ways)
  const here = await page.inputValue('[data-testid=ws-title]');
  const row = page.locator('[data-testid=ws-in] .nn-link', { hasText: 'Walking' }).first();
  await row.hover();
  await row.locator('[data-testid=ws-unlink]').click();
  const asked = await row.locator('[data-testid=ws-unlink]').textContent();
  await row.locator('[data-testid=ws-unlink]').click();
  await page.waitForTimeout(400);
  const unlinked = await page.evaluate((here) => {
    const v = window.netnote.library.vault;
    const w = v.notes.get('Walking.md').raw;
    return {
      linked: w.includes(`[[${here}]]`) || w.includes(`[[${here}|`),
      side: [...document.querySelectorAll('[data-testid=ws-in] .nn-go b')].map((x) => x.textContent),
    };
  }, here);
  check(
    'Unlink in the connections asks once, then removes the link from the note',
    asked === 'Unlink?' && !unlinked.linked && !unlinked.side.includes('Walking'),
    JSON.stringify({ asked, ...unlinked }),
  );
  await page.evaluate((here) => window.netnote.library.link('Walking.md', `${here}.md`), here);
  await page.waitForTimeout(300);

  // a new note, renamed through its title, then deleted with an in-page confirmation
  await page.click('[data-testid=ws-new]');
  await page.waitForTimeout(300);
  await page.keyboard.type('Desk thoughts');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page
    .waitForFunction(() => [...window.netnote.library.vault.notes.values()].some((x) => x.name === 'Desk thoughts'), null, { timeout: 3000 })
    .catch(() => undefined);
  const named = await page.evaluate(() => [...window.netnote.library.vault.notes.values()].some((x) => x.name === 'Desk thoughts'));
  check('"New note" puts you in its title; Enter renames it', named);
  await page.click('[data-testid=ws-delete]');
  await page.click('[data-testid=ws-confirm-delete]');
  await page.waitForTimeout(400);
  const gone = await page.evaluate(() => ![...window.netnote.library.vault.notes.values()].some((x) => x.name === 'Desk thoughts'));
  check('delete asks in the page, then deletes', gone);

  // a change made elsewhere (in the headset) shows up while you are not typing
  await page.click('[data-path="Walking.md"]');
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    const lib = window.netnote.library;
    await lib.saveNote('Walking.md', lib.vault.notes.get('Walking.md').raw + '\nAdded in the headset.\n');
  });
  await page.waitForTimeout(300);
  check('edits made in the headset appear here', (await page.inputValue('[data-testid=ws-text]')).includes('Added in the headset.'));

  // fields filled by a headset or input-method keyboard: the value can change with no input event
  const quiet = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = document.querySelector('[data-testid=ws-search]');
    s.focus();
    s.value = 'Caffei';
    await wait(450);
    const listed = Array.from(document.querySelectorAll('.nn-item')).map((b) => b.getAttribute('data-path'));
    s.value = '';
    s.dispatchEvent(new window.Event('input', { bubbles: true }));
    s.blur();
    return { listed };
  });
  check(
    '2D Find reacts to text a keyboard sets without an input event',
    quiet.listed.length > 0 && quiet.listed.every((p) => /caffei/i.test(p)),
    JSON.stringify(quiet),
  );
  await page.click('[data-path="Walking.md"]');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const t = document.querySelector('[data-testid=ws-title]');
    t.focus();
    t.value = 'Walking slowly'; // no input or change event
    t.blur();
  });
  await page.waitForTimeout(700);
  const renamed2d = await page.evaluate(() => window.netnote.library.vault.notes.has('Walking slowly.md'));
  check('2D rename takes a name a keyboard set without events', renamed2d);
  const retitled = await page.evaluate(() => window.netnote.library.vault.notes.get('Walking slowly.md').raw);
  check("renaming changes the note's first heading too", /^---[\s\S]*?---\n# Walking slowly\n/.test(retitled), retitled.slice(0, 60));
  // Return in the title: on into the text, to write
  await page.click('[data-testid=ws-title]');
  await page.keyboard.press('End');
  await page.keyboard.type(' today');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => ({
    focus: document.activeElement?.getAttribute('data-testid'),
    has: window.netnote.library.vault.notes.has('Walking slowly today.md'),
  }));
  check('Return in the title renames and puts the cursor in the text', after.has && after.focus === 'ws-text', JSON.stringify(after));
  // searching for something that is not there: say so, and offer to write it
  await page.fill('[data-testid=ws-search]', 'zebra crossing');
  await page.waitForTimeout(400);
  const none = await page.isVisible('[data-testid=ws-new-named]');
  await page.click('[data-testid=ws-new-named]');
  await page.waitForTimeout(600);
  const made = await page.evaluate(() => ({
    title: document.querySelector('[data-testid=ws-title]').value,
    q: document.querySelector('[data-testid=ws-search]').value,
  }));
  check('a search with no results offers to start that note', none && made.title === 'zebra crossing' && made.q === '', JSON.stringify(made));
  await page.evaluate(async () => {
    const lib = window.netnote.library;
    const p = [...lib.vault.notes.values()].find((n) => n.name === 'zebra crossing')?.path;
    if (p) await lib.deleteNote(p);
    await lib.rename('Walking slowly today.md', 'Walking slowly');
  });
  await page.waitForTimeout(300);
  if (renamed2d) {
    await page.evaluate(() => window.netnote.library.rename('Walking slowly.md', 'Walking'));
    await page.waitForTimeout(300);
    await page.click('[data-path="Walking.md"]');
    await page.waitForTimeout(200);
  }

  // the star map here is a flat 2D map (the 3D one is for the headset)
  await page.click('[data-testid=ws-graph]');
  await page.waitForSelector('[data-testid=graph2d] canvas', { state: 'visible' });
  await page.waitForTimeout(300);
  const g2 = await page.evaluate(() => {
    const g = window.netnote.workspace.graph;
    const r = g.root.getBoundingClientRect();
    const p = g.screenOf('Memory.md');
    return { w: r.width, h: r.height, x: r.left + p.x, y: r.top + p.y, inside: p.x > 0 && p.y > 0 && p.x < r.width && p.y < r.height };
  });
  check('"Graph" shows a flat 2D star map filling the page', g2.w > 700 && g2.h > 500 && g2.inside, JSON.stringify(g2));
  await page.mouse.click(g2.x, g2.y);
  await page.waitForTimeout(200);
  const card = await page.textContent('.nn-g2-card');
  check('clicking a star shows its card', (card ?? '').includes('Memory'), card ?? '');
  await page.waitForTimeout(500);
  const motion = await page.evaluate(() => {
    const g = window.netnote.workspace.graph;
    const d = g.index.get('Memory.md');
    const r = g.root.getBoundingClientRect();
    const p = g.screenOf('Memory.md');
    const others = g.dots.filter((x) => x.id !== 'Memory.md' && !g.neighbours.get('Memory.md')?.has(x.id));
    return { grow: d.grow, centred: Math.hypot(p.x - r.width / 2, p.y - r.height / 2), dimmed: others.every((x) => x.lit < 0.2) };
  });
  check(
    'the picked star grows, glides to the middle, and the unrelated ones fade back',
    motion.grow > 1.45 && motion.centred < 30 && motion.dimmed,
    JSON.stringify(motion),
  );
  // zoom with the wheel, around the pointer
  const k0 = await page.evaluate(() => window.netnote.workspace.graph.view.k);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(200);
  const k1 = await page.evaluate(() => window.netnote.workspace.graph.view.k);
  check('the scroll wheel zooms the 2D map', k1 > k0 * 1.2, `${k0.toFixed(2)} → ${k1.toFixed(2)}`);
  await page.click('[data-testid=g2-open]');
  await page.waitForTimeout(300);
  check('"Open" goes back to the note', (await page.inputValue('[data-testid=ws-title]')) === 'Memory' && !(await page.isVisible('[data-testid=graph2d]')));
  check('no page errors (desktop)', errors.length === 0, errors[0]);
  await page.close();
}

async function immersive(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  await page.click('[data-testid=enter-vr]');
  await page.waitForFunction(() => window.netnote.world.visibilityState.value !== 'non-immersive', null, { timeout: 20000 });
  await page.evaluate(() => {
    window.IWER_DEVICE.controlMode = 'programmatic';
    window.IWER_DEVICE.primaryInputMode = 'hand';
  });
  await page.waitForTimeout(600);
  const hint = await page.evaluate(() => window.netnote.app.hint.text);
  check('first-run tour starts in the headset', hint.length > 0, hint);
  check('in VR (no passthrough) the hands keep their outline, the only way to see them', await page.evaluate(() => window.netnote.app.handOutline));

  await aim(page, 'Memory.md');
  await page.waitForTimeout(500);
  const ray = await page.evaluate(() => {
    const v = window.netnote.world.input.xr.multiPointers.right.ray.visual;
    const d = window.netnote.app.graph.worldPos('Memory.md').distanceTo(new v.ray.position.constructor(0.15, 1.35, -0.25));
    return { len: v.ray.scale.z, width: v.ray.scale.x, ours: !!v.ray.material.uniforms.tint, opacity: v.ray.material.uniforms.opacity.value, d };
  });
  check(
    'with hands the pointing ray is wide and reaches all the way to the star',
    ray.ours && ray.width > 2 && Math.abs(ray.len - ray.d) < 0.15 && ray.opacity > 0.5,
    JSON.stringify(ray),
  );
  await pinch(page, 1);
  await page.waitForTimeout(300);
  await pinch(page, 0);
  await page.waitForTimeout(700);
  check('pinching a star opens its card (hands)', (await state(page)).cards[0] === 'Memory.md');
  await page.waitForTimeout(300);
  const guide = await page.evaluate(() => ({ step: window.netnote.app.hint.step, text: window.netnote.app.hint.text }));
  check(
    'the headset guide moves on to the next feature (closing a card with a flick)',
    guide.step === '3/6' && /flick/i.test(guide.text),
    JSON.stringify(guide),
  );
  await page.waitForFunction(() => !window.netnote.app.turn, null, { timeout: 5000 }); // the graph has turned it to you

  // the card arrives out of its star: it grows from the star, its glass fills in, then it settles
  const arrived = await page.evaluate(() => {
    const c = window.netnote.app.cards[0];
    return { glass: !!c.glass && c.glass.mesh.parent === c.mesh, opacity: c.mesh.material.opacity, scale: c.mesh.scale.x };
  });
  check(
    'a card has a glass layer behind its text, and has finished arriving',
    arrived.glass && arrived.opacity === 1 && arrived.scale > 0.99,
    JSON.stringify(arrived),
  );

  // pinch & pull: pinch a star and draw the hand back towards you, and its card comes out
  await page.evaluate(() => {
    const { app } = window.netnote;
    for (const c of [...app.cards]) app.closeCard(c);
  });
  await page.waitForFunction(() => !window.netnote.app.materializer.busy, null, { timeout: 5000 });
  const pullId = await page.evaluate(() => {
    const { app } = window.netnote;
    // a star high in the web, so the ray to it passes above the menu bar
    return app.graph.nodes.filter((n) => !n.ghost && !n.file && n.id !== 'Memory.md').sort((a, b) => app.graph.worldPos(b.id).y - app.graph.worldPos(a.id).y)[0]
      ?.id;
  });
  await aim(page, pullId);
  await page.waitForTimeout(300);
  await pinch(page, 1);
  await page.waitForTimeout(250);
  const midPull = [];
  for (let k = 1; k <= 6; k++) {
    await page.evaluate((k) => window.IWER_DEVICE.hands.right.position.set(0.15, 1.35 + 0.003 * k, -0.25 + 0.024 * k), k);
    await page.waitForTimeout(160);
    midPull.push(await page.evaluate(() => ({ card: window.netnote.app.cards[0]?.path, thread: window.netnote.app.rubber.visible })));
  }
  await pinch(page, 0);
  await page.waitForTimeout(700);
  const afterPull = await state(page);
  check(
    'pulling a pinched star towards you stretches a thread and brings its card out (no link is asked for)',
    midPull.some((m) => m.thread) && afterPull.cards[0] === pullId && !afterPull.composer,
    JSON.stringify({ pullId, midPull, cards: afterPull.cards }),
  );
  await page.waitForFunction(() => !window.netnote.app.turn && !window.netnote.app.materializer.busy, null, { timeout: 5000 });

  // Lumen: a finger ring held low, at the hand's ease, casts a cone of gold light that shows the hidden
  // (suggested) links where it falls; held on one, it says why; lowering it after that leaves the
  // pair lit and the companion offers to connect them
  const lensPair = await page.evaluate(() => {
    const { app } = window.netnote;
    const g = app.graph;
    const d = window.IWER_DEVICE;
    const row = app.linkRows.find((r) => r.pair && g.isBorn(r.pair[0]) && g.isBorn(r.pair[1]));
    if (!row) return null;
    const V = g.root.position.constructor;
    const eye = new V(d.position.x, d.position.y, d.position.z);
    const mid = g.worldPos(row.pair[0]).lerp(g.worldPos(row.pair[1]), 0.5);
    const dir = mid.clone().sub(eye).normalize();
    const q = new g.root.quaternion.constructor().setFromEuler(new g.root.rotation.constructor(Math.asin(dir.y) + 0.05, Math.atan2(-dir.x, -dir.z), 0, 'YXZ'));
    d.quaternion.set(q.x, q.y, q.z, q.w);
    // the hand down by your chest, the ring turned towards the pair
    const centre = eye.clone().add(new V(0.12, -0.35, -0.3));
    app.lensOverride = { centre, radius: 0.022, normal: mid.clone().sub(centre) };
    return row.pair;
  });
  await page.waitForTimeout(1500);
  const lensUp = await page.evaluate(() => {
    const { app } = window.netnote;
    return {
      on: app.lens.active,
      shown: app.hiddenLinks.group.visible,
      beam: app.beam.shown,
      count: app.hiddenLinks.count,
      focus: app.lensFocus?.pair ?? null,
      held: +(app.lensFocus?.held ?? 0).toFixed(2),
      caption: app.lensCaption.sprite.visible,
      peek: app.graph.peek,
      connect: !!app.connect,
    };
  });
  check(
    'a finger ring held low casts a gold light that shows the hidden links where it falls, names the pair it rests on, and after a moment says why',
    !!lensPair &&
      lensUp.on &&
      lensUp.beam &&
      lensUp.shown &&
      lensUp.count > 0 &&
      String(lensUp.focus) === String(lensPair) &&
      lensUp.peek.length === 2 &&
      lensUp.held >= 0.5 &&
      lensUp.caption,
    JSON.stringify({ lensPair, lensUp }),
  );
  await page.evaluate(() => {
    window.netnote.app.lensOverride = null;
  });
  // the light goes out slowly, and what it showed fades with it
  await page.waitForTimeout(250);
  const fading = await page.evaluate(() => ({ beam: window.netnote.app.beam.shown, shown: window.netnote.app.hiddenLinks.group.visible }));
  check('put down, the light fades out rather than vanishing', fading.beam && fading.shown, JSON.stringify(fading));
  await page.waitForTimeout(2200);
  const lensDown = await page.evaluate(() => {
    const { app } = window.netnote;
    return { on: app.lens.active, shown: app.hiddenLinks.group.visible, pair: app.suggestPair, buttons: app.brain.speech?.buttons ?? [], peek: app.graph.peek };
  });
  check(
    'lowering it keeps that pair lit and offers to connect it',
    !lensDown.on && !lensDown.shown && String(lensDown.pair) === String(lensPair) && lensDown.buttons.includes('connect') && !lensDown.peek.length,
    JSON.stringify(lensDown),
  );
  await page.evaluate(() => {
    const { app } = window.netnote;
    app.brain.hush();
    app.suggestPair = null;
    app.graph.setHighlight([]);
    window.IWER_DEVICE.quaternion.set(0, 0, 0, 1);
  });
  // gestures you meet later are not in the first guide: each shows once, when it would help
  const tips = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const tour = { ...app.guide.tour };
    const blocked = app.offerTip('flick') === false || app.guide.tourComplete; // not before the first guide is done
    for (const k of Object.keys(app.guide.tour)) app.guide.tour[k] = true;
    app.guide.tipsSeen.clear();
    app.guide.tipsSeen.add('stack'); // (reading another star offers the stack tip first; not tested here)
    app.guide.tipAt = -Infinity;
    app.toastTimer = 0;
    // a card closed with its × button: the flick is offered
    app.select('Sleep.md');
    await wait(400);
    const c = app.cards.find((x) => x.path === 'Sleep.md');
    c.repaint();
    const r = c.regionCenter('close');
    c.clickAt(r.x, r.y);
    await wait(100);
    const flick = { key: app.guide.tip?.key, step: app.hint.step, text: app.hint.text, gesture: app.hint.gesture };
    const again = app.offerTip('lumen'); // never two close together
    app.guide.tip = null;
    app.guide.tipAt = -Infinity;
    const lumen = app.offerTip('lumen');
    const lumenShown = { text: app.hint.text, gesture: app.hint.gesture };
    // making the ring: the tip has done its job and goes
    const V = app.home.position.constructor;
    app.lensOverride = {
      centre: app
        .headPose()
        .pos.clone()
        .add(new V(0.1, -0.3, -0.35)),
      radius: 0.022,
    };
    await wait(700);
    app.lensOverride = null;
    const gone = app.guide.tip === null;
    app.guide.tipAt = -Infinity;
    const once = app.offerTip('flick') === false && app.offerTip('lumen') === false; // each only once
    const stored = JSON.parse(window.localStorage.getItem('netnote.xrtips.v1') ?? '[]');
    await wait(1500);
    Object.assign(app.guide.tour, tour);
    return { blocked, flick, again, lumen, lumenShown, gone, once, stored };
  });
  check(
    'later gestures get a one-time tip when they would help: closing a card with × offers the flick, the ring tip goes once you make the ring, each shows only once (and is remembered)',
    tips.blocked &&
      tips.flick.key === 'flick' &&
      tips.flick.gesture === 'flick' &&
      tips.flick.step.length > 0 &&
      tips.again === false &&
      tips.lumen === true &&
      tips.lumenShown.gesture === 'ring' &&
      tips.gone &&
      tips.once &&
      tips.stored.includes('flick') &&
      tips.stored.includes('lumen'),
    JSON.stringify(tips),
  );
  await page.waitForTimeout(300);
  await page.evaluate(() => window.netnote.app.select('Memory.md'));
  await page.waitForFunction(() => !window.netnote.app.turn && !window.netnote.app.materializer.busy, null, { timeout: 5000 });

  const pair = await page.evaluate(() => {
    const { app } = window.netnote;
    const ids = app.graph.nodes
      .filter((n) => !n.ghost && !n.file)
      .map((n) => n.id)
      .sort((a, b) => app.graph.worldPos(b).y - app.graph.worldPos(a).y)
      .slice(0, 8)
      .filter((id) => app.graph.worldPos(id).x < 0.2);
    for (const a of ids) for (const b of ids) if (a !== b && !app.graph.neighboursOf(a).has(b)) return [a, b];
    return null;
  });
  check('found two unlinked stars to connect', !!pair, String(pair));
  if (!pair) return;
  await aim(page, pair[0]);
  await page.waitForTimeout(300);
  await pinch(page, 1);
  await page.waitForTimeout(300);
  for (let i = 0; i < 4; i++) {
    await aim(page, pair[1]);
    await page.waitForTimeout(150);
  }
  await pinch(page, 0);
  await page.waitForTimeout(700);
  check('dragging a star onto another asks why they connect', (await state(page)).composer);
  // changed your mind: × puts the writing card away and no link is made
  const dropped = await page.evaluate((pair) => {
    const { app, library } = window.netnote;
    app.onComposer('close');
    const name = pair[1].replace(/\.md$/, '');
    const out = { open: app.composer.mesh.visible, linked: library.vault.notes.get(pair[0]).raw.includes(`[[${name}]]`) };
    app.openComposer({ kind: 'reason', from: pair[0], to: pair[1] });
    return out;
  }, pair);
  check('× on "why are these connected?" closes it without making the link', !dropped.open && !dropped.linked, JSON.stringify(dropped));

  await page.evaluate(() => window.netnote.app.onComposer('type'));
  await page.waitForTimeout(200);
  await page.keyboard.type('both are ');
  // the Quest keyboard keeps the rest in its own preview line and hands it over only as it closes,
  // by setting the field's value without an input event: Save must still get every word
  await page.evaluate(() => {
    const f = window.netnote.app.input.field;
    f.addEventListener('blur', () => (f.value = 'both are about retrieval'), { once: true });
  });
  check('while the keyboard is up, the writing card says so', await page.evaluate(() => window.netnote.app.input.typing));
  await page.evaluate(() => window.netnote.app.onComposer('save'));
  await page.waitForTimeout(800);
  const raw = await page.evaluate((a) => window.netnote.library.vault.notes.get(a).raw, pair[0]);
  const name = pair[1].replace(/\.md$/, '');
  check('the link and its reason are written into the note', raw.includes(`[[${name}]] — both are about retrieval`));

  // the headset keyboard writes its own buffer into the text field (replacing it): typing in the
  // middle of a paragraph must insert there, not wipe the paragraph
  const mid = await page.evaluate(async () => {
    const a = window.netnote.app;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    a.openComposer({ kind: 'new' }, 'Walking clears the head.');
    a.onComposer('type');
    await wait(50);
    a.input.setCaret('Walking'.length);
    a.input.showKeyboard();
    const f = a.input.field;
    const out = [];
    for (const v of [' X', ' XY', ' XYZ', ' XY']) {
      f.value = v;
      f.setSelectionRange(v.length, v.length);
      f.dispatchEvent(new window.Event('input', { bubbles: true }));
      out.push(a.input.text);
    }
    const caret = a.input.caret;
    a.cancelComposer();
    return { out, caret };
  });
  check(
    'typing in the middle of a paragraph in the headset inserts there (backspace too), never clearing it',
    mid.out.join('|') === 'Walking X clears the head.|Walking XY clears the head.|Walking XYZ clears the head.|Walking XY clears the head.' &&
      mid.caret === 'Walking XY'.length,
    JSON.stringify(mid),
  );
  // Meta's documented behaviour: each time the system keyboard comes up it is a new editing session
  // whose every key writes its whole buffer over the field. Backspace with nothing typed in this
  // session still removes what was there before; the field is a one-line text input, as in Meta's sample.
  // On the device, a field left EMPTY gets nothing more from the system keyboard (only key-downs):
  // after the last typed letter is taken back, the mark goes back in by itself
  const refill = await page.evaluate(async () => {
    const a = window.netnote.app;
    a.openComposer({ kind: 'new' }, 'Walking helps');
    a.onComposer('type');
    const f = a.input.field;
    const first = f.value;
    f.value = 'x';
    f.dispatchEvent(new window.Event('input', { bubbles: true }));
    f.value = '';
    f.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    const after = f.value;
    const text = a.input.text;
    a.cancelComposer();
    return { first: first === '\u200b', after: after === '\u200b', text };
  });
  check(
    'headset keyboard: the field never stays empty (the mark comes back), and nothing is deleted by it',
    refill.first && refill.after && refill.text === 'Walking helps',
    JSON.stringify(refill),
  );
  const back = await page.evaluate(async () => {
    const a = window.netnote.app;
    a.openComposer({ kind: 'new' }, 'Walking helps');
    a.onComposer('type');
    const f = a.input.field;
    const kind = f.tagName + ':' + (f.type ?? '');
    const write = (v) => {
      f.value = v;
      f.setSelectionRange(v.length, v.length);
      f.dispatchEvent(new window.Event('input', { bubbles: true }));
      return a.input.text;
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const steps = [];
    // the field emptied with nothing typed is never a Backspace (the keyboard's own Backspace sends
    // nothing at all once it has nothing of its own left; seen on the device)
    write('');
    await wait(400);
    steps.push(a.input.text);
    write('');
    await wait(400);
    steps.push(a.input.text);
    // the keyboard emptying the field just before it writes a letter is no Backspace
    write('');
    steps.push(write('s'));
    steps.push(write('s!'));
    steps.push(write('s'));
    // the keyboard takes the last letter it typed away; the key coming up afterwards (and the cursor
    // moving) must not count as one more Backspace
    write('');
    f.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Unidentified', bubbles: true }));
    document.dispatchEvent(new window.Event('selectionchange'));
    await wait(400);
    steps.push(a.input.text);
    write('');
    await wait(400);
    steps.push(a.input.text);
    // the panel's own ⌫ (the system keyboard tells the page nothing when it has nothing of its own to
    // delete): one character each, and typing goes on where it left off
    a.onComposer('delete');
    steps.push(a.input.text);
    steps.push(write('x'));
    a.onComposer('delete');
    steps.push(a.input.text);
    steps.push(write('xy'));
    a.cancelComposer();
    return { kind, steps };
  });
  check(
    'headset keyboard: an emptied field never deletes old text, typing goes in at the cursor, the panel ⌫ deletes',
    back.kind === 'INPUT:text' &&
      back.steps.join('|') ===
        'Walking helps|Walking helps|Walking helpss|Walking helpss!|Walking helpss|Walking helps|Walking helps|Walking help|Walking helpx|Walking help|Walking helpy',
    JSON.stringify(back),
  );
  // the keyboard came up without a real focus (seen on the device): its keys only empty the field and
  // their text never comes, so an emptied field must not delete anything then
  const detached = await page.evaluate(async () => {
    const a = window.netnote.app;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    a.openComposer({ kind: 'new' }, 'Walking helps');
    a.onComposer('type');
    const normal = a.input.detached;
    a.input.detached = true;
    const f = a.input.field;
    const results = [];
    for (let i = 0; i < 3; i++) {
      f.value = '';
      f.dispatchEvent(new window.Event('input', { bubbles: true }));
      await wait(400);
      results.push(a.input.text);
    }
    const marked = f.value === '\u200b';
    a.cancelComposer();
    return { normal, results, marked };
  });
  check(
    'headset keyboard not attached to the field: its keys never delete the note (and the mark comes back)',
    detached.normal === false && detached.results.every((t) => t === 'Walking helps') && detached.marked,
    JSON.stringify(detached),
  );
  // changing what a note already says is done in the 2D page: "Edit in 2D" opens it there, ready to type
  const ed = await page.evaluate(async () => {
    const { app: a, workspace } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    a.select('Sleep.md');
    await wait(300);
    // (the headset session is left as it would be, but kept here so the rest of this run can go on)
    const exitXR = a.world.exitXR;
    let left = 0;
    a.world.exitXR = () => left++;
    const c = a.cards[0];
    c.repaint();
    const r = c.regionCenter('edit');
    c.clickAt(r.x, r.y);
    await wait(400);
    a.world.exitXR = exitXR;
    const text = document.querySelector('[data-testid="ws-text"]');
    const out = {
      shown: !workspace.hidden,
      raw: !!text && window.netnote.library.vault.notes.get('Sleep.md').raw.endsWith(text.value) && text.value.length > 0,
      focused: document.activeElement === text,
      atEnd: !!text && text.selectionStart === text.value.length,
      noEditor: !('editor' in a),
      left,
    };
    workspace.hidden = true;
    document.activeElement?.blur?.();
    return out;
  });
  check(
    '"Edit ↗" on a card opens that note in the 2D page, its text ready to type in (no editor in the headset)',
    ed.shown && ed.raw && ed.focused && ed.atEnd && ed.noEditor && ed.left === 1,
    JSON.stringify(ed),
  );
  // The Quest system keyboard, played back as the device logs show it: it keeps its own buffer and
  // on every key clears the field and writes the whole buffer (cursor reported at 0); a Backspace with
  // its buffer empty sends nothing at all, not even a key-down. Keys come every 50 ms
  // (a held Backspace repeats that fast).
  const quest = await page.evaluate(async () => {
    const a = window.netnote.app;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    a.openComposer({ kind: 'new' }, 'Walking helps');
    a.onComposer('type');
    const f = a.input.field;
    let buf = '';
    const write = (v) => {
      f.value = v;
      f.setSelectionRange(0, 0);
      f.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
    };
    // its text sometimes comes 10 ms after the clearing: that must never count as a Backspace
    const key = async (ch, gap = 0) => {
      buf += ch;
      write('');
      if (gap) await wait(gap);
      write(buf);
      await wait(50);
      return `${a.input.text}@${a.input.caret}`;
    };
    const back = async () => {
      if (buf) {
        buf = buf.slice(0, -1);
        write('');
        if (buf) write(buf);
      }
      await wait(50);
      return `${a.input.text}@${a.input.caret}`;
    };
    const steps = [await key(' ', 12), await key(' '), await key('x', 12)];
    for (let i = 0; i < 7; i++) steps.push(await back());
    steps.push(await key('y', 12));
    a.cancelComposer();
    return steps;
  });
  check(
    'Quest keyboard played back: spaces move the cursor, a held Backspace takes back what it typed and nothing of the note, late letters never delete',
    quest.join('|') ===
      'Walking helps @14|Walking helps  @15|Walking helps  x@16|Walking helps  @15|Walking helps @14|Walking helps@13|Walking helps@13|Walking helps@13|Walking helps@13|Walking helps@13|Walking helpsy@14',
    quest.join('|'),
  );
  // Every one-line field (Find, a new name, a wall's name, a link's reason): the headset keyboard
  // sends Return BEFORE it hands its text over (with no input event). Finishing on Return must wait
  // for the text, or the field closes empty and the words arrive after nobody is listening.
  const oneLine = await page.evaluate(async () => {
    const { app, library } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const returnThenText = async (text) => {
      const f = app.input.field;
      f.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await wait(70);
      f.value = text; // the keyboard's buffer, handed over late and silently
      await wait(1200);
    };
    // Find: Return opens the first match of what was typed
    app.select('Walking.md');
    await wait(300);
    app.openSearch();
    app.onSearch('type');
    await returnThenText('Caffeine');
    const find = { open: app.search.mesh.visible, selected: app.graph.selected };
    // Rename (one line): what you typed after the name is kept
    app.openComposer({ kind: 'rename', path: 'Habits.md' }, 'Habits');
    app.onComposer('type');
    await returnThenText(' and routines');
    const renamed = library.vault.notes.has('Habits and routines.md');
    if (renamed) {
      await library.rename('Habits and routines.md', 'Habits');
      await wait(300);
    }
    return { find, renamed, composer: app.composer.mesh.visible };
  });
  check(
    'Find in the headset: typing then Return opens what you typed (text handed over late)',
    !oneLine.find.open && oneLine.find.selected === 'Caffeine.md',
    JSON.stringify(oneLine.find),
  );
  check('Rename in the headset: typing then Return keeps the new name (text handed over late)', oneLine.renamed && !oneLine.composer, JSON.stringify(oneLine));
  // a long note: pinch the text and drag it up to read on (and flick it: it carries on)
  const scrolled = await page.evaluate(async () => {
    const { app, library } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: a long line of text so that the note needs scrolling.`).join('\n\n');
    const path = await library.createNote('Long read', 'Inbox', `# Long read\n\n${body}\n`);
    app.select(path);
    await wait(1200);
    const card = app.cards.find((c) => c.path === path);
    const V = card.mesh.position.constructor;
    const Q = card.mesh.quaternion.constructor;
    const at = (py) => card.mesh.localToWorld(new V(0, (0.5 - py / 1250) * card.heightM, 0));
    const hand = window.IWER_DEVICE.hands.right;
    const from = new V(0.15, 1.35, -0.25);
    const aimAt = (t) => {
      hand.position.set(from.x, from.y, from.z);
      const q = new Q().setFromUnitVectors(new V(0, 0, -1), t.clone().sub(from).normalize());
      hand.quaternion.set(q.x, q.y, q.z, q.w);
    };
    aimAt(at(720));
    await wait(400);
    hand.updatePinchValue(1);
    await wait(300);
    for (let y = 720; y >= 370; y -= 35) {
      aimAt(at(y));
      await wait(80);
    }
    await wait(150);
    const held = card.scrolled;
    hand.updatePinchValue(0);
    await wait(600);
    return { held, after: card.scrolled };
  });
  check('pinching a long note and dragging it up scrolls the text', scrolled.held > 250, JSON.stringify(scrolled));
  await ready(page);
  const after = await page.evaluate((a) => window.netnote.library.vault.notes.get(a).raw, pair[0]);
  check('the new link survives a reload (IndexedDB)', after.includes(`[[${name}]]`));
  check('no page errors (immersive)', errors.length === 0, errors[0]);
  await ctx.close();
}

async function wall(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  const s = await page.evaluate(async () => {
    const { app } = window.netnote;
    app.select('Sleep.md');
    app.onCard(app.cards[0], 'wall');
    app.select('Memory replay.md');
    const card = app.cards.find((c) => c.path === 'Memory replay.md');
    const first = [...app.onWall.values()][0];
    app.putOnWall(card, { az: first.az - 17, h: first.h }); // edge to edge with the first card
    await new Promise((r) => setTimeout(r, 300));
    return app.state;
  });
  check('cards hang on the thinking wall', s.wall.length === 2, JSON.stringify(s.wall));
  check('cards placed side by side form a group', s.groups.length === 1 && s.groups[0].length === 2);
  const tag = await page.evaluate(() => {
    const t = window.netnote.app.tags[0];
    t.repaint();
    return { q: t.question, add: t.regionCenter('add'), answer: t.regionCenter('answer') };
  });
  check('the group asks a question', tag.q.length > 20, tag.q.slice(0, 60));
  check('the group suggests a missing note', !!tag.add);
  // the handle under the wall carries the whole wall: swing it around you and the wall turns with it
  const carried = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const card = app.cards.find((c) => c.path === 'Sleep.md');
    const yaw0 = app.wall.yaw;
    // swung around your head (where the camera is)
    const eye = app.world.camera.getWorldPosition(app.wall.origin.clone());
    const h = app.wallHandle.group.position.clone();
    const cardFrom = card.mesh.position.clone();
    app.startWallDrag(-1, h.clone(), eye.clone());
    const to = h
      .clone()
      .sub(eye)
      .applyAxisAngle(new h.constructor(0, 1, 0), 0.4)
      .add(eye);
    app.moveWallTo(to);
    await wait(800);
    const turned = app.wall.yaw - yaw0;
    const cardMoved = card.mesh.position.distanceTo(cardFrom);
    const handleAt = app.wallHandle.group.position.distanceTo(to);
    app.moveWallTo(h);
    app.endWallDrag();
    await wait(600);
    return { turned, cardMoved, handleAt, back: app.wall.yaw - yaw0 };
  });
  check(
    'the handle under the wall moves the whole wall (it turns with the handle, its cards come along)',
    Math.abs(carried.turned - 0.4) < 0.01 && carried.cardMoved > 0.2 && carried.handleAt < 0.01 && Math.abs(carried.back) < 0.01,
    JSON.stringify(carried),
  );
  await page.evaluate((p) => window.netnote.app.tags[0].clickAt(p.x, p.y), tag.add);
  await page.waitForTimeout(400);
  const n = (await state(page)).wall.length;
  check('pinching the suggestion brings it into the group', n === 3, `${n} on the wall`);
  await page.evaluate(() => {
    const t = window.netnote.app.tags[0];
    t.repaint();
    const a = t.regionCenter('answer');
    t.clickAt(a.x, a.y);
  });
  await page.waitForTimeout(300);
  check('"write an answer" opens the writing card', (await state(page)).composer);
  await page.keyboard.type('Sleep replays the day');
  await page.evaluate(() => window.netnote.app.onComposer('save'));
  await page.waitForTimeout(900);
  const answer = await page.evaluate(() => {
    const v = window.netnote.library.vault;
    const n = v.notes.get('Inbox/Sleep replays the day.md');
    return { raw: n?.raw ?? '', wall: window.netnote.app.state.wall };
  });
  check(
    'the answer is a new note linked to every card of the group',
    answer.raw.includes('[[Sleep]]') && answer.raw.includes('[[Memory replay]]'),
    answer.raw.slice(-90),
  );
  check('the answer joins the group on the wall', answer.wall.includes('Inbox/Sleep replays the day.md'));
  await page.waitForTimeout(600); // the wall is saved shortly after a change
  await ready(page);
  const after = await page.evaluate(() => window.netnote.app.state.wall.length);
  check('the wall comes back after a reload', after === 4, `${after} cards`);
  // several walls: a new one starts empty and "To wall" puts the card there; the first comes back intact
  const walls = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    app.newWall();
    await wait(300);
    const fresh = app.state.wall.length;
    app.select('Caffeine.md');
    app.onCard(
      app.cards.find((c) => c.path === 'Caffeine.md'),
      'wall',
    );
    await wait(300);
    const second = [...app.state.wall];
    app.wallBar.onAction('prev');
    await wait(300);
    const back = [...app.state.wall];
    return { fresh, second, back, count: app.walls.length, open: app.wallIdx };
  });
  check(
    'a new wall starts empty, "To wall" puts a card on the open wall, and switching back shows the first wall again',
    walls.fresh === 0 && walls.second.join() === 'Caffeine.md' && walls.back.length === 4 && !walls.back.includes('Caffeine.md') && walls.count === 2,
    JSON.stringify(walls),
  );
  await page.evaluate(() => window.netnote.app.wallBar.onAction('next'));
  await page.waitForTimeout(700);
  await ready(page);
  const kept = await page.evaluate(() => ({ n: window.netnote.app.walls.length, open: window.netnote.app.wallIdx, wall: window.netnote.app.state.wall }));
  check('every wall, and which one is open, survives a reload', kept.n === 2 && kept.open === 1 && kept.wall.join() === 'Caffeine.md', JSON.stringify(kept));
  check('no page errors (wall)', errors.length === 0, errors[0]);
  await ctx.close();
}

/** Several cards in the air: edge to edge snapping, a deck, bringing a card from behind to the front. */
async function cardsInAir(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  await page.click('[data-testid=enter-vr]');
  await page.waitForFunction(() => window.netnote.world.visibilityState.value !== 'non-immersive', null, { timeout: 20000 });
  await page.evaluate(() => {
    window.IWER_DEVICE.controlMode = 'programmatic';
    window.IWER_DEVICE.primaryInputMode = 'hand';
  });
  await page.waitForTimeout(800);
  // the reading card comes out to the right of where you look NOW (turned 40° to the left here)
  const read = await page.evaluate(async () => {
    const { app, world } = window.netnote;
    const t = (40 * Math.PI) / 360;
    window.IWER_DEVICE.quaternion.set(0, Math.sin(t), 0, Math.cos(t));
    await new Promise((res) => setTimeout(res, 300));
    app.select('Walking.md');
    await new Promise((res) => setTimeout(res, 1600));
    const c = app.cards.find((x) => x.path === 'Walking.md');
    const eye = world.camera.getWorldPosition(c.mesh.position.clone());
    const fwd = world.camera.getWorldDirection(c.mesh.position.clone()).setY(0).normalize();
    const d = c.mesh.position.clone().sub(eye);
    const flat = Math.hypot(d.x, d.z);
    // degrees to the right of where you look, degrees below the eyes, metres away
    const right = (Math.atan2(fwd.x * d.z - fwd.z * d.x, fwd.x * d.x + fwd.z * d.z) * 180) / Math.PI;
    const out = { right, below: (Math.atan2(-d.y, flat) * 180) / Math.PI, dist: flat, shown: !!c };
    app.closeCard(c);
    window.IWER_DEVICE.quaternion.set(0, 0, 0, 1);
    await new Promise((res) => setTimeout(res, 300));
    return out;
  });
  check(
    'a note opens in a card to the right of where you look now (15–30°), a little below your eyes, at reading distance',
    read.shown && read.right > 15 && read.right < 30 && read.below > 4 && read.below < 14 && read.dist > 0.9 && read.dist < 1.3,
    JSON.stringify(read),
  );
  // a card opened by pinching a star that comes out touching a card already there goes onto it (a deck)
  const drawn = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const V = app.home.position.constructor;
    app.select('Sleep.md');
    await wait(500);
    const a = app.cards.find((c) => c.path === 'Sleep.md');
    a.mesh.position.add(new V(0.12, 0.08, 0)); // kept a little off where the reading card comes out
    app.moved.add(a);
    app.placeCard(a);
    await wait(300);
    app.select('Memory.md');
    await wait(1800);
    const b = app.cards.find((c) => c.path === 'Memory.md');
    const out = {
      to: app.activeSnap?.other === a,
      kind: app.activeSnap?.kind,
      deck: app.decks.of(b)?.cards.map((c) => c.path),
      front: +b.mesh.position.distanceTo(app.decks.of(b)?.base.p ?? a.mesh.position).toFixed(3),
      turn: +b.mesh.quaternion.angleTo(a.mesh.quaternion).toFixed(3),
    };
    app.closeCard(b);
    app.closeCard(a);
    await wait(300);
    return out;
  });
  check(
    'a note opened touching a card already out goes onto it once it has come out: a deck, the new one in front',
    drawn.to && drawn.kind === 'stack' && drawn.deck?.join() === 'Memory.md,Sleep.md' && drawn.front < 0.01 && drawn.turn < 0.02,
    JSON.stringify(drawn),
  );
  const r = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const open = async (path) => {
      app.select(path);
      await wait(400);
      return app.cards.find((c) => c.path === path);
    };
    const V = app.home.position.constructor;
    // in the frame of card `o` (x right, y up, z towards you)
    const local = (o, p) => p.clone().sub(o.mesh.position).applyQuaternion(o.mesh.quaternion.clone().invert());
    const place = (c, o, x, y, z) => {
      c.mesh.position.copy(new V(x, y, z).applyQuaternion(o.mesh.quaternion).add(o.mesh.position));
      app.moved.add(c);
      app.placeCard(c);
    };
    const a = await open('Sleep.md');
    a.mesh.position.add(new V(0, 0.1, 0));
    app.moved.add(a);
    app.placeCard(a); // let go somewhere: it stays
    const b = await open('Memory.md');
    const kept = app.cards.includes(a) && a !== b;
    place(b, a, a.widthM + 0.1, 0.03, 0.08); // let go beside it, a gap between them
    await wait(650);
    const pulling = app.decks.of(b) ? 1 : 0;
    const side = local(a, b.mesh.position);
    const sameTurn = b.mesh.quaternion.angleTo(a.mesh.quaternion);
    // two more let go right over A: a deck, the last one in front
    const c = await open('Caffeine.md');
    place(c, a, 0.04, -0.03, 0.05);
    const d = await open('Habits.md');
    place(d, a, -0.02, 0.02, 0.06);
    await wait(900);
    const deck = app.decks.of(a)?.cards.map((x) => x.path);
    const behind = local(d, a.mesh.position);
    const dimmed = a.mesh.material.opacity;
    const aScale = a.mesh.scale.x;
    // the cards behind are blurred (a blurred copy of the card on the panel), the front one is not
    const blurOf = (x) => x.blurred && x.mesh.material.map.image !== x.canvas;
    const blur = { behind: blurOf(a) && blurOf(c), front: blurOf(d) };
    // a button on a card behind does nothing (only bringing it to the front does)
    app.onCard(c, 'close');
    const stillOpen = app.cards.includes(c);
    // bring A (at the back) to the front: drawn up out of the deck, then down in front
    const slotY = local(d, a.mesh.position).y;
    app.bringToFront(a);
    // early in the move, where it passes in front (the clock is set there, so a slow test browser
    // cannot miss the moment)
    const tw = app.cardTween.get(a);
    tw.t0 = performance.now() - 60;
    app.updateDecks(0, false);
    const tNow = (performance.now() - tw.t0) / 420;
    const midY = local(d, a.mesh.position).y;
    const base = app.decks.of(a).base;
    const midZ = a.mesh.position.clone().sub(base.p).applyQuaternion(base.q.clone().invert()).z;
    const midBlur = blurOf(a);
    await wait(900);
    const after = app.decks.of(a)?.cards.map((x) => x.path);
    const front = app.decks.of(a).base.p.distanceTo(a.mesh.position);
    const dBehind = local(a, d.mesh.position);
    const blurAfter = { a: blurOf(a), d: blurOf(d) };
    return {
      blur,
      midZ,
      midBlur,
      blurAfter,
      kept,
      pulling,
      side: [side.x, side.y, side.z],
      sameTurn,
      w: a.widthM,
      h: a.heightM,
      deck,
      behind: [behind.y, behind.z],
      dimmed,
      aScale,
      stillOpen,
      slotY,
      midY,
      tNow,
      after,
      front,
      dBehind: [dBehind.y, dBehind.z],
      selected: app.graph.selected,
    };
  });
  check('a card let go in the air stays, and the next note opens in a new card', r.kept, JSON.stringify(r.kept));
  check(
    'let go beside another card with a gap between them, it stays just where it was let go (no deck)',
    r.pulling === 0 && Math.abs(r.side[0] - (r.w + 0.1)) < 0.01 && Math.abs(r.side[1] - 0.03) < 0.01,
    JSON.stringify({ pulling: r.pulling, side: r.side, turn: r.sameTurn }),
  );
  check(
    'let go over a card, it goes on a deck: front one clear, the ones behind step back and up (their titles show), smaller and dimmer',
    r.deck?.join() === 'Habits.md,Caffeine.md,Sleep.md' && r.behind[0] > 0.05 && r.behind[1] < -0.04 && r.aScale < 0.97 && r.dimmed < 0.8,
    JSON.stringify({ deck: r.deck, behind: r.behind, scale: r.aScale, dim: r.dimmed }),
  );
  check('a button on a card behind in a deck does nothing', r.stillOpen);
  check('the cards behind in a deck are blurred, the front one is sharp', r.blur.behind && !r.blur.front, JSON.stringify(r.blur));
  check(
    'picking a card behind: it glides forward into the front place (no lift, a little in front of the deck, sharp at once); the front one settles back, blurred',
    r.midY <= r.slotY + 0.002 &&
      r.midY > -0.002 &&
      r.midZ > 0.01 &&
      !r.midBlur &&
      !r.blurAfter.a &&
      r.blurAfter.d &&
      r.after?.join() === 'Sleep.md,Habits.md,Caffeine.md' &&
      r.front < 0.005 &&
      r.dBehind[0] > 0.02 &&
      r.dBehind[1] < -0.02 &&
      r.selected === 'Sleep.md',
    JSON.stringify({
      h: r.h,
      slotY: r.slotY,
      midY: r.midY,
      midZ: r.midZ,
      midBlur: r.midBlur,
      blurAfter: r.blurAfter,
      tNow: r.tNow,
      after: r.after,
      front: r.front,
      dBehind: r.dBehind,
      selected: r.selected,
    }),
  );
  // with the hand: point at the title strip that shows of the card at the back, and pinch
  const strip = await page.evaluate(() => {
    const { app } = window.netnote;
    const c = app.decks.decks[0].cards[2];
    const target = c.mesh.localToWorld(c.mesh.position.clone().set(0, c.heightM / 2 - 0.012, 0));
    const V = target.constructor;
    const Q = c.mesh.quaternion.constructor;
    const hand = window.IWER_DEVICE.hands.right;
    const from = new V(0.15, 1.35, -0.25);
    hand.position.set(from.x, from.y, from.z);
    const q = new Q().setFromUnitVectors(new V(0, 0, -1), target.clone().sub(from).normalize());
    hand.quaternion.set(q.x, q.y, q.z, q.w);
    return { path: c.path };
  });
  await page.waitForTimeout(400);
  await pinch(page, 1);
  await page.waitForTimeout(150);
  await pinch(page, 0);
  await page.waitForTimeout(900);
  const clicked = await page.evaluate(() => window.netnote.app.decks.decks[0]?.cards.map((x) => x.path));
  check(
    'clicking the title strip of a card at the back brings it to the front',
    clicked?.[0] === strip.path && clicked.length === 3,
    JSON.stringify({ strip, clicked }),
  );
  // a deck of two or more has a bar under it: pinch it and move, and the whole deck comes along
  const barInfo = await page.evaluate(() => {
    const { app } = window.netnote;
    const d = app.decks.decks[0];
    const it = app.deckBars.find((x) => x.deck === d);
    const bar = it?.bar.group;
    if (!bar) return { bar: false };
    const local = bar.position.clone().sub(d.base.p).applyQuaternion(d.base.q.clone().invert());
    return { bar: bar.visible, below: local.y, h: d.cards[0].heightM, base: d.base.p.toArray(), at: bar.position.toArray() };
  });
  check(
    'a deck has a bar under it (just below its front panel)',
    barInfo.bar && barInfo.below < -barInfo.h / 2 && barInfo.below > -barInfo.h / 2 - 0.12,
    JSON.stringify(barInfo),
  );
  await page.evaluate(() => {
    const { app } = window.netnote;
    const V = app.home.position.constructor;
    const Q = app.graph.root.quaternion.constructor;
    const target = new V(...app.deckBars[0].bar.group.position.toArray());
    const hand = window.IWER_DEVICE.hands.right;
    const from = new V(0.15, 1.2, -0.2);
    hand.position.set(from.x, from.y, from.z);
    const q = new Q().setFromUnitVectors(new V(0, 0, -1), target.clone().sub(from).normalize());
    hand.quaternion.set(q.x, q.y, q.z, q.w);
  });
  await page.waitForTimeout(400);
  const base0 = await page.evaluate(() => window.netnote.app.decks.decks[0].base.p.toArray());
  await pinch(page, 1);
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    const hand = window.IWER_DEVICE.hands.right;
    for (let i = 1; i <= 8; i++) {
      hand.position.set(0.15 + i * 0.03, 1.2 + i * 0.01, -0.2);
      await new Promise((r) => setTimeout(r, 70));
    }
  });
  await pinch(page, 0);
  await page.waitForTimeout(700);
  const moved = await page.evaluate((b0) => {
    const { app } = window.netnote;
    const d = app.decks.decks[0];
    const V = d.base.p.constructor;
    const front = d.cards[0];
    return { by: d.base.p.distanceTo(new V(...b0)), n: d.cards.length, follow: front.mesh.position.distanceTo(d.base.p) };
  }, base0);
  check(
    'dragging the bar under a deck moves the whole deck (its panels follow)',
    moved.by > 0.12 && moved.n === 3 && moved.follow < 0.02,
    JSON.stringify(moved),
  );
  // a flick at a stack takes the card on top first
  const gone = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const deck = app.decks.decks[0];
    const before = deck.cards.map((c) => c.path);
    const V = deck.base.p.constructor;
    // aimed at a card behind (its strip), from in front
    const behind = deck.cards[1];
    const aimAt = behind.mesh.position.clone();
    const from = new V(0, 1.3, -0.3);
    const flicked = app.flickAway(from, aimAt.clone().sub(from).normalize());
    await wait(100);
    const left = app.decks.of(behind)?.cards.map((c) => c.path) ?? [behind.path];
    return { before, flicked, left, homed: app.flickHomed };
  });
  check(
    'a flick at a stack of cards blows away the one on top first, even aimed at one behind (its light then goes back into its star)',
    gone.flicked === gone.before[0] && gone.left.length === gone.before.length - 1 && !gone.left.includes(gone.flicked) && gone.homed === gone.flicked,
    JSON.stringify(gone),
  );
  // one hand closes on the stack (a fist), carries it, and throws it away: crushed into light, gone
  const thrown = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    // a stack of two again (what the flick left, plus one more on top)
    const under = app.cards.find((c) => c.path === 'Caffeine.md') ?? app.cards.find((c) => !app.onWall.has(c));
    app.select('Walking.md');
    await wait(400);
    const w = app.cards.find((c) => c.path === 'Walking.md');
    w.mesh.position.copy(under.mesh.position);
    app.moved.add(w);
    app.placeCard(w);
    await wait(500);
    const deck = app.decks.of(w);
    const names = deck?.cards.map((c) => c.path) ?? [];
    const panels = [...(deck?.cards ?? [])];
    const hand = window.IWER_DEVICE.hands.right;
    const V = deck.base.p.constructor;
    // the hand down in front of you, its ray pointing at the stack (no need to reach it)
    const Q = deck.base.q.constructor;
    const from = new V(0.15, 1.2, -0.25);
    hand.position.set(from.x, from.y, from.z);
    const q = new Q().setFromUnitVectors(new V(0, 0, -1), deck.base.p.clone().sub(from).normalize());
    hand.quaternion.set(q.x, q.y, q.z, q.w);
    await wait(400);
    const far = deck.base.p.distanceTo(from);
    app.fistOverride = { left: false, right: true };
    // a fist only takes hold once held a moment (a flick's wind-up, the thumb holding a finger back, is
    // quicker); meanwhile the stack it points at lights up, and the fist has no ray (it clicks nothing)
    await wait(120);
    const early = !!app.grab;
    const hover = app.grabHover.length;
    // (the ray goes on the next frame the fist is seen; the emulator draws few)
    let noRayYet = app.rayHidden.right;
    for (const t0 = performance.now(); !noRayYet && !app.grab && performance.now() - t0 < 300;) {
      await wait(20);
      noRayYet = app.rayHidden.right;
    }
    await wait(450);
    const held = !!app.grab && app.grab.panels.length === names.length;
    // and it shows it is held: squeezed smaller, a ring of light round the fist
    const look = {
      squeeze: +app.grabSqueeze.toFixed(2),
      glow: app.grabRings[1].visible,
      scale: +panels[0].mesh.scale.x.toFixed(2),
      noRay: app.rayHidden.right && noRayYet,
      far: +far.toFixed(2),
    };
    // carried: the stack comes along with the hand
    const b0 = deck.base.p.clone();
    hand.position.set(hand.position.x, hand.position.y + 0.08, hand.position.z);
    await wait(200);
    const carried = deck.base.p.distanceTo(b0);
    // and thrown: a quick swing to the side, then the hand opens. (The emulator draws a few frames a
    // second and eases its hands, so the swing it sees is slow: the last fifth of a second of the hand's
    // path is given as the swing a real hand makes, 2 m/s to the right.)
    const at = app.fists.right.at.clone();
    const now = performance.now();
    app.grab.trail = [0.2, 0.15, 0.1].map((s) => ({ t: now - s * 1000, p: at.clone().add(new V(-2 * s, 0, 0)) })).concat([{ t: now, p: at.clone() }]);
    app.crushHomed = [];
    app.fistOverride = { left: false, right: false };
    await wait(40);
    const crushing = app.crushed.size + panels.filter((c) => !c.mesh.visible).length;
    await wait(300);
    const burst = app.shatter.busy;
    await wait(600);
    const left = names.filter((p) => app.cards.some((c) => c.path === p));
    const homed = [...app.crushHomed].sort().join();
    app.fistOverride = null;
    await wait(200);
    const gate = app.gestureGate.right.noFlickUntil > now && !app.rayHidden.right;
    return { gate, names, hover, early, held, look, carried, crushing, burst, left, homed, letGo: app.lastLetGo };
  });
  check(
    'a fist with its ray on a stack (from afar) lights its edges and loses its ray; held 0.3 s it takes the stack, visibly (squeezed, light where it was taken), and the stack comes along, further than the hand moved (it is further off)',
    thrown.names.length >= 2 &&
      thrown.hover === thrown.names.length &&
      !thrown.early &&
      thrown.held &&
      thrown.look.noRay &&
      thrown.look.far > 0.5 &&
      thrown.look.squeeze < 0.97 &&
      thrown.look.glow &&
      thrown.look.scale < 0.97 &&
      thrown.carried > 0.1,
    JSON.stringify(thrown),
  );
  check(
    'thrown away, every panel in the stack breaks into points of light flung along the throw that then fly back each into its own star, and all of them close (the hand opening is not taken for a flick; the ray comes back)',
    thrown.gate && thrown.crushing === thrown.names.length && thrown.burst && thrown.left.length === 0 && thrown.homed === [...thrown.names].sort().join(),
    JSON.stringify(thrown),
  );
  // piles on the wall: let a card go right on top of one hanging there, then another
  const pile = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    for (const c of [...app.cards]) app.closeCard(c);
    await wait(300);
    const open = async (path) => {
      app.select(path);
      await wait(400);
      return app.cards.find((c) => c.path === path && !app.onWall.has(c));
    };
    const x = await open('Sleep.md');
    app.putOnWall(x);
    await wait(300);
    const spot = app.onWall.get(x);
    const g = app.wallGeo;
    const dropOn = async (path, daz, dh) => {
      const c = await open(path);
      const pose = g.pose(app.wall.origin, app.wall.yaw, { az: spot.az + daz, h: spot.h + dh });
      c.mesh.position.set(pose.x, pose.y, pose.z);
      app.dropCard(c);
      return c;
    };
    const y = await dropOn('Memory.md', 1.5, 0.03);
    const z = await dropOn('Caffeine.md', -1, -0.02);
    await wait(1200);
    const order = app.wallPiles.of(x)?.cards.map((c) => c.path);
    const where = (c) => app.locateOnWall(c.mesh.position);
    // stacked like a deck in the air: the top card in front and clear, the ones behind higher (their
    // title strips show), nearer the wall, smaller, dimmer and blurred
    const blurOf = (c) => c.blurred && c.mesh.material.map.image !== c.canvas;
    const fan = [z, y, x].map((c) => ({
      az: where(c).az,
      r: where(c).r,
      top: c.mesh.position.y + (c.heightM * c.mesh.scale.y) / 2,
      scale: c.mesh.scale.x,
      dim: c.mesh.material.opacity,
      blur: blurOf(c),
      up: new c.mesh.position.constructor(0, 1, 0).applyQuaternion(c.mesh.quaternion).y,
    }));
    const sameSpot = [y, z].every((c) => app.onWall.get(c).az === spot.az && app.onWall.get(c).h === spot.h);
    const chip = app.pileChips.find((k) => k.mesh.visible);
    const chipLabel = chip ? { count: chip.count, open: chip.open } : null;
    // a button on a folded pile card does nothing
    app.onCard(z, 'wall');
    const stillOnWall = app.onWall.has(z);
    // point the hand at the top card of the pile and pinch: the pile spreads out
    const target = z.mesh.position.clone();
    const V = target.constructor;
    const Q = z.mesh.quaternion.constructor;
    const hand = window.IWER_DEVICE.hands.right;
    const from = new V(-0.1, 1.35, -0.2);
    hand.position.set(from.x, from.y, from.z);
    const q = new Q().setFromUnitVectors(new V(0, 0, -1), target.clone().sub(from).normalize());
    hand.quaternion.set(q.x, q.y, q.z, q.w);
    return { order, fan, sameSpot, chipLabel, stillOnWall, cw: g.cw, R: g.radius };
  });
  check(
    'let go right on a card on the wall, it goes on a pile with it (top card last let go), all at one spot',
    pile.order?.join() === 'Caffeine.md,Memory.md,Sleep.md' && pile.sameSpot,
    JSON.stringify(pile),
  );
  check(
    'a pile on the wall stacks like a deck in the air: top card clear in front, the ones behind stepped up (titles show), smaller, dimmer, blurred; a tab says how many',
    pile.fan.every((f) => Math.abs(f.az - pile.fan[0].az) < 0.5 && f.up > 0.97) &&
      pile.fan[1].top > pile.fan[0].top + 0.015 &&
      pile.fan[2].top > pile.fan[1].top + 0.015 &&
      pile.fan[0].r < pile.fan[1].r &&
      pile.fan[1].r < pile.fan[2].r &&
      pile.fan[1].scale < pile.fan[0].scale &&
      pile.fan[1].dim < 0.85 &&
      !pile.fan[0].blur &&
      pile.fan[1].blur &&
      pile.fan[2].blur &&
      pile.chipLabel?.count === 3 &&
      !pile.chipLabel.open &&
      pile.stillOnWall,
    JSON.stringify(pile.fan) + JSON.stringify(pile.chipLabel),
  );
  await page.waitForTimeout(400);
  await pinch(page, 1);
  await page.waitForTimeout(150);
  await pinch(page, 0);
  await page.waitForTimeout(1200);
  const spread = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    window.IWER_DEVICE.hands.right.position.set(0.3, 0.9, 0);
    const cards = app.wallPiles.decks[0]?.cards ?? [];
    const where = (c) => app.locateOnWall(c.mesh.position);
    const row = cards.map((c) => ({ az: where(c).az, r: where(c).r, up: new c.mesh.position.constructor(0, 1, 0).applyQuaternion(c.mesh.quaternion).y }));
    const isOpen = cards.length > 0 && !app.pileFolded(cards[0]);
    const chip = app.pileChips.find((k) => k.mesh.visible);
    const chipOpen = chip?.open;
    // the tab folds it back
    chip.repaint();
    const c = chip.regionCenter('toggle');
    chip.clickAt(c.x, c.y);
    await wait(1000);
    const folded = cards.length > 0 && app.pileFolded(cards[0]);
    const foldedAz = cards.map((c) => where(c).az);
    // saved with the wall, top card first at one spot, and hung again as the same pile
    app.wallChanged();
    const saved = app.walls[app.wallIdx].cards.map((c) => `${c.path}@${c.az},${c.h}`);
    app.openWall(app.wallIdx);
    await wait(300);
    const again = app.wallPiles.decks[0]?.cards.map((c) => c.path);
    // spread it and pull one card off: it leaves the pile
    const top = app.wallPiles.decks[0].cards[0];
    app.spreadPile(top);
    await wait(700);
    const mid = app.wallPiles.decks[0].cards[1];
    const p = mid.mesh.position.clone();
    mid.mesh.position.set(p.x * 0.3, p.y, p.z * 0.3); // carried well away from the wall
    app.dropCard(mid);
    const left = app.wallPiles.decks[0]?.cards.map((c) => c.path);
    return { row, isOpen, chipOpen, folded, foldedAz, saved, again, left, out: mid.path };
  });
  const gap = (a, b) => ((Math.abs(a - b) * Math.PI) / 180) * pile.R;
  check(
    'pinching a folded pile spreads it into a row: side by side without overlapping, upright, off the wall; the tab now folds it',
    spread.isOpen &&
      spread.row.length === 3 &&
      gap(spread.row[0].az, spread.row[1].az) > pile.cw &&
      gap(spread.row[1].az, spread.row[2].az) > pile.cw &&
      spread.row.every((c) => c.up > 0.97 && c.r < pile.R - 0.05) &&
      spread.chipOpen === true,
    JSON.stringify(spread.row) + ' open ' + spread.isOpen + ' chip ' + spread.chipOpen,
  );
  check(
    'the tab stacks the pile again; the pile is saved with the wall and hangs again as the same pile',
    spread.folded &&
      gap(spread.foldedAz[0], spread.foldedAz[1]) < 0.01 &&
      spread.saved.length === 3 &&
      new Set(spread.saved.map((s) => s.split('@')[1])).size === 1 &&
      spread.saved[0].startsWith('Caffeine.md') &&
      spread.again?.join() === 'Caffeine.md,Memory.md,Sleep.md',
    JSON.stringify({ folded: spread.folded, saved: spread.saved, again: spread.again }),
  );
  check(
    'a card pulled off a spread pile leaves it',
    spread.left?.join() === 'Caffeine.md,Sleep.md' && spread.out === 'Memory.md',
    JSON.stringify({ left: spread.left, out: spread.out }),
  );
  check('no page errors (cards in the air)', errors.length === 0, errors[0]);
  await ctx.close();
}

/** Pictures and PDFs: in the sample, drawn in a note's card, and opened on their own panel. */
async function media(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  const lib = await page.evaluate(() => {
    const v = window.netnote.library.vault;
    return { files: [...v.attachments.keys()].sort(), note: v.notes.has('Spacing and sleep notes.md') };
  });
  check(
    'the sample library comes with pictures, a PDF and a note that embeds them',
    lib.note && lib.files.join() === 'Spacing and sleep.pdf,images/forgetting-curve.png,images/sleep-cycle.png',
    JSON.stringify(lib),
  );
  await page.click('[data-testid=enter-vr]');
  await page.waitForFunction(() => window.netnote.world.visibilityState.value !== 'non-immersive', null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const card = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    app.select('Spacing and sleep notes.md');
    const c = app.cards.find((x) => x.path === 'Spacing and sleep notes.md');
    // pictures load, and the PDF's first page is rendered (pdf.js)
    for (let i = 0; i < 60; i++) {
      const items = ['images/forgetting-curve.png', 'images/sleep-cycle.png', 'Spacing and sleep.pdf'].map((p) =>
        app.media.get(p, p.endsWith('.pdf') ? 'pdf' : 'image'),
      );
      if (items.every((m) => m.image || m.failed)) break;
      await wait(150);
    }
    c.repaint();
    const embeds = c.lines.filter((l) => l.kind === 'embed').map((l) => ({ target: l.pieces[0].target, w: Math.round(l.pieces[0].w), h: l.h }));
    const img = app.media.get('images/forgetting-curve.png', 'image');
    const pdf = app.media.get('Spacing and sleep.pdf', 'pdf');
    // the picture is really painted on the card: sample a pixel inside it (not the plain panel)
    const line = c.lines.find((l) => l.kind === 'embed' && l.pieces[0].target === 'forgetting-curve.png');
    return {
      embeds,
      img: { w: img.image?.naturalWidth, aspect: img.aspect },
      pdf: { pages: pdf.pages, first: !!pdf.image },
      noBang: !c.lines.some((l) => l.pieces.some((p) => p.text.includes('!['))),
      line: !!line,
    };
  });
  check(
    "a note's card draws the pictures it embeds (both ways of writing it) and the first page of an embedded PDF",
    card.embeds.length === 3 &&
      card.embeds.every((e) => e.h > 150) &&
      card.img.w === 900 &&
      Math.abs(card.img.aspect - 520 / 900) < 0.01 &&
      card.pdf.pages === 3 &&
      card.pdf.first &&
      card.noBang,
    JSON.stringify(card),
  );
  const view = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const c = app.cards.find((x) => x.path === 'Spacing and sleep notes.md');
    // pinch the embedded PDF on the card: it opens on the viewer
    app.onCard(c, 'link', 'Spacing and sleep.pdf');
    for (let i = 0; i < 40 && !app.viewer.model?.image; i++) await wait(100);
    const opened = { visible: app.viewer.mesh.visible, path: app.viewer.path, pages: app.viewer.model?.pages, page: app.viewer.model?.page };
    app.onViewer('next');
    for (let i = 0; i < 40 && !(app.viewer.model.page === 2 && app.viewer.model.image); i++) await wait(100);
    const second = { page: app.viewer.model.page, image: !!app.viewer.model.image };
    app.onViewer('next');
    app.onViewer('next'); // past the last page: stays on 3
    for (let i = 0; i < 40 && !app.viewer.model.image; i++) await wait(100);
    const last = app.viewer.model.page;
    // a picture's star in the web opens it too
    app.select('images/sleep-cycle.png');
    for (let i = 0; i < 40 && !app.viewer.model?.image; i++) await wait(100);
    const pic = { path: app.viewer.path, kind: app.viewer.model.kind, frame: !!app.viewer.frame, selected: app.graph.selected };
    app.onViewer('close');
    return { opened, second, last, pic, closed: !app.viewer.mesh.visible };
  });
  check(
    'pinching an embedded PDF opens it on its own panel; ▶ turns the pages (and stops at the last)',
    view.opened.visible &&
      view.opened.path === 'Spacing and sleep.pdf' &&
      view.opened.pages === 3 &&
      view.second.page === 2 &&
      view.second.image &&
      view.last === 3,
    JSON.stringify(view),
  );
  check(
    'a picture opens from its star in the web; × closes the panel',
    view.pic.path === 'images/sleep-cycle.png' && view.pic.frame && view.closed,
    JSON.stringify(view.pic),
  );
  // closing the card leaves the web with no focus; a pinch on empty space unfocuses too
  const focus = await page.evaluate(async () => {
    const { app } = window.netnote;
    app.select('Sleep.md');
    await new Promise((res) => setTimeout(res, 400));
    app.select('Memory.md');
    await new Promise((res) => setTimeout(res, 400));
    const c = app.cards.find((x) => x.path === 'Memory.md');
    app.closeCard(c);
    const afterClose = app.graph.selected;
    app.graph.setSelected('Sleep.md');
    app.unfocus();
    return { afterClose, afterUnfocus: app.graph.selected };
  });
  check(
    'closing a card leaves the web with no note in focus (it does not jump to another one); unfocus clears it',
    focus.afterClose === null && focus.afterUnfocus === null,
    JSON.stringify(focus),
  );
  // pictures and PDFs stack like note cards: a kept panel, and the next file opening touching it
  const vstack = await page.evaluate(async () => {
    const { app } = window.netnote;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // a clear space first (cards and panels from before would be stacked onto too)
    for (const c of [...app.cards]) app.closeCard(c);
    for (const v of [...app.viewers]) app.onViewer('close', v);
    await wait(200);
    app.openFile('images/sleep-cycle.png');
    await wait(300);
    const first = app.viewer;
    first.mesh.position.x += 0.1; // moved a little and let go: kept there
    app.moved.add(first);
    app.placeCard(first);
    app.openFile('Spacing and sleep.pdf');
    await wait(500);
    const second = app.viewer;
    const deck = app.decks.of(second);
    const out = {
      two: first !== second && first.mesh.visible && second.mesh.visible,
      deck: deck ? deck.cards.map((v) => v.model?.path) : null,
      bar: !!app.deckBars.find((b) => b.deck === deck)?.bar.target,
    };
    app.onViewer('close', second);
    app.onViewer('close', first);
    await wait(200);
    out.closed = app.viewers.filter((v) => v.mesh.visible).length;
    out.spare = app.viewers.length;
    return out;
  });
  check(
    'a picture or PDF panel opened touching one already out goes onto it: a deck with its bar (several can be open)',
    vstack.two && vstack.deck?.join() === 'Spacing and sleep.pdf,images/sleep-cycle.png' && vstack.bar && vstack.closed === 0 && vstack.spare === 1,
    JSON.stringify(vstack),
  );
  // while a PDF loads, its panel plays an animation (repainted frame after frame), not a still word
  const anim = await page.evaluate(async () => {
    const { app } = window.netnote;
    const v = app.viewer;
    v.set({ path: 'slow.pdf', name: 'slow.pdf', kind: 'pdf', page: 1, pages: 0, image: null });
    v.mesh.visible = true;
    const snap = () => v.canvas.getContext('2d').getImageData(0, 150, v.canvas.width, 900).data;
    const diff = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 16) if (Math.abs(a[i] - b[i]) > 8) n++;
      return n;
    };
    await new Promise((res) => setTimeout(res, 300));
    const a = snap();
    await new Promise((res) => setTimeout(res, 350));
    const b = snap();
    const loading = v.loading;
    v.mesh.visible = false;
    return { loading, changed: diff(a, b) };
  });
  check('a loading PDF animates on its panel', anim.loading && anim.changed > 50, JSON.stringify(anim));
  // and it shows how far it has got: what it is doing and a percentage that climbs, gone once the page is up
  const prog = await page.evaluate(async () => {
    const { app } = window.netnote;
    const path = 'Spacing and sleep.pdf';
    app.media.clear();
    const seen = [];
    let done = false;
    const pg = app.media.page(path, 1).then((c) => {
      done = !!c;
    });
    while (!done && seen.length < 2000) {
      const g = app.media.progress(path, 1);
      if (g) seen.push([g.stage, +g.p.toFixed(3)]);
      await new Promise((res) => setTimeout(res, 5));
    }
    await pg;
    const stages = [...new Set(seen.map((x) => x[0]))];
    const ps = seen.map((x) => x[1]);
    const rising = ps.every((p, i) => i === 0 || p >= ps[i - 1] - 1e-6);
    return { stages, first: ps[0], last: ps[ps.length - 1], rising, after: app.media.progress(path, 1), done };
  });
  check(
    'a loading PDF shows its progress: the step it is on and a percentage that only climbs, gone once its page is drawn',
    prog.done && prog.stages.includes('render') && prog.stages.length >= 2 && prog.rising && prog.last > prog.first && prog.after === null,
    JSON.stringify(prog),
  );
  check('no page errors (pictures and PDFs)', errors.length === 0, errors[0]);
  await ctx.close();
}

async function insights(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  await page.evaluate(() => window.netnote.app.onDock('topics'));
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    const p = window.netnote.app.insightsPanel;
    p.repaint();
    return { open: window.netnote.app.state.insights, counts: p.counts, first: p.rows[0]?.key };
  });
  check('the insights panel opens from the menu', info.open);
  check(
    'it finds hidden links, questions, unwritten and drifting notes',
    ['links', 'questions', 'wanted', 'drifting'].every((k) => info.counts[k] > 0),
    JSON.stringify(info.counts),
  );
  const before = info.counts.links;
  await page.evaluate((k) => {
    const p = window.netnote.app.insightsPanel;
    const c = p.regionCenter('dismiss', k);
    p.clickAt(c.x, c.y);
    p.repaint();
  }, info.first);
  const after = await page.evaluate(() => window.netnote.app.insightsPanel.counts.links);
  check('"not related" hides a suggestion', after === before - 1, `${before} → ${after}`);
  const linkedKey = await page.evaluate(() => {
    const p = window.netnote.app.insightsPanel;
    const k = p.rows[0].key;
    const c = p.regionCenter('link', k);
    p.clickAt(c.x, c.y);
    return k;
  });
  await page.waitForTimeout(300);
  check('"connect" on a hidden link asks why', (await state(page)).composer);
  await page.evaluate(() => window.netnote.app.onComposer('cancel')); // skip the reason: link without one
  await page.waitForTimeout(600);
  const still = await page.evaluate((k) => window.netnote.app.insightsPanel.rows.some((r) => r.key === k), linkedKey);
  check('a connected suggestion leaves the list', !still);
  check('no page errors (insights)', errors.length === 0, errors[0]);
  await ctx.close();
}

async function editing(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  const press = (id) =>
    page.evaluate((id) => {
      const c = window.netnote.app.cards[0];
      c.repaint();
      const r = c.regionCenter(id);
      c.clickAt(r.x, r.y);
    }, id);
  await page.evaluate(() => window.netnote.app.select('Habit loop.md'));
  // every action on a card has its button (none pushed off the top row)
  const buttons = await page.evaluate(() => {
    const c = window.netnote.app.cards[0];
    c.repaint();
    return ['append', 'pin', 'wall', 'delete', 'rename', 'path', 'edit'].filter((id) => !c.regionCenter(id));
  });
  check('a card shows all its buttons: Add, Edit, Pin, To wall, Delete, Rename, Path to…', buttons.length === 0, JSON.stringify(buttons));
  await press('rename');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.netnote.app.input.clear());
  await page.keyboard.type('Cue routine reward');
  await page.evaluate(() => window.netnote.app.onComposer('save'));
  await page.waitForTimeout(700);
  await page.waitForFunction(() => window.netnote.app.cards[0]?.path === 'Cue routine reward.md', null, { timeout: 4000 }).catch(() => undefined);
  const r = await page.evaluate(() => {
    const v = window.netnote.library.vault;
    return {
      renamed: v.notes.has('Cue routine reward.md'),
      old: v.notes.has('Habit loop.md'),
      habits: v.notes.get('Habits.md').raw,
      card: window.netnote.app.cards[0].path,
    };
  });
  check('renaming a note in the headset updates every link to it', r.renamed && !r.old && r.habits.includes('[[Cue routine reward]]'));
  check('the open card follows the renamed note', r.card === 'Cue routine reward.md', r.card);
  await press('delete');
  const asked = await page.evaluate(() => window.netnote.library.vault.notes.has('Cue routine reward.md'));
  await press('delete');
  await page.waitForFunction(() => window.netnote.app.state.cards.length === 0, null, { timeout: 3000 }).catch(() => undefined);
  const gone = await page.evaluate(() => !window.netnote.library.vault.notes.has('Cue routine reward.md') && window.netnote.app.state.cards.length === 0);
  check('delete asks once, then deletes and closes the card', asked && gone);
  check('no page errors (editing)', errors.length === 0, errors[0]);
  await ctx.close();
}

/** Mixed reality with a synthetic room: a desk in front of you and a wall on your left. */
async function mixedReality(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.text().includes('frame error') && errors.push(m.text()));
  await ready(page);
  await page.evaluate(() => {
    const pt = (x, z) => new DOMPointReadOnly(x, 0, z, 1);
    const rect = (w, h) => [pt(-w / 2, -h / 2), pt(w / 2, -h / 2), pt(w / 2, h / 2), pt(-w / 2, h / 2)];
    const s = Math.SQRT1_2;
    const planes = new Set([
      { transform: new XRRigidTransform({ x: 0, y: 0.85, z: -0.75 }, { x: 0, y: 0, z: 0, w: 1 }), polygon: rect(1.2, 0.7), semanticLabel: 'table' },
      { transform: new XRRigidTransform({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }), polygon: rect(5, 5), semanticLabel: 'floor' },
      { transform: new XRRigidTransform({ x: -1.5, y: 1.3, z: 0.3 }, { x: 0, y: 0, z: -s, w: s }), polygon: rect(2.4, 3.5), semanticLabel: 'wall' },
    ]);
    // the smallest synthetic environment IWER accepts: only planes, nothing drawn
    class RoomWithDesk {
      constructor() {
        this.version = 'test';
        this.planesVisible = this.boundingBoxesVisible = this.meshesVisible = false;
        this.canvas = document.createElement('canvas');
      }
      render() {}
      loadEnvironment() {}
      async loadDefaultEnvironment() {}
      get environmentCanvas() {
        return this.canvas;
      }
      get trackedPlanes() {
        return planes;
      }
      get trackedMeshes() {
        return new Set();
      }
      deleteAll() {}
      computeHitTestResults() {
        return [];
      }
      computeDepthBuffer() {
        return null;
      }
    }
    window.IWER_DEVICE.installSEM(RoomWithDesk);
  });
  await page.click('[data-testid=enter-ar]');
  await page.waitForFunction(() => window.netnote.app.room.table && window.netnote.app.room.wall, null, { timeout: 15000 }).catch(() => undefined);
  const r = await page.evaluate(() => {
    const { app, world } = window.netnote;
    const b = app.graph.root.position;
    return {
      blend: world.session?.environmentBlendMode,
      table: app.room.table,
      wall: app.room.wall,
      sky: app.env.group.visible,
      y: b.y,
      radius: app.wallGeo.radius,
      // where the graph's centre is from your eyes (degrees off your nose, metres away), and how far
      // the wall was turned from where you face
      ...(() => {
        const eye = world.camera.getWorldPosition(b.clone());
        const fwd = world.camera.getWorldDirection(b.clone()).setY(0).normalize();
        const c = app.graph.root.localToWorld(b.clone().set(0, 0, 0));
        const bb = app.positions ? [...app.positions.values()] : [];
        if (bb.length) {
          const m = bb.reduce((s, p) => s.add(new b.constructor(p.x, p.y, p.z)), new b.constructor()).divideScalar(bb.length);
          c.copy(app.graph.root.localToWorld(m));
        }
        const d = c.sub(eye);
        const ahead = (Math.atan2(fwd.x * d.z - fwd.z * d.x, fwd.x * d.x + fwd.z * d.z) * 180) / Math.PI;
        return { ahead, dist: Math.hypot(d.x, d.z), wallTurn: app.wall.yaw - app.home.yaw };
      })(),
    };
  });
  check('mixed reality shows your room (passthrough, no sky)', r.blend === 'alpha-blend' && !r.sky, r.blend);
  const handLook = await page.evaluate(() => window.netnote.app.handOutline);
  check('mixed reality: your real hands, no outline drawn around them (they still hide what is behind them)', handLook === false, String(handLook));
  check(
    'a real desk and wall are found, but the graph stays straight ahead and the wall on your left (they never overlap)',
    !!r.table && !!r.wall && Math.abs(r.ahead) < 12 && r.dist > 2 && Math.abs(r.radius - 1.3) < 0.01 && Math.abs(r.wallTurn) < 0.01,
    JSON.stringify({ ahead: r.ahead, dist: r.dist, radius: r.radius, wallTurn: r.wallTurn }),
  );

  // tap a star, then tap the card's × with the hand ray, several times: the loop must keep running
  await page.evaluate(() => {
    window.IWER_DEVICE.controlMode = 'programmatic';
    window.IWER_DEVICE.primaryInputMode = 'hand';
    const app = window.netnote.app;
    window.__frames = 0;
    const u = app.update.bind(app);
    app.update = (dt) => {
      window.__frames++;
      u(dt);
    };
  });
  const ids = await page.evaluate(() =>
    window.netnote.app.graph.nodes
      .filter((n) => !n.ghost && !n.file)
      .map((n) => n.id)
      .slice(0, 5),
  );
  let closed = 0;
  let stalled = false;
  for (const id of ids) {
    await page.evaluate((id) => window.netnote.app.select(id), id);
    // the card flies out of its star and settles on the shelf before you reach for its ×
    await page.waitForFunction(() => !window.netnote.app.turn && !window.netnote.app.materializer.busy, null, { timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const { app } = window.netnote;
      const c = app.cards[0];
      c.repaint();
      const r = c.regionCenter('close');
      const V = c.mesh.position.constructor;
      const Q = c.mesh.quaternion.constructor;
      const target = c.mesh.localToWorld(new V((r.x / c.pxW - 0.5) * c.widthM, (0.5 - r.y / c.pxH) * c.heightM, 0.002));
      const hand = window.IWER_DEVICE.hands.right;
      const from = new V(0.15, 1.35, -0.25);
      hand.position.set(from.x, from.y, from.z);
      const q = new Q().setFromUnitVectors(new V(0, 0, -1), target.clone().sub(from).normalize());
      hand.quaternion.set(q.x, q.y, q.z, q.w);
    });
    await page.waitForTimeout(200);
    const f0 = await page.evaluate(() => window.__frames);
    await pinch(page, 1);
    await page.waitForTimeout(250);
    await pinch(page, 0);
    await page.waitForTimeout(600);
    const f1 = await page.evaluate(() => window.__frames);
    if (f1 - f0 < 3) {
      stalled = true;
      break;
    }
    if ((await state(page)).cards.length === 0) closed++;
  }
  check(
    'tapping × on a card closes it, again and again, without freezing (mixed reality)',
    closed === ids.length && !stalled,
    `${closed}/${ids.length} closed${stalled ? ', render loop stopped' : ''}`,
  );
  check('no page errors (mixed reality)', errors.length === 0, errors[0]);
  await ctx.close();
}

/** Hands only: press the menu with a fingertip, the menu gesture, claps, fists. */
async function handsDirect(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page);
  await page.click('[data-testid=enter-vr]');
  await page.waitForFunction(() => window.netnote.world.visibilityState.value !== 'non-immersive', null, { timeout: 20000 });
  await page.evaluate(() => {
    window.IWER_DEVICE.controlMode = 'programmatic';
    window.IWER_DEVICE.primaryInputMode = 'hand';
  });
  await page.waitForTimeout(1200);
  // push the right index fingertip through a button on the menu and back out
  const poke = (id, quietFirst = false) =>
    page.evaluate(
      async ([id, quietFirst]) => {
        const { app, world } = window.netnote;
        const d = app.dock;
        const V = d.mesh.position.constructor;
        const Q = d.mesh.quaternion.constructor;
        d.repaint();
        const r = d.regionCenter(id);
        const btn = d.mesh.localToWorld(new V((r.x / d.pxW - 0.5) * d.widthM, (0.5 - r.y / d.pxH) * d.heightM, 0));
        const n = new V(0, 0, 1).applyQuaternion(d.mesh.getWorldQuaternion(new Q()));
        const hand = window.IWER_DEVICE.hands.right;
        const tip = world.player.indexTipSpaces.right;
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const tipNow = () => {
          tip.updateMatrixWorld();
          return new V().setFromMatrixPosition(tip.matrixWorld);
        };
        let acted = null;
        const was = d.onAction;
        d.onAction = (a, ...rest) => {
          acted = a;
          was?.(a, ...rest);
        };
        if (quietFirst) {
          app.input.begin('', () => undefined);
          app.input.onTyped?.();
        }
        const dist = btn.distanceTo(world.camera.getWorldPosition(new V()));
        for (const k of [0.06, 0.02, 0.005, -0.008, 0.06]) {
          if (quietFirst) app.input.onTyped?.(); // still typing
          const want = btn.clone().addScaledVector(n, k);
          for (let i = 0; i < 3; i++) {
            const off = want.clone().sub(tipNow());
            hand.position.set(hand.position.x + off.x, hand.position.y + off.y, hand.position.z + off.z);
            await wait(110);
          }
        }
        d.onAction = was;
        if (quietFirst) app.input.end();
        return { acted, dist };
      },
      [id, quietFirst],
    );
  const typed = await poke('search', true);
  check('while you type, a resting fingertip presses nothing', typed.acted === null, String(typed.acted));
  await page.evaluate(() => window.netnote.app.select('Memory.md'));
  await page.waitForTimeout(400);
  const toss = await page.evaluate(() => {
    const a = window.netnote.app;
    const c = a.cards.find((x) => x.mesh.visible) ?? a.cards[0];
    if (!c) return null;
    const V = c.mesh.position.constructor;
    const eye = a.headPose().pos;
    const side = new V(1, 0, 0);
    const towards = eye.clone().sub(c.mesh.position).normalize();
    const drag = (vel) => ({ pointerId: 1, surface: c, distance: 0.5, vel, last: c.mesh.position.clone(), lastT: performance.now() });
    return {
      quick: a.isToss(drag(side.clone().multiplyScalar(2))),
      slow: a.isToss(drag(side.clone().multiplyScalar(0.4))),
      towardsYou: a.isToss(drag(towards.multiplyScalar(2.5))),
    };
  });
  check(
    'a quick toss sends a card back into its star; a slow move or a pull towards you does not',
    !!toss && toss.quick && !toss.slow && !toss.towardsYou,
    JSON.stringify(toss),
  );
  // a clap brings the web out (and puts it away); the hands come together fast from well apart
  const clap = async () => {
    // the whole motion inside the page, so it is as quick as a real clap however slow the test driver is
    await page.evaluate(async () => {
      const d = window.IWER_DEVICE;
      const s = Math.SQRT1_2;
      const a = window.netnote.app;
      // one app frame per position: wide apart, then together on the next frame (a quick clap), a
      // little bounce apart, and together again (the second clap)
      for (const x of [0.2, 0.2, 0.02, 0.02, 'pause', 0.08, 0.08, 0.02, 0.02]) {
        if (x === 'pause') {
          await new Promise((r) => setTimeout(r, 180));
          continue;
        }
        d.hands.left.position.set(-x, 1.25, -0.35);
        d.hands.right.position.set(x, 1.25, -0.35);
        d.hands.left.quaternion.set(0, 0, s, s);
        d.hands.right.quaternion.set(0, 0, -s, s);
        d.hands.left.updatePinchValue(0);
        d.hands.right.updatePinchValue(0);
        const t0 = a.clapTrace.at(-1)?.t ?? 0;
        for (let w = 0; w < 80 && (a.clapTrace.at(-1)?.t ?? 0) <= t0; w++) await new Promise((r) => setTimeout(r, 5));
      }
    });
    await page.waitForTimeout(150);
    const shown = await page.evaluate(() => window.netnote.app.graphShown);
    clapTrace.push(await page.evaluate(() => window.netnote.app.clapTrace.map((p) => +p.d.toFixed(3)).join(',')));
    await page.evaluate(() => {
      const d = window.IWER_DEVICE;
      d.hands.left.position.set(-0.3, 1.0, -0.2);
      d.hands.right.position.set(0.3, 1.0, -0.2);
    });
    await page.waitForTimeout(1000);
    return shown;
  };
  const clapTrace = [];
  // this browser draws a frame every few hundred ms: give the second clap more time than a person needs
  await page.evaluate(() => (window.netnote.app.clapper.gapMax = 4000));
  await page.evaluate(() => window.netnote.app.setGraphShown(false, false));
  await page.waitForTimeout(200);
  const hiddenNow = await page.evaluate(() => !window.netnote.app.graph.root.visible);
  const out = await clap();
  const away = await clap();
  if (!(await page.evaluate(() => window.netnote.app.graphShown))) await page.evaluate(() => window.netnote.app.setGraphShown(true, false));
  // asleep (how the headset starts): two claps wake everything up, panels lighting up one after another
  await page.evaluate(() => window.netnote.app.sleep());
  await page.waitForTimeout(200);
  const slept = await page.evaluate(() => ({ asleep: window.netnote.app.asleep, dock: window.netnote.app.dock.mesh.visible }));
  await clap();
  await page.waitForTimeout(2200);
  const woke = await page.evaluate(() => ({
    asleep: window.netnote.app.asleep,
    dock: window.netnote.app.dock.mesh.visible,
    graph: window.netnote.app.graphShown,
  }));
  check(
    'asleep it is dark; two claps wake the room up, the menu and the web of notes come out',
    slept.asleep && !slept.dock && !woke.asleep && woke.dock && woke.graph,
    JSON.stringify({ slept, woke }),
  );
  // a finger flicked at an open card blows it away into light and closes it
  const flicked = await page.evaluate(async () => {
    const a = window.netnote.app;
    a.select('Walking.md');
    await new Promise((r) => setTimeout(r, 900));
    const c = a.cards.find((x) => x.path === 'Walking.md');
    const at = c.mesh.getWorldPosition(c.mesh.position.clone());
    const from = at.clone().set(at.x + 0.1, at.y - 0.2, at.z + 0.5);
    const dir = at.clone().sub(from).normalize();
    const away = dir.clone().set(-dir.x, 0, -dir.z);
    const miss = a.flickAway(from, away);
    const hit = a.flickAway(from, dir);
    const busy = a.shatter.busy;
    return { miss, hit, busy, open: a.cards.some((x) => x.path === 'Walking.md') };
  });
  check(
    'a finger flicked at an open card blows it into light and closes it (flicking elsewhere does nothing)',
    flicked.miss === null && flicked.hit === 'Walking.md' && flicked.busy && !flicked.open,
    JSON.stringify(flicked),
  );
  check(
    'with the web put away, two claps bring it out and two more put it away',
    hiddenNow && out === true && away === false,
    JSON.stringify({ hiddenNow, out, away, clapTrace }),
  );

  // both hands close into fists and pull apart: zoom with nothing selected, explode a selected note's context
  const pull = async (from, to) => {
    await page.evaluate((x) => {
      const d = window.IWER_DEVICE;
      const s = Math.SQRT1_2;
      // pointing down at the floor, so neither ray lands on a star or a panel
      for (const [h, sx] of [
        [d.hands.left, -1],
        [d.hands.right, 1],
      ]) {
        h.position.set(sx * x, 1.15, -0.3);
        h.quaternion.set(-s, 0, 0, s);
        h.updatePinchValue(0);
      }
    }, from);
    await page.waitForTimeout(200);
    // the emulator's hands cannot close: say they are fists
    await page.evaluate(() => (window.netnote.app.fistOverride = { left: true, right: true }));
    await page.waitForTimeout(150);
    for (let k = 1; k <= 8; k++) {
      await page.evaluate(
        (x) => {
          const d = window.IWER_DEVICE;
          d.hands.left.position.x = -x;
          d.hands.right.position.x = x;
        },
        from + ((to - from) * k) / 8,
      );
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const a = window.netnote.app;
      return { pulling: !!a.pull, mode: a.pull?.mode ?? null, readout: a.pullReadout.sprite.visible, spread: a.graph.spread, scale: a.graph.root.scale.x };
    });
    await page.evaluate(() => (window.netnote.app.fistOverride = null));
    await page.waitForTimeout(300);
    return r;
  };
  await page.evaluate(() => window.netnote.app.graph.setSelected(null));
  const s0 = await page.evaluate(() => window.netnote.app.graph.root.scale.x);
  const z = await pull(0.08, 0.16);
  check(
    'two fists pulled apart zoom the web, with a readout between the hands',
    z.mode === 'zoom' && z.readout && z.scale > s0 * 1.4,
    JSON.stringify({ ...z, s0 }),
  );
  // two fists swung round each other (the right one forward, the left one back, then tilted): the web turns with them
  const turn = await page.evaluate(async () => {
    const { app } = window.netnote;
    const d = window.IWER_DEVICE;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const s = Math.SQRT1_2;
    for (const [h, sx] of [
      [d.hands.left, -1],
      [d.hands.right, 1],
    ]) {
      h.position.set(sx * 0.12, 1.15, -0.3);
      h.quaternion.set(-s, 0, 0, s);
      h.updatePinchValue(0);
    }
    await wait(200);
    app.fistOverride = { left: true, right: true };
    await wait(150);
    const q0 = app.graph.root.quaternion.clone();
    const s0 = app.graph.root.scale.x;
    // 40° about the vertical: the line between the fists swings round
    for (let k = 1; k <= 10; k++) {
      const a = ((40 * Math.PI) / 180) * (k / 10);
      d.hands.right.position.set(0.12 * Math.cos(a), 1.15, -0.3 - 0.12 * Math.sin(a));
      d.hands.left.position.set(-0.12 * Math.cos(a), 1.15, -0.3 + 0.12 * Math.sin(a));
      await wait(60);
    }
    await wait(600);
    const turned = app.graph.root.quaternion.angleTo(q0);
    const scale = app.graph.root.scale.x / s0;
    app.fistOverride = null;
    await wait(300);
    return { turned: (turned * 180) / Math.PI, scale };
  });
  check(
    'two fists swung round each other turn the web with them (the same distance apart: no zoom)',
    turn.turned > 30 && turn.turned < 50 && Math.abs(turn.scale - 1) < 0.05,
    JSON.stringify(turn),
  );
  await page.evaluate(() => window.netnote.app.graph.setSelected('Memory.md'));
  const sp = await pull(0.08, 0.16);
  check('with a note selected, the same pull spreads its context open instead', sp.mode === 'spread' && sp.spread > 1.5, JSON.stringify(sp));
  const back = await pull(0.16, 0.08);
  check('bringing the fists together closes it again', back.spread < 1.2, JSON.stringify(back));
  // pinching with both hands and pulling apart does nothing now (a pinch is for stars and panels)
  await page.evaluate(() => window.netnote.app.graph.setSelected(null));
  const pinchPull = await page.evaluate(async () => {
    const d = window.IWER_DEVICE;
    d.hands.left.updatePinchValue(1);
    d.hands.right.updatePinchValue(1);
    await new Promise((r) => setTimeout(r, 300));
    const on = !!window.netnote.app.pull;
    d.hands.left.updatePinchValue(0);
    d.hands.right.updatePinchValue(0);
    return on;
  });
  check('two pinches are not a pull', !pinchPull);
  await page.evaluate(() => window.netnote.app.graph.setSelected(null));
  await page.waitForTimeout(600);
  const pressed = await poke('search');
  check('a fingertip press on the menu works (no ray needed)', pressed.acted === 'search', String(pressed.acted));
  const onlyMenu = await page.evaluate(() => window.netnote.app.pokeable.map((o) => o.name).sort());
  check('only the menu bar answers a fingertip; other panels take the ray', onlyMenu.join() === 'dock,tools', onlyMenu.join());
  check('with hands, the menu sits within reach of a fingertip', pressed.dist < 0.56, `${pressed.dist.toFixed(2)} m`);
  // body-fitted spots in the headset: the companion front-left, low and near; the wall's cards within a
  // head turn (plus a little shoulder) and between eye level and a comfortable look down
  const fit = await page.evaluate(async () => {
    const a = window.netnote.app;
    if (!a.brain.enabled) a.onTool('pet');
    await new Promise((r) => setTimeout(r, 1500));
    const pos = a.companion.group.position;
    const eye = a.world.camera.getWorldPosition(pos.clone());
    const fwd = a.world.camera.getWorldDirection(pos.clone()).setY(0).normalize();
    const d = pos.clone().sub(eye);
    const flat = Math.hypot(d.x, d.z);
    const left = (Math.atan2(fwd.x * d.z - fwd.z * d.x, fwd.x * d.x + fwd.z * d.z) * 180) / Math.PI;
    // look straight at it: it runs off out of your gaze
    const Q = a.world.camera.quaternion.constructor;
    const look = new Q().setFromUnitVectors(fwd.clone().set(0, 0, -1), d.clone().normalize());
    const to = a.petSpots.at(eye, look, a.dockYaw, false, pos.clone());
    const fled = (to.clone().sub(eye).normalize().angleTo(d.clone().normalize()) * 180) / Math.PI;
    return { immersive: a.immersive, body: [left, (Math.atan2(-d.y, flat) * 180) / Math.PI, d.length()], fled };
  });
  check(
    'in the headset the companion keeps out of your view: low on the left (20–50° aside, 20–40° below the eyes, 0.6–1 m), and runs off when you look at it',
    fit.immersive &&
      Math.abs(fit.body[0]) > 20 &&
      Math.abs(fit.body[0]) < 50 &&
      fit.body[1] > 20 &&
      fit.body[1] < 40 &&
      fit.body[2] > 0.6 &&
      fit.body[2] < 1 &&
      fit.fled > 20,
    JSON.stringify({ body: fit.body.map((x) => +x.toFixed(2)), fled: +fit.fled.toFixed(1) }),
  );
  await page.evaluate(() => window.netnote.app.closeSearch?.());
  await page.waitForTimeout(300);

  // the left hand held out in front, palm down, then turned palm up towards you
  const palm = (up) =>
    page.evaluate((up) => {
      const left = window.IWER_DEVICE.hands.left;
      left.position.set(-0.12, 1.25, -0.35);
      const s = Math.SQRT1_2;
      // palm up: rolled half a turn about the forearm (z), then tipped a little towards the eyes
      if (up) left.quaternion.set(0, 0, 1, 0);
      else left.quaternion.set(0, 0, 0, 1);
      void s;
    }, up);
  // the right hand held out to the right, relaxed
  await page.evaluate(() => {
    const right = window.IWER_DEVICE.hands.right;
    right.position.set(0.16, 1.2, -0.35);
    right.quaternion.set(0, 0, 0, 1);
  });
  await palm(true);
  await page.waitForTimeout(1000);
  const noMap = await page.evaluate(() => {
    const { app } = window.netnote;
    return { minimap: 'minimap' in app, inScene: !!app.world.scene.getObjectByName('minimap'), dock: app.dock.actions.includes('map') };
  });
  check(
    'there is no map in your hand any more (palm up shows nothing, no menu button for it)',
    !noMap.minimap && !noMap.inScene && !noMap.dock,
    JSON.stringify(noMap),
  );
  check("the guide's move step is done once you turn or zoom with two fists", await page.evaluate(() => window.netnote.app.guide.tour.move === true));
  await palm(false);
  await page.waitForTimeout(300);

  // pinching empty space never shoves the room (one hand does not move it)
  const shove = () =>
    page.evaluate(async () => {
      const { app } = window.netnote;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const hand = window.IWER_DEVICE.hands.right;
      const V = app.graph.root.position.constructor;
      const Q = app.graph.root.quaternion.constructor;
      const q = new Q().setFromUnitVectors(new V(0, 0, -1), new V(0.1, 1, 0.25).normalize()); // up: nothing there
      hand.quaternion.set(q.x, q.y, q.z, q.w);
      hand.position.set(0.2, 1.3, -0.25);
      await wait(300);
      const before = app.graph.root.position.clone();
      hand.updatePinchValue(1);
      await wait(250);
      for (let i = 1; i <= 6; i++) {
        hand.position.set(0.2 + i * 0.03, 1.3, -0.25);
        await wait(90);
      }
      hand.updatePinchValue(0);
      await wait(400);
      return app.graph.root.position.distanceTo(before);
    });
  const shoved = await shove();
  check('pinching empty space never moves the room', shoved < 0.01, `${shoved.toFixed(3)} m`);

  // left palm towards you and a quick pinch: the menu bar goes away, and comes back the same way
  const menuPinch = async () => {
    await palm(true);
    await page.waitForTimeout(900);
    await page.evaluate(() => window.IWER_DEVICE.hands.left.updatePinchValue(1));
    await page.waitForTimeout(250);
    await page.evaluate(() => window.IWER_DEVICE.hands.left.updatePinchValue(0));
    await page.waitForTimeout(350);
    return page.evaluate(() => ({ hidden: window.netnote.app.dockHidden, visible: window.netnote.app.dock.mesh.visible }));
  };
  const off = await menuPinch();
  const on = await menuPinch();
  check(
    'left palm towards you + a quick pinch hides the menu bar, and the same again shows it',
    off.hidden && !off.visible && !on.hidden && on.visible,
    JSON.stringify({ off, on }),
  );
  await palm(false);
  // zoomed in, every name sits clear above its star (and its ring), never on it
  const clear = await page.evaluate(async () => {
    const { app } = window.netnote;
    const root = app.graph.root;
    root.updateMatrixWorld();
    const c = app.graph.centre().applyMatrix4(root.matrixWorld);
    const s = root.scale.x;
    root.position.sub(c).multiplyScalar(3).add(c);
    root.scale.setScalar(s * 3);
    await new Promise((r) => setTimeout(r, 1200));
    const g = app.graph;
    const bad = [];
    let n = 0;
    for (const [id, lab] of g.labels) {
      if (!lab.sprite.visible) continue;
      const i = g.index.get(id);
      const gap = lab.sprite.position.distanceTo(g.positions[i]);
      const need = Math.max(g.drawn[i], g.ringed.has(id) ? g.radiusOf(i) * 1.8 : 0);
      n++;
      if (gap < need * 1.02) bad.push(id);
    }
    root.position
      .sub(c)
      .multiplyScalar(1 / 3)
      .add(c);
    root.scale.setScalar(s);
    return { n, bad };
  });
  check('zoomed in, every name sits clear of its star and ring', clear.n > 3 && clear.bad.length === 0, JSON.stringify(clear));
  check('no page errors (hands)', errors.length === 0, errors[0]);
  await ctx.close();
}

async function explore(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && errors.push(m.text()));
  await ready(page);
  const app = (fn, arg) => page.evaluate(fn, arg);
  await app(() => window.netnote.app.select('Memory.md'));
  await page.waitForTimeout(60);
  const early = await app(() => window.netnote.app.cards[0].mesh.scale.x);
  await page.waitForTimeout(600);
  const m = await app(() => {
    const a = window.netnote.app;
    const c = a.cards[0];
    return { scale: c.mesh.scale.x, opacity: c.mesh.material.opacity, flows: a.state.flows, tethers: a.state.tethers };
  });
  check('a new card grows in, then rests at full size', early < 1 && m.scale === 1 && m.opacity === 1, `${early.toFixed(2)} → ${m.scale}`);
  check('data flows along the links of the note you read', m.flows > 0, `${m.flows} particles`);
  check('a thread ties the card to its star', m.tethers >= 1);

  // path finder: from Memory.md to a note three links away
  const far = await app(() => {
    const g = window.netnote.app.graph;
    const v = window.netnote.library.vault;
    const dist = new Map([['Memory.md', 0]]);
    let q = ['Memory.md'];
    while (q.length) {
      const n = [];
      for (const id of q)
        for (const m of g.neighboursOf(id))
          if (!dist.has(m)) {
            dist.set(m, dist.get(id) + 1);
            n.push(m);
          }
      q = n;
    }
    return [...dist].find(([id, d]) => d >= 3 && v.notes.has(id))?.[0] ?? null;
  });
  await app(() => {
    const c = window.netnote.app.cards[0];
    c.repaint();
    const r = c.regionCenter('path');
    c.clickAt(r.x, r.y);
  });
  const picking = (await state(page)).pathPick;
  await app((id) => window.netnote.app.select(id), far);
  const s1 = await state(page);
  check(
    '"path to…" then a second note finds the chain of links',
    picking === 'Memory.md' && s1.path?.length >= 4 && s1.path.at(-1) === far,
    s1.path?.join(' → '),
  );
  check('the found path lights up and flows gold', s1.flows > 0);

  // the More row: time machine, tour, sound, motion
  await app(() => window.netnote.app.onDock('more'));
  check('"More" opens the row of extras above the menu', (await state(page)).tools);
  await app(() => window.netnote.app.onTool('time'));
  await page.waitForTimeout(150);
  const t0 = (await state(page)).timeMachine;
  await page.waitForTimeout(2500);
  const t1 = (await state(page)).timeMachine;
  check(
    'the time machine replays notes in the order they were born',
    t0 && t1 && t1.shown > t0.shown && t1.shown < t1.total,
    `${t0?.shown} → ${t1?.shown} / ${t1?.total}`,
  );
  const hidden = await app(() => {
    const g = window.netnote.app.graph;
    return g.nodes.filter((n) => !g.isBorn(n.id)).length;
  });
  check('notes not yet born are hidden', hidden > 0, `${hidden} hidden`);
  await app(() => window.netnote.app.onTool('time'));
  check('stopping it shows everything again', (await state(page)).timeMachine === null);

  await app(() => window.netnote.app.onTool('tour'));
  const before = (await state(page)).selected;
  await page.waitForTimeout(7600);
  const s2 = await state(page);
  check('the tour walks on to another note by itself', s2.touring && s2.selected && s2.selected !== before, `${before} → ${s2.selected}`);
  await app(() => window.netnote.app.select('Memory.md'));
  check('pinching anything stops the tour', !(await state(page)).touring);

  await app(() => window.netnote.app.onTool('sound'));
  await app(() => window.netnote.app.onTool('motion'));
  const s3 = await state(page);
  check('sound and motion can be switched off', !s3.sound && s3.reducedMotion);

  // the companion
  const pet = await state(page);
  check('the companion floats beside you', pet.companion.visible && pet.companion.enabled);
  await app(() => window.netnote.app.brain.poke(performance.now()));
  check('poking it gets an answer', !!(await state(page)).companion.speech);
  await app(() => window.netnote.app.onDock('new'));
  await page.waitForTimeout(1500);
  const writing = await state(page);
  check('it steps aside while you write', writing.composer && !writing.companion.visible, JSON.stringify({ composer: writing.composer, ...writing.companion }));
  await app(() => window.netnote.app.cancelComposer());
  await page.waitForTimeout(200);
  // adding to a note: "Add" opens the writing card for it, and what is written goes at the end
  await app(() => window.netnote.app.select('Walking.md'));
  await page.waitForTimeout(300);
  const added = await app(async () => {
    const a = window.netnote.app;
    const c = a.cards[0];
    c.repaint();
    const r = c.regionCenter('append');
    c.clickAt(r.x, r.y);
    const open = a.composer.mesh.visible && a.writeMode?.kind === 'append';
    a.input.setText('Walking loosens a stuck thought.');
    a.onComposer('save');
    await new Promise((res) => setTimeout(res, 800));
    const raw = window.netnote.library.vault.notes.get('Walking.md').raw;
    return { open, end: raw.trimEnd().endsWith('Walking loosens a stuck thought.'), front: raw.startsWith('---\ncreated:') };
  });
  check('"Add" on a card writes more at the end of that note (what was there stays)', added.open && added.end && added.front, JSON.stringify(added));
  // the companion: beside the card, on top, with buttons that act
  await app(() => window.netnote.app.onTool('pet'));
  await app(() => window.netnote.app.onTool('pet'));
  const mochi = await app(async () => {
    const a = window.netnote.app;
    a.brain.poke(performance.now());
    await new Promise((r) => setTimeout(r, 600));
    const card = a.cards[0].mesh;
    const pos = a.companion.group.position;
    const local = card.worldToLocal(pos.clone());
    return {
      buttons: a.brain.speech?.buttons ?? [],
      pair: a.brain.speech?.pair,
      local: [local.x, local.y, local.z],
      cardW: a.cards[0].widthM,
      onTop: a.companion.bubble.mesh.material.depthTest === false,
      immersive: a.immersive,
      // where it is from your eyes: degrees left, degrees below, metres away
      body: (() => {
        const eye = a.world.camera.getWorldPosition(pos.clone());
        const fwd = a.world.camera.getWorldDirection(pos.clone()).setY(0).normalize();
        const d = pos.clone().sub(eye);
        const flat = Math.hypot(d.x, d.z);
        const left = (Math.atan2(fwd.x * d.z - fwd.z * d.x, fwd.x * d.x + fwd.z * d.z) * -180) / Math.PI;
        return [left, (Math.atan2(-d.y, flat) * 180) / Math.PI, d.length()];
      })(),
    };
  });
  check(
    'it sits clear of the card, nearer than it, and its bubble is never hidden',
    mochi.local[0] < -mochi.cardW / 2 && mochi.local[2] > 0 && mochi.onTop,
    mochi.local.map((x) => x.toFixed(2)).join(','),
  );
  check('a poke brings a possible link with Show / Connect / Not related', mochi.buttons.join() === 'show,connect,dismiss' && !!mochi.pair);
  const shown = await app(async () => {
    const a = window.netnote.app;
    const b = a.companion.bubble;
    b.repaint();
    const r = b.regionCenter('show');
    b.clickAt(r.x, r.y);
    const pair = a.brain.speech?.pair;
    await new Promise((r) => setTimeout(r, 400));
    return { selected: a.state.selected, pair, flows: a.state.flows };
  });
  check('"Show" opens the pair and lights the way between them', shown.selected === shown.pair?.[0] && shown.flows > 0);
  const n0 = await app(() => window.netnote.app.brain.waiting);
  await app(() => {
    const b = window.netnote.app.companion.bubble;
    b.repaint();
    const r = b.regionCenter('dismiss');
    b.clickAt(r.x, r.y);
  });
  const n1 = await app(() => window.netnote.app.brain.waiting);
  check('"Not related" drops the suggestion', n1 === n0 - 1, `${n0} → ${n1}`);
  await page.reload();
  await ready(page);
  const s4 = await state(page);
  check('your sound and motion choices are remembered', !s4.sound && s4.reducedMotion);
  check('no page errors (explore)', errors.length === 0, errors[0]);
  await ctx.close();
}

const server = process.env.E2E_URL ? null : await createServer({ server: { port: PORT, strictPort: true }, logLevel: 'error' });
await server?.listen();
const browser = await launch();
try {
  const all = { firstRun, desktop, immersive, wall, cardsInAir, media, insights, editing, explore, mixedReality, handsDirect };
  // E2E_ONLY=wall,cardsInAir runs just those scenarios (while working on them)
  const only = process.env.E2E_ONLY?.split(',');
  for (const [name, run] of Object.entries(all)) if (!only || only.includes(name)) await run(browser);
} catch (e) {
  check('scenario ran to the end', false, e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
  await server?.close();
}
console.log(results.join('\n'));
process.exit(failed ? 1 : 0);
