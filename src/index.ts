/**
 * Entry point: create the IWSDK world, open the notes library (IndexedDB, seeded with the sample on
 * first run), build the spatial app and the 2D landing page, and drive the app from an ECS system.
 */
import { createSystem, SessionMode, World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { chooseLibrary, sampleAttachments, sampleFiles, samplePaths } from './app/bootstrap';
import { detectLocale, setLocale } from './app/i18n';
import { Library } from './app/library';
import { IdbStore } from './storage/store';
import { Landing } from './web/landing';
import { Workspace } from './web/workspace';
import { NetNoteApp } from './xr/app';

/** notes added to the sample after its first versions (older sample libraries get them once) */
const SAMPLE_ADDED = new Set(['Spacing and sleep notes.md']);
const LAST = 'netnote.last';

const storage = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): void => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: fine */
    }
  },
};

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

  // the installed headset app (Meta Quest store build): it opens straight into the headset, and
  // leaving the session closes it, so there is no 2D page to come back to (the browser has that)
  const headsetOnly = 'getDigitalGoodsService' in window && matchMedia('(display-mode: standalone)').matches;
  app = new NetNoteApp(world, library, {
    headsetOnly,
    onExit: () => {
      workspace.hidden = false;
      // carry on with the note you were looking at inside
      if (app?.graph.selected) void workspace.open(app.graph.selected);
    },
    // changing what a note says: in the 2D page, opened ready to write
    onEdit: (path) => {
      landing.hidden = true;
      workspace.hidden = false;
      void workspace.edit(path);
    },
  });

  const open = async (id: string): Promise<void> => {
    await library.open(id);
    storage.set(LAST, id);
    // a sample library seeded by an earlier version gets what the sample has gained since (new notes,
    // pictures, PDFs); nothing it already has is touched
    // (each file is offered once: one you deleted does not come back)
    if (library.meta?.origin === 'sample') {
      const all = [...sample.map((f) => f.path), ...samplePaths(sampleUrls)];
      // libraries from before this list was kept had every note but the PDF notes and the attachments
      const offered = new Set((await library.getState<string[]>('sampleOffered')) ?? sample.map((f) => f.path).filter((p) => !SAMPLE_ADDED.has(p)));
      const missing = await library.missing(all.filter((p) => !offered.has(p)));
      if (missing.length) {
        const files = [...sample, ...(await sampleAttachments(sampleUrls))].filter((f) => missing.includes(f.path));
        await library.addFiles(files);
      }
      await library.setState('sampleOffered', all);
    }
  };
  const support = await xrSupport();
  const XR_MODE = 'netnote.xrmode';
  const enter = (mode: 'vr' | 'ar'): void => {
    landing.hidden = true;
    workspace.hidden = true;
    storage.set(XR_MODE, mode);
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

  const fresh = !(await library.list()).length;
  await open(await chooseLibrary(library, fresh ? [...sample, ...(await sampleAttachments(sampleUrls))] : sample, storage.get(LAST)));
  await landing.refresh();
  workspace.render();
  // the first time on this device: a short tour of everything (the Tour button plays it again)
  const TOUR = 'netnote.tour.v1';
  workspace.onTourClosed = () => storage.set(TOUR, '1');
  if (!headsetOnly && !storage.get(TOUR) && !new URLSearchParams(location.search).has('notour')) workspace.tour.start();
  // the headset app: straight in (tapping its icon is the user action this needs), in the way you
  // last used (VR the first time); the page stays underneath with both buttons if the system says no
  if (headsetOnly) {
    const last = storage.get(XR_MODE) === 'ar' && support.ar ? 'ar' : 'vr';
    if (last === 'ar' || support.vr) {
      enter(last);
      // the system said no (it gives no answer): show the page and its buttons again
      setTimeout(() => {
        if (!world.session) workspace.hidden = false;
      }, 4000);
    }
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
  window.addEventListener('load', () => void navigator.serviceWorker.register('sw.js').catch(() => undefined));
}

main().catch((e: unknown) => {
  console.error(e);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#fff;background:#300;padding:16px;margin:0;white-space:pre-wrap';
  pre.textContent = e instanceof Error ? (e.stack ?? e.message) : String(e);
  document.body.prepend(pre);
});
