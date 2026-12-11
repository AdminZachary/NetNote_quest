# NetNote

**A VR-native notes app for Meta Quest and Meta VR glasses.** Your Markdown notes (Obsidian
compatible) become a small galaxy around you. Pinch a star to read it, pinch one star and drag it
onto another to connect them. The headset is only for organizing your thoughts; nothing in it asks
you to type, and writing happens in the 2D page. The app shows you
what your notes are quietly telling you: links you have not made yet, questions between topics,
notes mentioned but never written, notes drifting on their own.

**Try it:** open **https://adminzachary.github.io/NetNote_quest/** in the Meta Quest browser and press
_Enter VR_ or _Enter mixed reality_. On a computer the same page shows a 3D preview.

Built with Meta's [Immersive Web SDK](https://github.com/facebook/immersive-web-sdk) (IWSDK 1.0).

> 中文快速上手见文末。

## What you can do in the headset

|                       |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **See**               | You step into the dark: clap twice (or tap the two controllers together twice) and the room wakes up, a ring of light running out from you and every panel lighting up as it passes, then your notes condense out of a cloud of light; clap twice again to put them away. Flick your middle finger off your thumb at an open panel to blow it away into light. Curl your thumb and index finger into a ring (_Lumen_) and a soft cone of gold light shines from it wherever you hold it: where it falls, dashed gold threads show notes that probably belong together but are not linked yet; rest it on one for half a second to see why, lower your hand and you are offered to connect them. The menu bar starts folded away: turn your left palm towards you and pinch to bring it out. The graph floats in front of you, coloured by topic. Topic _territories_ glow around their notes with a name label; bridge notes get a gold ring.                                                                                                                                                                                                                                                                                                                              |
| **Read**              | Pinch a star: the whole graph turns about its centre to bring it round to you, and its card opens to the right of where you are looking, a little below your eyes, with clickable links, backlinks and "possibly related" notes. Pinch the text and drag it up to read a long note (flick it and it carries on). Drag a card by its top edge and let it go anywhere to keep it there, so several stay open; let it go touching another panel (or in front of or behind it, close) and they stack like a deck, the cards behind blurred with only their title strips sharp (pictures and PDFs stack the same way, and a card or file that opens touching one goes onto it); there can be several decks, and a bar under each one drags the whole deck; pick a card's strip at the back and it glides forward to the front while the front one settles back. A flick at a stack blows away the card on top first; to get rid of a whole stack, close one hand on it (a fist), carry it, and throw it away: every panel in it breaks into points of light that fly off the way you threw it, then stream back into its own star (open your hand slowly and it stays where you put it). Done with one? Grab it by its top edge and toss it aside: it flies back into its star. |
| **Move the room**     | Close both hands into fists and move them to turn and zoom the web: swing or tilt your fists round each other and it turns with them, pull them apart or push them together to zoom (controllers: hold both grips). With a note selected, the same pull opens it into an exploded view: its linked notes slide out along their links and the rest move further off, faint; bring your fists together and it folds back. A readout between your hands shows how far. Left palm towards you and a quick pinch shows or hides the menu bar. Note names always draw over the stars, so a nearer star never hides one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Connect**           | Pinch a star and drag it onto another. A writing card asks _why are these connected?_ The answer is written into the note (`## Connections`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Write later**       | Nothing in the headset takes typing. A card keeps _To wall_, _Pin_, _Delete_ and _Path to…_; its only writing button is _✎ Write later_, which only marks the note. A missing note's star and an insight's idea worth writing are marked the same way. To leave, turn your left palm towards you and touch _⏏ Back to 2D_ on the middle of the forearm (it shows how many notes wait), or use the menu or the system's own exit: each hands over the same way. Back in the 2D page, what you marked waits at the top of the list: pick one to write in it (or start it, with its title and first lines). Linking two stars connects them at once; why they belong together can be written in 2D. Renaming is done in 2D.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Think on the wall** | Put cards on the _thinking wall_ on your left. On the wall a card shows its title and opening in large type, readable from where you stand; point at it and it comes forward with its buttons. Cards placed side by side form a group; the group tells you what they share, which note seems to be missing (pinch it to bring it in) and asks a question. Let a card go right on top of one on the wall and they make a pile, stacked like a deck in the air (the cards behind blurred, their title strips showing); pinch the pile to spread it out in a row, and pinch _Fold_ under it to stack it again. Keep several walls, one per question: a small switcher at the near end of the wall (it shows when you look that way) opens the previous or next wall, makes a new one or deletes it, and _To wall_ always goes to the wall that is open. A bar under the wall moves it: grab it and the whole wall comes along (swing it around you, pull it nearer, raise or lower it); recenter puts it back. Every wall is saved.                                                                                                                                                                                                                                           |
| **Ask**               | _Insights_: hidden links, questions between topics, topics and bridges, unwritten notes, drifting notes. Each row lights up on the graph and offers one action.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Navigate**          | Pictures and PDFs a note embeds (`![[chart.png]]`, `![](images/x.png)`, `![[paper.pdf]]`) show in its card; pinch one, or its star, to open it on its own panel, where a PDF turns page by page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Explore**           | _Path to…_ on a card, then pinch another note: the shortest chain of links lights up and flows gold. _More → Time_ replays how your notes were born, one by one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Feel it**           | Data flows along the links of the note you read (cyan out, violet in), a thread ties each card to its star, cards glide and grow in. Spatial sound comes from where things happen, with light controller haptics. _More → Motion_ (or the system's reduce-motion setting) turns animation off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Mochi**             | A small companion that lives low on your left, out of your view (it runs off when your gaze comes near), and notices things: two notes that seem related (and why), a question between topics. A gold badge counts what it found; its bubble has _Show_, _Connect_ and _Not related_; a poke brings the next one; it falls asleep when you are away. _More → Mochi_ turns it off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Mixed reality**     | With passthrough you see your room; the graph stays straight ahead of you and the thinking wall on your left, and the wall's handle moves the wall wherever suits your room. To record a video without showing your home, add `?veil` to the address (or `?veil=0.9`, how dark): the room dims to a faint outline while your hands and notes stay clear.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Hands first: everything works without controllers (controllers and a mouse work too). Content is
placed by the headset's real field of view, so on the narrow Meta VR glasses (≈74° wide, 25° up /
43° down) the shelf moves to the centre and slides down instead of falling off the edges.

On the 2D page (desktop or the Quest browser before you step in) you choose a library, import a
`.zip` or a folder of Markdown files (an Obsidian vault works as is), export everything back as a
`.zip`, and switch between English and Chinese. Everything stays in the browser (IndexedDB); nothing
is uploaded.

## Run it

NetNote is a pure WebXR web app: people use it from a public HTTPS URL in the Meta Quest browser,
with nothing to install. Node.js 20.19+ is only needed to develop and build it:
`npm install` then `npm run dev`.

The desktop preview opens at `https://localhost:8081/` with the IWSDK emulator (an emulated Quest 3:
press _Enter VR_, then drive hands or controllers from the emulator panel). On the first start the
IWSDK dev tools download a Chromium build once.

**On a Quest headset during development:** same Wi-Fi as the computer, open the Meta Quest browser at the _Network_ address
the dev server prints (`https://<computer-ip>:8081/`), accept the certificate warning, press
_Enter VR_ or _Enter mixed reality_. (Or with a USB cable: `adb reverse tcp:8081 tcp:8081` and open
`https://localhost:8081/`.)

**On Apple Vision Pro (experimental, not yet tried on the device):** open the HTTPS address in Safari
and press _Enter VR_. Safari offers VR only, so there is no mixed reality there and the _Enter mixed
reality_ button is hidden. Look at something and pinch to press it; pinch and move to drag; pinch empty
space with both hands and move them to turn and zoom the web. Allow hand tracking when Safari asks and
the palm, clap and fist gestures work as on Quest; without it the menu stays out and a pinch wakes the
room. `?fbscale=1.25` (or another value up to 2) tries a sharper framebuffer. WebXR is Safari only on
visionOS: an app built around a web view does not get it.

## Publish

```bash
npm run build      # static site in dist/
```

Upload `dist/` to any HTTPS static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages). WebXR
needs HTTPS. The emulator is not included in the build.

Every push to `main` runs the checks and deploys to GitHub Pages (`.github/workflows/pages.yml`).

## Develop

```bash
npm run check        # typecheck + lint + format check + unit tests
npm test             # unit tests (Vitest)
npm run test:e2e     # end-to-end in the emulated Quest 3 (Playwright + IWER)
npm run test:coverage
```

`test:e2e` starts its own dev server on port 8091 (or uses `E2E_URL=https://localhost:8081/` when
one is already running) and drives the real app: desktop preview; an immersive session with emulated
hands (pinch to read, drag to connect, reload); marking notes to write later and finding them in the 2D page; the thinking wall (group,
missing piece, restore); insights; mixed reality in a synthetic room
with a desk and a wall. If Playwright has no browser yet: `npx playwright install chromium`.

### Layout

```
src/
  core/          pure logic, no DOM, no 3D (fully unit-tested)
    markdown/    front matter, wiki links, tags, headings, word counts (CJK aware)
    vault/       the notes model: Obsidian link resolution, graph, backlinks, search, create,
                 rename (rewrites links), link with a reason, canvas files
    insights/    TF-IDF + CJK bigrams, Louvain topics, Brandes bridges, Adamic-Adar suggestions,
                 gaps between topics, wanted and drifting notes, wall-group analysis
    layout/      deterministic 3D force layout with topic cohesion
  storage/       IndexedDB store, zip/folder import and export
  app/           Library (the only API the UI talks to), i18n (en/zh), insight rows, bootstrap
  web/           the 2D landing page
  xr/            everything spatial
    app.ts       the orchestrator: input, placement, flows
    graph/       instanced stars and links, labels
    ui/          canvas-drawn panels (card, dock, insights)
    wall/        thinking wall geometry (pure), look, group label
    overview/    topic territories
    room/        field of view and shelf placement (pure), sky
    interaction/ one- and two-hand room manipulation (pure maths)
    mr/          picking a real table and wall from detected planes (pure)
test/unit/       Vitest
test/e2e/        Playwright + IWER
sample-vault/    35 notes on learning and memory (first-run library)
```

Design notes: panels are drawn with the 2D canvas so Chinese and every other script render crisply;
the insight engine returns structured data and `i18n.ts` turns it into sentences; every placement
and gesture rule lives in a pure function with a unit test.

### Organize in the headset, write in 2D

The headset is only for organizing: reading, linking, grouping on the wall. To keep it light there is
no text field, no keyboard and no Find in it. _✎ Write later_ marks a
note (or a missing note, or an idea from the insights) without leaving; when you leave the headset the
2D page lists what you marked at the top, and picking one opens it ready to type. In the store app the
headset window closes and the 2D window picks up where you were. There the Quest system keyboard, the surface keyboard on your desk, a Bluetooth keyboard and voice all
work as in any text field.

### Touch and clarity

The floating menu bar responds to a fingertip as well as to the ray; every other panel sits at reading
distance and is used with the ray. Touch wakes up only within a few centimetres of the menu, so a
hand pointing at the graph from near it keeps its ray. Rendering uses no foveation and a framebuffer
at panel resolution, so text is sharp across the whole view.

### The 2D workspace

Outside the headset (a desktop browser, or the Meta Quest browser before you step in), NetNote is a
writing workspace: notes on the left, the note in the middle (write or read), its connections on the
right (links to, linked from, mentions that are not links yet, possibly related, each one click to
connect). Typing `[[` offers notes to link. Changes save by themselves; Ctrl/Cmd+S saves at once.
These are real text fields, so the Quest 3 surface keyboard, Bluetooth keyboards and voice all work.
_Graph_ shows a flat 2D star map of the library (drag to pan, scroll or pinch to zoom, click a star for its card, double-click or _Open_ to read it; search dims everything that does not match); _Library_ imports, exports and switches libraries.
On the first visit a short _Tour_ walks through every feature, in the browser and in the headset (the _Tour_ button plays it again), and inside the headset a guide shows each gesture once.
The interface follows your system language: English by default, Chinese on a Chinese system; there is nothing to switch.

---

## 中文快速上手

NetNote 是一款 VR 原生笔记应用：把 Markdown / Obsidian 笔记摊在身边，用手把它们连起来，
把看到的写下来。

- **这是纯 WebXR 网页应用**：用户在 Quest 浏览器里打开一个公开的 HTTPS 地址即可使用，无需安装。
- **开发**：`npm install` 然后 `npm run dev`（需要 Node.js 20.19+），浏览器会打开桌面预览（内置 Quest 3 模拟器）。
- **在本机开发时用 Quest 试**：电脑和 Quest 连同一个 Wi-Fi，用 Quest 浏览器打开终端里显示的
  `https://电脑IP:8081/`，选择继续访问，点「进入 VR」或「进入混合现实」。
- **在头显里**：进入时一片黑，拍两下手（手柄：两只手柄碰两下）唤醒空间：一圈光环从你身边扩散开，面板依次亮起，星图从光点中凝聚出来，再拍两下收起；拇指扣住中指朝打开的面板弹一下，它会散成光点关掉；拇指和食指圈成一个环（Lumen），环里会射出一束柔和的金光，随处可举：光照到的地方，用金色虚线显出还没连上、但可能相关的笔记，照住一条停半秒会显示理由，放下手就能一键连上；菜单悬浮条默认收起，左手掌心朝向自己再捏一下即可打开；双手握拳后移动即可旋转和缩放星图：两拳绕着对方转或倾斜，星图跟着转，拉开或合拢就缩放（手柄：同时按住两侧握把），选中笔记时同样的动作会变成爆炸视图：关联笔记沿连线向外展开，无关的推得更远并保持淡出，双拳合拢收回，双手之间会显示比例读数；捏星星阅读；左手掌心朝向自己快速捏一下，可显示或收起菜单栏；笔记名字总画在星球前面，不会被挡住；捏住一颗星拖到另一颗上直接连线；左手边是思考墙，墙上的卡片只显示大号的标题和开头几行，站着也看得清，指着它就会拉近并显示按钮；并排放的卡片成为一组，会告诉你共同话题、缺的那篇和一个问题；可以有多面墙（一个问题一面），转头看向墙时出现切换面板，可切换、新建、删除，「上墙」总是放到当前打开的那面；把卡片拖到墙上另一张卡片正上方就叠成一叠，叠法和空中的卡片一样（后面的卡片错开并虚化，露出标题），捏一下展开成一排，捏下方的「收起」再叠回去；墙下方有一根控制条，捏住拖动即可把整面墙移走（绕着你转、拉近推远、抬高放低），重新居中后回到原位；长笔记捏住正文向上拖即可往下读；
  「洞察」列出隐藏联系、值得追问、还没写的笔记和漂流的笔记；笔记里引用的图片和 PDF（`![[图.png]]`、`![](images/x.png)`、`![[资料.pdf]]`）直接显示在卡片里，捏一下（或捏它的星星）就在单独的面板里打开，PDF 可以逐页翻；关闭卡片后星图回到无聚焦，点空白处也可以取消聚焦；头显里只用来整理思路，不需要打字：卡片上保留「上墙」「钉住」「删除」「找路径」，唯一和写有关的是「✎ 稍后写」，它只是做个标记，不会离开头显；缺失笔记的星星、洞察里值得写的想法也一样标记；要离开时，左手掌心朝向自己，点前臂中间的「⏏ 回到 2D」（上面写着几篇待写），或用菜单、系统按钮退出，效果都一样；退出头显后，2D 页面列表最上面就是你标过的「待写」，点一下就打开那篇（没写过的会带着标题和开头新建）接着写；连线直接连上，为什么相关可以之后在 2D 里补；改名在 2D 里做；捏住卡片顶边往旁边一甩，卡片就飞回它的星星；点星星打开的卡片出现在你当前视线偏右、略低于视线的位置；捏住卡片顶边拖到别处松手，卡片就留在那里，可以同时开多张；拖到和另一个面板碰到（或在它前后靠得很近）就叠成一摞（后面的卡片错开并虚化，只露出清晰的标题），图片和 PDF 面板也一样，新打开的卡片或文件碰到已有面板也会直接叠上去；可以有多摞，每摞下面有一根移动条，拖动它整摞一起走，点后面卡片露出的顶部，它会平滑地移到最前面，原来那张退到后面；对一叠卡片弹指，先关掉最上面那张；要一次关掉整叠，单手握拳抓住这叠，带着它往外一丢，每个面板都化成粒子，顺着你丢的方向飞出去，再飞回各自的节点（慢慢松手则留在放下的位置）；悬浮菜单栏可直接用手指点；
  不进 VR 时是 2D 写作台：左边笔记列表，中间写或读，右边是它的联系，输入 [[ 会提示可链接的笔记，自动保存，可以用 Quest 桌面键盘输入；「星图」是平面 2D 图，拖动平移、滚轮或双指缩放、点选查看、双击打开；第一次打开时有一段「导览」介绍全部功能（随时可点「导览」重看），进头显后也会一步步提示手势；界面语言跟随系统，中文系统显示中文，其余默认英文；
  混合现实下能看到真实房间，星图始终在你正前方，思考墙在左侧，可以用墙下的控制条把墙挪到合适的位置。
- **Apple Vision Pro（实验性，尚未在真机上测试）**：用 Safari 打开 HTTPS 地址，点「进入 VR」。visionOS 的 Safari 只支持 VR，没有混合现实，所以「进入混合现实」按钮会隐藏。看向目标捏一下就是点击，捏住移动就是拖动，双手在空白处同时捏住移动可旋转和缩放星图。Safari 询问时允许手部追踪，掌心、拍手、握拳等手势就和 Quest 一样；不允许时菜单栏常驻，捏一下即可唤醒空间。可加 `?fbscale=1.25`（最大 2）试更清晰的画面。visionOS 上 WebXR 只在 Safari 里可用，套壳的 App（网页视图）用不了。
- **数据**：都存在浏览器里（IndexedDB），可在入口页导入 zip/文件夹、导出 zip。
- **探索**：卡片上「找路径」再捏另一颗星，显示最短链接路径；「更多」里有时光机、声音、动效、糯糯（陪伴小精灵，只在左下余光处，不挡视线）。
- **在线体验**：用 Quest 浏览器打开 https://adminzachary.github.io/NetNote_quest/ 即可。
- **发布**：`npm run build` 生成静态网站 `dist/`，放到任意 HTTPS 静态托管即可。
