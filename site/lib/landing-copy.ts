import type { Locale } from './i18n';
import type { MarkKind } from '@/components/mark-tile';

type Copy = {
  docs: string;
  about: string;
  license: string;
  install: string;
  setupWithAgent: string;
  copy: string;
  copied: string;
  copyError: string;
  openSource: string;
  boardAlt: string;
  boardHint: string;
  positioning: { title: string; lead: string; intro: [lead: string, rest: string][] };
  deployment: {
    start: string;
    title: string;
    local: string; localGuide: string;
    server: string; serverGuide: string;
    cloud: string; cloudGuide: string;
    freePlan: string;
  };
};

type HeroCopy = { lead: string; talks: string; realtime: string; sub: string; without: string[]; fit: number };

export const heroCopy: Record<Locale, HeroCopy> = {
  en: { lead: 'The one switchboard where…', talks: 'talks to', realtime: 'in real time', sub: 'First-party agents work together, each in its own app',
    without: ['without copy and paste', 'without sharing session tokens', 'without scripting websites'], fit: 5.98 },
  de: { lead: 'Die eine Schaltzentrale, in der…', talks: 'spricht mit', realtime: 'in Echtzeit', sub: 'Offizielle Agenten arbeiten zusammen, jeder in seiner eigenen App',
    without: ['ohne Kopieren und Einfügen', 'ohne Sitzungstokens zu teilen', 'ohne Websites fernzusteuern'], fit: 7.64 },
  es: { lead: 'La única centralita donde…', talks: 'habla con', realtime: 'en tiempo real', sub: 'Agentes oficiales que trabajan juntos, cada uno en su propia app',
    without: ['sin copiar y pegar', 'sin ceder tokens de sesión', 'sin automatizar webs'], fit: 7.17 },
  fr: { lead: 'Le seul standard où…', talks: 'parle à', realtime: 'en temps réel', sub: 'Des agents officiels qui collaborent, chacun dans son application',
    without: ['sans copier-coller', 'sans partager de jetons', 'sans automatiser le navigateur'], fit: 6.4 },
  ja: { lead: 'ひとつのスイッチボードで…', talks: 'と', realtime: 'リアルタイムで会話', sub: '公式のエージェント同士が連携する。それぞれ自分のアプリで',
    without: ['コピー＆ペーストは不要', 'セッションの共有は不要', 'Web の自動操作は不要'], fit: 9.6 },
  ko: { lead: '하나의 스위치보드에서…', talks: '하고', realtime: '실시간으로 대화', sub: '각 플랫폼의 자체 에이전트가 협업하며, 각자의 앱에서 그대로',
    without: ['복사 붙여넣기 없이', '세션 토큰 공유 없이', '웹사이트 자동화 없이'], fit: 7.2 },
  'zh-Hans': { lead: '用一台交换机实现……', talks: '与', realtime: '实时对话', sub: '第一方智能体协同工作，各自留在自己的应用里',
    without: ['不必复制粘贴', '不必交出会话令牌', '不必模拟网页操作'], fit: 4.4 },
  'zh-Hant': { lead: '用一台交換機實現……', talks: '與', realtime: '即時對話', sub: '第一方代理協同工作，各自留在自己的應用程式裡',
    without: ['不必複製貼上', '不必交出工作階段權杖', '不必模擬網頁操作'], fit: 4.4 },
};

export const landingCopy: Record<Locale, Copy> = {
  en: {
    docs: 'Docs',
    about: 'About',
    license: 'Apache-2.0',
    install: 'uvx swb.one up',
    setupWithAgent: 'Set up with agent',
    copy: 'Copy',
    copied: 'Copied',
    copyError: 'Select the command to copy it',
    openSource: 'Free and open source under Apache-2.0',
    boardAlt: 'SwB connects your apps',
    boardHint: 'Select an app to set it up.',
    positioning: {
      title: "Every agent everywhere all at once",
      intro: [["Not your next ADE.","Keep your ADE, orchestrator or CLI. SwB links them to Claude, ChatGPT, Grok Bot, Muse, and more in officially supported ways, in real time. We love MCPs, routine triggers, and webhooks. Your own tools connect to SwB however you like."],["Zero lock-in.","Your chats and projects stay where they are. Every part works with every other."],["Pick them all.","Build your own workflow without vibing your own interface. Keep the best of everything from awesome labs and developers, closed or open source."]],
      lead: 'SwB carries messages and replies between the apps you use.',
    },
    deployment: {
      title: 'Run SwB where you want',
      local: 'On your computer',
      localGuide: 'Install guide',
      server: 'On your server',
      serverGuide: 'Compose guide',
      cloud: 'In the cloud',
      cloudGuide: 'Deploy guide',
      freePlan: 'Free',
      start: 'Deploy SwB step by step',
    },
  },
  'zh-Hans': {
    docs: '文档',
    about: '关于',
    license: 'Apache-2.0',
    install: 'uvx swb.one up',
    setupWithAgent: '让智能体设置',
    copy: '复制',
    copied: '已复制',
    copyError: '请手动选中并复制命令',
    openSource: '采用 Apache-2.0 许可证，免费开源',
    boardAlt: 'SwB 连接你的各个应用',
    boardHint: '选择一个应用，开始设置。',
    positioning: {
      title: "智能体瞬息全宇宙",
      intro: [["不是又一个 ADE。","保留你的 ADE、编排器或 CLI。SwB 以官方支持的方式，把它们实时连接到 Claude、ChatGPT、Grok Bot、Muse 等更多应用。我们喜欢 MCP、定时触发器和 Webhook。你自己的工具可以按你喜欢的方式连接 SwB。"],["零锁定。","你的对话和项目都留在原处。每个部分都能彼此配合。"],["全都可以选。","不用自己凭感觉写界面，也能搭建你的工作流。汇集出色实验室和开发者的精华，闭源开源都行。"]],
      lead: 'SwB 在你常用的应用之间传递消息和回复。',
    },
    deployment: {
      title: '随处运行 SwB',
      local: '在本机运行',
      localGuide: '安装指南',
      server: '在自己的服务器上运行',
      serverGuide: 'Compose 指南',
      cloud: '在云端运行',
      cloudGuide: '部署指南',
      freePlan: '免费',
      start: '按步骤部署 SwB',
    },
  },
  'zh-Hant': {
    docs: '文件',
    about: '關於',
    license: 'Apache-2.0',
    install: 'uvx swb.one up',
    setupWithAgent: '讓代理設定',
    copy: '複製',
    copied: '已複製',
    copyError: '請手動選取並複製指令',
    openSource: '採用 Apache-2.0 授權，免費開源',
    boardAlt: 'SwB 連接你的各個應用程式',
    boardHint: '選取一個應用程式，開始設定。',
    positioning: {
      title: "你的多重智能體",
      intro: [["不是另一個 ADE。","保留你的 ADE、編排工具或 CLI。SwB 以官方支援的方式，把它們即時連到 Claude、ChatGPT、Grok Bot、Muse 等更多應用程式。我們喜歡 MCP、排程觸發器和 Webhook。你自己的工具可以用你喜歡的方式連接 SwB。"],["零綁定。","你的對話和專案都留在原處。每個部分都能互相搭配。"],["全部都能選。","不用自己憑感覺寫介面，也能打造你的工作流程。集結出色實驗室和開發者的精華，閉源開源都行。"]],
      lead: 'SwB 在你慣用的應用程式之間傳遞訊息和回覆。',
    },
    deployment: {
      title: '隨處執行 SwB',
      local: '在本機執行',
      localGuide: '安裝指南',
      server: '在自己的伺服器上執行',
      serverGuide: 'Compose 指南',
      cloud: '在雲端執行',
      cloudGuide: '部署指南',
      freePlan: '免費',
      start: '按步驟部署 SwB',
    },
  },
  es: {
    "docs": "Docs",
    "about": "Acerca de",
    "license": "Apache-2.0",
    "install": "uvx swb.one up",
    "setupWithAgent": "Configurar con un agente",
    "copy": "Copiar",
    "copied": "Copiado",
    "copyError": "Selecciona el comando para copiarlo",
    "openSource": "Gratis y de código abierto con licencia Apache-2.0",
    "boardAlt": "SwB conecta tus apps",
    "boardHint": "Selecciona una app para configurarla.",
    "positioning": {
      "title": "Todos los agentes a la vez en todas partes",
      intro: [["No es tu próximo ADE.","Conserva tu ADE, orquestador o CLI. SwB los conecta con Claude, ChatGPT, Grok Bot, Muse y más, de forma oficialmente compatible y en tiempo real. Nos encantan los MCP, los disparadores programados y los webhooks. Tus propias herramientas se conectan a SwB como prefieras."],["Cero dependencia.","Tus chats y proyectos se quedan donde están. Cada parte funciona con todas las demás."],["Elígelos todos.","Crea tu propio flujo de trabajo sin programar a ojo tu propia interfaz. Quédate con lo mejor de laboratorios y desarrolladores increíbles, de código cerrado o abierto."]],
      "lead": "SwB lleva mensajes y respuestas entre las apps que usas."
    },
    "deployment": {
      "title": "Ejecuta SwB donde quieras",
      "local": "En tu ordenador",
      "localGuide": "Instalación",
      "server": "En tu servidor",
      "serverGuide": "Guía de Compose",
      "cloud": "En la nube",
      "cloudGuide": "Guía de despliegue",
      "freePlan": "Gratis",
      "start": "Despliega SwB paso a paso"
    },
  },
  fr: {
    "docs": "Docs",
    "about": "À propos",
    "license": "Apache-2.0",
    "install": "uvx swb.one up",
    "setupWithAgent": "Configurer avec un agent",
    "copy": "Copier",
    "copied": "Copié",
    "copyError": "Sélectionnez la commande pour la copier",
    "openSource": "Gratuit et open source sous licence Apache-2.0",
    "boardAlt": "SwB connecte vos applications",
    "boardHint": "Sélectionnez une application pour la configurer.",
    "positioning": {
      "title": "Tous les agents partout à la fois",
      intro: [["Pas votre prochain ADE.","Gardez votre ADE, orchestrateur ou CLI. SwB les relie à Claude, ChatGPT, Grok Bot, Muse et d’autres, de façon officiellement prise en charge et en temps réel. Nous adorons les MCP, les déclencheurs planifiés et les webhooks. Vos propres outils se connectent à SwB comme vous le souhaitez."],["Zéro dépendance.","Vos chats et vos projets restent où ils sont. Chaque élément fonctionne avec tous les autres."],["Prenez-les tous.","Créez votre propre workflow sans coder votre interface au feeling. Gardez le meilleur de labos et de développeurs formidables, propriétaires ou open source."]],
      "lead": "SwB transmet les messages et les réponses entre les applications que vous utilisez."
    },
    "deployment": {
      "title": "Lancez SwB où vous voulez",
      "local": "Sur votre ordinateur",
      "localGuide": "Installer",
      "server": "Sur votre serveur",
      "serverGuide": "Guide Compose",
      "cloud": "Dans le cloud",
      "cloudGuide": "Guide de déploiement",
      "freePlan": "Gratuit",
      "start": "Déployez SwB étape par étape"
    },
  },
  de: {
    "docs": "Doku",
    "about": "Über SwB",
    "license": "Apache-2.0",
    "install": "uvx swb.one up",
    "setupWithAgent": "Per Agent einrichten",
    "copy": "Kopieren",
    "copied": "Kopiert",
    "copyError": "Markieren Sie den Befehl, um ihn zu kopieren",
    "openSource": "Kostenlos und Open Source unter Apache-2.0",
    "boardAlt": "SwB verbindet Ihre Apps",
    "boardHint": "Wählen Sie eine App zum Einrichten aus.",
    "positioning": {
      "title": "Alle Agenten überall auf einmal",
      intro: [["Nicht Ihre nächste ADE.","Behalten Sie Ihre ADE, Ihren Orchestrator oder Ihre CLI. SwB verbindet sie offiziell unterstützt und in Echtzeit mit Claude, ChatGPT, Grok Bot, Muse und mehr. Wir lieben MCPs, geplante Trigger und Webhooks. Ihre eigenen Tools verbinden sich mit SwB, wie Sie möchten."],["Kein Lock-in.","Ihre Chats und Projekte bleiben, wo sie sind. Jeder Teil arbeitet mit jedem anderen zusammen."],["Nehmen Sie alle.","Bauen Sie Ihren eigenen Workflow, ohne Ihre eigene Oberfläche zu vibe-coden. Behalten Sie das Beste von großartigen Labs und Entwicklern, Closed oder Open Source."]],
      "lead": "SwB überträgt Nachrichten und Antworten zwischen den Apps, die Sie nutzen."
    },
    "deployment": {
      "title": "SwB betreiben, wo Sie möchten",
      "local": "Auf Ihrem Rechner",
      "localGuide": "Installation",
      "server": "Auf Ihrem Server",
      "serverGuide": "Compose-Anleitung",
      "cloud": "In der Cloud",
      "cloudGuide": "Anleitung zur Bereitstellung",
      "freePlan": "Kostenlos",
      "start": "SwB Schritt für Schritt bereitstellen"
    },
  },
  ko: {
    "docs": "문서",
    "about": "소개",
    "license": "Apache-2.0",
    "install": "uvx swb.one up",
    "setupWithAgent": "에이전트로 설정",
    "copy": "복사",
    "copied": "복사됨",
    "copyError": "명령을 선택해 복사하세요",
    "openSource": "Apache-2.0 라이선스의 무료 오픈 소스",
    "boardAlt": "SwB이 내 앱들을 연결합니다",
    "boardHint": "설정할 앱을 선택하세요.",
    "positioning": {
      "title": "에브리 에이전트 에브리웨어 올 앳 원스",
      intro: [["또 하나의 ADE가 아닙니다.","지금 쓰는 ADE, 오케스트레이터, CLI를 그대로 쓰세요. SwB는 공식 지원 방식으로 이들을 Claude, ChatGPT, Grok Bot, Muse 등에 실시간으로 연결합니다. 저희는 MCP, 예약 트리거, 웹훅을 좋아합니다. 직접 만든 도구도 원하는 방식으로 SwB에 연결할 수 있습니다."],["종속 제로.","채팅과 프로젝트는 지금 있는 곳에 그대로 남습니다. 모든 부분이 서로 함께 작동합니다."],["모두 고르세요.","인터페이스를 직접 바이브 코딩하지 않고도 나만의 워크플로를 꾸리세요. 클로즈드 소스든 오픈 소스든, 멋진 연구소와 개발자의 장점을 모두 누리세요."]],
      "lead": "SwB이 내가 쓰는 앱들 사이에서 메시지와 답장을 전달합니다."
    },
    "deployment": {
      "title": "원하는 곳에서 SwB 실행",
      "local": "내 컴퓨터",
      "localGuide": "설치 가이드",
      "server": "내 서버",
      "serverGuide": "Compose 가이드",
      "cloud": "클라우드",
      "cloudGuide": "배포 가이드",
      "freePlan": "무료",
      "start": "단계별로 SwB 배포하기"
    },
  },
  ja: {
    "docs": "ドキュメント",
    "about": "SwB について",
    "license": "Apache-2.0",
    "install": "uvx swb.one up",
    "setupWithAgent": "エージェントでセットアップ",
    "copy": "コピー",
    "copied": "コピーしました",
    "copyError": "コマンドを選択してコピーしてください",
    "openSource": "Apache-2.0 ライセンスの無料オープンソース",
    "boardAlt": "SwB がアプリをつなぎます",
    "boardHint": "アプリを選択してセットアップしてください。",
    "positioning": {
      "title": "エブリエージェント・エブリウェア・オール・アット・ワンス",
      intro: [["次の ADE ではありません。","今の ADE、オーケストレーター、CLI はそのまま使えます。SwB は公式にサポートされた方法で、それらを Claude、ChatGPT、Grok Bot、Muse などにリアルタイムでつなぎます。MCP、定期トリガー、Webhook が大好きです。自分のツールも好きな方法で SwB に接続できます。"],["ロックインはゼロ。","チャットもプロジェクトも今の場所に残ります。すべての部分が互いに連携します。"],["全部選べます。","自分でインターフェースをノリで作らなくても、自分のワークフローを組み立てられます。クローズドソースでもオープンソースでも、素晴らしいラボや開発者の最良のものを活かせます。"]],
      "lead": "SwB は、普段使うアプリの間でメッセージと返信を受け渡します。"
    },
    "deployment": {
      "title": "SwB を好きな場所で実行",
      "local": "自分のパソコン",
      "localGuide": "インストール",
      "server": "自分のサーバー",
      "serverGuide": "Compose ガイド",
      "cloud": "クラウド",
      "cloudGuide": "デプロイガイド",
      "freePlan": "無料",
      "start": "手順に沿って SwB をデプロイする"
    },
  },
};
