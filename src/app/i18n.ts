/**
 * User-facing wording in English and Chinese. Core modules return structured data; this file turns
 * it into sentences, so the insight engine stays language-neutral and every string is in one place.
 */
import type { ClusterQuestion } from '../core/insights/cluster';
import type { Gap, Suggestion } from '../core/insights/engine';

export type Locale = 'en' | 'zh';

const en = {
  appName: 'NetNote',
  tagline: 'Lay your notes out around you. Connect them by hand. Write what you see.',
  enterVR: 'Enter VR',
  enterAR: 'Enter mixed reality',
  noXR: 'Open this page in the Meta Quest browser to step inside.',
  loading: 'Opening your notes…',
  vaults: 'Your libraries',
  sample: 'Sample library',
  importZip: 'Import .zip',
  importFolder: 'Import folder',
  exportZip: 'Export .zip',
  newVault: 'New empty library',
  notes: 'notes',
  links: 'links',
  // reading card
  outgoing: 'Links to',
  backlinks: 'Linked from',
  related: 'Possibly related',
  mentions: 'Mentions',
  noLinks: 'Nothing linked yet',
  open: 'Open',
  pin: 'Pin',
  unpin: 'Unpin',
  close: 'Close',
  addToNote: 'Add',
  editIn2D: 'Edit ↗',
  toWall: 'To wall',
  linkIt: 'Link',
  focus: 'Focus',
  words: 'words',
  // menu
  menuNew: 'New idea',
  menuSearch: 'Find',
  menuWall: 'Thinking wall',
  menuOverview: 'Insights',
  menuRecenter: 'Recenter',
  menuExit: 'Exit',
  // keyboard / writing
  newNoteTitle: 'New idea',
  typeHere: 'Pinch here to type',
  whyLinked: 'Why are these connected?',
  reasonPlaceholder: 'One line: what links them? (optional)',
  save: 'Save',
  cancel: 'Cancel',
  skip: 'Skip',
  saved: 'Saved',
  linked: 'Linked',
  searchPlaceholder: 'Search notes, #tags',
  noResults: 'No matching notes',
  keyboardHint: 'Quest keyboard, voice or Bluetooth keyboard · pinch the text to move the cursor',
  tipClap: 'Clap twice to bring your notes out (twice again puts them away) · with controllers, tap them together twice',
  wakeHint: 'Clap twice to wake everything up · with controllers, tap them together twice (or press the trigger)',
  spread: 'Spread',
  zoom: 'Zoom',
  keyboardReturnHint: 'Type on the keyboard, then press Return ↵ (or close it) to drop the text in',
  typingNow: 'Typing… press Return ↵ on the keyboard when done',
  triggerIsPinch: 'Trigger = pinch',
  // wall
  wallEmpty: 'Drag cards here to think with them',
  wallShares: 'They share',
  wallMissing: 'Missing piece?',
  answer: 'Write an answer',
  wallGroup: (n: number) => `${n} notes together`,
  pileOpen: (n: number) => `${n} cards · spread`,
  pileFold: 'Fold ▴',
  mediaLoading: 'Loading',
  mediaMissing: 'Not in this library',
  mediaFailed: 'Cannot open this file',
  mediaPdf: (n: number) => (n ? `PDF, ${n} pages · pinch to read` : 'PDF · pinch to read'),
  loadStage: (stage: 'read' | 'engine' | 'parse' | 'render', page = 1): string =>
    stage === 'read' ? 'Reading the file' : stage === 'engine' ? 'Starting the PDF reader' : stage === 'parse' ? 'Opening the PDF' : `Drawing page ${page}`,
  viewerPdf: (n: number) => (n ? `PDF · ${n} pages · ◀ ▶ or pinch the page to turn` : 'PDF'),
  viewerImage: 'Picture',
  wallLinks: (n: number) => `${n} links inside`,
  wallNoLinks: 'no links inside yet',
  wallHidden: (n: number) => `${n} possible links`,
  wallShared: 'Shared: ',
  wallNoShared: 'No shared topic shows',
  wallThinking: 'Finding what they share…',
  offWall: 'Take down',
  wallHint: 'Your thinking wall is on your left: drag cards there, side by side, to group them',
  wallBarTitle: 'Thinking wall',
  wallName: (n: number) => `Wall ${n}`,
  wallCards: (n: number) => `${n} card${n === 1 ? '' : 's'}`,
  wallNew: '+ New wall',
  wallDelete: 'Delete wall',
  wallDeleteHint: 'Only the wall goes; its notes stay',
  wallBarHint: '“To wall” puts a card on this wall',
  wallRenameTitle: 'Name this wall',
  wallOpened: (name: string) => `Wall: ${name}`,
  wallPut: (name: string) => `On the wall “${name}”`,
  answerTitle: 'Your answer',
  insightsTitle: 'What your notes are telling you',
  insightsSummary: (topics: number, links: number, questions: number) => `${topics} topics · ${links} possible links · ${questions} questions`,
  tabLinks: 'Hidden links',
  tabQuestions: 'Questions',
  tabTopics: 'Topics',
  tabWanted: 'Unwritten',
  tabDrifting: 'Drifting',
  hintLinks: 'Not linked yet, but they link to the same notes or use the same ideas.',
  hintQuestions: 'Two topics with almost no links but similar words. The answer is often here.',
  hintTopics: 'Topics found from the links. Bridges hold several topics together.',
  hintWanted: 'Mentioned several times but not written yet.',
  hintDrifting: 'Cut off from everything else. Give them a place.',
  show: 'Show',
  writeIdea: 'Write',
  connectIt: 'Connect',
  dismiss: 'Not related',
  refs: (n: number) => `mentioned in ${n}`,
  closestTo: (n: string) => `closest to “${n}”`,
  islandOf: (n: number) => `${n} notes on their own`,
  bridgeOf: (n: number) => `bridges ${n} topics`,
  topicSize: (n: number) => `${n} notes`,
  allConnected: 'Nothing here right now. Write a few more notes and new findings will appear.',
  between: (a: string, b: string) => `${a} and ${b}`,
  relatedLine: 'Related',
  rename: 'Rename',
  renameTitle: 'New name',
  deleteNote: 'Delete',
  deleteConfirm: 'Delete?',
  unlink: 'Unlink',
  unlinkConfirm: 'Unlink?',
  unlinked: 'Link removed',
  linkDropped: 'Not connected',
  deleted: 'Deleted',
  renamed: (n: number) => (n > 1 ? `Renamed, ${n - 1} links updated` : 'Renamed'),
  // exploring
  menuMore: 'More',
  menuTour: 'Tour',
  menuTime: 'Time',
  menuSound: 'Sound',
  menuPet: 'Mochi',
  menuMotion: 'Motion',
  pathTo: 'Path to…',
  deleteWord: 'Word',
  kbDetached: 'The keyboard is not connected to the text: close it and pinch the text again',
  kbBufferOut: 'The headset keyboard only takes back what you typed just now: to delete further, use ⌫ here (hold it)',
  pathPick: 'Pinch another note to find the way there',
  pathFound: (n: number) => `${n} ${n === 1 ? 'step' : 'steps'} from one to the other`,
  pathNone: 'These two are not connected by any chain of links yet',
  tourOn: 'Touring along your links · pinch anything to stop',
  tourOff: 'Tour stopped',
  timeOn: (date: string, i: number, n: number) => `${date} · ${i} / ${n} notes`,
  timeFew: 'Too few notes to watch them grow',
  timeDone: 'This is how your thinking grew',
  soundOn: 'Sound and haptics on',
  soundOff: 'Sound and haptics off',
  motionOn: 'Motion on',
  motionOff: 'Reduced motion',
  petOn: 'Mochi is back',
  petOff: 'Mochi is resting (More → Mochi to bring it back)',
  // companion
  petName: 'Mochi',
  petShow: 'Show me ✦',
  petWhy: 'Why?',
  petBtnShow: 'Show',
  petBtnConnect: 'Connect',
  petBtnDismiss: 'Not related',
  petDismissed: 'Got it, I will not suggest that again',
  petInsights: 'Open insights',
  petGreet: (h: number): string =>
    h < 5
      ? 'It is late, rest soon'
      : h < 11
        ? 'Good morning! What shall we connect today?'
        : h < 14
          ? 'Hello! Ideas come after lunch'
          : h < 18
            ? 'Good afternoon, let us wander your notes'
            : h < 22
              ? 'Good evening, any new thoughts?'
              : 'Thinking this late? You are brave',
  petFound: (n: number) => ` · ${n} possible ${n === 1 ? 'link' : 'links'} worth a look`,
  petRelated: (a: string, b: string) => `“${a}” and “${b}” seem related`,
  lensHint:
    'Lumen: the gold light from your finger ring shows notes that belong together but are not linked yet. Hold it on one to see why, then lower your hand to connect them',
  petLonely: 'Nothing links here yet, find it a friend?',
  petLinked: (n: number) => [`Connected! That makes ${n} threads`, 'One more line of thought', 'They finally met!'],
  petSaved: ['Saved ✍️', 'Nicely put', 'Written down'],
  petCreated: ['A new idea is born!', 'Welcome, new note', 'Another seed'],
  petPath: (n: number) => `Found it! ${n} ${n === 1 ? 'step' : 'steps'} from one end to the other`,
  petTime: 'Look, this is how your ideas grew',
  petTour: 'Follow me, a stroll along your links',
  petWake: ['Oh, you are back!', 'I was not asleep… really', 'Welcome back'],
  petAmbientLink: ['I think I found another possible link…', 'Two notes keep looking at each other', 'Want to see what I found?'],
  petWonder: (q: string) => `I wonder: ${q}`,
  petPoke: ['Hehe', 'That tickles', 'I am Mochi!', '♪', 'Let us keep going'],
  petPokeFind: ['Want to see a link I found?', 'I have a discovery!'],
  sources: 'Sources',
  // overview
  topics: 'Topics',
  bridgeNote: 'Bridge between',
  // onboarding
  tipPinch: 'Pinch a star to read it',
  tipClose: 'To close a card, hook your middle finger behind your thumb and flick it at the card (or pinch ×)',
  tipStack: 'Another star swaps the card you are reading. Drag a card aside by its top edge to keep it out, open more, then drag one onto another: they stack',
  tipOnce: 'Tip',
  tipFlick: 'Faster: hook your middle finger behind your thumb and flick it at a panel. It breaks into light and flies home',
  tipThrow: 'A stack: point at it and close one hand into a fist to take all of it. Throw it away to clear it, or open your hand slowly to set it down',
  tipLumen: 'Lumen: curl thumb and index finger into a ring. Its gold light shows notes that belong together but are not linked yet',
  tipDrag: 'Close both hands into fists and move them to turn and zoom the web',
  tipTwoHands: 'Close both hands into fists and move them: turn them to turn the web, pull apart to zoom (with a note selected: open it out)',
  tipConnect: 'Pinch a star and drag it onto another to connect them',
  demoPalm: 'Palm',
  demoBack: 'Back',
  tipMenu: 'The menu floats just below your view. Turn your left palm towards you and give a quick pinch with that hand to hide or show it',
  // insight phrasing
  sharedLinks: (names: string[]) => `both link to ${names.map((n) => `“${n}”`).join(', ')}`,
  sharedTerms: (terms: string[]) => `both talk about ${terms.map((t) => `“${t}”`).join(', ')}`,
  gapNone: (a: string, b: string, terms: string[]) =>
    `“${a}” and “${b}” have no links between them yet.${
      terms.length
        ? ` Both mention ${terms
            .slice(0, 2)
            .map((t) => `“${t}”`)
            .join(' and ')}.`
        : ''
    } Could there be a relation you haven't seen?`,
  gapFew: (a: string, b: string, links: number, terms: string[]) =>
    `“${a}” and “${b}” touch through only ${links} link${links === 1 ? '' : 's'}.${
      terms.length
        ? ` Both involve ${terms
            .slice(0, 2)
            .map((t) => `“${t}”`)
            .join(' and ')}.`
        : ''
    } What do you get if you put the two sides together?`,
  qIncludeNamed: (c: string, k: string) => `This group keeps mentioning “${k}”, yet the note “${c}” isn't here. Bring it in and see what it ties together?`,
  qMissing: (c: string, kw: string[], tied: number, term: string | null) =>
    `This group is about ${kw.map((k) => `“${k}”`).join(' and ')}. “${c}” ${tied >= 2 ? `links to ${tied} of them` : term ? `also talks about “${term}”` : 'is very similar'} but isn't here. Is it the missing piece?`,
  qConclusion: (kw: string[]) => `This group is about ${kw.map((k) => `“${k}”`).join(' and ')}. Can you write their shared conclusion in one sentence?`,
  qRing: (c: string, tied: number) => `No common topic shows, but “${c}” links to ${tied} of these notes. Is it the link that holds them together?`,
  qWhy: 'These notes share no obvious topic. What connection did you see when you put them together?',
  noLinksInGroup: ' (no links inside the group yet)',
  // landing page
  language: '中文',
  openLib: 'Open',
  deleteLib: 'Delete',
  confirmDelete: 'Delete this library from this headset? Export it first if you want to keep it.',
  confirm: 'Delete',
  importing: 'Importing…',
  imported: (n: number) => `Imported ${n} ${n === 1 ? 'note' : 'notes'}`,
  importEmpty: 'No Markdown notes found in that file',
  importUnreadable: (n: number) => `${n} file${n === 1 ? '' : 's'} could not be read and ${n === 1 ? 'was' : 'were'} skipped`,
  previewHint: 'Desktop preview: drag to turn the graph, click a star to read, scroll to zoom.',
  devices: 'Works on Meta Quest 3 / 3S / Pro and Meta VR glasses. Hands first, controllers optional.',
  current: 'Open now',
  emptyWelcome: (n: string) => `# ${n}\n\nYour first note. Pinch “New idea” to write another, then drag one star onto another to connect them.\n`,
  wsSearch: 'Search notes or #tags',
  wsNew: 'New note',
  wsGraph: 'Graph',
  wsLibrary: 'Library',
  wsEdit: 'Write',
  wsPreview: 'Read',
  wsSaved: 'Saved',
  wsSaving: 'Saving…',
  wsUnsaved: 'Not saved yet',
  wsTitle: 'Title',
  wsDelete: 'Delete',
  wsDeleteAsk: 'Delete this note? This cannot be undone.',
  wsLinksOut: 'Links to',
  wsLinksIn: 'Linked from',
  wsMentions: 'Mentions it, not linked',
  wsRelated: 'Possibly related',
  wsConnect: 'Connect',
  wsCreate: 'Write it',
  wsUnwritten: 'not written yet',
  wsNothing: 'Nothing yet. Type [[ to link another note.',
  wsEmpty: 'Pick a note on the left, or start a new one.',
  wsCount: (n: number) => `${n} notes`,
  wsProps: (s: string) => `Properties: ${s}`,
  wsNoMatch: 'No notes match. Try other words, or start this note:',
  wsNewNamed: (q: string) => `New note “${q.length > 30 ? q.slice(0, 30) + '…' : q}”`,
  wsHint: 'Type [[ to link a note · Ctrl+S saves · works with the Quest surface keyboard',
  wsLinkPick: 'Link to…',
  wsBackToNotes: 'Notes',
  wsConnected: 'Connected',
  g2Help: 'Drag to move · scroll or pinch to zoom · click a note',
  g2Links: (n: number) => `${n} link${n === 1 ? '' : 's'}`,
  g2Open: 'Open',
  wsTour: 'Tour',
  tourStep: (i: number, n: number) => `Step ${i} of ${n}`,
  tourSkip: 'Skip tour',
  tourBack: 'Back',
  tourNext: 'Next',
  tourFinish: 'Start using NetNote',
  tourWelcomeT: 'Welcome to NetNote',
  tourWelcome:
    'NetNote helps you connect what you know: every note is a star, every link a line, and it points out links you have not made yet. Here is everything it does, in about a minute.',
  tourListT: 'Your notes',
  tourList: 'All your notes, the ones changed most recently first. Search by words or #tags at the top; pick one to open it.',
  tourNewT: 'Write a new note',
  tourNew: 'Start a note here. Notes are plain Markdown, the same files Obsidian uses.',
  tourWriteT: 'Write, and link as you go',
  tourWrite:
    'Write in the middle; it saves by itself. Type [[ to link another note: suggestions appear as you type. Switch to Read to see the note laid out, with links you can follow.',
  tourSideT: 'Connections',
  tourSide:
    'What this note links to, what links to it, notes that mention it without a link yet, and notes that are possibly related. One click turns a mention into a real link.',
  tourGraphT: 'The star map',
  tourGraph:
    'See your whole library as a map: notes that link sit close, colours are topics. Drag to move, scroll to zoom, click a star to see it and its neighbours light up.',
  tourLibraryT: 'Your library',
  tourLibrary: 'Import an Obsidian vault or a folder of Markdown files, export everything as a zip, or switch libraries. Everything stays on this device.',
  tourHeadsetT: 'Step inside',
  tourHeadset: 'On a Meta Quest, Enter VR or Enter mixed reality puts the map around you. In there:',
  tourHeadsetItems: [
    ['✦', 'Pinch a star to read it: the graph turns it round to you and its card opens on your right.'],
    ['⟷', 'Pinch a star and drag it onto another to link them, then say why.'],
    [
      '▦',
      'The thinking wall on your left: hang cards side by side and each group tells you what they share, what is missing, and a question to ask. Keep one wall per question.',
    ],
    ['◎', 'Insights find hidden links, open questions, unwritten and drifting notes.'],
    ['▣', 'In mixed reality you see your room: the map stays straight ahead, the wall on your left (its handle moves it).'],
  ] as [string, string][],
  tourHandsT: 'Made for your hands',
  tourHands: 'No controllers needed:',
  tourHandsItems: [
    ['✋', 'Close both hands into fists and move them: turn your fists to turn the web, pull them apart or together to zoom.'],
    ['☰', 'The menu floats just below your view; touch it with a fingertip. Left palm towards you and a quick pinch shows or hides it.'],
    ['✎', 'Type with the Quest keyboard, the surface keyboard on your desk, a Bluetooth keyboard, or your voice.'],
    ['⇕', 'Pinch the text of a long note and drag it up to read on.'],
  ] as [string, string][],
  tourDoneT: 'You are ready',
  tourDone:
    'Open Welcome to start, or write your own first note. Inside the headset a short guide shows each gesture the first time. Play this tour again any time with Tour.',
  xrTourWall: 'Look left: that is your thinking wall. Pinch “To wall” on a card to hang it there',
  xrTourInsights: 'Open Insights in the menu: it finds links you have not made yet',
  xrTourDone: 'That is everything. Have a good think!',
  xrTourSkip: 'Skip guide',
};

type Dict = typeof en;

const zh: Dict = {
  appName: 'NetNote',
  tagline: '把笔记摊在身边，用手把它们连起来，把看到的写下来。',
  enterVR: '进入 VR',
  enterAR: '进入混合现实',
  noXR: '请在 Meta Quest 浏览器里打开本页，即可走进去。',
  loading: '正在打开你的笔记…',
  vaults: '你的笔记库',
  sample: '示例笔记库',
  importZip: '导入 .zip',
  importFolder: '导入文件夹',
  exportZip: '导出 .zip',
  newVault: '新建空笔记库',
  notes: '篇笔记',
  links: '条链接',
  outgoing: '链接到',
  backlinks: '被链接',
  related: '可能相关',
  mentions: '提到它',
  noLinks: '还没有链接',
  open: '打开',
  pin: '钉住',
  unpin: '取消钉住',
  close: '关闭',
  addToNote: '添加',
  editIn2D: '2D 编辑',
  toWall: '上墙',
  linkIt: '连上',
  focus: '聚焦',
  words: '字',
  menuNew: '新想法',
  menuSearch: '查找',
  menuWall: '思考墙',
  menuOverview: '洞察',
  menuRecenter: '回到面前',
  menuExit: '退出',
  newNoteTitle: '新想法',
  typeHere: '捏一下这里开始输入',
  whyLinked: '它们为什么有关？',
  reasonPlaceholder: '一句话：它们因为什么相连？（可不填）',
  save: '保存',
  cancel: '取消',
  skip: '跳过',
  saved: '已保存',
  linked: '已连上',
  searchPlaceholder: '搜索笔记、#标签',
  noResults: '没有找到',
  keyboardHint: '可用 Quest 键盘、语音或蓝牙键盘输入 · 捏文字可移动光标',
  tipClap: '拍两下手，展开你的星图（再拍两下收起）· 用手柄时把两只手柄碰两下',
  wakeHint: '拍两下手，唤醒整个空间 · 用手柄时把两只手柄碰两下（或按一下扳机）',
  spread: '展开',
  zoom: '缩放',
  keyboardReturnHint: '在键盘上打字，按回车 ↵（或关闭键盘）后文字就会放进来',
  typingNow: '正在输入…打完在键盘上按回车 ↵',
  triggerIsPinch: '扳机 = 捏合',
  wallEmpty: '把卡片拖到这里一起想',
  wallShares: '共同点',
  wallMissing: '缺的那一篇？',
  answer: '写下回答',
  wallGroup: (n) => `这一组 ${n} 篇`,
  pileOpen: (n) => `${n} 张 · 展开`,
  pileFold: '收起 ▴',
  mediaLoading: '加载中',
  mediaMissing: '库里没有这个文件',
  mediaFailed: '打不开这个文件',
  mediaPdf: (n) => (n ? `PDF，共 ${n} 页 · 捏一下阅读` : 'PDF · 捏一下阅读'),
  loadStage: (stage, page = 1) =>
    stage === 'read' ? '读取文件' : stage === 'engine' ? '启动 PDF 阅读器' : stage === 'parse' ? '解析文档' : `渲染第 ${page} 页`,
  viewerPdf: (n) => (n ? `PDF · 共 ${n} 页 · ◀ ▶ 或捏页面翻页` : 'PDF'),
  viewerImage: '图片',
  wallLinks: (n) => `组内链接 ${n}`,
  wallNoLinks: '组内还没有链接',
  wallHidden: (n) => `可能的联系 ${n}`,
  wallShared: '共同话题：',
  wallNoShared: '看不出共同话题',
  wallThinking: '正在找它们的共同点…',
  offWall: '取下',
  wallHint: '思考墙在你的左手边：把卡片拖过去并排放，就成了一组',
  wallBarTitle: '思考墙',
  wallName: (n) => `墙 ${n}`,
  wallCards: (n) => `${n} 张卡片`,
  wallNew: '+ 新建一面墙',
  wallDelete: '删除这面墙',
  wallDeleteHint: '只删除墙，笔记都还在',
  wallBarHint: '卡片上点「上墙」就放到这面墙',
  wallRenameTitle: '给这面墙起个名字',
  wallOpened: (name) => `已打开墙：${name}`,
  wallPut: (name) => `已放到「${name}」`,
  answerTitle: '你的回答',
  insightsTitle: '你的笔记在告诉你什么',
  insightsSummary: (topics, links, questions) => `${topics} 个主题 · ${links} 处可能的联系 · ${questions} 个问题`,
  tabLinks: '隐藏联系',
  tabQuestions: '值得追问',
  tabTopics: '主题',
  tabWanted: '还没写',
  tabDrifting: '漂流',
  hintLinks: '这些笔记还没有互相链接，但链接了相同的笔记、谈到相同的概念。',
  hintQuestions: '两个主题之间几乎没有联系，但用词相近。答案往往就在这里。',
  hintTopics: '根据链接结构分出的主题。桥梁笔记把不同主题串在一起。',
  hintWanted: '多次被提到、但还不存在的笔记。',
  hintDrifting: '和其他内容断开的笔记，给它们找个落脚点。',
  show: '看看',
  writeIdea: '写下想法',
  connectIt: '连起来',
  dismiss: '不相关',
  refs: (n) => `被 ${n} 篇提到`,
  closestTo: (n) => `最接近「${n}」`,
  islandOf: (n) => `${n} 篇自成一团`,
  bridgeOf: (n) => `连接 ${n} 个主题`,
  topicSize: (n) => `${n} 篇`,
  allConnected: '暂时没有发现。多写几篇，这里会出现新的发现。',
  between: (a, b) => `${a} 与 ${b}`,
  relatedLine: '相关',
  rename: '改名',
  renameTitle: '新名字',
  deleteNote: '删除',
  deleteConfirm: '确定删除？',
  unlink: '取消连接',
  unlinkConfirm: '确定取消？',
  unlinked: '已取消连接',
  linkDropped: '没有连接',
  deleted: '已删除',
  renamed: (n) => (n > 1 ? `已改名，更新了 ${n - 1} 处链接` : '已改名'),
  menuMore: '更多',
  menuTour: '漫游',
  menuTime: '时光机',
  menuSound: '声音',
  menuPet: '糯糯',
  menuMotion: '动效',
  pathTo: '找路径',
  deleteWord: '删词',
  kbDetached: '键盘没有连上文字：先关掉键盘，再捏一下文字',
  kbBufferOut: '系统键盘只能删掉刚才打的字，再往前删请用这里的 ⌫（按住连删）',
  pathPick: '再捏一颗星，看看怎么走过去',
  pathFound: (n) => `从这头到那头，${n} 步`,
  pathNone: '这两篇之间还没有任何链接路径',
  tourOn: '沿着链接漫游中 · 捏任意处停止',
  tourOff: '漫游已停止',
  timeOn: (date, i, n) => `${date} · ${i} / ${n} 篇`,
  timeFew: '笔记太少，还看不出思路的演变',
  timeDone: '你的想法就是这样长出来的',
  soundOn: '声音和震动已开',
  soundOff: '声音和震动已关',
  motionOn: '动效已开',
  motionOff: '已减少动效',
  petOn: '糯糯回来啦',
  petOff: '糯糯去休息了（更多 → 糯糯 可叫回）',
  petName: '糯糯',
  petShow: '带我去看 ✦',
  petWhy: '为什么？',
  petBtnShow: '看看',
  petBtnConnect: '连起来',
  petBtnDismiss: '不相关',
  petDismissed: '好的，不再提这一对了',
  petInsights: '去洞察看看',
  petGreet: (h) =>
    h < 5
      ? '夜深了，记得早点休息哦'
      : h < 11
        ? '早上好！今天想把什么串起来？'
        : h < 14
          ? '中午好～吃饱了才有灵感'
          : h < 18
            ? '下午好！我陪你一起逛笔记'
            : h < 22
              ? '晚上好，今天有什么新想法吗？'
              : '这么晚还在思考，辛苦啦',
  petFound: (n) => `\u3000有 ${n} 处联系值得一看`,
  petRelated: (a, b) => `「${a}」和「${b}」好像有关系哦`,
  lensHint: 'Lumen：手指圆环射出的金光会照出还没连上、但可能相关的笔记。照住一条停一下看理由，放下手就能连上',
  petLonely: '还没有笔记链接到这里，要不要给它找个朋友？',
  petLinked: (n) => [`连上啦！我们一起连起了 ${n} 条线`, '又多了一条思路～', '它们终于认识了！'],
  petSaved: ['记下来啦 ✍️', '写得真好', '保存好啦'],
  petCreated: ['新想法诞生！', '欢迎新笔记～', '又一颗种子'],
  petPath: (n) => `找到啦！${n} 步就能从这头走到那头`,
  petTime: '看，你的想法是这样一点点长出来的～',
  petTour: '跟我来，我们沿着链接散散步',
  petWake: ['啊，你回来啦！', '我刚刚没睡着…真的', '欢迎回来～'],
  petAmbientLink: ['我好像又发现了一处可能的联系…', '有两篇笔记一直在偷偷看对方', '要不要看看我找到的东西？'],
  petWonder: (q) => `我在想：${q}`,
  petPoke: ['嘿嘿', '好舒服～', '我是糯糯！', '♪', '今天也一起加油'],
  petPokeFind: ['嘿嘿～要看看我找到的联系吗？', '我有一个发现！'],
  sources: '来源',
  topics: '主题',
  bridgeNote: '连接了',
  tipPinch: '捏一下星星就能阅读',
  tipClose: '关闭卡片：拇指扣住中指，朝卡片弹一下（或捏一下 ×）',
  tipStack: '打开别的星会替换正在读的卡片。捏住上边缘把卡片拖到一旁就能留住它；多留几张，再把一张拖到另一张上，就叠成一摞',
  tipOnce: '小提示',
  tipFlick: '更快的关法：拇指扣住中指，朝面板弹一下，它会化成光点飞回节点',
  tipThrow: '叠成一摞了：射线指着它，单手握拳就能整摞抓起；往外一丢全部关掉，慢慢松手就放在那里',
  tipLumen: 'Lumen：拇指和食指圈成环，射出的金光会照出还没连上、但可能相关的笔记',
  tipDrag: '双手握拳后移动，就能旋转、缩放星图',
  tipTwoHands: '双手握拳后移动：转动双拳旋转星图，拉开缩放（选中笔记时：展开它的关联）',
  tipConnect: '捏住一颗星拖到另一颗上，就能把它们连起来',
  demoPalm: '手掌',
  demoBack: '手背',
  tipMenu: '菜单在视线下方；左手掌心朝向自己，用左手快速捏一下，就能收起或显示',
  sharedLinks: (names) => `都链接了${names.map((n) => `「${n}」`).join('')}`,
  sharedTerms: (terms) => `都谈到${terms.map((t) => `「${t}」`).join('')}`,
  gapNone: (a, b, terms) =>
    `「${a}」和「${b}」两组笔记之间还没有任何链接。${
      terms.length
        ? `它们都谈到了${terms
            .slice(0, 2)
            .map((t) => `「${t}」`)
            .join('')}，`
        : ''
    }它们之间会不会有你还没想到的关系？`,
  gapFew: (a, b, links, terms) =>
    `「${a}」和「${b}」只通过 ${links} 条链接相连。${
      terms.length
        ? `既然都涉及${terms
            .slice(0, 2)
            .map((t) => `「${t}」`)
            .join('')}，`
        : ''
    }能否把两边的想法放在一起，得出新的结论？`,
  qIncludeNamed: (c, k) => `这一组反复提到「${k}」，可「${c}」这篇本身不在组里：要不要把它放进来，看看它把大家串成了什么？`,
  qMissing: (c, kw, tied, term) =>
    `这一组都在谈${kw.map((k) => `「${k}」`).join('')}。「${c}」${tied >= 2 ? `链接了组里 ${tied} 篇` : term ? `也谈到「${term}」` : '和它们很像'}，却不在组里：它是不是缺的那一篇？`,
  qConclusion: (kw) => `这一组都在谈${kw.map((k) => `「${k}」`).join('')}。能用一句话写下它们的共同结论吗？`,
  qRing: (c, tied) => `这几篇看不出共同话题，但「${c}」同时链接了其中 ${tied} 篇：它会是把它们串起来的那一环吗？`,
  qWhy: '这几篇看不出共同的话题。你把它们放在一起，是看到了什么联系？',
  noLinksInGroup: '（组里还没有一条链接）',
  language: 'English',
  openLib: '打开',
  deleteLib: '删除',
  confirmDelete: '要从这台设备上删除这个笔记库吗？想保留的话请先导出。',
  confirm: '删除',
  importing: '正在导入…',
  imported: (n) => `已导入 ${n} 篇笔记`,
  importEmpty: '这个文件里没有找到 Markdown 笔记',
  importUnreadable: (n) => `有 ${n} 个文件无法读取，已跳过`,
  previewHint: '桌面预览：拖动旋转星图，点击星星阅读，滚轮缩放。',
  devices: '支持 Meta Quest 3 / 3S / Pro 与 Meta VR 眼镜。手势优先，手柄可选。',
  current: '当前',
  emptyWelcome: (n) => `# ${n}\n\n你的第一篇笔记。捏一下“新想法”再写一篇，然后把一颗星拖到另一颗上，把它们连起来。\n`,
  wsSearch: '搜索笔记或 #标签',
  wsNew: '新建笔记',
  wsGraph: '星图',
  wsLibrary: '笔记库',
  wsEdit: '写',
  wsPreview: '读',
  wsSaved: '已保存',
  wsSaving: '保存中…',
  wsUnsaved: '尚未保存',
  wsTitle: '标题',
  wsDelete: '删除',
  wsDeleteAsk: '删除这篇笔记？删除后无法恢复。',
  wsLinksOut: '链接到',
  wsLinksIn: '被这些链接',
  wsMentions: '提到它但没链接',
  wsRelated: '可能相关',
  wsConnect: '连起来',
  wsCreate: '写这篇',
  wsUnwritten: '还没写',
  wsNothing: '还没有。输入 [[ 就能链接另一篇笔记。',
  wsEmpty: '在左边选一篇笔记，或新建一篇。',
  wsCount: (n) => `${n} 篇笔记`,
  wsProps: (s: string) => `属性：${s}`,
  wsNoMatch: '没有找到相关笔记。换个词试试，或者直接写这一篇：',
  wsNewNamed: (q: string) => `新建笔记「${q.length > 30 ? q.slice(0, 30) + '…' : q}」`,
  wsHint: '输入 [[ 链接笔记 · Ctrl+S 保存 · 支持 Quest 桌面键盘',
  wsLinkPick: '链接到…',
  wsBackToNotes: '笔记',
  wsConnected: '已连接',
  g2Help: '拖动移动 · 滚轮或双指缩放 · 点选笔记',
  g2Links: (n: number) => `${n} 个链接`,
  g2Open: '打开',
  wsTour: '导览',
  tourStep: (i, n) => `第 ${i} 步，共 ${n} 步`,
  tourSkip: '跳过导览',
  tourBack: '上一步',
  tourNext: '下一步',
  tourFinish: '开始使用 NetNote',
  tourWelcomeT: '欢迎来到 NetNote',
  tourWelcome: 'NetNote 帮你把知道的东西连起来：每篇笔记是一颗星，每个链接是一条线，它还会指出你还没建立的联系。下面用一分钟带你看完所有功能。',
  tourListT: '你的笔记',
  tourList: '所有笔记，最近改过的在前。顶部可以按文字或 #标签 搜索，点一篇就打开。',
  tourNewT: '写一篇新笔记',
  tourNew: '从这里新建笔记。笔记就是普通的 Markdown，和 Obsidian 用的是同一种文件。',
  tourWriteT: '边写边链接',
  tourWrite: '在中间写，会自动保存。输入 [[ 就能链接到另一篇笔记，边打字边给出建议。切到「阅读」可以看排好版的笔记，链接可以直接点。',
  tourSideT: '联系',
  tourSide: '这篇链接到哪些笔记、哪些笔记链接到它、哪些提到它但还没链接、哪些可能相关。点一下就能把「提到」变成真正的链接。',
  tourGraphT: '星图',
  tourGraph: '把整个笔记库看成一张图：互相链接的笔记挨得近，颜色代表话题。拖动平移、滚轮缩放，点一颗星就能看到它和邻居亮起来。',
  tourLibraryT: '笔记库',
  tourLibrary: '导入 Obsidian 库或一个 Markdown 文件夹，导出全部为 zip，或切换笔记库。所有内容都只保存在这台设备上。',
  tourHeadsetT: '走进去',
  tourHeadset: '在 Meta Quest 上点「进入 VR」或「进入混合现实」，星图就会围绕在你身边。在里面：',
  tourHeadsetItems: [
    ['✦', '捏一下星星就能阅读：星图会把它转到你面前，卡片在右手边打开。'],
    ['⟷', '捏住一颗星拖到另一颗上就能连起来，再写下原因。'],
    ['▦', '左手边是思考墙：把卡片并排挂上，每一组会告诉你共同点、缺的那篇和一个值得追问的问题。可以一个问题一面墙。'],
    ['◎', '「洞察」会找出隐藏联系、值得追问的问题、还没写和漂流的笔记。'],
    ['▣', '混合现实下能看到真实房间：星图在正前方，思考墙在左侧（墙下控制条可移动它）。'],
  ],
  tourHandsT: '为双手设计',
  tourHands: '不需要手柄：',
  tourHandsItems: [
    ['✋', '双手握拳后移动：转动双拳旋转星图，拉开或靠拢缩放。'],
    ['☰', '菜单在视线下方，用指尖直接点。左手掌心朝向自己快速捏一下，可以显示或收起。'],
    ['✎', '用 Quest 键盘、桌面上的平面键盘、蓝牙键盘或语音输入。'],
    ['⇕', '长笔记捏住正文向上拖，就能往下读。'],
  ],
  tourDoneT: '准备好了',
  tourDone: '打开 Welcome 开始，或者写下你的第一篇笔记。进入头显后，第一次会有简短提示一步步教你手势。随时点「导览」可以再看一遍。',
  xrTourWall: '向左看，那是你的思考墙。在卡片上捏「上墙」就能挂上去',
  xrTourInsights: '在菜单里打开「洞察」：它会找出你还没建立的联系',
  xrTourDone: '以上就是全部，好好思考吧！',
  xrTourSkip: '跳过引导',
};

const DICTS: Record<Locale, Dict> = { en, zh };

/**
 * The language comes from the system, silently: the browser's first (preferred) language picks the
 * dictionary, and everything that is not Chinese gets English, the default. There is no switch.
 */
export function detectLocale(
  langs: readonly string[] = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [],
): Locale {
  const first = (langs[0] ?? '').toLowerCase();
  return first.startsWith('zh') ? 'zh' : 'en';
}

let current: Locale = 'en';
export const setLocale = (l: Locale): void => {
  current = l;
};
export const getLocale = (): Locale => current;
export const t = (): Dict => DICTS[current];
export const dict = (l: Locale): Dict => DICTS[l];

/** Why a suggested connection was suggested, in words. */
export function reasonText(s: Suggestion, name: (p: string) => string, l: Locale = current): string {
  const d = DICTS[l];
  const parts: string[] = [];
  if (s.shared.length) parts.push(d.sharedLinks(s.shared.slice(0, 3).map(name)));
  if (s.terms.length) parts.push(d.sharedTerms(s.terms.slice(0, 3)));
  return parts.join(l === 'zh' ? '，' : '; ');
}

export function gapQuestion(g: Gap, l: Locale = current): string {
  const d = DICTS[l];
  return g.links === 0 ? d.gapNone(g.a, g.b, g.terms) : d.gapFew(g.a, g.b, g.links, g.terms);
}

export function clusterQuestion(q: ClusterQuestion, name: (p: string) => string, links: number, l: Locale = current): string {
  const d = DICTS[l];
  let s: string;
  switch (q.kind) {
    case 'include-named':
      s = d.qIncludeNamed(name(q.candidate), q.keyword);
      break;
    case 'missing-piece':
      s = d.qMissing(name(q.candidate), q.keywords, q.tied, q.term);
      break;
    case 'write-conclusion':
      s = d.qConclusion(q.keywords);
      break;
    case 'linking-ring':
      s = d.qRing(name(q.candidate), q.tied);
      break;
    case 'why-together':
      s = d.qWhy;
      break;
  }
  return links ? s : s + d.noLinksInGroup;
}
