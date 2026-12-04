/**
 * NetNote in the headset: wires the library (notes + insights) to the spatial UI and the input.
 *
 * Flow of a thinking session (the product's core loop):
 *   see    the graph lies in front of you, coloured by topic
 *   read   pinch a star: its card opens on the reading shelf
 *   link   pinch a star and drag it onto another: they connect, and you are asked *why*
 *   write  type (Quest keyboard / voice / Bluetooth keyboard) — the reason is saved in the note
 *   ask    the thinking wall and the insight prompts suggest what to look at next
 */
import {
  AdditiveBlending,
  BackSide,
  Color,
  ShaderMaterial,
  createSystem,
  XRPlane,
  BufferGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  DoubleSide,
  PokeInteractable,
  Quaternion,
  Ray,
  RayInteractable,
  SphereGeometry,
  Vector3,
  VisibilityState,
  type Entity,
  Object3D,
  type World,
  outlineMaterial,
} from '@iwsdk/core';
import { relatedFor } from '../core/insights/engine';
import { bounds, layoutGraph, type LayoutNode } from '../core/layout/force';
import type { Library } from '../app/library';
import { reasonText, t } from '../app/i18n';
import { KbUpload } from '../app/kb-upload';
import { GraphView } from './graph/graph-view';
import { RoomManipulator } from './interaction/manipulate';
import { TextInput } from './keyboard/text-input';
import { Environment } from './room/environment';
import {
  angleDiff,
  faceTowards,
  fovFromProjection,
  QUEST_FOV,
  shelfFor,
  shelfPoint,
  unionFov,
  yawOf,
  type Fov,
  type Home,
  type ShelfLayout,
} from './room/placement';
import { COLORS, ERGO } from './theme';
import { Composer } from './ui/composer';
import { Dock, type DockAction } from './ui/dock';
import { Hint, type Gesture } from './ui/hint';
import { NoteCard, type CardMedia } from './ui/note-card';
import { SearchPanel } from './ui/search-panel';
import { Surface, type XRPointerEvent } from './ui/surface';
import { PalmUp, palmFacing, palmPose, type PalmPose } from './interaction/palm';
import type { ClusterInfo } from '../core/insights/cluster';
import {
  sanitizeSavedWall,
  sanitizeSavedWalls,
  type SavedWalls,
  WALL_AZ,
  WALL_R,
  WALL_SCALE,
  WallGeometry,
  type SavedWallCard,
  type WallSpot,
} from './wall/wall-geometry';
import { WallView, type Ribbon } from './wall/wall-view';
import { TAG_H, WallTag } from './wall/wall-tag';
import { CHIP_H, PileChip } from './wall/pile-chip';
import { FileViewer, type ViewerModel } from './ui/file-viewer';
import { drawMedia, Media, type MediaInfo } from './ui/media';
import { WallBar } from './wall/wall-bar';
import {
  Decks,
  easeOutBack,
  easeOutQuint,
  pileStackSlot,
  FLIP_SECONDS,
  flipPath,
  onTopOf,
  SHARP_TOP,
  SNAP_SECONDS,
  snapTo,
  spreadSlot,
  stackSlot,
  toLocal,
  type CardPose,
  type Snap,
} from './cards/stack';
import { HANDLE_SPOT, moveWall, WallHandle } from './wall/wall-handle';
import { Territories } from './overview/territories';
import { InsightsPanel } from './ui/insights-panel';
import { FIST_JOINTS, isFist } from './interaction/fist';
import { CLAP_NEAR, CLAP_NEAR_PADS, ClapCounter } from './interaction/clap';
import { FLICK_JOINTS, FlickDetector } from './interaction/flick';
import { Shatter } from './motion/shatter';
import { BootSequence, revealAt } from './motion/boot';
import { findTable, findWall, type PlaneInfo, type TableSpot, type WallFit } from './mr/surfaces';
import { INSIGHT_TABS, insightRows, pairKey, type InsightRow, type InsightTab } from '../app/insight-rows';
import { FlowField, type FlowLink } from './motion/flows';
import { Tethers, type TetherSpec } from './motion/tethers';
import { easeOutCubic, follow, MOTION, popScale, reduceMotion, setReduceMotion } from './motion/ease';
import { Sound } from './audio/sfx';
import { ARRIVE_SECONDS, arrival, Materializer } from './motion/materialize';
import { CompanionBrain, type SpeechButton } from './companion/brain';
import { beamView, focusPair, LensGesture, RING_JOINTS, ringFromJoints, spyglass, type LensRing, type LensView } from './interaction/lens';
import { LumenBeam } from './graph/beam';
import { HiddenLinks, LensRim, MAX_PAIRS } from './graph/hidden-links';
import { Label, type LabelStyle } from './graph/labels';

/** the zoom / spread readout between your hands */
const KB_LOG_LABEL: LabelStyle = { px: 30, weight: 500, color: '#ffd166', pill: 'rgba(2,16,22,0.85)', maxWidth: 1400 };
const PULL_LABEL: LabelStyle = { px: 44, weight: 600, color: '#5ff2ff', pill: 'rgba(2,16,22,0.72)', maxWidth: 600 };
/** the reason under the lens: why the pair you look at probably belongs together */
// the reason can name several shared links and words: it wraps (up to three lines) instead of being cut
const LENS_CAPTION: LabelStyle = { px: 44, weight: 600, color: '#FFE8B0', pill: 'rgba(5,8,18,0.62)', maxWidth: 900, lines: 3 };
import { Companion } from './companion/companion';
import { ToolsRow, type ToolAction } from './ui/tools';
import { rotateAbout, turnSeconds, yawToFace } from './interaction/turn';
import { countAt, nextTourStop, playbackStep, shortestPath, timeline, type Born } from '../core/explore/explore';

type Pos = { x: number; y: number; z: number };
/** A panel that can stand in the air and stack into a deck: a note card, or a picture or PDF. */
type Panel = NoteCard | FileViewer;

interface ConnectDrag {
  pointerId: number;
  from: string;
  startDir: Vector3;
  moved: boolean;
  target: string | null;
  /** where the hand was when it pinched the star */
  startHand: Vector3;
  /** pulled towards you far enough: the card has come out of the star */
  pulled: boolean;
}

/** Pull a pinched star this far towards yourself (m) and its card comes out into your hand. */
export const PULL_DISTANCE = 0.09;

interface PanelDrag {
  pointerId: number;
  surface: Surface;
  distance: number;
  /** how fast the panel moves now (m/s, smoothed), for a toss */
  vel: Vector3;
  last: Vector3;
  lastT: number;
}

/** Toss a card faster than this (sideways or away, m/s) as you let go and it goes back into its star. */
export const TOSS_SPEED = 1.3;
/** a hand opening this fast (m/s) while holding a stack throws it away */
export const THROW_SPEED = 1.0;
/** a thrown stack is crushed into a ball of light in this long (ms), then it bursts */
/** ms between one thrown panel breaking up and the next behind it */
const CRUSH_STEP_MS = 70;
/** a fist must be held this long on a stack before it takes hold (a flick's wind-up is shorter) */
const GRAB_HOLD_MS = 300;

type WriteMode =
  | { kind: 'new' }
  | { kind: 'append'; path: string }
  | { kind: 'reason'; from: string; to: string }
  | { kind: 'search' }
  | { kind: 'answer'; paths: string[]; question: string }
  | { kind: 'rename'; path: string }
  | { kind: 'wallName' };

interface WallZoom {
  z: number;
  hoverAt: number;
  leaveAt: number;
  want: boolean;
}

const FORWARD = new Vector3(0, 0, -1);
const tmp = new Vector3();

export interface AppOptions {
  /** called when the user asks to leave the immersive session */
  onExit?: () => void;
  /** called when the user asks to change what a note says (that is done in the 2D page) */
  onEdit?: (path: string) => void;
}

/** set by the page each time the app (or the page) is opened; see wokeThisLaunch */
export const LAUNCH = 'netnote.launch';
const WOKE_LAUNCH = 'netnote.wokeLaunch';

/** the headset guide was finished on this device */
const XR_TOUR = 'netnote.xrtour.v3';
/** the one-time tips for gestures you meet later, shown or already known on this device */
const XR_TIPS = 'netnote.xrtips.v1';
/** the gestures that are not taught up front: each is shown once, the first time it would help */
export type TipKey = 'flick' | 'stack' | 'throw' | 'lumen' | 'wall' | 'insights';
/** how long a tip stays up if you do not try it, ms */
const TIP_MS = 10000;
/** never two tips close together, ms */
const TIP_GAP_MS = 40000;
/**
 * Where the companion may be in the headset, around you (az: degrees, negative = left; pitch: degrees
 * from eye level; r: metres): low on the left, under the wall's first column and outside the graph,
 * in the edge of your view, never in the middle of it, never in front of the reading shelf.
 */
const PET_SPOTS = [
  { az: -30, pitch: -30, r: 0.85 },
  { az: -46, pitch: -25, r: 0.9 },
  { az: -24, pitch: -38, r: 0.8 },
];

const RAY_VERT = `
  varying float vT;
  void main() {
    vT = -position.z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const RAY_FRAG = `
  uniform float opacity;
  uniform vec3 tint;
  varying float vT;
  void main() {
    float a = smoothstep(0.0, 0.08, vT) * mix(0.28, 0.85, smoothstep(0.0, 0.9, vT)) * (1.0 - smoothstep(0.97, 1.0, vT));
    gl_FragColor = vec4(tint, a * opacity);
  }
`;

export class NetNoteApp {
  readonly graph = new GraphView();
  readonly env = new Environment();
  readonly dock = new Dock();
  readonly hint = new Hint();
  readonly composer = new Composer();
  readonly search = new SearchPanel();
  /** a picture or a PDF, on its own panel */
  /** the picture / PDF panel the next file opens in (the others stay where they were put, or in decks) */
  viewer = new FileViewer(ERGO.cardWidth);
  readonly viewers: FileViewer[] = [this.viewer];
  /** pictures and PDFs from the library, loaded on first use */
  readonly media: Media;
  readonly cards: NoteCard[] = [];
  readonly input: TextInput;
  readonly manip: RoomManipulator;
  readonly wallGeo = new WallGeometry(ERGO.cardWidth, ERGO.cardWidth * 1.25);
  readonly wall = new WallView(this.wallGeo);
  readonly territories = new Territories(this.graph);
  readonly insightsPanel = new InsightsPanel();
  readonly flows = new FlowField();
  readonly tethers = new Tethers();
  readonly sound = new Sound();
  readonly tools = new ToolsRow();
  readonly companion = new Companion();
  readonly brain: CompanionBrain;
  /** card motion: where each shelf card is gliding to, when it appeared, when its note changed */
  private motion = new Map<NoteCard, { goal: Vector3; born: number; swap: number; face?: Vector3 }>();
  /**
   * Where you were and which way you faced when you last opened a note in the headset: the reading
   * card comes out to the right of THAT view (not of where you stood at the start), a little below
   * your eyes, at reading distance.
   */
  private readAt: Home | null = null;
  /** cards arriving out of their star and leaving back into it */
  readonly materializer = new Materializer();
  /** Lumen: thumb and index curled into a ring cast a cone of gold light that shows hidden links */
  readonly lens = new LensGesture();
  readonly hiddenLinks = new HiddenLinks();
  private readonly lensRim = new LensRim();
  readonly beam = new LumenBeam();
  /** the last finger ring read (tests, tuning) */
  ringSeen: { radius: number; facing: number } | null = null;
  /** the light's direction, smoothed (a hand is never quite still) */
  private beamDir: Vector3 | null = null;
  /** the pair the light rested on, kept a moment after it moves on */
  lensKeep: { i: number; key: string; a: number } | null = null;
  private readonly lensCaption = new Label();
  /** the zoom / spread readout floating between your hands while you pull them apart */
  private readonly pullReadout = new Label();
  /** ?kbdebug: the last few things the text field saw, floating over the panel you write in */
  private readonly kbLog: { label: Label; text: string }[] = [];
  /** the web of notes is out (in the headset it starts put away, only the thinking wall is there) */
  graphShown = true;
  /** ⌫ on the editor or writing panel held down: after a moment it keeps deleting */
  private backHold = { since: 0, next: 0, repeated: false };
  /** two claps in a row (hands or controllers) */
  readonly clapper = new ClapCounter();
  /** recent distances between the hands, to tell a clap (for the tests) */
  get clapTrace(): { t: number; d: number }[] {
    return this.clapper.trace;
  }
  private readonly flickers = { left: new FlickDetector(), right: new FlickDetector() };
  /** both hands pressing a stack of cards flat */
  /** panels flicked away break into light */
  readonly shatter = new Shatter();
  /** waking the room up */
  readonly boot = new BootSequence();
  /**
   * The headset starts asleep: nothing but the dark (or your room) until you clap twice. What is
   * kept dark, with whether it should be showing once it wakes, and when (s into the wake-up) it does.
   */
  asleep = false;
  private sleepers = new Map<Object3D, { show: boolean; at: number }>();
  /** both hands pinching empty space and pulling: zoom the web, or spread the note in focus */
  private pull: { d0: number; scale0: number; spread0: number; mode: 'zoom' | 'spread'; prev: Vector3 } | null = null;
  /** tests and screenshots: a ring held still at this place (world), instead of reading the hands */
  lensOverride: { centre: Vector3; radius: number; normal?: Vector3 } | null = null;
  /** a ring is forming near your face (not yet confirmed): a pinch then must not pull a card out */
  private lensForming = false;
  private lensOn = 0;
  private lensFound = 0;
  private lensKey = '';
  private lensRows: InsightRow[] = [];
  /** the pair you look at through the lens, and for how long */
  lensFocus: { key: string; pair: [string, string]; held: number } | null = null;
  private lensView: LensView | null = null;
  private lensChimed = false;
  private lensHinted = false;
  /** set while a pull opens a card: it starts at the hand instead of at the star */
  private pullFrom: Vector3 | null = null;
  /** path finder: waiting for the second note / the path found */
  private pathPick: string | null = null;
  private path: string[] | null = null;
  /** a pair the companion is showing */
  private suggestPair: [string, string] | null = null;
  private linkRows: InsightRow[] = [];
  private questionRows: InsightRow[] = [];
  private touring: { visited: string[]; next: number } | null = null;
  private timeMachine: { list: Born[]; i: number; acc: number; perStep: number; interval: number; doneAt: number } | null = null;
  private insightTab: InsightTab = 'links';
  private dismissed = new Set<string>();
  private rowsByKey = new Map<string, InsightRow>();
  private glide: { from: Vector3; to: Vector3; t0: number } | null = null;
  /** the graph turning a note round to face you (yaw about its centre, eased) */
  private turn: { angle: number; done: number; t0: number; dur: number } | null = null;
  /** cards hanging on the wall, and where */
  readonly onWall = new Map<NoteCard, WallSpot>();
  private zoom = new Map<NoteCard, WallZoom>();
  private hoveredCards = new Set<NoteCard>();
  private tags: WallTag[] = [];
  /** piles on the wall (top card first); all of a pile's cards share one wall spot */
  readonly wallPiles = new Decks<NoteCard>();
  /** the pile spread out into a row (one at a time); the others hang folded into a fan */
  private openPile: { cards: NoteCard[] } | null = null;
  /** a folded pile that a pointer went down on (it spreads out when let go) */
  private pilePick: { pointerId: number; card: NoteCard } | null = null;
  /** when a pile was last spread or folded (the pinch that did it presses nothing on a card) */
  private pileTapAt = 0;
  /** the tab under each pile */
  private pileChips: PileChip[] = [];
  private pileTop = new Map<PileChip, NoteCard>();
  private clusterCache = new Map<string, ClusterInfo>();
  private wallSig = '';
  private wallLoaded = false;
  private wallSaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** every thinking wall of this library; one is open (on your left) at a time */
  walls: { id: string; name: string; cards: SavedWallCard[] }[] = [];
  wallIdx = 0;
  readonly wallBar = new WallBar();
  private wallSwitching = false;
  private wallBarConfirm = false;
  private wallBarUntil = 0;
  /** the bar under the wall that moves the whole wall */
  readonly wallHandle = new WallHandle();
  private wallDrag: { pointerId: number; yaw0: number; from: Vector3; eye: Vector3; distance: number; sigAt: number } | null = null;
  /** the wall was carried somewhere else with its handle (kept until you recenter) */
  private wallMoved = false;

  private home: Home = { position: new Vector3(0, 1.6, 0), yaw: 0 };
  private fov: Fov = QUEST_FOV;
  private shelf: ShelfLayout = shelfFor(QUEST_FOV);
  private positions = new Map<string, Pos>();
  private connect: ConnectDrag | null = null;
  private panelDrag: PanelDrag | null = null;
  private rubber: Line;
  private catcher: Mesh;
  private writeMode: WriteMode | null = null;
  private pinned = new Set<string>();
  private moved = new Set<Panel>();
  /** cards stacked into decks (front first) */
  readonly decks = new Decks<Panel>();
  /** cards gliding into place: snapping edge to edge or onto a deck, or drawn out to a deck's front */
  private cardTween = new Map<Panel, { kind: 'snap' | 'flip'; t0: number; from: Vector3; fromQ: Quaternion; fromScale: number; to: CardPose }>();
  /** a card behind in a deck that a pointer went down on (it comes to the front when let go) */
  private deckPick: { pointerId: number; card: Panel } | null = null;
  /** the card brought to the front just now, and when (its buttons wait a moment: the same tap) */
  private fronted: { card: Panel; at: number } | null = null;
  /** what the carried card would snap to if let go now (for the sound when it first catches) */
  private snapHint: Panel | null = null;
  private tour = { clap: false, read: false, close: false, move: false, connect: false, menu: false };
  /** tips shown (or gestures you already used) on this device */
  private tipsSeen = new Set<TipKey>();
  /** the tip on show now, if any */
  tip: { key: TipKey; until: number } | null = null;
  private tipAt = -Infinity;
  /** notes read this session (for the Lumen tip) */
  private readCount = 0;
  private tourFinishedAt = 0;
  private immersive = false;
  /** mixed reality: real surfaces found by scene understanding */
  private room: { mixed: boolean; table: TableSpot | null; wall: WallFit | null; searchUntil: number; nextLook: number } = {
    mixed: false,
    table: null,
    wall: null,
    searchUntil: 0,
    nextLook: 0,
  };
  /** detected real-world planes (kept up to date by a small ECS system) */
  planes: Entity[] = [];
  private entities: Entity[] = [];
  /** objects that answer a fingertip (only the menu bar) */
  readonly pokeable: Object3D[] = [];
  private retiring: { entity: Entity | null; surface: Surface }[] = [];
  private toastTimer = 0;
  private lastVersion = -1;

  constructor(
    readonly world: World,
    readonly library: Library,
    private readonly opts: AppOptions = {},
  ) {
    this.input = new TextInput({ document, session: () => world.session });
    this.media = new Media(
      (p) => library.attachmentUrl(p),
      () => {
        for (const c of this.cards) c.invalidate();
      },
    );
    // typing (on any keyboard, including a surface keyboard on the desk): hands rest, nothing gets pressed
    this.input.onTyped = () => (Surface.quietUntil = performance.now() + 500);
    let detachedToast = 0;
    this.input.onDetached = () => {
      // once in a while, not on every key
      if (performance.now() - detachedToast < 4000) return;
      detachedToast = performance.now();
      this.toast(t().kbDetached);
    };
    // the headset keyboard has taken back all it typed: its Backspace goes no further, ⌫ on the panel does
    let bufferToast = 0;
    this.input.onBufferEmptied = () => {
      if (!this.world.session) return;
      if (performance.now() - bufferToast > 20000) {
        bufferToast = performance.now();
        this.toast(t().kbBufferOut);
      }
    };
    // a fingertip press on a panel button: a soft click where you touched it (hands have no motor)
    Surface.onPress = (_s, kind, at) => {
      if (kind === 'touch') this.sound.play('select', at, null);
    };
    this.manip = new RoomManipulator(this.graph.root);
    this.manip.onManipulate = () => this.tourDone('move');

    // an invisible shell around you catches pinches on "empty space" (moving the room)
    this.catcher = new Mesh(
      new SphereGeometry(30, 16, 8),
      new MeshBasicMaterial({ side: BackSide, transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
    );
    this.catcher.name = 'room-catcher';
    const rubberGeo = new BufferGeometry();
    rubberGeo.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
    this.rubber = new Line(rubberGeo, new LineBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.9, depthTest: false }));
    this.rubber.visible = false;
    this.rubber.frustumCulled = false;
    this.rubber.renderOrder = 20;
    this.rubber.raycast = () => undefined;

    const scene = world.scene;
    scene.add(this.env.group, this.rubber, this.wall.group, this.materializer.group, this.shatter.group, this.boot.group);
    this.register(this.catcher, false);
    this.register(this.graph.root, false);
    // only the floating menu bar answers a fingertip; every other panel is for the ray (they sit at
    // reading distance, out of reach, and touch there would only fight the ray)
    this.register(this.dock.mesh, true);
    for (const s of [this.composer, this.search, this.insightsPanel]) this.register(s.mesh, false);
    this.register(this.viewer.mesh, false);
    this.bindPanelDrag(this.viewer);
    this.register(this.wallBar.mesh, false);
    this.wallBar.mesh.visible = false;
    this.wallBar.onAction = (id) => this.onWallBar(id);
    scene.add(this.wallHandle.group);
    this.register(this.wallHandle.group, false);
    this.bindWallHandle();
    this.insightsPanel.mesh.visible = false;
    this.insightsPanel.onAction = (id, data) => this.onInsights(id, data);
    scene.add(this.hint.mesh);
    scene.add(...this.grabRings);
    // motion, sound and the companion
    this.graph.root.add(this.flows.points);
    this.graph.root.add(this.hiddenLinks.group);
    scene.add(this.lensRim.mesh, this.lensCaption.sprite, this.beam.group);
    this.lensCaption.sprite.center.set(0.5, 1);
    this.lensCaption.sprite.renderOrder = 5; // like the star names: a panel in front still covers it
    this.lensCaption.sprite.visible = false;
    scene.add(this.pullReadout.sprite);
    if (/[?&]kbdebug\b/.test(location.search)) {
      for (let i = 0; i < 6; i++) {
        const label = new Label();
        label.sprite.center.set(0.5, 0);
        label.sprite.renderOrder = 12;
        label.sprite.visible = false;
        scene.add(label.sprite);
        this.kbLog.push({ label, text: '' });
      }
      let n = 0;
      // every line is also kept in this browser (the last 600), so it can be copied out afterwards
      const KEY = 'netnote.kblog';
      let saved: string[] = [];
      try {
        saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
      } catch {
        saved = [];
      }
      saved.push(`--- ${new Date().toISOString()} ${navigator.userAgent}`);
      const save = (): void => {
        try {
          localStorage.setItem(KEY, JSON.stringify(saved.slice(-600)));
        } catch {
          /* storage full or blocked: the panel still shows it */
        }
      };
      // and sent (what was typed hidden) to a relay, so it can be read without a cable
      const upload = new KbUpload();
      upload.start(saved.slice(-150));
      this.input.onDebug = (line) => {
        const t = `${++n} ${(performance.now() / 1000).toFixed(2)}s ${line}`;
        console.log('[kb]', t);
        upload.push(t);
        for (let i = this.kbLog.length - 1; i > 0; i--) this.kbLog[i]!.text = this.kbLog[i - 1]!.text;
        if (this.kbLog[0]) this.kbLog[0].text = t;
        saved.push(t);
        save();
      };
      world.visibilityState.subscribe((v) => this.input.debugNote(`session ${v}`));
      // outside the headset: a button to copy the whole log
      const btn = document.createElement('button');
      btn.textContent = '复制键盘日志';
      btn.dataset.testid = 'kblog-copy';
      Object.assign(btn.style, {
        position: 'fixed',
        right: '12px',
        bottom: '12px',
        zIndex: '2147483646',
        padding: '14px 20px',
        font: '600 18px system-ui, sans-serif',
        color: '#021016',
        background: '#ffd166',
        border: '0',
        borderRadius: '10px',
      });
      btn.onclick = async () => {
        const text = saved.slice(-600).join('\n');
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = `已复制 ${saved.length} 行，粘贴给 Claude 即可`;
        } catch {
          // no clipboard: show it selected, ready to copy by hand
          const ta = document.createElement('textarea');
          ta.value = text;
          Object.assign(ta.style, { position: 'fixed', inset: '10%', zIndex: '2147483647', font: '12px monospace' });
          document.body.appendChild(ta);
          ta.select();
          btn.textContent = '请全选并复制上面的文字';
        }
      };
      document.body.appendChild(btn);
    }
    this.pullReadout.sprite.center.set(0.5, 0);
    this.pullReadout.sprite.renderOrder = 6;
    this.pullReadout.sprite.visible = false;
    scene.add(this.tethers.lines);
    this.register(this.tools.mesh, true); // the More row belongs to the menu bar
    this.tools.mesh.visible = false;
    this.tools.onAction = (id) => this.onTool(id as ToolAction);
    this.register(this.companion.group, false);
    this.register(this.companion.bubble.mesh, false);
    this.companion.bubble.onAction = (id) => this.onCompanion(id as SpeechButton);
    (this.companion.group as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void }).addEventListener('pointerup', (e) => {
      e.stopPropagation();
      this.brain.poke(performance.now());
      this.sound.play('pin', this.companion.group.position, this.world.session);
    });
    this.brain = new CompanionBrain(
      {
        suggestions: () =>
          this.linkRows
            .filter((r) => r.pair)
            .map((r) => {
              const [a, b] = r.pair!;
              const name = (id: string): string => this.library.vault?.notes.get(id)?.name ?? id;
              return { a, b, aName: name(a), bName: name(b), why: r.sub };
            }),
        questions: () => this.questionRows.map((r) => r.title),
        writing: () => this.writing || this.search.mesh.visible,
        busy: () => !!this.touring || !!this.timeMachine,
      },
      performance.now(),
    );
    const prefs = readPrefs();
    this.sound.enabled = this.sound.hapticsEnabled = prefs.sound;
    this.brain.enabled = prefs.pet;
    if (prefs.motion !== null) setReduceMotion(!prefs.motion);
    this.syncTools();
    const wake = (): void => this.brain.active(performance.now());
    for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, wake, { passive: true });
    window.addEventListener('pointerdown', () => this.sound.unlock(), { passive: true });
    this.composer.mesh.visible = false;
    this.search.mesh.visible = false;
    this.viewer.mesh.visible = false;
    this.viewer.onAction = (id, _data, s) => this.onViewer(id, s as FileViewer);
    this.hint.mesh.visible = false;

    this.readFovDesktop();
    this.bindGraph();
    this.bindCatcher();
    this.dock.onAction = (id) => this.onDock(id as DockAction);
    this.composer.onAction = (id) => this.onComposer(id);
    this.search.onAction = (id, data) => this.onSearch(id, data);
    this.search.colorOf = (p) => this.graph.colorOf(p);

    library.on('changed', () => this.refresh(false));
    library.on('insights', () => this.refresh(false));
    library.on('opened', () => {
      this.refresh(true);
      void this.restoreWall();
      void this.library
        .getState<string[]>('dismissed')
        .then((d) => {
          this.dismissed = new Set(Array.isArray(d) ? d : []);
          this.renderInsights();
        })
        .catch(() => undefined);
    });

    // scene understanding hands us the real planes as entities; keep a live list of them
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const app = this;
    class PlaneWatch extends createSystem({ planes: { required: [XRPlane] } }) {
      update(): void {
        app.planes = [...this.queries.planes.entities];
      }
    }
    world.registerSystem(PlaneWatch);

    world.visibilityState.subscribe((v) => {
      const now = v !== VisibilityState.NonImmersive;
      if (now && !this.immersive) this.onEnterSession();
      if (!now && this.immersive) this.onExitSession();
      this.immersive = now;
    });
  }

  private register(obj: Object3D, poke: boolean): Entity {
    const e = this.world.createTransformEntity(obj, { persistent: true });
    e.addComponent(RayInteractable);
    if (poke) {
      e.addComponent(PokeInteractable);
      this.pokeable.push(obj);
    }
    this.entities.push(e);
    return e;
  }

  // ---------- data ----------

  /** Rebuild the graph from the library (full = a different vault was opened). */
  refresh(full: boolean): void {
    const vault = this.library.vault;
    if (!vault) return;
    if (!full && vault.version === this.lastVersion) {
      this.graph.markStyleDirty();
      this.renderInsights();
      return;
    }
    this.lastVersion = vault.version;
    if (full) {
      this.media.clear();
      for (const v of [...this.viewers]) this.closeViewer(v, true);
    }
    const g = vault.graph();
    let insights = null;
    try {
      insights = this.library.insights();
    } catch {
      insights = null;
    }
    const nodes: LayoutNode[] = g.nodes.map((n) => ({ id: n.id, degree: n.degree, topic: insights?.topicOf.get(n.id), ghost: n.ghost }));
    const previous = full ? undefined : this.positions;
    this.positions = layoutGraph(nodes, g.links, { previous: previous?.size ? previous : undefined });
    if (full) void this.library.setState('layout', Object.fromEntries(this.positions));
    this.graph.setData(g, insights, this.positions);
    this.territories.set(insights?.topics ?? [], insights?.bridges ?? []);
    this.renderInsights();
    if (full) {
      this.fitGraph();
      for (const c of [...this.cards]) this.closeCard(c);
    } else {
      for (const c of this.cards) if (c.path) this.showCard(c.path, c);
    }
  }

  /** Scale the graph to ~1.15 m radius and set it on the "galaxy table" in front of you. */
  fitGraph(): void {
    const b = bounds(this.positions.values());
    // always straight ahead of you, clear of the wall on your left (also in mixed reality: a real
    // table can be anywhere, often to one side, where the graph would sit under the wall)
    const scale = ERGO.graphRadius / b.r;
    this.graph.root.scale.setScalar(scale);
    this.manip.minScale = scale * 0.15;
    this.manip.maxScale = scale * 12;
    const centre = new Vector3(b.cx, b.cy, b.cz);
    const h = this.home;
    const fwd = new Vector3(-Math.sin(h.yaw), 0, -Math.cos(h.yaw));
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.immersive ? ERGO.graphTilt : 0.12);
    this.graph.root.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), h.yaw).multiply(tilt);
    const target = h.position.clone().addScaledVector(fwd, this.immersive ? ERGO.graphDistance : ERGO.graphDistance * 1.45);
    target.y = h.position.y - (this.immersive ? ERGO.graphDrop : 0.25);
    // put the layout centre at the target point
    this.graph.root.position.copy(target).sub(centre.clone().multiplyScalar(scale).applyQuaternion(this.graph.root.quaternion));
  }

  // ---------- session ----------

  private onEnterSession(): void {
    this.input.end();
    // the headset starts asleep, dark: two claps wake everything up and bring your notes out
    // (?graph in the address starts awake with them out, e.g. for tests and demos). Only the first
    // time in after the app (or the page) was opened: coming back in later, everything is already out.
    const awake = /[?&]graph\b/.test(location.search) || this.wokeThisLaunch();
    // the menu bar starts folded away (left palm towards you + a quick pinch brings it out); ?graph
    // (tests, demos) starts with everything out
    this.setDockHidden(!awake);
    this.setGraphShown(awake, false);
    if (this.graphShown) {
      this.graph.playIntro();
      this.tour.clap = true;
    }
    requestAnimationFrame(() => {
      this.readFov();
      this.recenter();
      this.startTour();
      if (!awake) this.sleep();
    });
    const session = this.world.session;
    const blend = (session as (XRSession & { environmentBlendMode?: string }) | undefined)?.environmentBlendMode;
    const passthrough = blend === 'alpha-blend' || blend === 'additive';
    this.env.visible = !passthrough;
    this.graph.setPassthrough(passthrough);
    // In mixed reality you see your own hands: no drawn outline around them. The hand's invisible
    // depth shape stays, so panels and stars behind your real hand are still hidden by it. (In VR the
    // real hands are not visible, so the outline is what shows them there.)
    outlineMaterial.visible = !passthrough;
    this.territories.passthrough = passthrough;
    this.room = { mixed: passthrough, table: null, wall: null, searchUntil: performance.now() + 10000, nextLook: 0 };
    this.flows.setPassthrough(passthrough);
    this.sound.unlock();
    session?.addEventListener('selectstart', () => this.brain.active(performance.now()));
    // asleep, a trigger (or a pinch) wakes the room up too, for one hand or controllers that cannot clap
    session?.addEventListener('select', () => this.asleep && this.wake());
    setTimeout(() => this.brain.insightsReady(performance.now(), new Date().getHours()), 1500);
  }

  private onExitSession(): void {
    this.wakeNow();
    this.setGraphShown(true, false);
    this.pull = null;
    this.room = { mixed: false, table: null, wall: null, searchUntil: 0, nextLook: 0 };
    this.wall.setRadius(WALL_R);
    this.input.end();
    this.closeComposer();
    this.manip.cancel();
    this.env.visible = true;
    this.graph.setPassthrough(false);
    this.hint.show('');
    this.readFovDesktop();
    this.recenter();
  }

  private readFov(): void {
    const xrCam = this.world.renderer.xr.getCamera();
    const cams = (xrCam as unknown as { cameras?: { projectionMatrix: { elements: number[] } }[] }).cameras ?? [];
    if (cams.length >= 1) {
      let f = fovFromProjection(cams[0]!.projectionMatrix.elements);
      for (const c of cams.slice(1)) f = unionFov(f, fovFromProjection(c.projectionMatrix.elements));
      if (Number.isFinite(f.left + f.right + f.up + f.down)) this.fov = f;
    }
    this.shelf = shelfFor(this.fov);
  }

  /** A flat window shows far less than a headset: push the shelf back so a whole card fits. */
  private readFovDesktop(): void {
    this.fov = QUEST_FOV;
    this.shelf = { ...shelfFor(QUEST_FOV), radius: 1.75, activeAz: 11, drop: 0.12 };
  }

  private headPose(): { pos: Vector3; quat: Quaternion } {
    const cam = this.world.camera;
    cam.updateMatrixWorld();
    const pos = new Vector3().setFromMatrixPosition(cam.matrixWorld);
    const quat = new Quaternion().setFromRotationMatrix(cam.matrixWorld);
    return { pos, quat };
  }

  /** Bring everything back in front of wherever you face now. */
  recenter(): void {
    const { pos, quat } = this.headPose();
    if (pos.y < 0.5) pos.y = 1.2; // seated or reference space without floor
    this.home = { position: pos, yaw: yawOf(quat) };
    this.wall.anchor(pos, this.home.yaw);
    this.wallMoved = false;
    this.wallSig = '';
    this.fitGraph();
    this.moved.clear();
    this.decks.clear();
    this.cardTween.clear();
    this.readAt = null;
    this.layoutCards(true);
    this.placeDock(true);
  }

  // ---------- frame ----------

  update(dt: number): void {
    this.flushRetired();
    const { pos: eye, quat } = this.headPose();
    this.catcher.position.copy(eye);
    this.env.follow(eye.x, eye.z);
    this.manip.update(dt);
    const reduced = reduceMotion();
    this.graph.reducedMotion = reduced;
    this.graph.update(this.world.camera, dt);
    this.followLazily(eye, quat);
    this.animateCards(dt, reduced);
    this.settleOpenTouch();
    this.updateDecks(dt, reduced);
    this.updateCrushes();
    this.updateDeckBars(dt);
    this.materializer.update();
    this.shatter.update();
    // loading pictures and PDFs animate: repaint what shows them, ~30 times a second
    if (performance.now() - this.loaderAt > 33) {
      this.loaderAt = performance.now();
      for (const c of this.cards) if (c.mediaLoading && c.mesh.visible) c.invalidate();
      for (const v of this.viewers) if (v.loading && v.mesh.visible) v.invalidate();
    }
    for (const s of [
      this.dock,
      this.tools,
      this.composer,
      this.search,
      this.insightsPanel,
      this.wallBar,
      ...this.viewers,
      ...this.cards,
      ...this.tags,
      ...this.pileChips,
    ]) {
      s.update();
      s.tickGlass(dt, reduced);
    }
    this.focusCards();
    this.hint.update();
    this.hint.tick(dt);
    this.input.poll();
    this.updateBackHold();
    this.updateKbLog();
    if (this.composer.mesh.visible) this.composer.tick(dt);
    for (const c of this.cards) c.glide(dt);
    this.insightsPanel.glide(dt);
    this.updateLens(dt, eye, quat, reduced);
    this.updateConnect();
    this.updatePanelDrag();
    this.updateTouchReach();
    // controllers cannot make the palm gesture that opens the menu: with them it is always there
    if (this.dockHidden && this.immersive && this.controllersActive()) this.setDockHidden(false);
    this.updateRays();
    this.updateWall(dt);
    this.updateWallBar(dt, eye, quat);
    this.updateWallHandle(dt, eye);
    this.updateOverview(dt, eye, quat);
    this.lookForRoom(eye, quat);
    this.updateFlows(dt, reduced);
    this.updateTethers();
    this.updateExplore(dt);
    this.updateCompanion(dt, eye, quat, reduced);
    const up = new Vector3(0, 1, 0).applyQuaternion(quat);
    this.sound.listen(eye, FORWARD.clone().applyQuaternion(quat), up);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.nextTourHint();
    }
    this.updateTip();
    if (this.tourFinishedAt && performance.now() - this.tourFinishedAt > 5000 && this.toastTimer <= 0) {
      this.tourFinishedAt = 0;
      this.nextTourHint();
    }
    // the guide floats above the graph, a little closer than the stars, facing you
    const fwd = FORWARD.clone().applyQuaternion(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.home.yaw));
    this.hint.mesh.position.copy(this.home.position).addScaledVector(fwd, 1.45);
    this.hint.mesh.position.y = this.home.position.y + 0.36;
    if (this.immersive) this.hint.setController(!this.handsActive());
    faceTowards(this.hint.mesh, eye);
    this.keepAsleep();
  }

  /** Re-anchor the shelf and dock when you have turned far away from them (lazy follow). */
  private followLazily(eye: Vector3, quat: Quaternion): void {
    const yaw = yawOf(quat);
    const d = angleDiff(yaw, this.home.yaw);
    const wz = (angleDiff(this.wall.yaw, yaw) * 180) / Math.PI;
    const atWall = this.onWall.size > 0 && wz > WALL_AZ[0] - 15 && wz < WALL_AZ[1] + 8;
    if (!atWall && Math.abs(d) > (50 * Math.PI) / 180 && !this.manip.active && !this.panelDrag && !this.connect) {
      this.home = { position: eye.clone(), yaw };
      this.layoutCards(false);
    }
    this.placeDock(false, eye, yaw);
  }

  private dockYaw = 0;
  private placeDock(snap: boolean, eye = this.home.position, yaw = this.home.yaw): void {
    if (snap) this.dockYaw = yaw;
    else if (Math.abs(angleDiff(yaw, this.dockYaw)) > (28 * Math.PI) / 180) this.dockYaw += angleDiff(yaw, this.dockYaw) * 0.08;
    // desktop preview: the window is narrower than a headset view, keep the dock just inside it
    const pitch = ((this.immersive ? this.shelf.dockPitch : -17) * Math.PI) / 180;
    // with hands the menu comes within a fingertip's reach (an easy forward reach, 0.5 m from the eyes),
    // but no closer, or it would sit in the path of a hand pointing at the graph;
    // with controllers it stays a little further out, for the ray
    const r = this.immersive ? (this.handsActive() ? 0.5 : 0.55) : 0.95;
    const target = new Vector3(-Math.sin(this.dockYaw) * Math.cos(pitch) * r, Math.sin(pitch) * r, -Math.cos(this.dockYaw) * Math.cos(pitch) * r).add(eye);
    if (snap) this.dock.mesh.position.copy(target);
    else this.dock.mesh.position.lerp(target, 0.12);
    faceTowards(this.dock.mesh, eye);
    // the "More" row sits just above the dock
    this.tools.mesh.position.copy(this.dock.mesh.position).setY(this.dock.mesh.position.y + this.dock.heightM / 2 + this.tools.heightM / 2 + 0.012);
    faceTowards(this.tools.mesh, eye);
  }

  // ---------- graph input ----------

  private bindGraph(): void {
    const pick = (): Object3D | null => this.graph.pickMesh;
    const on = (type: string, fn: (e: XRPointerEvent) => void): void => {
      (this.graph.root as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void }).addEventListener(type, fn);
    };
    const idOf = (e: XRPointerEvent): string | null => {
      if (e.object !== pick() || e.instanceId === undefined) return null;
      return this.graph.nodes[e.instanceId]?.id ?? null;
    };
    on('pointermove', (e) => {
      if (this.connect) return;
      const id = idOf(e);
      if (id && id !== this.graph.hovered) this.sound.play('hover', this.graph.worldPos(id) ?? e.point, this.world.session);
      this.graph.setHovered(id);
    });
    on('pointerleave', () => this.graph.setHovered(null));
    on('pointerdown', (e) => {
      const id = idOf(e);
      if (!id || Surface.quiet(e)) return;
      e.stopPropagation();
      this.stopAutoTour();
      this.turn = null; // a star you grab stays where it is
      this.sound.play('grab', e.point, this.world.session);
      const hand = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
      this.connect = { pointerId: e.pointerId, from: id, startDir: dirOf(e), moved: false, target: null, startHand: hand, pulled: false };
      this.graph.root.setPointerCapture(e.pointerId);
      this.lastPointer.set(e.pointerId, e);
    });
    on('pointermove', (e) => {
      if (this.connect?.pointerId === e.pointerId) this.lastPointer.set(e.pointerId, e);
    });
    on('pointerup', (e) => {
      const c = this.connect;
      if (!c || c.pointerId !== e.pointerId) return;
      e.stopPropagation();
      this.graph.root.releasePointerCapture(e.pointerId);
      this.connect = null;
      this.rubber.visible = false;
      this.graph.setHighlight([]);
      if (c.pulled) {
        // the card already came out while pulling
      } else if (!c.moved) {
        this.select(c.from);
      } else if (c.target && c.target !== c.from) {
        void this.beginConnection(c.from, c.target);
      }
    });
  }

  private lastPointer = new Map<number, XRPointerEvent>();

  /** While dragging from a star: rubber band to the nearest star under the ray. */
  private updateConnect(): void {
    const c = this.connect;
    if (!c) return;
    const e = this.lastPointer.get(c.pointerId);
    if (!e) return;
    const origin = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
    const dir = dirOf(e);
    if (c.pulled) return;
    const from = this.graph.worldPos(c.from);
    if (!from) return;
    // raising a finger ring to your eye moves the hand towards you too: that is not a pull
    if (this.lensForming || this.lens.active) return;
    // Pinch & pull: drawing the hand back towards you (along the line from the star to your eyes)
    // stretches a thread out of the star; past PULL_DISTANCE the card comes out at your hand.
    const eye = this.headPose().pos;
    const towards = eye.clone().sub(from).normalize();
    const pull = origin.clone().sub(c.startHand).dot(towards);
    const sideways = c.moved && this.graph.nearestToRay(new Ray(origin, dir), 3.5, c.from);
    if (!sideways && pull > 0.025) {
      const k = Math.min(1, pull / PULL_DISTANCE);
      const attr = this.rubber.geometry.getAttribute('position') as Float32BufferAttribute;
      attr.setXYZ(0, from.x, from.y, from.z);
      attr.setXYZ(1, origin.x, origin.y, origin.z);
      attr.needsUpdate = true;
      const mat = this.rubber.material as LineBasicMaterial;
      mat.color.set(this.graph.colorOf(c.from));
      mat.opacity = 0.35 + 0.6 * k;
      this.rubber.visible = true;
      this.graph.setHighlight([c.from]);
      if (pull >= PULL_DISTANCE) {
        c.pulled = true;
        this.rubber.visible = false;
        mat.opacity = 0.9;
        this.pullFrom = origin.clone().addScaledVector(dir, 0.12);
        this.select(c.from);
        this.pullFrom = null;
        this.sound.play('whoosh', origin, this.world.session);
        this.tourDone('read');
      }
      return;
    }
    (this.rubber.material as LineBasicMaterial).opacity = 0.9;
    if (!c.moved && dir.angleTo(c.startDir) > (2.5 * Math.PI) / 180) c.moved = true;
    if (!c.moved) return;
    const target = this.graph.nearestToRay(new Ray(origin, dir), 3.5, c.from);
    c.target = target;
    const to = target ? this.graph.worldPos(target)! : origin.clone().addScaledVector(dir, origin.distanceTo(from));
    const attr = this.rubber.geometry.getAttribute('position') as Float32BufferAttribute;
    attr.setXYZ(0, from.x, from.y, from.z);
    attr.setXYZ(1, to.x, to.y, to.z);
    attr.needsUpdate = true;
    (this.rubber.material as LineBasicMaterial).color.set(target ? COLORS.gold : COLORS.textDim);
    this.rubber.visible = true;
    this.graph.setHighlight(target ? [c.from, target] : [c.from]);
  }

  private bindCatcher(): void {
    const on = (type: string, fn: (e: XRPointerEvent) => void): void => {
      (this.catcher as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void }).addEventListener(type, fn);
    };
    let mouse: { id: number; x: number; y: number } | null = null;
    /** the pointer went down on empty space and has not moved the view: a click there unfocuses */
    let still = false;
    on('pointerdown', (e) => {
      still = true;
      if (Surface.quiet(e)) return;
      this.stopAutoTour();
      this.catcher.setPointerCapture(e.pointerId);
      if (isScreenPointer(e)) {
        mouse = { id: e.pointerId, x: e.point.x, y: e.point.y };
        this.mouseLast = dirOf(e);
        return;
      }
      // a pinch on empty space only clears the focus (on release); the room is never moved by one hand
    });
    on('pointermove', (e) => {
      if (mouse && mouse.id === e.pointerId) {
        const d = dirOf(e);
        const last = this.mouseLast ?? d;
        if (d.angleTo(last) > 0.004) still = false;
        const dYaw = Math.atan2(d.x, -d.z) - Math.atan2(last.x, -last.z);
        const dPitch = Math.asin(Math.max(-1, Math.min(1, d.y))) - Math.asin(Math.max(-1, Math.min(1, last.y)));
        this.mouseLast = d;
        const pivot = this.graph.worldPos(this.graph.selected ?? '') ?? this.graphCentreWorld();
        const right = new Vector3(1, 0, 0).applyQuaternion(this.headPose().quat);
        this.manip.orbit(pivot, dYaw * 2.5, -dPitch * 2.5, right);
        return;
      }
      this.manip.move(e.pointerId, e.pointerPosition);
    });
    on('pointerup', (e) => {
      this.catcher.releasePointerCapture(e.pointerId);
      if (mouse && mouse.id === e.pointerId) {
        mouse = null;
        return;
      }
      this.manip.end(e.pointerId);
    });
    on('wheel', (e) => {
      const dy = e.deltaY ?? e.nativeEvent?.deltaY ?? 0;
      this.manip.zoom(this.graphCentreWorld(), Math.exp(-dy * 0.0015));
    });
    // a click on empty space closes unpinned cards (the original behaviour)
    // a click (a pinch) on empty space: back to no focus
    on('click', () => {
      if (this.manip.active || !still) return;
      still = false;
      this.unfocus();
    });
  }

  private mouseLast: Vector3 | null = null;

  /** No note in focus: the web shows all of itself again (open cards stay open). */
  unfocus(): void {
    if (!this.graph.selected) return;
    this.graph.setSelected(null);
    this.sound.play('select', this.headPose().pos, null);
  }

  private graphCentreWorld(): Vector3 {
    return this.graph.centre().applyMatrix4(this.graph.root.matrixWorld);
  }

  // ---------- reading ----------

  select(path: string, opts: { auto?: boolean; turned?: boolean } = {}): void {
    const vault = this.library.vault;
    if (!vault) return;
    if (!opts.auto) {
      this.stopAutoTour();
      this.stopTimeMachine();
      if (this.pathPick) {
        const from = this.pathPick;
        this.pathPick = null;
        this.hint.show('');
        for (const c of this.cards)
          if (c.pathPicking) {
            c.pathPicking = false;
            c.invalidate();
          }
        if (from !== path) this.findPath(from, path);
      } else if (this.path && !this.path.includes(path)) {
        this.path = null;
        this.graph.setHighlight([]);
      }
      if (this.suggestPair && !this.suggestPair.includes(path)) {
        this.suggestPair = null;
        this.graph.setHighlight(this.path ?? []);
      }
    }
    if (vault.attachments.has(path)) {
      // a picture or a PDF (its star is in the web when a note links to it)
      this.graph.setSelected(path);
      if (!opts.turned) this.turnTo(path);
      this.openFile(path);
      return;
    }
    if (!vault.notes.has(path)) {
      // a ghost: offer to write the missing note
      const node = this.graph.nodes[this.graph.index.get(path) ?? -1];
      if (node?.ghost) this.openComposer({ kind: 'new' }, node.name);
      return;
    }
    this.graph.setSelected(path);
    if (!opts.turned) this.turnTo(path);
    this.showCard(path);
    this.sound.play('select', this.graph.worldPos(path) ?? this.home.position, this.world.session);
    this.tourDone('read');
    // reading around: the light that finds what is not linked yet
    if (++this.readCount >= 4 && this.linkRows.some((r) => r.pair)) this.offerTip('lumen');
    // two cards out: they can go into one stack, and one fist then clears the lot
    const out = this.cards.filter((c) => c.mesh.visible && !this.onWall.has(c)).length;
    if (out >= 2 && !this.offerTip('stack') && out >= 3) this.offerTip('wall');
  }

  // ---------- pictures and PDFs ----------

  /** The library file a note's `target` (a link or an embed) names, when it is a file and not a note. */
  private attachmentFor(target: string, from: string): string | null {
    const vault = this.library.vault;
    if (!vault || vault.resolve(target, from) || !vault.isAttachmentTarget(target)) return null;
    return vault.findAttachment(target, from);
  }

  /** How a note's card draws the pictures and PDFs it embeds. */
  private cardMedia(from: string): CardMedia {
    const media = this.media;
    const info = (target: string): MediaInfo | null => {
      const file = this.attachmentFor(target, from);
      const a = file ? this.library.vault?.attachments.get(file) : undefined;
      return a && (a.kind === 'image' || a.kind === 'pdf') ? media.get(a.path, a.kind) : null;
    };
    const tr = t();
    return {
      aspect: (target) => {
        const m = info(target);
        return m ? m.aspect : 0.18;
      },
      draw: (ctx, target, x, y, w, h, hover) => {
        const m = info(target);
        const name = target.split('/').pop() ?? target;
        const g = m?.kind === 'pdf' ? this.media.progress(m.path) : null;
        const progress = g ? { p: g.p, text: tr.loadStage(g.stage, g.page) } : null;
        return drawMedia(
          ctx,
          m,
          name,
          x,
          y,
          w,
          h,
          hover,
          { loading: m ? tr.mediaLoading : tr.mediaMissing, failed: tr.mediaFailed, pdf: tr.mediaPdf },
          progress,
        );
      },
      get version() {
        return media.version;
      },
    };
  }

  /** Open a picture or a PDF on the viewer panel: where a note card opens, a little nearer (over it). */
  openFile(path: string): void {
    const a = this.library.vault?.attachments.get(path);
    if (!a) return;
    // the panel kept somewhere (moved, or in a deck) stays: this file opens in a new one
    let viewer = this.viewer;
    if (this.moved.has(viewer) || this.decks.of(viewer) || this.crushed.has(viewer)) {
      viewer = this.makeViewer();
      this.viewer = viewer;
    }
    const m: ViewerModel = { path, name: a.name, kind: a.kind, page: 1, pages: 0, image: null };
    viewer.set(m);
    this.showViewerPage(m, viewer);
    const v = viewer.mesh;
    if (!v.visible) {
      const head = this.headPose();
      const yaw = yawOf(head.quat);
      const az = -(this.shelf.activeAz * Math.PI) / 180;
      const d = 0.9;
      v.position.set(head.pos.x - Math.sin(yaw + az) * d, head.pos.y - 0.1, head.pos.z - Math.cos(yaw + az) * d);
      faceTowards(v, head.pos);
      v.scale.setScalar(1);
      v.material.opacity = 1;
      v.visible = true;
      // opening touching a panel already out there: it goes onto it
      const touch = this.findSnap(viewer, v.position);
      if (touch) this.stackOnto(viewer, touch.other);
    }
    v.visible = true;
    this.sound.play('open', v.position, this.world.session);
  }

  /** A further picture / PDF panel (the first one is made with the app). */
  private makeViewer(): FileViewer {
    const v = new FileViewer(ERGO.cardWidth);
    this.register(v.mesh, false);
    this.bindPanelDrag(v);
    v.mesh.visible = false;
    v.onAction = (id, _data, s) => this.onViewer(id, s as FileViewer);
    this.viewers.push(v);
    return v;
  }

  /** Close a picture / PDF panel (`quiet`: no sound). The spare one is only hidden, the others go. */
  private closeViewer(v: FileViewer, quiet = false): void {
    if (!quiet && v.mesh.visible) this.sound.play('close', v.mesh.position, null);
    this.decks.remove(v);
    this.cardTween.delete(v);
    this.moved.delete(v);
    this.crushed.delete(v);
    if (v === this.viewer) {
      v.mesh.visible = false;
      v.mesh.scale.setScalar(1);
      return;
    }
    this.viewers.splice(this.viewers.indexOf(v), 1);
    this.retire(v);
  }

  /** Load what a viewer shows: the picture, or the PDF page it is on. */
  private showViewerPage(m: ViewerModel, viewer: FileViewer): void {
    if (m.kind === 'image') {
      const info = this.media.get(m.path, 'image');
      const done = (): void => {
        if (viewer.model !== m) return;
        m.image = info.image;
        m.failed = info.failed;
        viewer.invalidate();
      };
      if (info.image || info.failed) done();
      else {
        const wait = setInterval(() => {
          if (info.image || info.failed || viewer.model !== m) {
            clearInterval(wait);
            done();
          }
        }, 60);
      }
      return;
    }
    if (m.kind !== 'pdf') {
      m.failed = true;
      viewer.invalidate();
      return;
    }
    const page = m.page;
    m.progress = () => this.media.progress(m.path, m.page);
    void this.media.doc(m.path).then((doc) => {
      if (viewer.model !== m) return;
      m.pages = doc?.numPages ?? 0;
      if (!doc) m.failed = true;
      viewer.invalidate();
    });
    m.turning = true;
    viewer.invalidate();
    void this.media.page(m.path, page).then((c) => {
      if (viewer.model !== m || m.page !== page) return;
      m.image = c;
      m.failed = !c;
      m.turning = false;
      viewer.invalidate();
    });
  }

  private loaderAt = 0;

  onViewer(id: string, v: FileViewer = this.viewer): void {
    const m = v.model;
    if (!m) return;
    // a panel behind in a deck only comes to the front
    if (this.decks.isBehind(v)) return;
    if (id === 'close') {
      this.closeViewer(v);
      return;
    }
    const to = id === 'next' ? m.page + 1 : id === 'prev' ? m.page - 1 : m.page;
    if (m.kind !== 'pdf' || to < 1 || (m.pages && to > m.pages) || to === m.page) return;
    m.page = to;
    this.showViewerPage(m, v);
    this.sound.play('select', v.mesh.position, null);
  }

  /** Show `path` in the active card (or in `card` when refreshing a pinned one). */
  showCard(path: string, card?: NoteCard): void {
    const vault = this.library.vault;
    const view = vault?.view(path);
    if (!vault || !view) return;
    let c = card ?? this.cards.find((x) => !this.pinned.has(x.path ?? '') && !this.onWall.has(x));
    const fresh = !c;
    if (!c) c = this.newCard();
    const changing = fresh || c.path !== path;
    let related: { path: string; name: string; reason: string }[] = [];
    try {
      const ins = this.library.insights();
      const name = (p: string): string => vault.notes.get(p)?.name ?? p;
      related = relatedFor(ins, path).map((r) => ({ path: r.other, name: name(r.other), reason: reasonText(r, name) }));
    } catch {
      related = [];
    }
    const m = this.motion.get(c);
    if (m && c.path !== path) m.swap = performance.now();
    if (changing && !card && this.immersive && !this.moved.has(c)) {
      const head = this.headPose();
      this.readAt = { position: head.pos, yaw: yawOf(head.quat) };
    }
    if (!card) this.brain.opened({ path, name: view.note.name, backlinks: view.backlinks.length }, performance.now());
    c.show({
      view,
      color: this.graph.colorOf(path),
      related,
      resolve: (target) => vault.resolve(target, path),
      pinned: this.pinned.has(path),
      onWall: this.onWall.has(c),
      media: this.cardMedia(path),
    });
    c.mesh.visible = true;
    this.layoutCards(false);
    if (changing && !reduceMotion()) {
      const star = this.graph.worldPos(path);
      if (fresh && star) {
        // the card flies out of its star (or out of your hand after a pull) to the reading shelf
        const eye = this.headPose().pos;
        const start = this.pullFrom ?? star.clone().lerp(eye, 0.12);
        c.mesh.position.copy(start);
        faceTowards(c.mesh, this.home.position);
      }
      if (star || fresh) this.materializer.arrive(c.mesh, () => this.graph.worldPos(path), this.graph.colorOf(path));
    }
  }

  private newCard(): NoteCard {
    const c = new NoteCard(ERGO.cardWidth);
    c.onAction = (id, data, s) => this.onCard(s as NoteCard, id, data);
    this.register(c.mesh, false);
    this.bindPanelDrag(c);
    const m = c.mesh as unknown as { addEventListener(t: string, f: () => void): void };
    m.addEventListener('pointerenter', () => this.hoveredCards.add(c));
    m.addEventListener('pointerleave', () => this.hoveredCards.delete(c));
    this.cards.unshift(c);
    this.motion.set(c, { goal: new Vector3(), born: performance.now(), swap: 0 });
    c.mesh.scale.setScalar(reduceMotion() ? 1 : MOTION.popFrom);
    this.sound.play('open', this.home.position, null);
    return c;
  }

  /**
   * Take a panel out of the scene. It disappears now, but its entity is only torn down at the start of
   * the next frame: the tap that closed it is still being delivered to it, and tearing it down in the
   * middle of that delivery breaks the pointer system and stops the whole render loop.
   */
  private retire(s: Surface): void {
    s.mesh.visible = false;
    s.onAction = null;
    const e = this.entities.find((x) => x.object3D === s.mesh);
    if (e) this.entities.splice(this.entities.indexOf(e), 1);
    this.retiring.push({ entity: e ?? null, surface: s });
  }

  private flushRetired(): void {
    if (!this.retiring.length) return;
    const list = this.retiring;
    this.retiring = [];
    for (const { entity, surface } of list) {
      try {
        if (entity) entity.dispose();
        else surface.dispose();
      } catch (err) {
        console.warn('panel cleanup failed', err);
      }
    }
  }

  private closeCard(c: NoteCard): void {
    if (!this.cards.includes(c) && !this.onWall.has(c)) return; // already closed (a double tap)
    if (c.path) this.pinned.delete(c.path);
    const i = this.cards.indexOf(c);
    if (i >= 0) this.cards.splice(i, 1);
    this.moved.delete(c);
    this.decks.remove(c);
    this.cardTween.delete(c);
    this.wallPiles.remove(c);
    this.hoveredCards.delete(c);
    this.zoom.delete(c);
    this.motion.delete(c);
    this.sound.play('close', c.mesh.position, null);
    const star = c.path ? this.graph.worldPos(c.path) : null;
    if (star && c.mesh.visible && !reduceMotion())
      this.materializer.leave(c.mesh, c.widthM * c.mesh.scale.x, c.heightM * c.mesh.scale.y, star, this.graph.colorOf(c.path!));
    if (this.onWall.delete(c)) this.wallChanged();
    this.retire(c);
    // the web goes back to no focus (it does not jump to some other card's note)
    if (this.graph.selected === c.path) this.graph.setSelected(null);
  }

  /** Active card at the shelf's sweet spot; pinned cards fan out to its right, then to the left. */
  private layoutCards(snap: boolean): void {
    const s = this.shelf;
    const shelf = this.cards.filter((c) => !this.onWall.has(c));
    const active = shelf.filter((c) => !this.pinned.has(c.path ?? ''));
    const pinned = shelf.filter((c) => this.pinned.has(c.path ?? ''));
    const slots: [NoteCard, number][] = [];
    if (active[0]) slots.push([active[0], s.activeAz]);
    const readAt = this.readAt ?? this.home;
    pinned.forEach((c, i) => {
      const k = Math.floor(i / 2) + 1;
      const az = i % 2 === 0 ? s.activeAz + k * (s.cardDeg + 3) : s.activeAz - k * (s.cardDeg + 3) - 4;
      slots.push([c, az]);
    });
    for (const [c, az] of slots) {
      if (this.moved.has(c)) continue;
      // the reading card to the right of your view when you opened it; kept ones fan out from home
      const from = c === active[0] ? readAt : this.home;
      const p = shelfPoint(from, az, -s.drop, s.radius);
      // the card you open touching a panel already out there: once it has come out, it goes onto it
      if (c === active[0]) {
        const touch = this.findSnap(c, p);
        this.openTouch = touch ? { card: c, other: touch.other, t: performance.now() } : null;
      }
      const m = this.motion.get(c);
      m?.goal.copy(p);
      if (m) m.face = from.position.clone();
      if (snap || !c.mesh.userData.placed) {
        c.mesh.position.copy(p);
        c.mesh.userData.placed = true;
      }
      faceTowards(c.mesh, from.position);
    }
  }

  /** the card just opened touches a panel already out: it goes onto it once it has come out */
  private openTouch: { card: NoteCard; other: Panel; t: number } | null = null;
  /** what the last card stacked went onto (tests) */
  activeSnap: { other: Panel; kind: Snap['kind'] } | null = null;

  private settleOpenTouch(): void {
    const o = this.openTouch;
    if (!o || o.card.arriving || performance.now() - o.t < 250) return;
    this.openTouch = null;
    if (!this.cards.includes(o.card) || this.moved.has(o.card) || !o.other.mesh.visible || this.decks.of(o.card)) return;
    this.stackOnto(o.card, o.other);
  }

  private onCard(card: NoteCard, id: string, data: string | undefined): void {
    const path = card.path;
    if (!path) return;
    // a card behind in a deck only comes to the front; the tap that brought it does nothing more
    if (this.decks.isBehind(card)) return;
    if (this.fronted?.card === card && performance.now() - this.fronted.at < 350) return;
    // a folded pile on the wall only spreads out; the pinch that spread or folded it presses nothing
    if (this.pileFolded(card) || (this.wallPiles.of(card) && performance.now() - this.pileTapAt < 350)) return;
    if (id !== 'path') this.stopAutoTour();
    switch (id) {
      case 'close':
        this.closeCard(card);
        this.layoutCards(false);
        this.tourDone('close');
        // closed with the button: a flick does that from anywhere
        this.offerTip('flick');
        break;
      case 'path':
        if (this.pathPick === path) {
          this.pathPick = null;
          this.hint.show('');
        } else {
          this.pathPick = path;
          this.toastTimer = 0;
          this.hint.show(t().pathPick);
        }
        card.pathPicking = this.pathPick === path;
        card.invalidate();
        break;
      case 'pin':
        this.sound.play('pin', card.mesh.position, this.world.session);
        if (this.pinned.has(path)) this.pinned.delete(path);
        else this.pinned.add(path);
        this.showCard(path, card);
        break;
      case 'append':
        // more for the note, written fresh (the headset keyboard does that well)
        this.openComposer({ kind: 'append', path }, '');
        break;
      case 'edit':
        this.editIn2D(path);
        break;
      case 'rename':
        this.openComposer({ kind: 'rename', path }, this.library.vault?.notes.get(path)?.name ?? '');
        break;
      case 'delete':
        if (!card.confirmDelete) {
          card.confirmDelete = true;
          card.invalidate();
          break;
        }
        void this.library
          .deleteNote(path)
          .then(() => {
            for (const c of this.cards.filter((x) => x.path === path)) this.closeCard(c);
            this.layoutCards(false);
            this.toast(t().deleted);
          })
          .catch((e: unknown) => this.toast(e instanceof Error ? e.message : String(e)));
        break;
      case 'wall':
        if (this.onWall.has(card)) this.takeDown(card);
        else this.putOnWall(card);
        break;
      case 'tab':
        card.setTab(data as 'out' | 'in' | 'related');
        break;
      case 'row':
        if (data) this.select(data);
        break;
      case 'link': {
        // a picture or a PDF the note embeds or links to: open it
        const file = data ? this.attachmentFor(data, path) : null;
        if (file) {
          this.openFile(file);
          break;
        }
        const target = data ? this.library.vault?.resolve(data, path) : null;
        if (target) this.select(target);
        else if (data) this.openComposer({ kind: 'new' }, data);
        break;
      }
      case 'accept':
        if (data) void this.beginConnection(path, data);
        break;
      case 'unlink':
        if (!data) break;
        if (card.confirmUnlink !== data) {
          card.confirmUnlink = data;
          card.invalidate();
          break;
        }
        card.confirmUnlink = null;
        void this.library
          .unlink(path, data)
          .then(() => {
            this.toast(t().unlinked);
            this.sound.play('select', this.graph.worldPos(data) ?? this.home.position, this.world.session);
            this.select(path);
          })
          .catch((e: unknown) => this.toast(e instanceof Error ? e.message : String(e)));
        break;
    }
  }

  // ---------- moving panels by their top edge ----------

  private bindPanelDrag(s: Surface): void {
    const m = s.mesh as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void };
    m.addEventListener('pointerdown', (e) => {
      // a card behind in a deck: only its top strip shows, and picking it brings it to the front
      if ((s instanceof NoteCard || s instanceof FileViewer) && this.decks.isBehind(s)) {
        this.deckPick = { pointerId: e.pointerId, card: s };
        return;
      }
      // a folded pile on the wall: a pinch anywhere on it spreads it out
      if (s instanceof NoteCard && this.pileFolded(s)) {
        this.pilePick = { pointerId: e.pointerId, card: s };
        return;
      }
      // the top strip is the handle (taller on the wall, where cards hang at half size)
      if (!e.uv || e.uv.y < (s instanceof NoteCard && this.onWall.has(s) ? 0.8 : 0.9)) return;
      // taking the front card of a deck takes it off the deck (and a card of a spread pile, off the pile)
      if (s instanceof NoteCard || s instanceof FileViewer) {
        this.decks.remove(s);
        this.cardTween.delete(s);
      }
      if (s instanceof NoteCard) this.wallPiles.remove(s);
      const origin = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
      this.panelDrag = {
        pointerId: e.pointerId,
        surface: s,
        distance: origin.distanceTo(s.mesh.position),
        vel: new Vector3(),
        last: s.mesh.position.clone(),
        lastT: performance.now(),
      };
      this.lastPointer.set(e.pointerId, e);
      s.mesh.setPointerCapture(e.pointerId);
    });
    m.addEventListener('pointermove', (e) => {
      if (this.panelDrag?.pointerId === e.pointerId) this.lastPointer.set(e.pointerId, e);
    });
    m.addEventListener('pointerup', (e) => {
      if (this.pilePick?.pointerId === e.pointerId) {
        const c = this.pilePick.card;
        this.pilePick = null;
        if (c === s) this.spreadPile(c);
        return;
      }
      if (this.deckPick?.pointerId === e.pointerId) {
        const c = this.deckPick.card;
        this.deckPick = null;
        if (c === s) this.bringToFront(c);
        return;
      }
      if (this.panelDrag?.pointerId === e.pointerId) {
        s.mesh.releasePointerCapture(e.pointerId);
        const d = this.panelDrag;
        this.panelDrag = null;
        if (s instanceof NoteCard) {
          if (this.isToss(d) && !this.onWall.has(s) && !this.wallGeo.inZone(this.locateOnWall(s.mesh.position))) {
            this.sound.play('whoosh', s.mesh.position, this.world.session);
            this.closeCard(s);
          } else this.dropCard(s);
        } else if (s instanceof FileViewer) {
          if (this.isToss(d)) {
            this.sound.play('whoosh', s.mesh.position, this.world.session);
            this.closeViewer(s);
          } else this.placeCard(s);
        }
      }
    });
  }

  /**
   * Was the card let go in a quick toss? Sideways or away from you, never towards you (that is
   * bringing it closer to read) and never a slow move (that is placing it).
   */
  private isToss(d: PanelDrag): boolean {
    if (performance.now() - d.lastT > 90) return false;
    const eye = this.headPose().pos;
    const away = d.surface.mesh.position.clone().sub(eye).normalize();
    if (d.vel.dot(away) < -0.3) return false;
    return d.vel.length() > TOSS_SPEED;
  }

  private updatePanelDrag(): void {
    const d = this.panelDrag;
    if (!d) return;
    const e = this.lastPointer.get(d.pointerId);
    if (!e) return;
    const origin = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
    const target = origin.clone().addScaledVector(dirOf(e), d.distance);
    const panel = d.surface instanceof NoteCard || d.surface instanceof FileViewer ? d.surface : null;
    if (target.distanceTo(d.surface.mesh.position) > 0.01 && panel) this.moved.add(panel);
    d.surface.mesh.position.lerp(target, 0.5);
    faceTowards(d.surface.mesh, this.headPose().pos);
    // near another card it is drawn towards where it would snap, turning to lie in its plane
    if (panel && (panel instanceof FileViewer || !this.wallGeo.inZone(this.locateOnWall(target)))) {
      const snap = this.findSnap(panel, target);
      if (snap) {
        d.surface.mesh.position.lerp(snap.pose.p, 0.35);
        d.surface.mesh.quaternion.slerp(snap.pose.q, 0.6);
      }
      const other = snap?.other ?? null;
      if (other && other !== this.snapHint) this.sound.play('hover', snap!.pose.p, this.world.session);
      this.snapHint = other;
    }
    const now = performance.now();
    const ms = now - d.lastT;
    if (ms >= 8) {
      const v = d.surface.mesh.position
        .clone()
        .sub(d.last)
        .divideScalar(ms / 1000);
      d.vel.lerp(v, 0.5);
      d.last.copy(d.surface.mesh.position);
      d.lastT = now;
    }
    // shrinks to wall size while it's over the wall, so you see how it will hang there
    if (d.surface instanceof NoteCard) {
      const over = this.wallGeo.inZone(this.locateOnWall(d.surface.mesh.position));
      const want = over ? WALL_SCALE : 1;
      d.surface.mesh.scale.setScalar(d.surface.mesh.scale.x + (want - d.surface.mesh.scale.x) * 0.25);
    }
  }

  // ---------- writing ----------

  private openComposer(mode: WriteMode, initial = ''): void {
    const vault = this.library.vault;
    if (!vault) return;
    this.writeMode = mode;
    const tr = t();
    let title = tr.newNoteTitle;
    let context = '';
    let placeholder = '';
    let skippable = false;
    let accent: string = COLORS.accent;
    if (mode.kind === 'append') {
      title = tr.addToNote;
      context = vault.notes.get(mode.path)?.name ?? '';
      accent = this.graph.colorOf(mode.path);
    } else if (mode.kind === 'reason') {
      title = tr.whyLinked;
      context = `${vault.notes.get(mode.from)?.name ?? mode.from}  ↔  ${vault.notes.get(mode.to)?.name ?? mode.to}`;
      placeholder = tr.reasonPlaceholder;
      skippable = true;
      accent = COLORS.gold;
    } else if (mode.kind === 'rename') {
      title = tr.renameTitle;
      context = vault.notes.get(mode.path)?.name ?? '';
      accent = this.graph.colorOf(mode.path);
    } else if (mode.kind === 'wallName') {
      title = tr.wallRenameTitle;
      context = this.walls[this.wallIdx]?.name ?? '';
      accent = COLORS.gold;
    } else if (mode.kind === 'answer') {
      title = tr.answerTitle;
      context = mode.question;
      accent = COLORS.gold;
    }
    const render = (): void =>
      this.composer.set({
        title,
        context,
        placeholder,
        text: this.input.text,
        caret: this.input.caret,
        keyboardOpen: this.input.typing,
        skippable,
        accent,
        hint: this.immersive && this.input.typing ? tr.keyboardReturnHint : tr.keyboardHint,
      });
    this.input.begin(initial, render, { multiline: mode.kind !== 'reason' && mode.kind !== 'rename' && mode.kind !== 'wallName' });
    this.input.onSubmit = () => void this.saveComposer();
    this.input.onCancel = () => this.cancelComposer();
    render();
    // the writing card sits low and close, where the keyboard will appear just beneath it
    // (the menu steps aside meanwhile, so nothing sits between the card and the keyboard)
    const p = shelfPoint(this.home, 0, -0.1, 0.62);
    this.composer.mesh.position.copy(p);
    faceTowards(this.composer.mesh, this.home.position);
    this.composer.mesh.visible = true;
    this.dock.mesh.visible = false;
    if (!this.immersive) this.input.showKeyboard(); // desktop: type straight away
  }

  /** ?kbdebug: stack the field's log above the panel you write in. */
  private updateKbLog(): void {
    if (!this.kbLog.length) return;
    const panel = this.composer.mesh.visible ? this.composer : this.search.mesh.visible ? this.search : null;
    const eye = this.headPose().pos;
    this.kbLog.forEach((l, i) => {
      l.label.sprite.visible = !!panel && !!l.text;
      if (!panel || !l.text) return;
      l.label.set(l.text, KB_LOG_LABEL);
      const p = panel.mesh.position.clone().add(new Vector3(0, panel.heightM / 2 + 0.02 + i * 0.022, 0));
      l.label.sprite.position.copy(p);
      l.label.setHeight(Math.max(0.3, p.distanceTo(eye)) * Math.tan((1.1 * Math.PI) / 180), 1);
      l.label.opacity = 1 - i * 0.12;
    });
  }

  /** Is the outline drawn around tracked hands? (Not in mixed reality: you see your real hands.) */
  get handOutline(): boolean {
    return outlineMaterial.visible;
  }

  get writing(): boolean {
    return this.composer.mesh.visible;
  }

  /** Holding ⌫ on the writing panel: one character, then after 0.45 s a steady run. */
  private updateBackHold(): void {
    const held = this.composer.mesh.visible && this.composer.pressedId === 'delete';
    const now = performance.now();
    const h = this.backHold;
    if (!held) {
      // the click that ends a run must not delete one more (it is read on the same let-go)
      if (h.since && h.repeated) setTimeout(() => (this.backHold.repeated = false), 0);
      h.since = 0;
      return;
    }
    if (!h.since) {
      h.since = now;
      h.next = now + 450;
      h.repeated = false;
      return;
    }
    if (now >= h.next) {
      this.input.backspace();
      h.repeated = true;
      h.next = now + 75;
    }
  }

  /** A pinch on the text: put the cursor where it landed, and bring up the keyboard. */
  private placeCaret(at: number | null): void {
    if (at !== null) this.input.setCaret(at);
    this.input.showKeyboard();
  }

  /**
   * Changing what a note already says happens in the 2D page (the headset's keyboard cannot take the
   * text that is there, so in here you could only add to it): leave the room and open it there, ready
   * to write. New notes, notes on links and links themselves are still written in here.
   */
  editIn2D(path: string): void {
    this.input.end();
    this.closeComposer();
    this.sound.play('select', this.home.position, null);
    if (this.immersive) this.world.exitXR();
    this.opts.onEdit?.(path);
  }

  private onComposer(id: string): void {
    if (id === 'type') this.placeCaret(this.composer.caretAtPoint(this.composer.lastPoint));
    else if (id === 'delete') {
      if (!this.backHold.repeated) this.input.backspace();
    } else if (id === 'word') this.input.deleteWord();
    else if (id === 'save') void this.saveComposer();
    else if (id === 'cancel') {
      if (this.writeMode?.kind === 'reason') void this.saveComposer(true);
      else this.cancelComposer();
    }
  }

  private cancelComposer(): void {
    this.input.end();
    this.closeComposer();
  }

  private closeComposer(): void {
    this.composer.mesh.visible = false;
    this.dock.mesh.visible = !this.dockHidden;
    this.writeMode = null;
  }

  private saving = false;

  private async saveComposer(skipText = false): Promise<void> {
    if (this.saving) return;
    // the headset keyboard may still hold what was typed: let it hand the text over first
    this.saving = true;
    try {
      await this.input.flush();
    } finally {
      this.saving = false;
    }
    const mode = this.writeMode;
    const text = this.input.end().trim();
    this.closeComposer();
    if (!mode) return;
    const lib = this.library;
    try {
      if (mode.kind === 'new') {
        if (!text) return;
        const [first, ...rest] = text.split('\n');
        const title = (first ?? '').replace(/^#+\s*/, '').slice(0, 80) || t().newNoteTitle;
        const body = rest.join('\n').trim();
        const path = await lib.createNote(title, 'Inbox', `# ${title}\n\n${body}\n`);
        this.toast(t().saved);
        this.brain.created(performance.now());
        this.select(path);
      } else if (mode.kind === 'append') {
        if (!text) return;
        const note = lib.vault?.notes.get(mode.path);
        if (!note) return;
        await lib.saveNote(mode.path, note.raw.replace(/\s+$/, '') + '\n\n' + text + '\n');
        this.toast(t().saved);
        this.brain.saved(performance.now());
        this.showCard(mode.path);
      } else if (mode.kind === 'rename') {
        if (!text) return;
        const changed = await lib.rename(mode.path, text);
        const now = changed[0]; // the note's new path comes first, then the notes whose links were updated
        this.toast(t().renamed(changed.length));
        if (!now) return;
        // the same cards (on the shelf or on the wall) now show the renamed note
        for (const c of this.cards.filter((x) => x.path === mode.path)) {
          if (this.pinned.delete(mode.path)) this.pinned.add(now);
          this.showCard(now, c);
        }
        this.graph.setSelected(now);
        // the walls that are not open keep the note under its new name too
        for (const w of this.walls) for (const c of w.cards) if (c.path === mode.path) c.path = now;
        this.wallChanged();
      } else if (mode.kind === 'wallName') {
        const w = this.walls[this.wallIdx];
        if (!text || !w) return;
        w.name = text.slice(0, 40);
        this.wallChanged();
      } else if (mode.kind === 'answer') {
        if (!text) return;
        const vault = lib.vault;
        if (!vault) return;
        const [first, ...rest] = text.split('\n');
        const title = (first ?? '').replace(/^#+\s*/, '').slice(0, 80) || t().answerTitle;
        const probe = `Inbox/${title}.md`;
        const sources = mode.paths.map((p) => `[[${vault.linkText(probe, p)}]]`).join(' · ');
        const body = [rest.join('\n').trim(), mode.question ? `> ${mode.question}` : '', `${t().sources}: ${sources}`].filter(Boolean).join('\n\n');
        const path = await lib.createNote(title, 'Inbox', `# ${title}\n\n${body}\n`);
        this.toast(t().saved);
        this.addToGroup(path, mode.paths);
      } else if (mode.kind === 'reason') {
        const written = await lib.link(mode.from, mode.to, skipText ? '' : text);
        this.toast(t().linked);
        this.brain.linked(performance.now());
        this.sound.play('link', this.graph.worldPos(mode.to) ?? this.home.position, this.world.session);
        this.tourDone('connect');
        this.offerTip('insights');
        this.select(written);
      }
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err));
    }
  }

  /** A new connection: ask why (one line, optional), then write it into the note. */
  private beginConnection(from: string, to: string): Promise<void> {
    const vault = this.library.vault;
    if (!vault?.notes.has(from) || (!vault.notes.has(to) && !vault.attachments.has(to))) {
      this.toast(t().noLinks);
      return Promise.resolve();
    }
    this.graph.setHighlight([from, to]);
    this.openComposer({ kind: 'reason', from, to });
    return Promise.resolve();
  }

  // ---------- the thinking wall ----------

  private locateOnWall(p: Vector3): WallSpot & { r: number } {
    return this.wallGeo.locate(this.wall.origin, this.wall.yaw, p);
  }

  private wallSpots(except?: NoteCard): WallSpot[] {
    return [...this.onWall].filter(([c]) => c !== except).map(([, s]) => s);
  }

  /** Hang a card on the wall at `spot` (or the next free place). A note is on the wall at most once. */
  putOnWall(card: NoteCard, spot?: WallSpot): void {
    const path = card.path;
    if (!path) return;
    const dup = [...this.onWall.keys()].find((c) => c !== card && c.path === path);
    if (dup) {
      this.closeCard(card);
      this.zoomOf(dup).want = true; // already there: bring it forward so you see where
      return;
    }
    if (!this.onWall.size && !this.wallMoved) this.wall.anchor(this.home.position, this.home.yaw);
    const others = this.wallSpots(card);
    this.onWall.set(card, this.wallGeo.settle(spot ?? this.wallGeo.nextFree(others) ?? { az: -40, h: 0 }, others));
    this.pinned.delete(path);
    this.moved.delete(card);
    this.decks.remove(card);
    this.cardTween.delete(card);
    this.wallPiles.remove(card);
    this.showCard(path, card);
    this.wallChanged();
    this.tipKnown('wall');
    const name = this.walls[this.wallIdx]?.name;
    if (name && this.walls.length > 1) this.toast(t().wallPut(name));
  }

  /** Take a card off the wall: it becomes a pinned card on the reading shelf. */
  private takeDown(card: NoteCard): void {
    if (!card.path || !this.onWall.delete(card)) return;
    this.wallPiles.remove(card);
    this.zoom.delete(card);
    card.mesh.scale.setScalar(1);
    this.pinned.add(card.path);
    this.moved.delete(card);
    this.showCard(card.path, card);
    this.wallChanged();
  }

  /** A carried card was let go: near the wall it sticks there (next to a card = same group). */
  private dropCard(card: NoteCard): void {
    const s = this.locateOnWall(card.mesh.position);
    if (this.wallGeo.inZone(s)) {
      // right on top of a card hanging there: the two make a pile
      const under = this.wallCardUnder(card, s);
      if (under) {
        this.pileOnWall(card, under);
        return;
      }
      if (this.onWall.has(card)) {
        this.onWall.set(card, this.wallGeo.settle(s, this.wallSpots(card)));
        this.moved.delete(card);
        this.wallChanged();
      } else this.putOnWall(card, s);
    } else if (this.onWall.has(card)) {
      // pulled off the wall: it stays where you left it, pinned
      this.onWall.delete(card);
      this.wallPiles.remove(card);
      card.mesh.scale.setScalar(1);
      if (card.path) this.pinned.add(card.path);
      this.moved.add(card);
      if (card.path) this.showCard(card.path, card);
      this.wallChanged();
    } else this.placeCard(card);
  }

  // ---------- cards in the air: snapping edge to edge, decks, bring to front ----------

  /** The pose of a card (or, for the front of a deck, of the deck). */
  private poseOf(c: Panel): CardPose {
    const d = this.decks.of(c);
    if (d && d.cards[0] === c) return d.base;
    return { p: c.mesh.position.clone(), q: c.mesh.quaternion.clone() };
  }

  /** What a card at `p` would snap to among the other cards in the air (the nearest that takes it). */
  private findSnap(card: Panel, p: Vector3): (Snap & { other: Panel }) | null {
    let best: (Snap & { other: Panel }) | null = null;
    let bestD = Infinity;
    for (const o of this.airPanels()) {
      if (o === card || this.decks.isBehind(o) || this.cardTween.get(o)?.kind === 'flip' || this.crushed.has(o)) continue;
      // a panel in a deck: the deck is where its front card stands
      if (this.decks.of(card) && this.decks.of(card) === this.decks.of(o)) continue;
      const pose = this.poseOf(o);
      const snap = snapTo(p, card.widthM, card.heightM, pose, o.widthM, o.heightM);
      const dist = pose.p.distanceTo(p);
      if (snap && dist < bestD) {
        best = { ...snap, other: o };
        bestD = dist;
      }
    }
    return best;
  }

  /** Every panel standing in the air (note cards not on the wall, pictures and PDFs). */
  private airPanels(): Panel[] {
    const out: Panel[] = this.cards.filter((c) => c.mesh.visible && !this.onWall.has(c));
    for (const v of this.viewers) if (v.mesh.visible) out.push(v);
    return out;
  }

  /**
   * A panel let go in the air: it stays there (so you can keep several open); touching another one
   * (or in front of or behind it and close), it goes on top of it, as a deck.
   */
  private placeCard(card: Panel): void {
    this.snapHint = null;
    // (taken off any deck it was on: where it is let go decides)
    this.decks.remove(card);
    this.cardTween.delete(card);
    const snap = this.findSnap(card, card.mesh.position);
    if (snap) {
      this.stackOnto(card, snap.other);
      return;
    }
    // a tap on the handle that did not move it leaves it as it was
    card.mesh.scale.setScalar(1);
    if (!this.moved.has(card)) return;
    this.keep(card);
  }

  /** Kept where it is: opening another note (or file) brings out a new panel. */
  private keep(p: Panel): void {
    this.moved.add(p);
    if (p instanceof NoteCard && p.path && !this.pinned.has(p.path)) {
      this.pinned.add(p.path);
      this.showCard(p.path, p);
    }
  }

  /** Put `card` on top of the deck `other` is in (a new deck if none), gliding there. */
  private stackOnto(card: Panel, other: Panel): void {
    // the first stack: one fist takes the whole of it, and a throw clears it away (straight after
    // the stacking tip, so the two read as one lesson)
    this.tipKnown('stack');
    setTimeout(() => {
      this.tipAt = -Infinity;
      this.offerTip('throw');
    }, 900);
    const base = this.poseOf(other);
    this.decks.put(card, other, base);
    this.cardTween.set(card, {
      kind: 'snap',
      t0: performance.now(),
      from: card.mesh.position.clone(),
      fromQ: card.mesh.quaternion.clone(),
      fromScale: card.mesh.scale.x,
      to: base,
    });
    this.sound.play('pin', base.p, this.world.session);
    if (card instanceof NoteCard) this.graph.setSelected(card.path);
    this.activeSnap = { other, kind: 'stack' };
    this.keep(card);
    this.keep(other);
  }

  /** A card behind in a deck glides forward into the front place; the one in front settles back. */
  bringToFront(card: Panel): void {
    if (!this.decks.front(card)) return;
    this.cardTween.set(card, {
      kind: 'flip',
      t0: performance.now(),
      from: card.mesh.position.clone(),
      fromQ: card.mesh.quaternion.clone(),
      fromScale: card.mesh.scale.x,
      to: this.decks.of(card)!.base,
    });
    this.fronted = { card, at: performance.now() };
    this.sound.play('whoosh', card.mesh.position, this.world.session);
    if (card instanceof NoteCard && card.path) this.graph.setSelected(card.path);
  }

  /** Decks keep their order (the ones behind glide back into their slots), and tweens play out. */
  private updateDecks(dt: number, reduced: boolean): void {
    const now = performance.now();
    // the cards behind in a deck are blurred (only their title strip stays sharp); the one coming
    // forward clears at once
    for (const c of this.cards) c.setBlurred((this.decks.isBehind(c) && this.cardTween.get(c)?.kind !== 'flip') || this.behindInPile(c), SHARP_TOP);
    for (const v of this.viewers) v.setBlurred(this.decks.isBehind(v) && this.cardTween.get(v)?.kind !== 'flip', SHARP_TOP);
    const k = reduced ? 1 : follow(MOTION.glide * 1.6, dt);
    for (const d of this.decks.decks) {
      d.cards.forEach((c, i) => {
        if (this.cardTween.has(c) || this.panelDrag?.surface === c) return;
        const slot = stackSlot(d.base, i, c.heightM);
        c.mesh.position.lerp(slot.p, k);
        c.mesh.quaternion.slerp(slot.q, k);
        c.mesh.scale.setScalar(c.mesh.scale.x + (slot.scale - c.mesh.scale.x) * k);
        c.mesh.material.opacity += (slot.dim - c.mesh.material.opacity) * k;
        c.glass?.setArrival(0, 1);
        c.mesh.renderOrder = 10 - Math.min(i, 9) * 0.1;
      });
    }
    for (const [c, tw] of this.cardTween) {
      const t = Math.min(1, (now - tw.t0) / 1000 / (tw.kind === 'flip' ? FLIP_SECONDS : SNAP_SECONDS));
      const done = reduced || t >= 1;
      if (tw.kind === 'snap') {
        const e = done ? 1 : easeOutBack(t);
        const d = this.decks.of(c);
        const to = d ? stackSlot(d.base, d.cards.indexOf(c), c.heightM).p : tw.to.p;
        c.mesh.position.copy(tw.from).lerp(to, e);
        c.mesh.quaternion.copy(tw.fromQ).slerp(tw.to.q, Math.min(1, e));
        c.mesh.scale.setScalar(tw.fromScale + (1 - tw.fromScale) * Math.min(1, e));
      } else {
        const e = done ? 1 : easeOutQuint(t);
        flipPath(tw.from, tw.to.p, tw.to, c.heightM, e, c.mesh.position);
        c.mesh.quaternion.copy(tw.fromQ).slerp(tw.to.q, e);
        c.mesh.scale.setScalar(tw.fromScale + (1 - tw.fromScale) * e);
        c.mesh.material.opacity += (1 - c.mesh.material.opacity) * Math.min(1, e * 1.5);
        c.mesh.renderOrder = 14; // in front of the deck while it comes forward
      }
      c.mesh.material.transparent = true;
      if (done) {
        this.cardTween.delete(c);
        if (!this.decks.of(c)) {
          c.mesh.position.copy(tw.to.p);
          c.mesh.quaternion.copy(tw.to.q);
          c.mesh.scale.setScalar(1);
        }
      }
    }
  }

  // ---------- the bar under a deck: drag it and the whole deck comes along ----------

  /** one bar per deck of two or more panels (kept and reused, hidden when not needed) */
  readonly deckBars: { bar: WallHandle; deck: { base: CardPose; cards: Panel[] } | null }[] = [];
  private deckDrag: { pointerId: number; deck: { base: CardPose; cards: Panel[] }; distance: number; offset: Vector3; bar: WallHandle } | null = null;

  private deckBar(i: number): { bar: WallHandle; deck: { base: CardPose; cards: Panel[] } | null } {
    let it = this.deckBars[i];
    if (it) return it;
    const bar = new WallHandle();
    bar.group.name = 'deck-bar';
    bar.hit.name = 'deck-bar';
    this.world.scene.add(bar.group);
    this.register(bar.group, false);
    it = { bar, deck: null };
    this.deckBars.push(it);
    const entry = it;
    const g = bar.group as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void };
    g.addEventListener('pointerenter', () => (bar.hovered = true));
    g.addEventListener('pointerleave', () => (bar.hovered = false));
    g.addEventListener('pointerdown', (e) => {
      const deck = entry.deck;
      if (!bar.group.visible || !deck || this.deckDrag) return;
      e.stopPropagation();
      const origin = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
      const hit = new Vector3(e.point.x, e.point.y, e.point.z);
      this.deckDrag = { pointerId: e.pointerId, deck, distance: origin.distanceTo(hit), offset: deck.base.p.clone().sub(hit), bar };
      bar.held = true;
      this.lastPointer.set(e.pointerId, e);
      bar.hit.setPointerCapture(e.pointerId);
      this.sound.play('grab', hit, this.world.session);
    });
    g.addEventListener('pointermove', (e) => {
      if (this.deckDrag?.pointerId === e.pointerId) this.lastPointer.set(e.pointerId, e);
    });
    g.addEventListener('pointerup', (e) => {
      if (this.deckDrag?.pointerId !== e.pointerId) return;
      bar.hit.releasePointerCapture(e.pointerId);
      bar.held = false;
      this.deckDrag = null;
      this.sound.play('release', bar.group.position, null);
    });
    return it;
  }

  /** Bars under decks follow them; a held bar carries its deck along the ray, facing you. */
  private updateDeckBars(dt: number): void {
    const dd = this.deckDrag;
    if (dd) {
      const e = this.lastPointer.get(dd.pointerId);
      if (e && this.decks.decks.includes(dd.deck)) {
        const origin = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
        const to = origin.addScaledVector(dirOf(e), dd.distance).add(dd.offset);
        dd.deck.base.p.lerp(to, 0.5);
        const o = new Object3D();
        o.position.copy(dd.deck.base.p);
        faceTowards(o, this.headPose().pos);
        dd.deck.base.q.slerp(o.quaternion, 0.3);
      } else if (!this.decks.decks.includes(dd.deck)) {
        dd.bar.held = false;
        this.deckDrag = null;
      }
    }
    const decks = this.decks.decks.filter((d) => d.cards.length >= 2 && d.cards.some((c) => c.mesh.visible) && !d.cards.some((c) => this.crushed.has(c)));
    for (let i = 0; i < Math.max(decks.length, this.deckBars.length); i++) {
      const d = decks[i];
      if (!d && !this.deckBars[i]) continue;
      const it = this.deckBar(i);
      if (it.deck !== d && this.deckDrag?.bar === it.bar) continue; // keep the one in your hand
      it.deck = d ?? null;
      const { bar } = it;
      if (d) {
        const front = d.cards[0]!;
        // under the front panel, a little below its bottom edge, in its plane
        const down = new Vector3(0, -1, 0).applyQuaternion(d.base.q);
        bar.group.position.copy(d.base.p).addScaledVector(down, front.heightM / 2 + 0.05);
        bar.group.quaternion.copy(d.base.q);
        bar.target = 1;
      } else bar.target = 0;
      bar.update(dt);
    }
  }

  // ---------- piles on the wall ----------

  /** Is `c` behind the top card of a folded pile on the wall (blurred, only its title strip shows)? */
  private behindInPile(c: NoteCard): boolean {
    const d = this.wallPiles.of(c);
    return !!d && d !== this.openPile && d.cards[0] !== c;
  }

  /** Is `c` in a pile on the wall that hangs folded (stacked)? */
  pileFolded(c: NoteCard): boolean {
    const d = this.wallPiles.of(c);
    return !!d && d !== this.openPile;
  }

  /** The card hanging on the wall that a card let go at `s` lands right on top of, if any. */
  private wallCardUnder(card: NoteCard, s: WallSpot): NoteCard | null {
    let best: NoteCard | null = null;
    let bestD = Infinity;
    for (const [o, sp] of this.onWall) {
      if (o === card || !onTopOf(s, sp, this.wallGeo.cw, this.wallGeo.ch, this.wallGeo.radius)) continue;
      const d = Math.abs(s.az - sp.az) + Math.abs(s.h - sp.h) * 100;
      if (d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  /** Put `card` on top of the pile `under` is in (a new pile with it if none), on the wall. */
  pileOnWall(card: NoteCard, under: NoteCard): void {
    const path = card.path;
    const spot = this.onWall.get(under);
    if (!path || !spot) return;
    if (!this.onWall.has(card) && [...this.onWall.keys()].some((c) => c !== card && c.path === path)) {
      this.putOnWall(card); // already on the wall: shows where
      return;
    }
    const fresh = !this.onWall.has(card);
    this.onWall.set(card, { az: spot.az, h: spot.h });
    this.pinned.delete(path);
    this.moved.delete(card);
    this.decks.remove(card);
    this.cardTween.delete(card);
    this.zoomOf(card).want = false;
    this.wallPiles.put(card, under, { p: new Vector3(), q: new Quaternion() });
    if (fresh) this.showCard(path, card);
    this.sound.play('pin', card.mesh.position, this.world.session);
    this.wallChanged();
    this.tipKnown('wall');
  }

  /** Spread a folded pile out into a row (any other spread pile folds back). */
  spreadPile(c: NoteCard): void {
    const d = this.wallPiles.of(c);
    if (!d || d === this.openPile) return;
    this.openPile = d;
    this.pileTapAt = performance.now();
    this.sound.play('whoosh', c.mesh.position, this.world.session);
  }

  /** Fold the spread pile back into its fan. */
  foldPile(): void {
    if (!this.openPile) return;
    const c = this.openPile.cards[0];
    this.openPile = null;
    this.pileTapAt = performance.now();
    for (const x of c ? (this.wallPiles.of(c)?.cards ?? []) : []) this.zoomOf(x).want = false;
    if (c) this.sound.play('select', c.mesh.position, this.world.session);
  }

  /** Where a wall card hangs when it is in a pile: fanned, or in the row of a spread pile. */
  private pileSlot(c: NoteCard): (ReturnType<typeof spreadSlot> & { folded: boolean; i: number; n: number; scale: number; dim: number }) | null {
    const d = this.wallPiles.of(c);
    if (!d) return null;
    const i = d.cards.indexOf(c);
    const n = d.cards.length;
    const folded = d !== this.openPile;
    const g = this.wallGeo;
    return { ...(folded ? pileStackSlot(i, g.ch) : { ...spreadSlot(i, n, g.cw, g.radius), scale: 1, dim: 1 }), folded, i, n };
  }

  /** The tab under each pile: how many cards, spread / fold. */
  private updatePileChips(lookAt: Vector3): void {
    if (this.openPile && !this.wallPiles.decks.includes(this.openPile as never)) this.openPile = null;
    const piles = this.wallPiles.decks.filter((d) => d.cards.every((c) => this.onWall.has(c)));
    while (this.pileChips.length < piles.length) {
      const chip = new PileChip();
      chip.onAction = () => {
        const top = this.pileTop.get(chip);
        const d = top ? this.wallPiles.of(top) : undefined;
        if (!top || !d) return;
        if (d === this.openPile) this.foldPile();
        else this.spreadPile(top);
      };
      this.register(chip.mesh, false);
      this.pileChips.push(chip);
    }
    this.pileChips.forEach((chip, k) => {
      const d = piles[k];
      const spot = d ? this.onWall.get(d.cards[0]!) : undefined;
      chip.mesh.visible = !!spot && !!d?.cards[0]?.mesh.visible;
      if (!d || !spot) return;
      this.pileTop.set(chip, d.cards[0]!);
      const open = d === this.openPile;
      chip.set(d.cards.length, open);
      const h = spot.h - this.wallGeo.ch / 2 - (open ? 0.03 : 0.07) - CHIP_H / 2;
      const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, { az: spot.az, h }, 0, open ? 0.12 : 0.02);
      chip.mesh.position.set(pose.x, pose.y, pose.z);
      faceTowards(chip.mesh, lookAt);
      chip.mesh.renderOrder = 12;
    });
  }

  /** Bring a note into a wall group (a missing piece, or an answer you just wrote). */
  private addToGroup(path: string, groupPaths: string[]): void {
    if ([...this.onWall.keys()].some((c) => c.path === path)) return;
    const group = [...this.onWall].filter(([c]) => c.path && groupPaths.includes(c.path)).map(([, s]) => s);
    const spot = group.length ? this.wallGeo.besideGroup(group, this.wallSpots()) : this.wallGeo.nextFree(this.wallSpots());
    const card = this.newCard();
    this.onWall.set(card, spot ?? { az: -40, h: 0 });
    this.showCard(path, card);
    const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, this.onWall.get(card)!);
    card.mesh.position.set(pose.x, pose.y, pose.z);
    card.mesh.scale.setScalar(pose.scale);
    this.wallChanged();
  }

  private zoomOf(c: NoteCard): WallZoom {
    let z = this.zoom.get(c);
    if (!z) this.zoom.set(c, (z = { z: 0, hoverAt: 0, leaveAt: 0, want: false }));
    return z;
  }

  private updateWall(dt: number): void {
    const now = performance.now();
    const carrying = this.panelDrag?.surface instanceof NoteCard ? this.panelDrag.surface : null;
    const lookAt = new Vector3(this.wall.origin.x, this.wall.origin.y + 0.05, this.wall.origin.z);
    for (const [c, spot] of this.onWall) {
      if (c === carrying) continue;
      const pile = this.pileSlot(c);
      // a card you keep pointing at comes forward to reading size; it goes back when you look away
      // (not in a folded pile: pointing at its top card only lifts it a little)
      const z = this.zoomOf(c);
      if (pile?.folded) {
        z.want = false;
        z.hoverAt = z.leaveAt = 0;
      } else if (this.hoveredCards.has(c)) {
        z.leaveAt = 0;
        z.hoverAt ||= now;
        if (now - z.hoverAt > 280) z.want = true;
      } else {
        z.hoverAt = 0;
        if (z.want) {
          z.leaveAt ||= now;
          if (now - z.leaveAt > 450) {
            z.want = false;
            z.leaveAt = 0;
          }
        }
      }
      z.z += ((z.want ? 1 : 0) - z.z) * Math.min(1, dt * 8);
      // the top card of a folded pile lifts a little while you point at it
      const lift = pile?.folded && pile.i === 0 && this.hoveredCards.has(c) ? 1 : 0;
      const at = pile ? { az: spot.az + pile.daz, h: spot.h + pile.dh + 0.035 * lift } : spot;
      const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, at, z.z, (pile?.dr ?? 0) + 0.02 * lift);
      // a pile spreads out and folds back a little more slowly than a card follows the wall
      const k = Math.min(1, dt * (pile ? 9 : 12));
      c.mesh.position.lerp(tmp.set(pose.x, pose.y, pose.z), k);
      const scale = pose.scale * (pile?.scale ?? 1);
      c.mesh.scale.setScalar(c.mesh.scale.x + (scale - c.mesh.scale.x) * k);
      c.mesh.material.opacity += ((pile?.dim ?? 1) - c.mesh.material.opacity) * k;
      c.mesh.renderOrder = z.z > 0.05 ? 12.5 : pile ? (pile.folded ? 10 + (pile.n - pile.i) * 0.02 : 12) : 10;
      faceTowards(c.mesh, lookAt);
    }
    this.updatePileChips(lookAt);
    const version = this.library.vault?.version ?? 0;
    const sig = [...this.onWall].map(([c, s]) => `${c.path}@${s.az.toFixed(1)},${s.h.toFixed(2)}`).join('|') + '#' + version;
    if (sig !== this.wallSig) {
      this.wallSig = sig;
      const items = [...this.onWall].filter(([c]) => c.path);
      const groups = this.wallGeo.groups(items, ([, s]) => s);
      this.wall.setTrays(groups.map((g) => g.map(([, s]) => s)));
      this.layoutTags(groups.map((g) => g.map(([c, s]) => ({ path: c.path!, spot: s }))));
      this.wall.setRibbons(this.wallRibbons(items));
    }
    const over = carrying ? this.locateOnWall(carrying.mesh.position) : null;
    this.wall.setSurface(carrying ? 2 : this.onWall.size ? 1 : 0, over && this.wallGeo.inZone(over) ? over : null);
  }

  private wallRibbons(items: [NoteCard, WallSpot][]): Ribbon[] {
    const out: Ribbon[] = [];
    let sugg: { a: string; b: string }[] = [];
    try {
      sugg = this.library.insights().suggestions;
    } catch {
      sugg = [];
    }
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i]![0].path!;
        const b = items[j]![0].path!;
        if (this.graph.neighboursOf(a).has(b)) out.push({ a: items[i]![1], b: items[j]![1], color: 0x5ee7ff });
        else if (sugg.some((s) => (s.a === a && s.b === b) || (s.a === b && s.b === a)))
          out.push({ a: items[i]![1], b: items[j]![1], color: 0xffd166, dashed: true });
      }
    return out;
  }

  private layoutTags(groups: { path: string; spot: WallSpot }[][]): void {
    while (this.tags.length > groups.length) {
      const tag = this.tags.pop()!;
      this.retire(tag);
    }
    const vault = this.library.vault;
    const name = (p: string): string => vault?.notes.get(p)?.name ?? p;
    groups.forEach((g, i) => {
      let tag = this.tags[i];
      if (!tag) {
        const created = new WallTag();
        created.onAction = (id, data) => {
          if (id === 'add' && data) this.addToGroup(data, created.paths);
          if (id === 'answer') this.openComposer({ kind: 'answer', paths: created.paths, question: created.question });
        };
        this.register(created.mesh, false);
        this.tags.push(created);
        tag = created;
      }
      const b = this.wallGeo.bounds(g.map((x) => x.spot));
      // above the group (reading upward ≤ ~28° is fine); only a group hung very high gets its label below
      const above = b.h1 + 0.03 + TAG_H <= 0.75;
      const h = above ? b.h1 + 0.03 + TAG_H / 2 : b.h0 - 0.03 - TAG_H / 2;
      const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, { az: (b.a0 + b.a1) / 2, h });
      tag.mesh.position.set(pose.x, pose.y, pose.z);
      faceTowards(tag.mesh, new Vector3(this.wall.origin.x, this.wall.origin.y + 0.05, this.wall.origin.z));
      tag.mesh.visible = true;
      const paths = g.map((x) => x.path).sort();
      const key = paths.join('|') + '#' + (vault?.version ?? 0);
      let info = this.clusterCache.get(key) ?? null;
      if (!info) {
        try {
          info = this.library.cluster(paths);
          this.clusterCache.set(key, info);
        } catch {
          info = null;
        }
      }
      tag.set(paths, info, name);
    });
  }

  private wallChanged(): void {
    this.wallSig = '';
    if (!this.wallLoaded || this.wallSwitching) return;
    const w = this.walls[this.wallIdx];
    // a pile is saved top card first (its cards share one spot: that is what makes it a pile again)
    const items = [...this.onWall].filter(([c]) => c.path);
    const rank = new Map(items.map(([c], i) => [c, i]));
    const key = (c: NoteCard): [number, number] => {
      const d = this.wallPiles.of(c);
      return d ? [Math.min(...d.cards.map((x) => rank.get(x) ?? Infinity)), d.cards.indexOf(c)] : [rank.get(c)!, 0];
    };
    items.sort(([a], [b]) => {
      const [ga, ia] = key(a);
      const [gb, ib] = key(b);
      return ga - gb || ia - ib;
    });
    if (w) w.cards = items.map(([c, sp]) => ({ path: c.path!, az: +sp.az.toFixed(2), h: +sp.h.toFixed(3) }));
    if (this.wallSaveTimer) clearTimeout(this.wallSaveTimer);
    this.wallSaveTimer = setTimeout(() => {
      const state: SavedWalls = { active: this.walls[this.wallIdx]?.id ?? '', walls: this.walls };
      void this.library.setState('walls', state).catch(() => undefined);
    }, 400);
  }

  /** Put back the walls saved with this library (an older single wall becomes the first one). */
  private async restoreWall(): Promise<void> {
    this.wallLoaded = false;
    let saved: SavedWalls | null = null;
    try {
      saved = sanitizeSavedWalls(await this.library.getState('walls'));
      if (!saved) saved = { active: 'w1', walls: [{ id: 'w1', name: t().wallName(1), cards: sanitizeSavedWall(await this.library.getState('wall')) }] };
    } catch {
      saved = null;
    }
    this.walls = saved?.walls.length ? saved.walls : [{ id: 'w1', name: t().wallName(1), cards: [] }];
    const at = this.walls.findIndex((w) => w.id === saved?.active);
    if (this.library.vault) this.wall.anchor(this.home.position, this.home.yaw);
    this.hangWall(Math.max(0, at));
    this.wallLoaded = true;
    this.wallSig = '';
  }

  /** Take the open wall's cards down (quietly) and hang wall `i`'s. */
  private hangWall(i: number): void {
    this.wallSwitching = true;
    this.wallPiles.clear();
    this.openPile = null;
    for (const c of [...this.onWall.keys()]) {
      this.onWall.delete(c);
      const k = this.cards.indexOf(c);
      if (k >= 0) this.cards.splice(k, 1);
      this.zoom.delete(c);
      this.motion.delete(c);
      this.hoveredCards.delete(c);
      this.moved.delete(c);
      this.retire(c);
    }
    this.wallIdx = Math.max(0, Math.min(this.walls.length - 1, i));
    const vault = this.library.vault;
    for (const it of this.walls[this.wallIdx]?.cards ?? []) {
      if (!vault?.notes.has(it.path)) continue;
      const card = this.newCard();
      this.onWall.set(card, this.wallGeo.clamp(it));
      this.showCard(it.path, card);
      const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, this.onWall.get(card)!);
      card.mesh.position.set(pose.x, pose.y, pose.z);
      card.mesh.scale.setScalar(pose.scale);
    }
    // cards saved at the very same spot are a pile (saved top card first)
    const groups: NoteCard[][] = [];
    for (const [c, sp] of this.onWall) {
      const g = groups.find((x) => {
        const o = this.onWall.get(x[0]!)!;
        return Math.abs(o.az - sp.az) < 0.02 && Math.abs(o.h - sp.h) < 0.002;
      });
      if (g) g.push(c);
      else groups.push([c]);
    }
    for (const g of groups) {
      const bottom = g[g.length - 1]!;
      for (let k = g.length - 2; k >= 0; k--) this.wallPiles.put(g[k]!, bottom, { p: new Vector3(), q: new Quaternion() });
    }
    this.wallSwitching = false;
    this.wallBarConfirm = false;
    this.wallSig = '';
  }

  /** Open another wall (it hangs in the same place on your left). */
  openWall(i: number): void {
    const n = this.walls.length;
    if (!n) return;
    this.wallChanged(); // keep the one you are leaving
    this.hangWall(((i % n) + n) % n);
    this.wallChanged();
    this.wallBarUntil = performance.now() + 4000;
    this.sound.play('open', this.wallBar.mesh.position, null);
    this.toast(t().wallOpened(this.walls[this.wallIdx]!.name));
  }

  newWall(): void {
    this.wallChanged();
    let n = this.walls.length + 1;
    while (this.walls.some((w) => w.name === t().wallName(n))) n++;
    this.walls.push({ id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: t().wallName(n), cards: [] });
    this.openWall(this.walls.length - 1);
  }

  private onWallBar(id: string): void {
    if (id !== 'delete') this.wallBarConfirm = false;
    if (id === 'prev') this.openWall(this.wallIdx - 1);
    else if (id === 'next') this.openWall(this.wallIdx + 1);
    else if (id === 'new') this.newWall();
    else if (id === 'rename') this.openComposer({ kind: 'wallName' }, this.walls[this.wallIdx]?.name ?? '');
    else if (id === 'delete') {
      if (!this.wallBarConfirm) {
        this.wallBarConfirm = true;
        return;
      }
      this.wallBarConfirm = false;
      if (this.walls.length > 1) {
        this.walls.splice(this.wallIdx, 1);
        this.hangWall(Math.min(this.wallIdx, this.walls.length - 1));
      } else {
        // the last wall: just clear it
        this.walls[0]!.cards = [];
        this.hangWall(0);
      }
      this.wallChanged();
      this.toast(t().deleted);
    }
  }

  /** The wall switcher hangs at the near end of the wall and shows while you look that way. */
  private updateWallBar(dt: number, eye: Vector3, quat: Quaternion): void {
    const bar = this.wallBar;
    const wz = (angleDiff(this.wall.yaw, yawOf(quat)) * 180) / Math.PI;
    const looking = this.immersive && wz < -12 && wz > WALL_AZ[0] - 30;
    bar.target = looking || performance.now() < this.wallBarUntil || !!this.panelDrag || !!this.wallDrag ? 1 : 0;
    bar.opacity += (bar.target - bar.opacity) * Math.min(1, dt * 6);
    bar.mesh.visible = bar.opacity > 0.03 && !this.writing;
    if (!bar.mesh.visible) return;
    const w = this.walls[this.wallIdx];
    bar.set({ name: w?.name ?? '', index: this.wallIdx, count: this.walls.length, cards: this.onWall.size, confirmDelete: this.wallBarConfirm });
    const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, { az: -20, h: -0.06 });
    // a little in front of the wall line, so cards carried past never cut through it
    const p = new Vector3(pose.x, pose.y, pose.z).lerp(this.wall.origin, 0.08);
    bar.mesh.position.copy(p);
    faceTowards(bar.mesh, eye);
    bar.mesh.material.transparent = true;
    bar.mesh.material.opacity = bar.opacity;
  }

  // ---------- the handle under the wall ----------

  private bindWallHandle(): void {
    const h = this.wallHandle;
    const g = h.group as unknown as { addEventListener(t: string, f: (e: XRPointerEvent) => void): void };
    g.addEventListener('pointerenter', () => (h.hovered = true));
    g.addEventListener('pointerleave', () => (h.hovered = false));
    g.addEventListener('pointerdown', (e) => {
      if (!h.group.visible || this.wallDrag) return;
      e.stopPropagation();
      const from = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
      this.startWallDrag(e.pointerId, new Vector3(e.point.x, e.point.y, e.point.z), from);
      this.lastPointer.set(e.pointerId, e);
      h.hit.setPointerCapture(e.pointerId);
    });
    g.addEventListener('pointermove', (e) => {
      if (this.wallDrag?.pointerId === e.pointerId) this.lastPointer.set(e.pointerId, e);
    });
    g.addEventListener('pointerup', (e) => {
      if (this.wallDrag?.pointerId !== e.pointerId) return;
      h.hit.releasePointerCapture(e.pointerId);
      this.endWallDrag();
    });
  }

  /** Grab the wall's handle at `point` with a pointer that starts at `from` (public for the tests). */
  startWallDrag(pointerId: number, point: Vector3, from: Vector3): void {
    this.wallDrag = {
      pointerId,
      yaw0: this.wall.yaw,
      from: this.wallHandle.group.position.clone(),
      eye: this.headPose().pos,
      distance: Math.max(0.2, from.distanceTo(point)),
      sigAt: 0,
    };
    this.wallHandle.held = true;
    this.sound.play('grab', this.wallHandle.group.position, this.world.session);
  }

  /** Carry the handle (and with it the whole wall) to `to` (public for the tests). */
  moveWallTo(to: Vector3): void {
    const d = this.wallDrag;
    if (!d) return;
    const m = moveWall(this.wallGeo, d.yaw0, d.from, to, d.eye);
    this.wall.anchor(new Vector3(m.origin.x, m.origin.y, m.origin.z), m.yaw);
    this.wallMoved = true;
    // the trays, tags and threads are rebuilt from the new place now and then while it moves
    const now = performance.now();
    if (now - d.sigAt > 90) {
      d.sigAt = now;
      this.wallSig = '';
    }
  }

  endWallDrag(): void {
    if (!this.wallDrag) return;
    this.wallDrag = null;
    this.wallHandle.held = false;
    this.wallSig = '';
    this.sound.play('release', this.wallHandle.group.position, this.world.session);
  }

  /** The handle shows under the wall while you look that way, and follows the pointer while held. */
  private updateWallHandle(dt: number, eye: Vector3): void {
    const h = this.wallHandle;
    const d = this.wallDrag;
    if (d) {
      const e = this.lastPointer.get(d.pointerId);
      if (e) {
        const o = new Vector3(e.pointerPosition.x, e.pointerPosition.y, e.pointerPosition.z);
        this.moveWallTo(o.addScaledVector(dirOf(e), d.distance));
      }
    }
    h.target = this.immersive && !this.writing && (this.onWall.size > 0 || !!this.panelDrag || !!d) ? this.wallBar.target : 0;
    h.update(dt);
    const pose = this.wallGeo.pose(this.wall.origin, this.wall.yaw, HANDLE_SPOT);
    h.group.position.set(pose.x, pose.y, pose.z);
    faceTowards(h.group, d ? d.eye : eye);
  }

  // ---------- mixed reality: the real table and wall ----------

  /** Plain description of the planes the headset found. */
  private planeInfos(): PlaneInfo[] {
    const out: PlaneInfo[] = [];
    for (const e of this.planes) {
      const plane = e.getValue(XRPlane, '_plane') as (XRPlane & { semanticLabel?: string }) | undefined;
      const obj = e.object3D;
      if (!plane || !obj) continue;
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (const p of plane.polygon) {
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        z0 = Math.min(z0, p.z);
        z1 = Math.max(z1, p.z);
      }
      obj.updateMatrixWorld();
      const c = new Vector3().setFromMatrixPosition(obj.matrixWorld);
      const n = new Vector3(0, 1, 0).applyQuaternion(new Quaternion().setFromRotationMatrix(obj.matrixWorld));
      out.push({
        orientation: plane.orientation ?? (Math.abs(n.y) > 0.7 ? 'horizontal' : 'vertical'),
        label: plane.semanticLabel ?? '',
        x: c.x,
        y: c.y,
        z: c.z,
        width: x1 - x0,
        depth: z1 - z0,
        normalYaw: Math.atan2(-n.x, -n.z),
      });
    }
    return out;
  }

  /**
   * For the first seconds of a mixed-reality session, note the real table and wall. They are only
   * noted: the graph stays straight ahead and the wall on your left where you expect them (a real
   * table or wall to one side put the graph under the wall), and the wall's handle moves it.
   */
  private lookForRoom(eye: Vector3, quat: Quaternion): void {
    const r = this.room;
    const now = performance.now();
    if (!r.mixed || now > r.searchUntil || now < r.nextLook || (r.table && r.wall)) return;
    r.nextLook = now + 500;
    const planes = this.planeInfos();
    if (!planes.length) return;
    const head = { x: eye.x, y: eye.y, z: eye.z, yaw: yawOf(quat) };
    r.table ??= findTable(planes, head);
    r.wall ??= findWall(planes, head);
  }

  // ---------- overview: territories, the map in your hand, insights ----------

  private updateOverview(dt: number, eye: Vector3, _quat: Quaternion): void {
    if (this.turn) {
      const tn = this.turn;
      const k = reduceMotion() ? 1 : Math.min(1, (performance.now() - tn.t0) / (tn.dur * 1000));
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const step = tn.angle * e - tn.done;
      tn.done += step;
      this.graph.root.updateMatrixWorld();
      rotateAbout(this.graph.root, this.graphCentreWorld(), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), step));
      if (k >= 1) this.turn = null;
    }
    if (this.glide) {
      const k = Math.min(1, (performance.now() - this.glide.t0) / 450);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.graph.root.position.lerpVectors(this.glide.from, this.glide.to, e);
      if (k >= 1) this.glide = null;
    }
    this.territories.target = this.writing ? 0.3 : 1;
    this.territories.maxElevationDeg = this.immersive ? 18 : 9;
    this.territories.update(dt, eye);
    const palm = this.immersive ? this.leftPalm() : null;
    const palmUp = this.palmUp.update(palm ? palmFacing(palm, eye) : null, dt);
    if (palmUp !== this.wasPalmUp) {
      this.wasPalmUp = palmUp;
      if (palm) this.sound.play(palmUp ? 'open' : 'close', palm.centre, null);
    }
    this.updateFists(eye);
    this.updatePinches();
    this.updateGrab();
    this.grabLook();
    this.updatePull(eye);
    this.updateClap();
    this.updateFlicks();
  }

  private readonly palmUp = new PalmUp();
  private wasPalmUp = false;

  /** The left palm (centre and facing) from the tracked hand joints, or null without a left hand. */
  private leftPalm(): PalmPose | null {
    const j = this.joints('left', ['wrist', 'index-finger-metacarpal', 'pinky-finger-metacarpal', 'middle-finger-phalanx-proximal']);
    return j ? palmPose(j[0]!, j[1]!, j[2]!, j[3]!, 'left') : null;
  }

  private readonly fists = {
    left: { on: false, since: 0, at: new Vector3() },
    right: { on: false, since: 0, at: new Vector3() },
  };
  /** tests: the hands' shape (the emulator's hands cannot close) */
  fistOverride: { left: boolean; right: boolean } | null = null;
  private readonly pinches = {
    left: { on: false, at: new Vector3() },
    right: { on: false, at: new Vector3() },
  };
  /** both hands are holding the map: the line between the two pinches last frame */
  /** the menu bar put away with the left hand (palm towards you, a quick pinch) */
  dockHidden = false;
  /** a left pinch made with the palm towards you: on a quick release it shows / hides the menu */
  private menuPinch: { t: number; spoiled: boolean } | null = null;

  /** Show or hide the menu bar (the More row goes with it). */
  setDockHidden(hidden: boolean): void {
    if (hidden === this.dockHidden) return;
    this.dockHidden = hidden;
    if (!this.writing) this.dock.mesh.visible = !hidden;
    if (hidden) {
      this.tools.mesh.visible = false;
      this.dock.setActive('more', false);
    } else this.placeDock(true, this.headPose().pos, yawOf(this.headPose().quat));
    this.sound.play(hidden ? 'close' : 'open', this.dock.mesh.position, null);
  }

  /** World positions of some joints of one tracked hand, or null. */
  private joints(hand: 'left' | 'right', names: XRHandJoint[]): Vector3[] | null {
    const session = this.world.session;
    const src = session ? [...session.inputSources].find((s) => s.handedness === hand && s.hand) : undefined;
    const xr = this.world.renderer.xr;
    const frame = xr.getFrame?.() as XRFrame | null | undefined;
    const ref = xr.getReferenceSpace();
    if (!src?.hand || !frame?.getJointPose || !ref) return null;
    this.world.player.updateMatrixWorld();
    const origin = this.world.player.matrixWorld;
    const out: Vector3[] = [];
    for (const name of names) {
      const space = src.hand.get(name);
      const pose = space ? frame.getJointPose(space, ref) : undefined;
      if (!pose) return null;
      const p = pose.transform.position;
      out.push(new Vector3(p.x, p.y, p.z).applyMatrix4(origin));
    }
    return out;
  }

  /**
   * Holding the map in both hands: while it is out, a pinch made near it (within arm's reach) takes
   * hold of it.
   * With both hands holding, turning the line between your hands turns the big graph the same way, and
   * changing their distance zooms it, about its centre. Rotation follows the hands one to one; zoom
   * is the ratio of hand distances, so it feels like stretching the map itself.
   */
  /** Bring the web of notes out (with its point cloud condensing) or put it away. */
  setGraphShown(on: boolean, animate = true): void {
    if (on === this.graphShown && this.graph.root.visible === on) return;
    this.graphShown = on;
    this.graph.root.visible = on;
    if (!on) {
      this.pull = null;
      this.connect = null;
      this.rubber.visible = false;
      this.manip.cancel();
    }
    if (on && animate && !reduceMotion()) this.graph.playIntro();
    if (animate) {
      const at = this.graphCentreWorld();
      this.sound.play(on ? 'whoosh' : 'close', at, this.world.session);
    }
    if (on) this.tourDone('clap');
  }

  /**
   * Two claps: both hands (or both controllers) coming together fast from apart, twice in a row, not
   * pinching. They wake the room up; after that they bring the web of notes out, and put it away.
   */
  private updateClap(): void {
    if (!this.immersive) return;
    let d: number | null = null;
    let near = CLAP_NEAR;
    const l = this.joints('left', ['middle-finger-metacarpal']);
    const r = this.joints('right', ['middle-finger-metacarpal']);
    if (l && r) d = l[0]!.distanceTo(r[0]!);
    else {
      const grips = (this.world as unknown as { player?: { gripSpaces?: Record<string, Object3D | undefined> } }).player?.gripSpaces;
      const hasPads = [...(this.world.session?.inputSources ?? [])].filter((s) => !s.hand).length === 2;
      if (hasPads && grips?.left && grips.right) {
        d = grips.left.getWorldPosition(new Vector3()).distanceTo(grips.right.getWorldPosition(new Vector3()));
        near = CLAP_NEAR_PADS;
      }
    }
    // a pinch is not a clap (pulling a note's context closed brings the hands together too), and nor
    // is a hand holding a stack of panels
    const blocked = this.pinches.left.on || this.pinches.right.on || !!this.pull || !!this.grab;
    const clap = this.clapper.feed(performance.now(), d, near, blocked);
    // asleep, the first clap is heard (a soft tick), so you know to clap once more
    if (clap === 'single' && this.asleep) this.sound.play('select', this.headPose().pos, null);
    if (clap !== 'double') return;
    if (this.asleep) this.wake();
    else this.setGraphShown(!this.graphShown);
  }

  /** Everything that sleeps until the claps, with its size for the outline that lights it up. */
  private sleepList(): { obj: Object3D; w: number; h: number }[] {
    const list: { obj: Object3D; w: number; h: number }[] = [];
    for (const s of [this.dock, this.tools, ...this.cards, ...this.tags])
      list.push({ obj: s.mesh, w: s.widthM * s.mesh.scale.x, h: s.heightM * s.mesh.scale.y });
    list.push({ obj: this.wall.group, w: 0, h: 0 }, { obj: this.companion.group, w: 0, h: 0 }, { obj: this.env.group, w: 0, h: 0 });
    return list;
  }

  /** Go dark: only the guide stays, asking for two claps. */
  sleep(): void {
    if (!this.immersive) return;
    this.asleep = true;
    this.boot.clear();
    this.sleepers.clear();
    for (const { obj } of this.sleepList()) {
      this.sleepers.set(obj, { show: obj.visible, at: Infinity });
      obj.visible = false;
    }
    this.hint.show(t().wakeHint, '', 'clap');
  }

  /**
   * You already clapped everything awake since the app was opened. The 2D page (or the browser tab)
   * marks each opening in 'netnote.launch'; the headset window of the store app is a page of its
   * own, so the mark has to live in storage they share.
   */
  private wokeThisLaunch(): boolean {
    try {
      const launch = localStorage.getItem(LAUNCH);
      return !!launch && localStorage.getItem(WOKE_LAUNCH) === launch;
    } catch {
      return false;
    }
  }

  /** Two claps (or a trigger while asleep): the ring of light runs out and everything lights up. */
  wake(): void {
    if (!this.asleep) return;
    this.asleep = false;
    try {
      const launch = localStorage.getItem(LAUNCH);
      if (launch) localStorage.setItem(WOKE_LAUNCH, launch);
    } catch {
      /* fine: two claps again next time */
    }
    const { pos: eye, quat } = this.headPose();
    const yaw = yawOf(quat);
    const reduced = reduceMotion();
    if (!reduced) this.boot.start(eye);
    for (const { obj, w, h } of this.sleepList()) {
      const st = this.sleepers.get(obj) ?? { show: obj.visible, at: 0 };
      const p = obj.getWorldPosition(new Vector3());
      const az = (angleDiff(Math.atan2(-(p.x - eye.x), -(p.z - eye.z)), yaw) * 180) / Math.PI;
      st.at = reduced || obj === this.env.group ? 0 : revealAt(p.distanceTo(eye), az);
      this.sleepers.set(obj, st);
      if (!reduced && w > 0 && st.show) this.boot.flash(obj, w / obj.scale.x, h / obj.scale.y, st.at);
    }
    this.sound.play('whoosh', eye, this.world.session);
    // the web of notes condenses out as the ring passes
    setTimeout(() => this.immersive && !this.asleep && this.setGraphShown(true), reduced ? 0 : 450);
    this.nextTourHint();
  }

  /** Back to normal at once (leaving the headset). */
  private wakeNow(): void {
    this.asleep = false;
    for (const [obj, st] of this.sleepers) obj.visible = st.show;
    this.sleepers.clear();
    this.boot.clear();
  }

  /** Every frame: keep what still sleeps dark (the code that shows things may have shown it). */
  private keepAsleep(): void {
    this.boot.update();
    if (!this.sleepers.size) return;
    const t = this.asleep ? -1 : this.boot.age;
    for (const [obj, st] of [...this.sleepers]) {
      if (obj.visible) st.show = true; // something showed it meanwhile
      if (!this.asleep && t >= st.at) {
        obj.visible = st.show;
        this.sleepers.delete(obj);
      } else obj.visible = false;
    }
  }

  /** A flick of a finger at an open panel blows it away. */
  private updateFlicks(): void {
    if (!this.immersive || this.asleep) return;
    const now = performance.now();
    for (const h of ['left', 'right'] as const) {
      const f = this.flickers[h].feed(now, this.joints(h, [...FLICK_JOINTS]));
      if (!f) continue;
      // a hand holding a stack, or just letting one go, is opening out of a fist: its fingers shooting
      // out is not a flick (that would close the top card as you put the stack down or throw it)
      if (this.grab?.hand === h || now < this.gestureGate[h].noFlickUntil) {
        this.flickers[h].reset();
        continue;
      }
      // and the fist that held the finger back for this flick never takes hold of a stack
      this.gestureGate[h].noGrabUntil = now + 500;
      this.gestureGate[h].tried = true;
      this.flickAway(f.at, f.dir);
    }
  }

  // ---------- one hand grabs a stack and throws it away ----------

  /**
   * Close a hand into a fist on a panel (or a deck of them) and it is in your hand: it comes along as
   * you move. Open the hand in a throw and the whole stack is crushed into a ball of light that bursts
   * and is gone; open it slowly and the stack stays where you put it.
   */
  private updateGrab(): void {
    const now = performance.now();
    for (const h of ['left', 'right'] as const) {
      const f = this.fists[h];
      const gate = this.gestureGate[h];
      this.fistWas[h] = f.on;
      if (!f.on) {
        gate.tried = false;
        continue;
      }
      // a fist held still a moment (not the thumb holding a finger back for a flick, which lets go at once)
      if (gate.tried || now - f.since < GRAB_HOLD_MS || now < gate.noGrabUntil || this.grab || this.pull) continue;
      if (this.fists[h === 'left' ? 'right' : 'left'].on) continue;
      gate.tried = true;
      const p = this.panelOnRay(h);
      if (!p) continue;
      const deck = this.decks.of(p);
      const panels = deck ? [...deck.cards] : [p];
      const base = deck ? deck.base : { p: p.mesh.position.clone(), q: p.mesh.quaternion.clone() };
      for (const c of panels) this.cardTween.delete(c);
      this.tipKnown('throw');
      this.grab = {
        hand: h,
        panels,
        deck: deck ?? null,
        offset: base.p.clone().sub(f.at),
        from: f.at.clone(),
        base0: base.p.clone(),
        gain: this.grabGain(base.p, f.at),
        trail: [{ t: now, p: f.at.clone() }],
        t0: now,
        q: base.q.clone(),
        hit: this.rayHit.clone().sub(f.at),
      };
      this.sound.play('grab', f.at, this.world.session);
      this.setGrabHover([]);
    }
    const g = this.grab;
    if (!g) return;
    const f = this.fists[g.hand];
    const alive = g.panels.filter((c) => c.mesh.visible);
    if (!alive.length) {
      this.grab = null;
      return;
    }
    if (f.on) {
      g.trail.push({ t: now, p: f.at.clone() });
      while (g.trail.length > 2 && now - g.trail[1]!.t > 320) g.trail.shift();
      // the stack moves as far as the hand, scaled by how far off it is (a stack across the room crosses
      // the room for an arm's sweep; one at hand moves with the hand)
      const to = g.base0.clone().addScaledVector(f.at.clone().sub(g.from), g.gain);
      if (g.deck && this.decks.decks.includes(g.deck)) g.deck.base.p.copy(to);
      else {
        const c = alive[0]!;
        c.mesh.position.lerp(to, 0.6);
        this.moved.add(c);
      }
      return;
    }
    // let go: thrown, or put down (the edges go back to their own colour); the hand opening is no flick
    this.grab = null;
    this.gestureGate[g.hand].noFlickUntil = now + 700;
    for (const c of alive) {
      c.glass?.setArrival(0, 1);
      c.invalidate();
    }
    // how fast the hand was going as it let go: the quickest stretch of the last third of a second
    // (frames may come unevenly; a stretch shorter than 60 ms says little)
    const last = g.trail[g.trail.length - 1]!;
    let vel = new Vector3();
    for (const q of g.trail) {
      const dt = (last.t - q.t) / 1000;
      if (dt < 0.06 || dt > 0.4) continue;
      const v = last.p.clone().sub(q.p).divideScalar(dt);
      if (v.length() > vel.length()) vel = v;
    }
    const eye = this.headPose().pos;
    const towardsYou = vel.clone().normalize().dot(eye.clone().sub(last.p).normalize()) > 0.6;
    this.lastLetGo = { speed: vel.length(), towardsYou, n: g.trail.length, trail: g.trail.map((q) => [Math.round(now - q.t), +q.p.x.toFixed(2)]) };
    // (a stack far off along the ray is crushed where it is, not at the hand)
    const where = g.deck ? g.deck.base.p.clone() : alive[0]!.mesh.position.clone();
    if (vel.length() > THROW_SPEED && !towardsYou) this.crush(alive, where, vel);
    else if (!g.deck) {
      const c = alive[0]!;
      c.mesh.scale.setScalar(1);
      this.placeCard(c);
    } else {
      for (const c of alive) this.keep(c);
      this.sound.play('release', last.p, null);
    }
  }

  /** How much further a held stack moves than the hand: its distance from you over the hand's (1–6). */
  private grabGain(at: Vector3, hand: Vector3): number {
    const eye = this.headPose().pos;
    return Math.min(6, Math.max(1, at.distanceTo(eye) / Math.max(0.25, hand.distanceTo(eye))));
  }

  private grab: {
    hand: 'left' | 'right';
    panels: Panel[];
    deck: { base: CardPose; cards: Panel[] } | null;
    offset: Vector3;
    /** the fist and the stack where it was taken, and how much further the stack moves than the hand */
    from: Vector3;
    base0: Vector3;
    gain: number;
    trail: { t: number; p: Vector3 }[];
    t0: number;
    q: Quaternion;
    /** where the ray met the stack, from the fist (the light shows there; it moves with the hand) */
    hit: Vector3;
  } | null = null;
  /** the panels an open hand is close enough to grab (their edge lights up gold) */
  grabHover: Panel[] = [];
  /** light at the hand while it holds a stack: a ring that rushes out when it closes, and a glow */
  readonly grabRings = [0, 1].map(() => {
    const m = new Mesh(
      new RingGeometry(0.72, 1, 64),
      new MeshBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }),
    );
    m.renderOrder = 30;
    m.raycast = () => {};
    m.visible = false;
    return m;
  });

  private setGrabHover(panels: Panel[]): void {
    for (const c of this.grabHover)
      if (!panels.includes(c)) {
        c.glass?.setArrival(0, 1);
        c.invalidate(); // its own rim colour back
      }
    this.grabHover = panels;
  }

  /** How a stack in the hand looks: squeezed at the grab then held a little smaller, edges lit gold. */
  private grabLook(): void {
    const g = this.grab;
    const [ripple, glow] = this.grabRings;
    // a hand closing on the stack its ray points at: its edges light up (held a moment, it takes it)
    if (!g) {
      ripple!.visible = glow!.visible = false;
      let near: Panel[] = [];
      for (const h of ['left', 'right'] as const) {
        const f = this.fists[h];
        if (!f.on || near.length || !this.immersive || this.gestureGate[h].noGrabUntil > performance.now()) continue;
        const p = this.panelOnRay(h);
        if (p) near = [...(this.decks.of(p)?.cards ?? [p])];
      }
      this.setGrabHover(near);
      for (const c of near) {
        c.glass?.setArrival(0.45, 1);
        c.setRim(COLORS.gold);
      }
      return;
    }
    const age = (performance.now() - g.t0) / 1000;
    const reduced = reduceMotion();
    // squeezed (the hand closing on it) then springing back to held, a little smaller
    const squeeze = reduced ? 0.95 : age < 0.09 ? 1 - 0.12 * (age / 0.09) : 0.88 + 0.07 * easeOutBack(Math.min(1, (age - 0.09) / 0.28));
    this.grabSqueeze = squeeze;
    const inDeck = g.deck && this.decks.decks.includes(g.deck) ? g.deck : null;
    for (const c of g.panels) {
      if (!c.mesh.visible || this.crushed.has(c)) continue;
      const base = inDeck ? stackSlot(inDeck.base, inDeck.cards.indexOf(c), c.heightM).scale : 1;
      c.mesh.scale.setScalar(base * squeeze);
      c.glass?.setArrival(Math.min(1, 0.6 + age * 2), 1);
      c.setRim(COLORS.gold);
    }
    const at = this.fists[g.hand].at;
    const q = inDeck ? inDeck.base.q : (g.panels[0]?.mesh.quaternion ?? g.q);
    const on = at.clone().add(g.hit);
    // a ring rushing out across the panel from the fist
    const k = Math.min(1, age / 0.4);
    const r = ripple as Mesh<RingGeometry, MeshBasicMaterial>;
    r.visible = !reduced && k < 1;
    r.position.copy(on);
    r.quaternion.copy(q);
    r.scale.setScalar(0.05 + 0.45 * (1 - (1 - k) ** 3));
    r.material.opacity = 0.9 * (1 - k);
    // and a soft glow round the fist for as long as it holds
    const gl = glow as Mesh<RingGeometry, MeshBasicMaterial>;
    gl.visible = true;
    gl.position.copy(on);
    gl.quaternion.copy(q);
    gl.scale.setScalar(0.07 + 0.008 * Math.sin(age * 9));
    gl.material.opacity = Math.min(0.75, age * 4) * (0.75 + 0.25 * Math.sin(age * 9));
  }

  /** how squeezed the stack in the hand is drawn (tests) */
  grabSqueeze = 1;
  private fistWas = { left: false, right: false };
  /** keeps the grab and the flick apart, per hand */
  private gestureGate = { left: { tried: false, noGrabUntil: 0, noFlickUntil: 0 }, right: { tried: false, noGrabUntil: 0, noFlickUntil: 0 } };
  /** how the last held stack was let go (tests) */
  lastLetGo: { speed: number; towardsYou: boolean; n: number; trail: number[][] } | null = null;

  /** Where hand `h` points: its ray (origin and direction), or null when it is not tracked. */
  private rayOf(h: 'left' | 'right'): { from: Vector3; dir: Vector3 } | null {
    if (this.rayOverride?.[h]) return this.rayOverride[h]!;
    const space = (this.world.player as unknown as { raySpaces?: Record<'left' | 'right', Object3D> }).raySpaces?.[h];
    if (!space) return null;
    space.updateMatrixWorld();
    const from = new Vector3().setFromMatrixPosition(space.matrixWorld);
    const dir = new Vector3(0, 0, -1).applyQuaternion(space.getWorldQuaternion(new Quaternion())).normalize();
    return { from, dir };
  }

  /** tests: a ray standing in for a hand's */
  rayOverride: Partial<Record<'left' | 'right', { from: Vector3; dir: Vector3 }>> | null = null;

  /** The panel in the air hand `h`'s ray points at (the nearest it meets), if any. */
  private panelOnRay(h: 'left' | 'right'): Panel | null {
    const r = this.rayOf(h);
    if (!r) return null;
    let best: Panel | null = null;
    let bestT = Infinity;
    for (const c of this.airPanels()) {
      if (this.crushed.has(c)) continue;
      const q = c.mesh.getWorldQuaternion(new Quaternion());
      const p = c.mesh.getWorldPosition(new Vector3());
      const n = new Vector3(0, 0, 1).applyQuaternion(q);
      const den = n.dot(r.dir);
      if (Math.abs(den) < 1e-4) continue;
      const t = n.dot(p.clone().sub(r.from)) / den;
      if (t <= 0 || t > 6 || t >= bestT) continue;
      const l = toLocal({ p, q }, r.from.clone().addScaledVector(r.dir, t));
      const s = c.mesh.scale.x;
      // a little margin round the edge (and the title strips of the ones behind count)
      if (Math.abs(l.x) > (c.widthM * s) / 2 + 0.03 || Math.abs(l.y) > (c.heightM * s) / 2 + 0.03) continue;
      best = c;
      bestT = t;
    }
    if (best) this.rayHit.copy(r.from).addScaledVector(r.dir, bestT);
    return best;
  }

  /** where the last ray found by panelOnRay met its panel */
  private readonly rayHit = new Vector3();

  /** thrown panels about to break into light */
  private readonly crushed = new Set<Panel>();
  private crushes: { panels: { c: Panel; at: number }[]; vel: Vector3; t0: number }[] = [];

  /**
   * Throw away `panels`: each one breaks into its own points of light, which fly off along the throw
   * and then back into its star, the front panel first and the ones behind a beat later. Returns what closed (tests).
   */
  crush(panels: Panel[], at: Vector3, vel: Vector3): string[] {
    const names = panels.map((c) => (c instanceof NoteCard ? (c.path ?? 'card') : (c.model?.path ?? 'file')));
    for (const c of panels) {
      this.decks.remove(c);
      this.cardTween.delete(c);
      this.crushed.add(c);
    }
    this.sound.play('whoosh', at, this.world.session);
    if (reduceMotion()) {
      for (const c of panels) this.finishCrush(c, vel);
      return names;
    }
    // the stack is listed back to front; the one nearest you goes first
    const n = panels.length;
    this.crushes.push({ panels: panels.map((c, i) => ({ c, at: (n - 1 - i) * CRUSH_STEP_MS })), vel: vel.clone(), t0: performance.now() });
    return names;
  }

  private updateCrushes(): void {
    const now = performance.now();
    for (const cr of [...this.crushes]) {
      for (const e of [...cr.panels])
        if (now - cr.t0 >= e.at) {
          cr.panels.splice(cr.panels.indexOf(e), 1);
          this.finishCrush(e.c, cr.vel);
        }
      if (!cr.panels.length) this.crushes.splice(this.crushes.indexOf(cr), 1);
    }
  }

  /** Paths whose thrown panels' light went back to their stars (tests). */
  crushHomed: string[] = [];

  private finishCrush(c: Panel, vel: Vector3): void {
    // its light flies off along the throw, then back into its own star (a file with no star just fades)
    const path = c instanceof NoteCard ? c.path : c.model?.path;
    const star = path ? this.graph.worldPos(path) : null;
    if (!reduceMotion() && c.mesh.visible) {
      const s = c.mesh.scale;
      this.shatter.burst(
        c.mesh,
        c.widthM * s.x,
        c.heightM * s.y,
        c.canvas,
        vel.clone().normalize(),
        null,
        star,
        star ? this.graph.colorOf(path!) : undefined,
        2.6,
      );
      if (star) this.crushHomed.push(path!);
    }
    // gone at once (closeCard must not send a second stream)
    c.mesh.visible = false;
    this.crushed.delete(c);
    if (c instanceof NoteCard) {
      this.closeCard(c);
      this.layoutCards(false);
    } else this.closeViewer(c, true);
  }

  /**
   * The panel a flick from `from` along `dir` is aimed at, if any: a note card (not one on the wall),
   * Find or the insights. The editor and the writing panel are not (what you typed would be lost).
   */
  private flickTarget(from: Vector3, dir: Vector3): { surface: Surface; close: () => void; hit: Vector3 } | null {
    const list: { surface: Surface; close: () => void }[] = [];
    for (const c of this.cards) if (!this.onWall.has(c)) list.push({ surface: c, close: () => this.closeCard(c) });
    list.push({ surface: this.search, close: () => this.onSearch('close', undefined) });
    for (const v of this.viewers) list.push({ surface: v, close: () => this.closeViewer(v) });
    list.push({ surface: this.insightsPanel, close: () => this.closeInsights() });
    const d = dir.clone().normalize();
    let best: { surface: Surface; close: () => void; hit: Vector3 } | null = null;
    let bestAngle = Infinity;
    for (const it of list) {
      const m = it.surface.mesh;
      if (!m.visible) continue;
      const c = m.getWorldPosition(new Vector3());
      const to = c.clone().sub(from);
      const dist = to.length();
      if (dist > 4 || dist < 0.05) continue;
      const angle = to.normalize().angleTo(d);
      const half = Math.hypot(it.surface.widthM * m.scale.x, it.surface.heightM * m.scale.y) / 2;
      const allow = Math.max((20 * Math.PI) / 180, Math.atan(half / dist) + (8 * Math.PI) / 180);
      if (angle > allow || angle >= bestAngle) continue;
      bestAngle = angle;
      // where the flick meets the panel's plane (its centre if it runs parallel)
      const n = new Vector3(0, 0, 1).applyQuaternion(m.getWorldQuaternion(new Quaternion()));
      const den = n.dot(d);
      const k = Math.abs(den) > 1e-3 ? n.dot(c.clone().sub(from)) / den : -1;
      best = { ...it, hit: k > 0 ? from.clone().addScaledVector(d, k) : c };
    }
    return best;
  }

  /** The note whose flicked-away light last went home (tests). */
  flickHomed: string | null = null;

  /** Blow away the panel a flick is aimed at; returns which one (for the tests), or null. */
  flickAway(from: Vector3, dir: Vector3): string | null {
    let target = this.flickTarget(from, dir);
    if (!target) return null;
    this.tipKnown('flick');
    this.tourDone('close');
    // a stack of cards: the flick takes the one on top first
    const deck = target.surface instanceof NoteCard || target.surface instanceof FileViewer ? this.decks.of(target.surface) : undefined;
    const top = deck?.cards[0];
    if (top && top !== target.surface)
      target = {
        surface: top,
        close: () => (top instanceof NoteCard ? this.closeCard(top) : this.closeViewer(top)),
        hit: top.mesh.getWorldPosition(new Vector3()),
      };
    const s = target.surface;
    // a note's (or a file in the web's) light flies off with the flick, then back into its own star
    const path = s instanceof NoteCard ? s.path : s instanceof FileViewer ? s.model?.path : null;
    const star = path ? this.graph.worldPos(path) : null;
    if (!reduceMotion())
      this.shatter.burst(
        s.mesh,
        s.widthM * s.mesh.scale.x,
        s.heightM * s.mesh.scale.y,
        s.canvas,
        dir,
        target.hit,
        star,
        star ? this.graph.colorOf(path!) : undefined,
      );
    if (star) this.flickHomed = path!;
    this.sound.play('whoosh', s.mesh.getWorldPosition(new Vector3()), this.world.session);
    // gone at once (so a closing card does not also stream back into its star)
    s.mesh.visible = false;
    target.close();
    return s === this.search ? 'search' : s === this.insightsPanel ? 'insights' : ((s as NoteCard).path ?? 'card');
  }

  /**
   * Fists, from the tracked hands (or a controller's grip button held, away from your face). For
   * tests, `fistOverride` stands in for the hands' shape.
   */
  private updateFists(eye: Vector3): void {
    const now = performance.now();
    for (const h of ['left', 'right'] as const) {
      const st = this.fists[h];
      const was = st.on;
      let on = false;
      // only the pull reads fists, and it needs the web out (this also keeps the per-frame joint reads down)
      const j = this.immersive && this.graphShown ? this.joints(h, [...(FIST_JOINTS as XRHandJoint[]), 'middle-finger-metacarpal']) : null;
      if (j) {
        on = this.fistOverride ? this.fistOverride[h] : isFist(j, was);
        // where the fist is: the middle of the back of the hand
        st.at.copy(j[FIST_JOINTS.length]!);
      } else if (this.immersive && this.graphShown) {
        const src = [...(this.world.session?.inputSources ?? [])].find((s) => s.handedness === h && !s.hand);
        const grip = (this.world as unknown as { player?: { gripSpaces?: Record<string, Object3D | undefined> } }).player?.gripSpaces?.[h];
        if (src?.gamepad?.buttons[1]?.pressed && grip) {
          grip.getWorldPosition(st.at);
          // a grip held up to the eye is the spyglass, not a fist
          on = st.at.distanceTo(eye) > 0.3;
        }
      }
      st.on = on;
      if (on && !was) st.since = now;
    }
  }

  /**
   * Both hands close into fists and move: the web turns with the line between your fists (swing them
   * round each other, tilt them, as if holding a globe by two sides) and pulling them apart or pushing
   * them together zooms it about its centre. With a note in focus, pulling apart opens that note out
   * in an exploded view instead (its linked notes slide out along their links, the rest are pushed
   * further and stay faint), and bringing the fists together closes it again; turning works the same.
   * A readout between the hands shows how far. The response is damped, so the web never jumps.
   */
  private updatePull(eye: Vector3): void {
    const { left: l, right: r } = this.fists;
    const both = this.immersive && this.graphShown && l.on && r.on;
    if (!both || this.grab || this.connect || this.panelDrag || this.manip.active || this.lens.active || this.writing) {
      if (this.pull) {
        this.pull = null;
        this.sound.play('release', l.at.clone().lerp(r.at, 0.5), null);
      }
      this.pullReadout.sprite.visible = false;
      return;
    }
    const d = l.at.distanceTo(r.at);
    if (!this.pull) {
      this.pull = {
        d0: Math.max(0.08, d),
        scale0: this.graph.root.scale.x,
        spread0: this.graph.spread,
        mode: this.graph.selected ? 'spread' : 'zoom',
        prev: r.at.clone().sub(l.at),
      };
      this.turn = null;
      this.glide = null;
      this.sound.play('grab', l.at.clone().lerp(r.at, 0.5), null);
      this.tourDone('move');
    }
    const p = this.pull;
    const ratio = d / p.d0;
    // turning: the web follows the line between the fists (damped: part of the turn each frame)
    const v = r.at.clone().sub(l.at);
    if (v.length() > 0.04 && p.prev.length() > 0.04) {
      const full = new Quaternion().setFromUnitVectors(p.prev.clone().normalize(), v.clone().normalize());
      const step = new Quaternion().slerp(full, 0.5);
      const root = this.graph.root;
      root.updateMatrixWorld();
      rotateAbout(root, this.graphCentreWorld(), step);
      root.updateMatrixWorld();
      // what was not turned yet is turned next frame
      p.prev.applyQuaternion(step);
    } else p.prev.copy(v);
    let label: string;
    if (p.mode === 'spread') {
      // fists brought together (closer than a hand's width): the view folds back up
      if (d < 0.11) this.graph.spreadTarget = 1;
      else this.graph.spreadTarget = Math.max(1, Math.min(4, p.spread0 * Math.pow(ratio, 1.5)));
      label = this.graph.spreadTarget <= 1.001 ? t().spread + ' ×1' : `${t().spread} ×${this.graph.spreadTarget.toFixed(1)}`;
    } else {
      // damped: the web eases towards where your hands say, a third of the way each frame
      const want = Math.max(this.manip.minScale, Math.min(this.manip.maxScale, p.scale0 * Math.pow(ratio, 0.9)));
      const root = this.graph.root;
      const next = root.scale.x + (want - root.scale.x) * 0.3;
      const pivot = this.graphCentreWorld();
      root.position
        .sub(pivot)
        .multiplyScalar(next / root.scale.x)
        .add(pivot);
      root.scale.setScalar(next);
      root.updateMatrixWorld();
      label = `${t().zoom} ×${(next / p.scale0).toFixed(2)}`;
    }
    const mid = l.at.clone().lerp(r.at, 0.5);
    const ro = this.pullReadout;
    ro.set(label, PULL_LABEL);
    ro.sprite.position.copy(mid).add(new Vector3(0, 0.07, 0));
    ro.setHeight(Math.max(0.3, mid.distanceTo(eye)) * Math.tan((1.4 * Math.PI) / 180), 1);
    ro.opacity = 1;
    ro.sprite.visible = true;
  }

  /** Pinches of each hand (for the menu gesture, and so a fist is never read as a pinch). */
  private updatePinches(): void {
    for (const h of ['left', 'right'] as const) {
      const st = this.pinches[h];
      const j = this.immersive ? this.joints(h, ['thumb-tip', 'index-finger-tip']) : null;
      if (!j) {
        st.on = false;
        continue;
      }
      const gap = j[0]!.distanceTo(j[1]!);
      const was = st.on;
      // hysteresis, so a held pinch does not flicker; a fist is never a pinch
      st.on = was ? gap < 0.035 : gap < 0.018 && !this.fists[h].on;
      st.at.copy(j[0]!).lerp(j[1]!, 0.5);
      // the menu gesture (as on Meta's own menu): left palm towards you, a quick pinch and let go
      if (h === 'left') {
        if (st.on && !was) this.menuPinch = this.wasPalmUp && !this.pinches.right.on ? { t: performance.now(), spoiled: false } : null;
        else if (!st.on && was && this.menuPinch) {
          if (!this.menuPinch.spoiled && performance.now() - this.menuPinch.t < 650) {
            this.setDockHidden(!this.dockHidden);
            this.tourDone('menu');
          }
          this.menuPinch = null;
        }
      }
    }
    if (this.menuPinch && this.pinches.right.on) this.menuPinch.spoiled = true; // a two-hand hold, not the menu
  }

  private touchOn = { left: true, right: true };
  private rayMats = new Map<string, ShaderMaterial>();
  /** rays switched off while that hand holds a stack */
  readonly rayHidden = { left: false, right: false };

  /**
   * A pointing ray you can actually see, especially with hands: the system default is a 2 mm white
   * line that only shows its last 25 cm, a metre from the hand. Ours runs from the hand all the way
   * to what it touches (or 2.5 m into the room), ~5 mm wide, faint near the hand and brighter towards
   * the target, translucent like the links; it turns warm white while you pinch.
   */
  private updateRays(): void {
    type RayVisual = { ray: Mesh & { material: ShaderMaterial }; rayIntersection?: { distance: number } };
    const mp = (this.world as unknown as { input?: { xr?: { multiPointers?: Record<'left' | 'right', { ray?: { visual?: RayVisual } }> } } }).input?.xr
      ?.multiPointers;
    if (!mp || !this.immersive) return;
    const hands = this.handsActive();
    for (const h of ['left', 'right'] as const) {
      // a hand closed into a fist (holding a stack, or both fists turning and zooming the web) has no
      // ray and clicks nothing until it opens again
      const holding = this.grab?.hand === h || !!this.pull || this.fists[h].on;
      const m = mp[h] as unknown as { toggleSubPointer?(k: string, on: boolean): boolean } | undefined;
      const v = mp[h]?.ray?.visual;
      if (holding !== this.rayHidden[h]) {
        this.rayHidden[h] = holding;
        m?.toggleSubPointer?.('ray', !holding);
        if (v?.ray && !holding) v.ray.visible = true;
      }
      if (!v?.ray) continue;
      if (holding) {
        v.ray.visible = false;
        continue;
      }
      const theirs = v.ray.material;
      let mine = this.rayMats.get(h);
      if (!mine) {
        mine = new ShaderMaterial({
          vertexShader: RAY_VERT,
          fragmentShader: RAY_FRAG,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          uniforms: { opacity: { value: 0 }, tint: { value: new Color(COLORS.accent) }, endValue: { value: 0 }, color: { value: new Color() } },
        });
        this.rayMats.set(h, mine);
      }
      if (theirs !== mine) {
        // keep their opacity / pressed colour logic: it writes into the same uniforms
        mine.uniforms.color!.value.copy(theirs.uniforms.color!.value);
        v.ray.material = mine;
        theirs.dispose();
      }
      const c = mine.uniforms.color!.value as Color;
      const pressed = c.b > 0.8 && c.r < 0.5; // their "pressed" blue
      (mine.uniforms.tint!.value as Color).set(pressed ? 0xfff4d6 : COLORS.accent);
      const len = Math.max(0.05, Math.min(6, v.rayIntersection?.distance ?? 2.5));
      const w = hands ? 2.6 : 1.8;
      v.ray.scale.set(w, w, len);
      v.ray.renderOrder = 20;
    }
  }

  /**
   * Fingertip touch only wakes up when a fingertip is right at a panel (a few cm in front of it).
   * Left to itself the touch pointer claims the hand from 15 cm away, and a hand pointing at the
   * graph from near the menu would lose its ray.
   */
  private updateTouchReach(): void {
    const input = (
      this.world as unknown as { input?: { xr?: { multiPointers?: Record<'left' | 'right', { toggleSubPointer(k: string, on: boolean): boolean }> } } }
    ).input;
    const mp = input?.xr?.multiPointers;
    if (!mp || !this.immersive) return;
    const panels = [this.dock, this.tools].filter((p) => p.mesh.visible);
    for (const h of ['left', 'right'] as const) {
      const tipObj = this.world.player.indexTipSpaces[h];
      tipObj.updateMatrixWorld();
      const tip = new Vector3().setFromMatrixPosition(tipObj.matrixWorld);
      const wasOn = this.touchOn[h];
      const near = panels.some((p) => {
        const l = p.mesh.worldToLocal(tip.clone());
        const margin = wasOn ? 0.05 : 0.03;
        const inside = Math.abs(l.x) < p.widthM / 2 + margin && Math.abs(l.y) < p.heightM / 2 + margin;
        return inside && l.z < (wasOn ? 0.09 : 0.06) && l.z > -0.08;
      });
      this.touchOn[h] = near;
      mp[h].toggleSubPointer('touch', near); // a no-op unless it changes
    }
  }

  /** Are hands (not controllers) being tracked? */
  private controllersActive(): boolean {
    const session = this.world.session;
    return !!session && [...session.inputSources].some((s) => !s.hand && !!s.gamepad);
  }

  private handsActive(): boolean {
    const session = this.world.session;
    return !!session && [...session.inputSources].some((s) => !!s.hand);
  }

  /** World position of the left hand / controller grip, or null when it is not tracked. */
  private leftHand(): Vector3 | null {
    const session = this.world.session;
    if (!session || ![...session.inputSources].some((s) => s.handedness === 'left')) return null;
    const grip = (this.world as unknown as { player?: { gripSpaces?: { left?: Object3D } } }).player?.gripSpaces?.left;
    if (!grip) return null;
    grip.updateMatrixWorld();
    const p = new Vector3().setFromMatrixPosition(grip.matrixWorld);
    return p.lengthSq() > 1e-6 ? p : null;
  }

  /**
   * Turn the whole graph about its centre so `id` comes round to the side facing you. Small turns
   * (under 12°) are skipped: the note is already in front of you.
   */
  turnTo(id: string): boolean {
    this.graph.root.updateMatrixWorld();
    const at = this.graph.worldPos(id);
    if (!at) return false;
    const c = this.graphCentreWorld();
    const eye = this.headPose().pos;
    // inside the graph (zoomed right in) turning would swing it past you: glide instead
    const radiusW = this.graph.radius() * this.graph.root.scale.x;
    if (eye.distanceTo(c) < radiusW * 1.05) return false;
    const angle = yawToFace(c, at, eye);
    if (Math.abs(angle) < (12 * Math.PI) / 180) return true;
    this.manip.cancel();
    this.glide = null;
    this.turn = { angle, done: 0, t0: performance.now(), dur: turnSeconds(angle) };
    return true;
  }

  /** Bring a note in front of you: turn the graph (or, when you are inside it, glide it ~1.4 m in front). */
  jumpTo(id: string): void {
    if (this.turnTo(id)) {
      this.select(id, { turned: true });
      return;
    }
    const at = this.graph.worldPos(id);
    if (!at) return;
    const { pos, quat } = this.headPose();
    const fwd = FORWARD.clone().applyQuaternion(quat).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const want = pos.clone().addScaledVector(fwd, 1.4);
    want.y = pos.y - 0.12;
    this.glide = { from: this.graph.root.position.clone(), to: this.graph.root.position.clone().add(want.sub(at)), t0: performance.now() };
    this.select(id, { turned: true });
  }

  private openInsights(): void {
    this.tipKnown('insights');
    this.onSearch('close', undefined);
    this.renderInsights();
    const p = shelfPoint(this.home, -this.shelf.activeAz, -this.shelf.drop + 0.02, this.immersive ? 1.0 : this.shelf.radius);
    this.insightsPanel.mesh.position.copy(p);
    faceTowards(this.insightsPanel.mesh, this.home.position);
    this.insightsPanel.mesh.visible = true;
    this.dock.setActive('topics', true);
  }

  private closeInsights(): void {
    this.insightsPanel.mesh.visible = false;
    this.insightsPanel.setActive(null);
    this.dock.setActive('topics', false);
    this.graph.setHighlight([]);
  }

  private renderInsights(): void {
    const vault = this.library.vault;
    if (!vault) return;
    let ins;
    try {
      ins = this.library.insights();
    } catch {
      return;
    }
    const ctx = {
      name: (id: string) => vault.notes.get(id)?.name ?? this.graph.nodes[this.graph.index.get(id) ?? -1]?.name ?? id,
      linked: (a: string, b: string) => this.graph.neighboursOf(a).has(b),
      exists: (id: string) => vault.notes.has(id),
      dismissed: this.dismissed,
    };
    const counts: Partial<Record<InsightTab, number>> = {};
    this.rowsByKey.clear();
    let rows: InsightRow[] = [];
    for (const tab of INSIGHT_TABS) {
      const r = insightRows(ins, tab, ctx);
      counts[tab] = r.length;
      for (const row of r) this.rowsByKey.set(row.key, row);
      if (tab === this.insightTab) rows = r;
      if (tab === 'links') this.linkRows = r;
      if (tab === 'questions') this.questionRows = r;
    }
    const summary = t().insightsSummary(ins.topics.length, counts.links ?? 0, counts.questions ?? 0);
    this.insightsPanel.set(this.insightTab, rows, counts, summary);
  }

  private onInsights(id: string, data: string | undefined): void {
    if (id === 'close') return this.closeInsights();
    if (id === 'tab' && data) {
      this.insightTab = data as InsightTab;
      this.insightsPanel.setActive(null);
      this.graph.setHighlight([]);
      return this.renderInsights();
    }
    const row = data ? this.rowsByKey.get(data) : undefined;
    if (!row) return;
    this.insightsPanel.setActive(row.key);
    this.graph.setHighlight(row.ids);
    switch (id) {
      case 'row':
      case 'open':
        if (row.open && this.library.vault?.notes.has(row.open)) this.select(row.open);
        break;
      case 'link':
        if (row.pair) void this.beginConnection(row.pair[0], row.pair[1]);
        break;
      case 'write':
        if (row.draft) this.openComposer({ kind: 'new' }, row.draft.title + (row.draft.body ? '\n' + row.draft.body : ''));
        break;
      case 'dismiss':
        if (row.pair) {
          this.dismissed.add(pairKey(row.pair[0], row.pair[1]));
          void this.library.setState('dismissed', [...this.dismissed]).catch(() => undefined);
          this.graph.setHighlight([]);
          this.renderInsights();
        }
        break;
    }
  }

  // ---------- dock & search ----------

  private onDock(a: DockAction): void {
    this.tourDone('menu');
    if (a !== 'more') this.stopAutoTour();
    switch (a) {
      case 'more':
        this.tools.mesh.visible = !this.tools.mesh.visible;
        this.dock.setActive('more', this.tools.mesh.visible);
        break;
      case 'new':
        this.openComposer({ kind: 'new' });
        break;
      case 'search':
        this.openSearch();
        break;
      case 'recenter':
        this.recenter();
        break;
      case 'topics':
        if (this.insightsPanel.mesh.visible) this.closeInsights();
        else this.openInsights();
        break;
      case 'wall': {
        // put the card you are reading on the wall (or just show where the wall is)
        const active = this.cards.find((c) => !this.pinned.has(c.path ?? '') && !this.onWall.has(c));
        if (active) this.putOnWall(active);
        this.wallBarUntil = performance.now() + 5000; // show which wall is open, and how to switch
        if (!active || this.walls.length < 2) this.toast(t().wallHint);
        break;
      }
      case 'exit':
        this.input.end();
        if (this.immersive) this.world.exitXR();
        this.opts.onExit?.();
        break;
      default:
        this.toast(a);
    }
  }

  private openSearch(): void {
    const vault = this.library.vault;
    if (!vault) return;
    if (this.insightsPanel.mesh.visible) this.closeInsights();
    const render = (): void => {
      const q = this.input.text;
      const results = vault.search(q, 7);
      this.search.set(q, results, this.input.typing);
      this.graph.setHighlight(results.map((r) => r.path));
    };
    this.writeMode = { kind: 'search' };
    this.input.begin('', render, { multiline: false });
    this.input.onSubmit = () => {
      const first = this.search.results[0];
      if (first) this.onSearch('result', first.path);
    };
    this.input.onCancel = () => this.onSearch('close', undefined);
    render();
    const p = shelfPoint(this.home, -this.shelf.activeAz, -this.shelf.drop, 0.9);
    this.search.mesh.position.copy(p);
    faceTowards(this.search.mesh, this.home.position);
    this.search.mesh.visible = true;
    this.dock.setActive('search', true);
    if (!this.immersive) this.input.showKeyboard();
  }

  private onSearch(id: string, data: string | undefined): void {
    if (id === 'type') this.input.showKeyboard();
    else if (id === 'close' || id === 'result') {
      this.input.end();
      this.search.mesh.visible = false;
      this.dock.setActive('search', false);
      this.graph.setHighlight([]);
      this.writeMode = null;
      if (id === 'result' && data) this.select(data);
    }
  }

  // ---------- onboarding (first five minutes) ----------

  private startTour(): void {
    // a guide you have finished once on this device does not come back; nor does a tip
    try {
      if (localStorage.getItem(XR_TOUR) === '1') for (const k of Object.keys(this.tour) as (keyof NetNoteApp['tour'])[]) this.tour[k] = true;
      const seen = JSON.parse(localStorage.getItem(XR_TIPS) ?? '[]') as TipKey[];
      for (const k of seen) this.tipsSeen.add(k);
    } catch {
      /* storage blocked: show the guide */
    }
    this.nextTourHint();
  }

  /** The guide of the first few minutes is done (tips wait until then). */
  get tourComplete(): boolean {
    return Object.values(this.tour).every(Boolean);
  }

  private saveTips(): void {
    try {
      localStorage.setItem(XR_TIPS, JSON.stringify([...this.tipsSeen]));
    } catch {
      /* fine */
    }
  }

  /**
   * A gesture you meet later, shown once, at the moment it would help: only after the first guide,
   * never one you already use, never two close together, and never over a note you are writing.
   */
  offerTip(key: TipKey): boolean {
    if (!this.immersive || this.asleep || !this.tourComplete || this.tipsSeen.has(key) || this.tip || this.writing) return false;
    const now = performance.now();
    if (now - this.tipAt < TIP_GAP_MS || this.toastTimer > 0) return false;
    this.tipsSeen.add(key);
    this.saveTips();
    this.tip = { key, until: now + TIP_MS };
    this.tipAt = now;
    this.nextTourHint();
    return true;
  }

  /** You used the gesture: its tip is never needed (and goes away if it is up). */
  private tipKnown(key: TipKey): void {
    if (!this.tipsSeen.has(key)) {
      this.tipsSeen.add(key);
      this.saveTips();
    }
    if (this.tip?.key === key) {
      this.tip = null;
      this.nextTourHint();
    }
  }

  private updateTip(): void {
    if (this.tip && performance.now() > this.tip.until) {
      this.tip = null;
      this.nextTourHint();
    }
  }

  private tipText(key: TipKey): [string, Gesture] {
    const tr = t();
    switch (key) {
      case 'flick':
        return [tr.tipFlick, 'flick'];
      case 'stack':
        return [tr.tipStack, 'drag'];
      case 'throw':
        return [tr.tipThrow, 'fist'];
      case 'lumen':
        return [tr.tipLumen, 'ring'];
      case 'wall':
        return [tr.xrTourWall, 'look'];
      case 'insights':
        return [tr.xrTourInsights, 'tap'];
    }
  }

  private tourDone(step: keyof NetNoteApp['tour']): void {
    if (this.tour[step]) return;
    this.tour[step] = true;
    if (Object.values(this.tour).every(Boolean)) {
      this.tourFinishedAt = performance.now();
      try {
        localStorage.setItem(XR_TOUR, '1');
      } catch {
        /* fine */
      }
    }
    if (this.toastTimer <= 0) this.nextTourHint();
  }

  /**
   * The guide in the headset: every feature once, in the order you need them. Each step moves on
   * when you actually do the thing (never by timer); a step you happen to do early just disappears.
   */
  private nextTourHint(): void {
    const tr = t();
    // each step shows the movement itself (hand or controller), not only words
    const order: [keyof NetNoteApp['tour'], string, Gesture][] = [
      ['clap', tr.tipClap, 'clap'],
      ['read', tr.tipPinch, 'pinch'],
      ['close', tr.tipClose, 'flick'],
      ['move', tr.tipTwoHands, 'twohand'],
      ['connect', tr.tipConnect, 'drag'],
      ['menu', tr.tipMenu, 'menu'],
    ];
    const i = order.findIndex(([k]) => !this.tour[k]);
    if (!this.immersive) this.hint.show('');
    else if (this.asleep) this.hint.show(tr.wakeHint, '', 'clap');
    else if (i >= 0) this.hint.show(order[i]![1], `${i + 1}/${order.length}`, order[i]![2]);
    else if (this.tourFinishedAt && performance.now() - this.tourFinishedAt < 5000) this.hint.show(tr.xrTourDone);
    else if (this.tip) {
      const [text, gesture] = this.tipText(this.tip.key);
      this.hint.show(text, tr.tipOnce, gesture);
    } else this.hint.show('');
  }

  // ---------- motion ----------

  /** Shelf cards glide to their place and grow in; a card that changes note dims for a moment. */
  private animateCards(dt: number, reduced: boolean): void {
    const now = performance.now();
    const dragging = this.panelDrag?.surface;
    for (const c of this.cards) {
      const m = this.motion.get(c);
      if (!m || this.onWall.has(c) || c === dragging || this.decks.of(c) || this.cardTween.has(c) || this.crushed.has(c) || this.grab?.panels.includes(c))
        continue;
      if (!this.moved.has(c) && c.mesh.userData.placed) {
        if (reduced) c.mesh.position.copy(m.goal);
        else c.mesh.position.lerp(m.goal, follow(MOTION.glide, dt));
        faceTowards(c.mesh, m.face ?? this.home.position);
      }
      const age = (now - m.born) / 1000;
      const arriving = this.materializer.arrivalAge(c.mesh);
      c.arriving = arriving !== Infinity;
      if (c.arriving) {
        // out of the star: outline, glass filling in from the top, then the text
        const a = arrival(arriving);
        c.glass?.setArrival(a.outline, a.fill);
        c.mesh.material.opacity = a.text;
        c.mesh.scale.setScalar(age < 1 ? 0.3 + 0.7 * easeOutCubic(arriving / ARRIVE_SECONDS) : 1);
        continue;
      }
      c.glass?.setArrival(0, 1);
      c.mesh.scale.setScalar(popScale(age, reduced));
      const sw = (now - m.swap) / 1000;
      c.mesh.material.opacity = !reduced && sw < MOTION.swapSeconds ? 0.45 + 0.55 * easeOutCubic(sw / MOTION.swapSeconds) : 1;
    }
  }

  /**
   * With several cards out, the one you are on glows and the others step back a little (dimmer text,
   * fainter glass edge), so the eye lands on the card you are thinking about.
   */
  // ---------- Lumen: the light from a finger ring ----------

  /** The ring you are holding (hand joints, a controller with the grip held, or the test override). */
  private lensRing(eye: Vector3, gaze: Vector3): { ring: LensRing; view: LensView } | null {
    this.lensForming = false;
    if (this.lensOverride) {
      const n = this.lensOverride.normal?.clone().normalize() ?? this.lensOverride.centre.clone().sub(eye).normalize();
      const ring = { centre: this.lensOverride.centre.clone(), radius: this.lensOverride.radius, normal: n };
      const view = beamView(eye, ring);
      return view ? { ring, view } : null;
    }
    if (!this.immersive) return null;
    // a pinch already holding something (dragging a star, a panel, a stack) is never the light
    if (!this.lens.active && (this.connect || this.panelDrag || this.grab || this.deckDrag || this.pull)) return null;
    for (const h of ['right', 'left'] as const) {
      const j = this.joints(h, [...RING_JOINTS]);
      if (j) {
        const ring = ringFromJoints(j, this.lens.active);
        if (!ring) continue;
        this.ringSeen = { radius: ring.radius, facing: Math.abs(ring.normal.dot(gaze)) };
        // a ring facing out the way you look, wherever it is held, is the light (a pinch made to
        // point at a star holds its loop side on, so it is never taken for one)
        const view = beamView(eye, ring, gaze);
        if (!view) continue;
        this.lensForming = true;
        return { ring, view };
      }
      // a controller: held up near your face with the grip pressed, a small lamp
      const src = [...(this.world.session?.inputSources ?? [])].find((s) => s.handedness === h && !s.hand);
      const squeezed = !!src?.gamepad?.buttons[1]?.pressed;
      const grip = (this.world as unknown as { player?: { gripSpaces?: Record<string, Object3D | undefined> } }).player?.gripSpaces?.[h];
      if (!squeezed || !grip) continue;
      const ring = spyglass(eye, gaze, grip.getWorldPosition(new Vector3()));
      if (!ring) continue;
      this.lensForming = true;
      const view = beamView(eye, ring);
      if (view) return { ring, view };
    }
    return null;
  }

  /** The hidden pairs (possible links not made yet), as graph indices; rebuilt when they change. */
  private lensPairs(): void {
    const key = `${this.library.vault?.version}|${this.timeMachine?.i ?? -1}|${this.linkRows.length}|${this.graph.nodes.length}`;
    if (key === this.lensKey) return;
    this.lensKey = key;
    const g = this.graph;
    this.lensRows = this.linkRows
      .filter((r) => r.pair && g.index.has(r.pair[0]) && g.index.has(r.pair[1]) && g.isBorn(r.pair[0]) && g.isBorn(r.pair[1]))
      .slice(0, MAX_PAIRS);
    this.hiddenLinks.set(this.lensRows.map((r) => [g.index.get(r.pair![0])!, g.index.get(r.pair![1])!]));
  }

  private updateLens(dt: number, eye: Vector3, quat: Quaternion, reduced: boolean): void {
    const gaze = FORWARD.clone().applyQuaternion(quat);
    const seen = this.lensRing(eye, gaze);
    const was = this.lens.active;
    const on = this.lens.update(seen?.ring ?? null, dt);
    if (seen) {
      // the direction follows the hand over about a tenth of a second
      const k = reduced || !this.beamDir ? 1 : 1 - Math.exp(-dt / 0.11);
      this.beamDir = (this.beamDir ?? seen.view.dir.clone()).lerp(seen.view.dir, k).normalize();
      this.lensView = { ...seen.view, from: this.lens.ring?.centre.clone() ?? seen.view.from, dir: this.beamDir.clone() };
    }
    if (on && !was) this.lensUp();
    if (!on && was) this.lensDown();
    const target = on ? 1 : 0;
    // on quickly; off slowly, the light and what it showed fading out over most of a second
    this.lensOn = reduced ? target : this.lensOn + (target - this.lensOn) * Math.min(1, dt * (on ? 12 : 3));
    // what the light rested on stays a little after it has moved on
    const keep = this.lensKeep;
    if (keep) {
      keep.a -= dt / 0.9;
      if (keep.a <= 0) this.lensKeep = null;
    }
    const view = this.lensView;
    this.beam.update(view && this.lensOn > 0.002 ? view : null, this.lensOn, this.lensFound, this.lens.ring, seen ? this.lens.charge : 0, eye, dt, reduced);
    if (this.lensOn < 0.01 && !on) {
      this.lensOn = 0;
      this.beamDir = null;
      this.hiddenLinks.update(this.graph.positions, eye, gaze, 1, 1, 0, -1, dt, reduced, this.lensKeep?.i ?? -1, this.lensKeep?.a ?? 0);
      this.lensRim.place(eye, 0.01, eye, 0, 0);
      this.placeLensCaption(null, null, eye);
      return;
    }
    if (!view) return;
    this.lensPairs();
    // which pair the light falls on most squarely (world positions of their stars)
    const g = this.graph;
    g.root.updateMatrixWorld();
    const world = this.lensRows.map((r) => ({ a: g.worldPos(r.pair![0])!, b: g.worldPos(r.pair![1])! }));
    const fi = on ? focusPair(view, world) : -1;
    const row = fi >= 0 ? this.lensRows[fi]! : null;
    if (row && this.lensFocus?.key !== row.key) {
      this.leaveFocus();
      this.lensFocus = { key: row.key, pair: row.pair!, held: 0 };
      this.sound.play('hover', world[fi]!.a.clone().lerp(world[fi]!.b, 0.5), this.world.session);
    } else if (!row && on) {
      this.leaveFocus();
      this.lensFocus = null;
    }
    if (this.lensFocus && row) this.lensFocus.held += dt;
    if (row && !this.lensChimed) {
      this.lensChimed = true;
      this.sound.play('chime', world[fi]!.a, this.world.session);
    }
    g.peek = this.lensFocus && on ? [...this.lensFocus.pair] : [];
    this.lensFound += ((row ? 1 : 0) - this.lensFound) * Math.min(1, dt * 10);
    const k = this.lensKeep && this.lensKeep.i !== fi ? this.lensKeep : null;
    this.hiddenLinks.update(g.positions, view.from, view.dir, view.cosOuter, view.cosInner, this.lensOn, fi, dt, reduced, k?.i ?? -1, k?.a ?? 0);
    // after half a second on one pair, why it probably belongs together (kept while that pair lingers)
    const shown = row && this.lensFocus && this.lensFocus.held >= 0.5 ? { row, at: world[fi]! } : null;
    const kept = !shown && k ? this.lensRows.findIndex((r) => r.key === k.key) : -1;
    if (shown) this.placeLensCaption(shown.row, shown.at, eye, this.lensOn);
    else if (kept >= 0) this.placeLensCaption(this.lensRows[kept]!, world[kept]!, eye, k!.a);
    else this.placeLensCaption(null, null, eye);
    const ring = this.lens.ring;
    if (ring) this.lensRim.place(ring.centre, ring.radius, eye, this.lensOn, this.lensFound);
    else this.lensRim.place(eye, 0.01, eye, 0, 0);
  }

  /** The light moves off a pair it rested on: that pair stays shown a moment, fading. */
  private leaveFocus(): void {
    const f = this.lensFocus;
    if (!f || f.held < 0.3) return;
    const i = this.lensRows.findIndex((r) => r.key === f.key);
    if (i >= 0) this.lensKeep = { i, key: f.key, a: 1 };
  }

  /**
   * Why the pair probably belongs together, just under the middle of its thread and a little nearer
   * you (reading it never sends your eyes back to your hand). Fades with `alpha`.
   */
  private placeLensCaption(row: InsightRow | null, pair: { a: Vector3; b: Vector3 } | null, eye: Vector3, alpha = 1): void {
    const cap = this.lensCaption;
    if (!row || !pair || !row.sub) {
      cap.opacity = Math.max(0, ((cap.sprite.material as unknown as { opacity: number }).opacity ?? 0) - 0.15);
      if ((cap.sprite.material as unknown as { opacity: number }).opacity <= 0) cap.sprite.visible = false;
      return;
    }
    cap.set(row.sub, LENS_CAPTION);
    const mid = pair.a.clone().lerp(pair.b, 0.5);
    const depth = Math.max(0.6, mid.distanceTo(eye));
    cap.sprite.position
      .copy(mid)
      .lerp(eye, 0.1)
      .add(new Vector3(0, -0.035 * depth, 0));
    cap.setHeight(depth * Math.tan((1.25 * Math.PI) / 180), 1);
    cap.opacity = alpha;
    cap.sprite.visible = alpha > 0.01;
  }

  /** The light comes on: a pinch made while forming the ring is not a grab of a star. */
  private lensUp(): void {
    this.tipKnown('lumen');
    this.lensChimed = false;
    this.lensFocus = null;
    this.lensKeep = null;
    this.lensKey = '';
    const c = this.connect;
    if (c && !c.pulled) {
      try {
        this.graph.root.releasePointerCapture(c.pointerId);
      } catch {
        /* already released */
      }
      this.connect = null;
      this.rubber.visible = false;
      this.graph.setHighlight([]);
    }
    // the first time, the companion says what the gold threads are (off to the side, never over the ring)
    if (!this.lensHinted) {
      this.lensHinted = true;
      this.brain.say(t().lensHint, performance.now(), { force: true, ms: 4200 });
    }
  }

  /**
   * The lens goes down. If you had been looking at one hidden pair for a moment, it stays lit in gold
   * and the companion offers to connect them (one tap), so seeing a connection leads straight to
   * making it, with a reason.
   */
  private lensDown(): void {
    this.graph.peek = [];
    const f = this.lensFocus;
    this.lensFocus = null;
    if (!f || f.held < 0.5) return;
    const [a, b] = f.pair;
    const vault = this.library.vault;
    const name = (id: string): string => vault?.notes.get(id)?.name ?? this.graph.nodes[this.graph.index.get(id) ?? -1]?.name ?? id;
    const row = this.lensRows.find((r) => r.key === f.key);
    const now = performance.now();
    this.stopAutoTour();
    this.path = null;
    this.suggestPair = [a, b];
    this.graph.setHighlight([a, b]);
    this.brain.present({ a, b, aName: name(a), bName: name(b), why: row?.sub ?? '' }, now, true);
    if (this.brain.speech) this.brain.speech.buttons = ['connect', 'dismiss'];
    this.companion.bubble.invalidate();
    this.sound.play('link', this.graph.worldPos(b) ?? this.home.position, this.world.session);
  }

  private focusCards(): void {
    const shelf = this.cards.filter((c) => c.mesh.visible && !this.onWall.has(c));
    const anyPointed = shelf.some((c) => c.pointed);
    const lead = anyPointed ? null : (shelf.find((c) => c.path === this.graph.selected) ?? shelf[0]);
    // while you write, the cards step right back so the writing panel in front reads cleanly
    const writing = this.writing;
    for (const c of shelf) {
      const front = !writing && (shelf.length < 2 || c.pointed || c === lead);
      c.baseFocus = writing ? 0.04 : front ? 0.6 : 0.12;
      const k = writing ? 0.22 : front ? 1 : 0.78;
      c.mesh.material.color.setScalar(c.mesh.material.color.r + (k - c.mesh.material.color.r) * 0.2);
    }
  }

  /** Particles along the links of the note you are reading, the path found, or the pair shown. */
  private updateFlows(dt: number, reduced: boolean): void {
    const g = this.graph;
    const focus = g.selected;
    const links: FlowLink[] = [];
    const P = (i: number): Vector3 => g.positions[i]!;
    if (this.path || this.suggestPair) {
      const chain = this.path ?? this.suggestPair!;
      for (let k = 0; k < chain.length - 1; k++) {
        const a = g.index.get(chain[k]!);
        const b = g.index.get(chain[k + 1]!);
        if (a !== undefined && b !== undefined) links.push({ a: P(a), b: P(b), kind: 'gold' });
      }
    }
    if (focus && g.index.has(focus) && g.isBorn(focus)) {
      const f = g.index.get(focus)!;
      for (const l of g.links) {
        if (l.s === f && g.isBorn(g.nodes[l.t]!.id)) links.push({ a: P(f), b: P(l.t), kind: 'out' });
        else if (l.t === f && g.isBorn(g.nodes[l.s]!.id)) links.push({ a: P(l.s), b: P(f), kind: 'in' });
      }
    }
    const key = `${focus}|${(this.path ?? this.suggestPair ?? []).join(',')}|${this.library.vault?.version}|${this.timeMachine?.i ?? -1}`;
    this.flows.set(links, key);
    const scale = g.root.getWorldScale(tmp).x || 1;
    const halfH = this.immersive ? 1000 : this.world.renderer.domElement.height / 2;
    this.flows.update(dt, scale, halfH, reduced);
  }

  /** A thread from each shelf card's left edge to its star. */
  private updateTethers(): void {
    const specs: TetherSpec[] = [];
    const dim = this.writing ? 0.35 : 1;
    for (const c of this.cards) {
      if (!this.graphShown) break; // the web is put away: no threads to it
      if (!c.path || !c.mesh.visible || this.onWall.has(c) || !this.graph.isBorn(c.path)) continue;
      const to = this.graph.worldPos(c.path);
      if (!to) continue;
      c.mesh.updateMatrixWorld();
      const from = c.mesh.localToWorld(new Vector3(-c.widthM / 2, c.heightM * 0.3, 0));
      const centre = c.mesh.getWorldPosition(new Vector3());
      const out = from.clone().sub(centre).setY(0).normalize();
      const pinned = this.pinned.has(c.path);
      specs.push({ from, out, to, color: pinned ? COLORS.violet : COLORS.accent, opacity: (pinned ? 0.55 : 0.8) * dim * c.mesh.material.opacity });
    }
    this.tethers.set(specs);
  }

  // ---------- exploring: path finder, tour, time machine ----------

  private findPath(from: string, to: string): void {
    const p = shortestPath(from, to, this.graphNeighbours());
    if (!p) {
      this.path = null;
      this.toast(t().pathNone);
      this.sound.play('error', this.graph.worldPos(to) ?? this.home.position, this.world.session);
      return;
    }
    this.path = p;
    this.graph.setHighlight(p);
    this.toast(t().pathFound(p.length - 1));
    this.brain.path(p.length - 1, performance.now());
    this.sound.play('link', this.graph.worldPos(to) ?? this.home.position, this.world.session);
  }

  private graphNeighbours(): Map<string, Set<string>> {
    return new Map(this.graph.nodes.map((n) => [n.id, this.graph.neighboursOf(n.id)]));
  }

  private startAutoTour(): void {
    this.stopTimeMachine();
    this.path = null;
    this.suggestPair = null;
    this.graph.setHighlight([]);
    const vault = this.library.vault;
    if (!vault) return;
    this.touring = { visited: [], next: performance.now() + 7000 };
    const cur = this.graph.selected;
    if (!cur || !vault.notes.has(cur)) {
      const hub = this.graph.nodes.filter((n) => vault.notes.has(n.id)).sort((a, b) => b.degree - a.degree)[0];
      if (hub) this.select(hub.id, { auto: true });
    }
    this.toast(t().tourOn);
    this.brain.tour(performance.now());
    this.syncTools();
  }

  private stopAutoTour(): void {
    if (!this.touring) return;
    this.touring = null;
    this.toast(t().tourOff);
    this.syncTools();
  }

  private startTimeMachine(): void {
    this.stopAutoTour();
    const vault = this.library.vault;
    if (!vault) return;
    const list = timeline(this.graph.nodes.filter((n) => vault.notes.has(n.id)).map((n) => ({ id: n.id, at: n.created || n.mtime })));
    if (list.length < 2) return this.toast(t().timeFew);
    const { perStep, interval } = playbackStep(list.length);
    this.path = null;
    this.suggestPair = null;
    this.graph.setHighlight([]);
    this.timeMachine = { list, i: 0, acc: 0, perStep, interval, doneAt: 0 };
    this.graph.setBorn([]);
    this.sound.play('whoosh', this.graphCentreWorld(), null);
    this.brain.timeMachine(performance.now());
    this.syncTools();
  }

  private stopTimeMachine(): void {
    if (!this.timeMachine) return;
    this.timeMachine = null;
    this.graph.setBorn(null);
    this.hint.show('');
    this.syncTools();
  }

  private updateExplore(dt: number): void {
    const now = performance.now();
    const tour = this.touring;
    if (tour && now > tour.next && !this.writing) {
      const vault = this.library.vault;
      const cur = this.graph.selected;
      if (cur) tour.visited.push(cur);
      if (tour.visited.length > 40) tour.visited.shift();
      const next = nextTourStop(
        cur,
        this.graphNeighbours(),
        (id) => this.graph.nodes[this.graph.index.get(id) ?? -1]?.degree ?? 0,
        tour.visited,
        Math.random,
        (id) => !!vault?.notes.has(id),
      );
      if (next) {
        this.select(next, { auto: true });
        this.sound.play('chime', this.graph.worldPos(next) ?? this.home.position, null);
      }
      tour.next = now + 7000;
    }
    const tm = this.timeMachine;
    if (!tm) return;
    if (tm.doneAt) {
      if (now > tm.doneAt) {
        this.stopTimeMachine();
        this.toast(t().timeDone);
      }
      return;
    }
    tm.acc += dt;
    if (tm.acc < tm.interval) return;
    tm.acc = 0;
    tm.i = Math.min(tm.list.length, tm.i + tm.perStep);
    // everything born up to the newest note's moment, plus the ghosts and files those notes point at
    const upTo = countAt(tm.list, tm.list[tm.i - 1]!.at);
    tm.i = Math.max(tm.i, upTo);
    const born = new Set(tm.list.slice(0, tm.i).map((b) => b.id));
    for (const n of this.graph.nodes) if ((n.ghost || n.file) && [...this.graph.neighboursOf(n.id)].some((m) => born.has(m))) born.add(n.id);
    this.graph.setBorn(born);
    const d = new Date(tm.list[tm.i - 1]!.at);
    this.toastTimer = 0;
    this.hint.show(t().timeOn(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, tm.i, tm.list.length));
    if (tm.i >= tm.list.length) tm.doneAt = now + 1500;
  }

  private onTool(a: ToolAction): void {
    switch (a) {
      case 'tour':
        if (this.touring) this.stopAutoTour();
        else this.startAutoTour();
        break;
      case 'time':
        if (this.timeMachine) this.stopTimeMachine();
        else this.startTimeMachine();
        break;
      case 'sound':
        this.sound.enabled = this.sound.hapticsEnabled = !this.sound.enabled;
        if (this.sound.enabled) this.sound.unlock();
        this.toast(this.sound.enabled ? t().soundOn : t().soundOff);
        break;
      case 'motion':
        setReduceMotion(!reduceMotion());
        this.toast(reduceMotion() ? t().motionOff : t().motionOn);
        break;
      case 'pet':
        this.brain.enabled = !this.brain.enabled;
        if (!this.brain.enabled) this.brain.hush();
        this.toast(this.brain.enabled ? t().petOn : t().petOff);
        break;
    }
    writePrefs({ sound: this.sound.enabled, pet: this.brain.enabled, motion: !reduceMotion() });
    this.syncTools();
  }

  private syncTools(): void {
    this.tools.setActive('tour', !!this.touring);
    this.tools.setActive('time', !!this.timeMachine);
    this.tools.setActive('sound', this.sound.enabled);
    this.tools.setActive('motion', !reduceMotion());
    this.tools.setActive('pet', this.brain.enabled);
  }

  // ---------- the companion ----------

  private updateCompanion(dt: number, eye: Vector3, quat: Quaternion, reduced: boolean): void {
    const now = performance.now();
    this.brain.tick(now);
    for (const a of this.brain.acts.splice(0)) this.companion.play(a);
    // fades away while you write, search or read the insights: it never covers what you work on
    const busyPanel = this.writing || this.search.mesh.visible || this.insightsPanel.mesh.visible;
    this.companion.shown = this.brain.enabled && !busyPanel ? 1 : 0;
    // Out of your way, always: it lives low in the edge of your view, on the left, nearer than anything
    // you read (it never hides text, its depth never fights a panel's), clear of the graph, the
    // reading shelf and the wall. It runs from spot to spot now and then, and when your gaze comes
    // near it (and it has nothing to say) it runs off out of it. On a flat screen it stays by the
    // menu's left end.
    const size = 0.075;
    const at = new Vector3();
    if (this.immersive) this.petSpotAt(eye, quat, !!this.brain.speech, at);
    else {
      this.dock.mesh.updateMatrixWorld();
      this.dock.mesh.localToWorld(at.set(-this.dock.widthM / 2 - size * 0.8, size * 0.2, 0.03));
    }
    const look = this.brain.focus[0] ? this.graph.worldPos(this.brain.focus[0]) : null;
    this.companion.setBadge(this.brain.waiting);
    this.companion.update(dt, at, eye, size * (this.immersive ? 1 : 1.25), this.brain.mood, this.brain.enabled ? this.brain.speech : null, reduced, look);
  }

  /** where the companion is heading (index into PET_SPOTS, or -1: beside your gaze) and when it moves on */
  private pet = { spot: 0, next: 0 };

  /** The companion's spot in the headset (see updateCompanion); `talking` keeps it where you can read it. */
  petSpotAt(eye: Vector3, quat: Quaternion, talking: boolean, out: Vector3): Vector3 {
    const now = performance.now();
    const gaze = FORWARD.clone().applyQuaternion(quat);
    const place = (s: { az: number; pitch: number; r: number }, o: Vector3): Vector3 => {
      const a = this.dockYaw - (s.az * Math.PI) / 180;
      const p = (s.pitch * Math.PI) / 180;
      return o.set(-Math.sin(a) * Math.cos(p) * s.r, Math.sin(p) * s.r, -Math.cos(a) * Math.cos(p) * s.r).add(eye);
    };
    const off = (o: Vector3): number => o.clone().sub(eye).normalize().angleTo(gaze);
    const cur = this.pet.spot >= 0 ? place(PET_SPOTS[this.pet.spot]!, new Vector3()) : null;
    const tooClose = !cur || (!talking && off(cur) < (20 * Math.PI) / 180);
    if (tooClose || (!talking && now > this.pet.next)) {
      // run: to the spot furthest from where you look (when your gaze came near), or to another one
      const scored = PET_SPOTS.map((s, i) => ({ i, off: off(place(s, new Vector3())) }));
      const pick = tooClose
        ? scored.sort((x, y) => y.off - x.off)[0]!
        : scored.filter((x) => x.i !== this.pet.spot && x.off > 0.45)[Math.floor(Math.random() * 2)];
      if (pick) this.pet.spot = pick.off > (25 * Math.PI) / 180 ? pick.i : -1;
      this.pet.next = now + 9000 + Math.random() * 8000;
    }
    if (this.pet.spot >= 0) return place(PET_SPOTS[this.pet.spot]!, out);
    // looking right down at its spots: it waits off to the side of your gaze instead
    const side = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (42 * Math.PI) / 180);
    return out
      .copy(gaze)
      .applyQuaternion(side)
      .multiplyScalar(0.85)
      .add(eye)
      .setY(eye.y + gaze.y * 0.85 - 0.12);
  }

  private onCompanion(id: SpeechButton): void {
    const s = this.brain.speech;
    const now = performance.now();
    const pair = s?.pair;
    switch (id) {
      case 'insights':
        this.brain.hush();
        this.insightTab = 'questions';
        this.openInsights();
        return;
      case 'next':
        this.brain.presentNext(now);
        return;
      case 'show':
        if (!pair) return;
        // the pair lights up, gold flows between them, and the graph turns them towards you
        this.stopAutoTour();
        this.path = null;
        this.select(pair[0], { auto: true });
        this.suggestPair = pair;
        this.graph.setHighlight(pair);
        this.sound.play('link', this.graph.worldPos(pair[1]) ?? this.home.position, this.world.session);
        if (s) s.buttons = ['connect', 'dismiss'];
        this.companion.bubble.invalidate();
        return;
      case 'connect':
        this.brain.hush();
        if (pair) void this.beginConnection(pair[0], pair[1]);
        return;
      case 'dismiss':
        if (!pair) return;
        this.dismissed.add(pairKey(pair[0], pair[1]));
        void this.library.setState('dismissed', [...this.dismissed]).catch(() => undefined);
        this.suggestPair = null;
        this.graph.setHighlight([]);
        this.renderInsights();
        this.brain.say(t().petDismissed, now, { force: true, ms: 2200 });
        return;
    }
  }

  /** Repaint every panel after the language changed. */
  relabel(): void {
    for (const s of [this.dock, this.tools, this.composer, this.search, ...this.cards]) s.invalidate();
    for (const c of this.cards) if (c.path) this.showCard(c.path, c);
    this.nextTourHint();
  }

  toast(text: string): void {
    this.hint.show(text);
    this.hint.update();
    this.toastTimer = 2.2;
  }

  get state(): {
    cards: (string | null)[];
    wall: (string | null)[];
    groups: string[][];
    selected: string | null;
    composer: boolean;
    search: boolean;
    insights: boolean;
    path: string[] | null;
    pathPick: string | null;
    touring: boolean;
    timeMachine: { shown: number; total: number } | null;
    tools: boolean;
    sound: boolean;
    reducedMotion: boolean;
    companion: { enabled: boolean; mood: string; speech: string | null; visible: boolean };
    flows: number;
    tethers: number;
  } {
    return {
      cards: this.cards.filter((c) => !this.onWall.has(c)).map((c) => c.path),
      wall: [...this.onWall.keys()].map((c) => c.path),
      groups: this.tags.map((x) => x.paths),
      selected: this.graph.selected,
      composer: this.writing,
      search: this.search.mesh.visible,
      insights: this.insightsPanel.mesh.visible,
      path: this.path,
      pathPick: this.pathPick,
      touring: !!this.touring,
      timeMachine: this.timeMachine ? { shown: this.timeMachine.i, total: this.timeMachine.list.length } : null,
      tools: this.tools.mesh.visible,
      sound: this.sound.enabled,
      reducedMotion: reduceMotion(),
      companion: { enabled: this.brain.enabled, mood: this.brain.mood, speech: this.brain.speech?.text ?? null, visible: this.companion.group.visible },
      flows: this.flows.points.visible ? this.flows.points.geometry.drawRange.count : 0,
      tethers: this.tethers.lines.visible ? this.tethers.lines.geometry.drawRange.count / 48 : 0,
    };
  }
}

function dirOf(e: XRPointerEvent): Vector3 {
  const q = e.pointerQuaternion;
  return tmp
    .copy(FORWARD)
    .applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w))
    .clone()
    .normalize();
}

function isScreenPointer(e: XRPointerEvent): boolean {
  return /mouse|touch|pen|screen/i.test(e.pointerType);
}

interface Prefs {
  sound: boolean;
  pet: boolean;
  /** null: follow the system's reduce-motion setting */
  motion: boolean | null;
}

const PREFS_KEY = 'netnote.prefs';

function readPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    return { sound: p?.sound ?? true, pet: p?.pet ?? true, motion: typeof p?.motion === 'boolean' ? p.motion : null };
  } catch {
    return { sound: true, pet: true, motion: null };
  }
}

function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* private mode: preferences last for this visit */
  }
}
