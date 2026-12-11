/**
 * Entry point: create the IWSDK world, open the notes library (IndexedDB, seeded with the sample on
 * first run), build the spatial app and the 2D landing page, and drive the app from an ECS system.
 */
import { createSystem, SessionMode, World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { chooseLibrary, sampleAttachments, sampleFiles, samplePaths, topUpSample } from './app/bootstrap';
import { detectLocale, setLocale } from './app/i18n';
import {
  BUILD,
  handoffBuild,
  hasHandoff,
  lastMode,
  leaveHandoff,
  markLaunch,
  pageEnv,
  rememberMode,
  takeHandoff,
  windowKind,
  XR_WINDOW,
  type XrMode,
} from './app/launch';
import { Library } from './app/library';
import { IdbStore } from './storage/store';
import { Landing } from './web/landing';
import { Workspace } from './web/workspace';
import { KEYS, local as storage } from './storage/local';
import { NetNoteApp } from './xr/app';

let app: NetNoteApp | null = null;

/** Runs the spatial app once per frame inside the IWSDK loop. */
class NetNoteSystem extends createSystem({}) {
  update(delta: number): void {
    app?.update(Math.min(delta, 0.1));
  }
}

/**
 * An error thrown anywhere inside a frame would stop the render loop for good (the next frame is only
 * requested after this one returns), which in a headset looks like a frozen app. Log it and carry on.
 */
function keepLoopAlive(world: World): void {
  const step = world.update.bind(world);
  let reported = 0;
  world.update = (delta: number, time: number): void => {
    try {
      step(delta, time);
    } catch (err) {
      if (reported++ < 5) console.error('frame error (recovered)', err);
    }
  };
}

/**
 * Crisp everywhere you look: three.js asks the headset for maximum foveation by default (only the
 * middle of the view at full resolution), and the browser's default framebuffer is below the Quest 3
 * panel. Text is the whole point of this app, so: no foveation, and a framebuffer at panel resolution.
 * The scene is light (points, lines and a few canvas panels), so the headset keeps its frame rate.
 */
function sharpen(world: World): void {
  const xr = world.renderer.xr;
  xr.setFoveation(0);
  xr.setFramebufferScaleFactor(1.25);
  // some runtimes reset foveation when the session starts: set it again then
  xr.addEventListener('sessionstart', () => xr.setFoveation(0));
}

async function xrSupport(): Promise<{ vr: boolean; ar: boolean }> {
  const xr = navigator.xr;
  if (!xr) return { vr: false, ar: false };
  const [vr, ar] = await Promise.all([xr.isSessionSupported('immersive-vr').catch(() => false), xr.isSessionSupported('immersive-ar').catch(() => false)]);
  return { vr, ar };
}

async function main(): Promise<void> {
  setLocale(detectLocale());
  document.documentElement.lang = detectLocale() === 'zh' ? 'zh' : 'en';

  const container = document.getElementById('scene-container') as HTMLDivElement;
  const world = await World.create(container, projectOptions);
  world.registerSystem(NetNoteSystem);
  keepLoopAlive(world);
  sharpen(world);

  const library = new Library(await IdbStore.open());
  const sample = sampleFiles(import.meta.glob<string>('/sample-vault/**/*.{md,canvas}', { query: '?raw', import: 'default', eager: true }));
  // the sample's pictures and PDFs: fetched only when they are needed (seeding, or added to the sample later)
  const sampleUrls = import.meta.glob<string>('/sample-vault/**/*.{png,jpg,jpeg,gif,webp,svg,pdf}', { query: '?url', import: 'default', eager: true });

  // a browser tab, or one of the store app's two windows (see app/launch.ts)
  const kind = windowKind(pageEnv());
  const inApp = kind !== 'browser';
  const headsetOnly = kind === 'headset';
  const viaHeadsetWindow = kind === 'app';
  // a new opening of the app (or of the page): the first time into the headset starts dark and two
  // claps bring everything out; later times in, it is all already out
  if (!headsetOnly) markLaunch();
  app = new NetNoteApp(world, library, {
    onExit: () => {
      if (headsetOnly) {
        leaveHandoff({ open: app?.graph.selected ?? null, at: Date.now(), build: BUILD });
        return;
      }
      workspace.hidden = false;
      // carry on with the note you were looking at inside, with what you marked to write at the top
      void workspace.refreshLater();
      if (app?.graph.selected) void workspace.open(app.graph.selected);
    },
  });

  const open = async (id: string): Promise<void> => {
    await library.open(id);
    storage.set(KEYS.last, id);
    await topUpSample(library, sample, samplePaths(sampleUrls), () => sampleAttachments(sampleUrls));
  };
  const support = viaHeadsetWindow ? { vr: true, ar: true } : await xrSupport();
  const enter = (mode: XrMode): void => {
    rememberMode(mode);
    if (viaHeadsetWindow) {
      // the headset window loads the notes from storage when it opens: save what is being typed first,
      // or a link made in there to the same note writes over it
      void workspace.saveNow().finally(() => {
        location.href = XR_WINDOW;
      });
      return;
    }
    landing.hidden = true;
    workspace.hidden = true;
    world.launchXR(
      mode === 'ar'
        ? { sessionMode: SessionMode.ImmersiveAR, features: { handTracking: true, planeDetection: true, anchors: true, hitTest: true } }
        : { sessionMode: SessionMode.ImmersiveVR, features: { handTracking: true } },
    );
  };
  const landing = new Landing(document.body, {
    library,
    support,
    open,
    close: () => (landing.hidden = true),
  });
  landing.hidden = true;
  const workspace = new Workspace(document.body, {
    library,
    support,
    enter: (mode) => enter(mode),
    toggleLibrary: () => (landing.hidden = !landing.hidden),
    toast: (text) => landing.toast(text),
  });
  library.on('error', (e) => landing.toast(e.message));
  // leaving the page, or the window going to the background: save what is being typed now, without
  // waiting for the usual pause after the last key
  const flush = (): void => void workspace.saveNow();
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });

  const fresh = !(await library.list()).length;
  await open(await chooseLibrary(library, fresh ? [...sample, ...(await sampleAttachments(sampleUrls))] : sample, storage.get(KEYS.last)));
  await landing.refresh();
  workspace.render();
  void workspace.refreshLater();
  // the first time on this device: a short tour of everything (the Tour button plays it again)
  // (the store app keeps its own mark: a tour seen in the browser does not count for it)
  const TOUR = inApp ? KEYS.tourApp : KEYS.tour;
  workspace.onTourClosed = () => storage.set(TOUR, '1');
  if (!headsetOnly && !storage.get(TOUR) && !new URLSearchParams(location.search).has('notour')) workspace.tour.start();
  // the headset window: straight in, the way you chose (VR the first time); the page stays
  // underneath with both buttons if the system says no
  if (headsetOnly) {
    const last = lastMode(support);
    if (last === 'ar' || support.vr) {
      enter(last);
      // the system said no (it gives no answer): show the page and its buttons again
      setTimeout(() => {
        if (!world.session) workspace.hidden = false;
      }, 4000);
    }
  }

  // back in the 2D window after the headset window closed: show what you made in there, and the note
  // you were on (or the one you asked to change)
  if (viaHeadsetWindow) {
    // Only when the headset window left a note: the storage event and the window coming back into view
    // both arrive for one return, and reloading the library a second time would close the note that
    // the first one just opened (it flashed up and was gone). One pick-up at a time.
    let picking: Promise<void> = Promise.resolve();
    const pickUp = async (): Promise<void> => {
      if (!hasHandoff()) {
        // marks made in the headset show even when its window left no note
        await workspace.refreshLater();
        return;
      }
      // this window has been open since before an update the headset window already runs: load the
      // new version first (it picks the handoff up when it starts), once
      const build = handoffBuild();
      if (build && build !== BUILD && sessionStorage.getItem('netnote.reloadedFor') !== build) {
        sessionStorage.setItem('netnote.reloadedFor', build);
        location.reload();
        return;
      }
      const h = takeHandoff();
      if (library.meta) await library.open(library.meta.id);
      await landing.refresh();
      workspace.render();
      await workspace.refreshLater();
      if (!h) return;
      if (h.open) await workspace.open(h.open);
    };
    const pickUpOnce = (): void => {
      picking = picking.then(pickUp).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pickUpOnce();
    });
    window.addEventListener('storage', (e) => {
      if (e.key === KEYS.handoff && e.newValue) pickUpOnce();
    });
    // started (or reloaded) with a handoff already waiting
    if (hasHandoff()) pickUpOnce();
  }

  // the system language changed while the page is open: follow it, without a reload
  window.addEventListener('languagechange', () => {
    setLocale(detectLocale());
    document.documentElement.lang = detectLocale();
    app?.relabel();
    workspace.render();
    landing.render();
  });

  // test & debugging hook (also used by the end-to-end tests)
  (window as unknown as { netnote: unknown }).netnote = { world, library, app, landing, workspace };
}

// installable and usable offline (as a store app or from the browser's "Install"), built version only
if (import.meta.env?.PROD && 'serviceWorker' in navigator && !location.search.includes('nosw')) {
  // registered for this build (sw.js?v=<the build's script>): a new release installs a new worker, which
  // caches the new files and drops the old ones
  const swBuild = BUILD.slice(BUILD.lastIndexOf('/') + 1);
  window.addEventListener('load', () => void navigator.serviceWorker.register(`sw.js?v=${encodeURIComponent(swBuild)}`).catch(() => undefined));
}

main().catch((e: unknown) => {
  console.error(e);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#fff;background:#300;padding:16px;margin:0;white-space:pre-wrap';
  pre.textContent = e instanceof Error ? (e.stack ?? e.message) : String(e);
  document.body.prepend(pre);
});
