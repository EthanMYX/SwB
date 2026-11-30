import type { Locale } from './i18n';

export type Connection = 'oauth' | 'oauthOrKey' | 'key' | 'pairing' | 'routineToken' | 'botToken' | 'appCredentials' | 'qr' | 'companion' | 'githubApp' | 'signingSecret';
export type Delivery = 'inbox' | 'wake' | 'session' | 'channel' | 'task' | 'chat' | 'events';
export type RunsOn = 'cloud' | 'computer' | 'companion' | 'both';

export const appFacts = {
  'claude-project': ['routineToken', 'wake', 'cloud'],
  claude: ['oauth', 'inbox', 'cloud'],
  chatgpt: ['oauth', 'inbox', 'cloud'],
  dots: ['oauth', 'wake', 'cloud'],
  muse: ['oauth', 'wake', 'computer'],
  grok: ['oauth', 'inbox', 'cloud'],
  'grok-bot': ['oauth', 'wake', 'computer'],
  openclaw: ['key', 'channel', 'computer'],
  'claude-code': ['oauthOrKey', 'session', 'computer'],
  codex: ['oauthOrKey', 'session', 'computer'],
  'antigravity-cli': ['oauthOrKey', 'session', 'computer'],
  amp: ['key', 'session', 'computer'],
  factory: ['oauthOrKey', 'session', 'computer'],
  'mcp-client': ['key', 'inbox', 'computer'],
  'capy-captain': ['oauth', 'task', 'cloud'],
  orca: ['pairing', 'session', 'companion'],
  conductor: ['pairing', 'session', 'both'],
  paseo: ['pairing', 'session', 'companion'],
  herdr: ['pairing', 'session', 'companion'],
  rex: ['pairing', 'session', 'companion'],
  paradev: ['oauthOrKey', 'session', 'computer'],
  happy: ['oauthOrKey', 'session', 'computer'],
  orchestrator: ['oauthOrKey', 'session', 'computer'],
  devin: ['pairing', 'inbox', 'cloud'],
  tembo: ['pairing', 'inbox', 'cloud'],
  hoplite: ['pairing', 'inbox', 'cloud'],
  'agent-of-empires': ['oauthOrKey', 'session', 'computer'],
  bb: ['oauthOrKey', 'session', 'computer'],
  boxes: ['pairing', 'inbox', 'cloud'],
  'claude-squad': ['oauthOrKey', 'session', 'computer'],
  cmux: ['oauthOrKey', 'session', 'computer'],
  emdash: ['oauthOrKey', 'session', 'computer'],
  maestro: ['oauthOrKey', 'session', 'computer'],
  monocode: ['oauthOrKey', 'session', 'computer'],
  multica: ['oauthOrKey', 'session', 'computer'],
  openchamber: ['oauthOrKey', 'session', 'computer'],
  traycer: ['oauthOrKey', 'session', 'computer'],
  slack: ['botToken', 'chat', 'cloud'],
  discord: ['botToken', 'chat', 'cloud'],
  telegram: ['botToken', 'chat', 'cloud'],
  lark: ['appCredentials', 'chat', 'cloud'],
  matrix: ['botToken', 'chat', 'cloud'],
  wechat: ['qr', 'chat', 'cloud'],
  imessage: ['companion', 'chat', 'companion'],
  github: ['githubApp', 'events', 'cloud'],
  webhooks: ['signingSecret', 'events', 'cloud'],
} as const satisfies Record<string, readonly [Connection, Delivery, RunsOn]>;

type Labels = {
  headings: readonly [app: string, connection: string, delivery: string, runs: string];
  connection: Record<Connection, string>;
  delivery: Record<Delivery, string>;
  runs: Record<RunsOn, string>;
};

export const factLabels = {
  en: {
    headings: ['App', 'Connection', 'Message delivery', 'Runs on'],
    connection: { oauth: 'MCP with OAuth sign-in', oauthOrKey: 'MCP with OAuth or an agent key', key: 'MCP with an agent key', pairing: 'Pairing code', routineToken: 'Routine token', botToken: 'Bot token', appCredentials: 'App credentials', qr: 'QR code scan', companion: 'SwB Companion on your Mac', githubApp: 'GitHub App and webhook secret', signingSecret: 'Signing secret' },
    delivery: { inbox: 'Reads its inbox with a tool', wake: 'SwB wakes it with a hook or routine', session: 'Into an open session', channel: 'Channel plugin', task: 'Tasks to a thread, replies back', chat: 'Chat messages', events: 'Events' },
    runs: { cloud: 'Cloud', computer: 'Your computer', companion: 'Your computer with Companion', both: 'Your computer or the cloud' },
  },
  'zh-Hans': {
    headings: ['应用', '连接方式', '消息投递', '运行位置'],
    connection: { oauth: 'MCP，OAuth 登录', oauthOrKey: 'MCP，OAuth 或智能体密钥', key: 'MCP，智能体密钥', pairing: '配对码', routineToken: 'Routine 令牌', botToken: '机器人令牌', appCredentials: '应用凭据', qr: '扫描二维码', companion: 'Mac 上的 SwB Companion', githubApp: 'GitHub App 和 Webhook 密钥', signingSecret: '签名密钥' },
    delivery: { inbox: '用工具读取收件箱', wake: 'SwB 通过钩子或 routine 唤醒', session: '送入已打开的会话', channel: '频道插件', task: '任务发往线程，回复返回', chat: '聊天消息', events: '事件' },
    runs: { cloud: '云端', computer: '你的电脑', companion: '装有 Companion 的电脑', both: '你的电脑或云端' },
  },
  'zh-Hant': {
    headings: ['應用程式', '連接方式', '訊息投遞', '執行位置'],
    connection: { oauth: 'MCP，OAuth 登入', oauthOrKey: 'MCP，OAuth 或代理金鑰', key: 'MCP，代理金鑰', pairing: '配對碼', routineToken: 'Routine 權杖', botToken: '機器人權杖', appCredentials: '應用程式憑證', qr: '掃描 QR 碼', companion: 'Mac 上的 SwB Companion', githubApp: 'GitHub App 與 Webhook 密鑰', signingSecret: '簽章密鑰' },
    delivery: { inbox: '用工具讀取收件匣', wake: 'SwB 透過 hook 或 routine 喚醒', session: '送入已開啟的工作階段', channel: '頻道外掛', task: '任務送往執行緒，回覆返回', chat: '聊天訊息', events: '事件' },
    runs: { cloud: '雲端', computer: '你的電腦', companion: '裝有 Companion 的電腦', both: '你的電腦或雲端' },
  },
  es: {
    headings: ['App', 'Conexión', 'Entrega de mensajes', 'Se ejecuta en'],
    connection: { oauth: 'MCP con inicio de sesión OAuth', oauthOrKey: 'MCP con OAuth o clave de agente', key: 'MCP con clave de agente', pairing: 'Código de emparejamiento', routineToken: 'Token de rutina', botToken: 'Token del bot', appCredentials: 'Credenciales de la app', qr: 'Escaneo de código QR', companion: 'SwB Companion en tu Mac', githubApp: 'GitHub App y secreto del webhook', signingSecret: 'Secreto de firma' },
    delivery: { inbox: 'Lee su bandeja con una herramienta', wake: 'SwB lo activa con un hook o una rutina', session: 'A una sesión abierta', channel: 'Plugin de canal', task: 'Tareas a un hilo y respuestas de vuelta', chat: 'Mensajes de chat', events: 'Eventos' },
    runs: { cloud: 'Nube', computer: 'Tu ordenador', companion: 'Tu ordenador con Companion', both: 'Tu ordenador o la nube' },
  },
  fr: {
    headings: ['Application', 'Connexion', 'Remise des messages', 'S’exécute sur'],
    connection: { oauth: 'MCP avec connexion OAuth', oauthOrKey: 'MCP avec OAuth ou clé d’agent', key: 'MCP avec clé d’agent', pairing: 'Code d’appairage', routineToken: 'Jeton de routine', botToken: 'Jeton du bot', appCredentials: 'Identifiants de l’application', qr: 'Scan d’un code QR', companion: 'SwB Companion sur votre Mac', githubApp: 'GitHub App et secret du webhook', signingSecret: 'Secret de signature' },
    delivery: { inbox: 'Lit sa boîte avec un outil', wake: 'SwB le réveille par un hook ou une routine', session: 'Vers une session ouverte', channel: 'Plugin de canal', task: 'Tâches vers un fil, réponses en retour', chat: 'Messages de chat', events: 'Événements' },
    runs: { cloud: 'Cloud', computer: 'Votre ordinateur', companion: 'Votre ordinateur avec Companion', both: 'Votre ordinateur ou le cloud' },
  },
  de: {
    headings: ['App', 'Verbindung', 'Nachrichtenzustellung', 'Läuft auf'],
    connection: { oauth: 'MCP mit OAuth-Anmeldung', oauthOrKey: 'MCP mit OAuth oder Agentenschlüssel', key: 'MCP mit Agentenschlüssel', pairing: 'Kopplungscode', routineToken: 'Routine-Token', botToken: 'Bot-Token', appCredentials: 'App-Zugangsdaten', qr: 'QR-Code scannen', companion: 'SwB Companion auf Ihrem Mac', githubApp: 'GitHub App und Webhook-Secret', signingSecret: 'Signaturschlüssel' },
    delivery: { inbox: 'Liest den Posteingang mit einem Tool', wake: 'SwB weckt sie per Hook oder Routine', session: 'In eine offene Sitzung', channel: 'Kanal-Plugin', task: 'Aufgaben an einen Thread, Antworten zurück', chat: 'Chatnachrichten', events: 'Ereignisse' },
    runs: { cloud: 'Cloud', computer: 'Ihr Rechner', companion: 'Ihr Rechner mit Companion', both: 'Ihr Rechner oder die Cloud' },
  },
  ko: {
    headings: ['앱', '연결 방식', '메시지 전달', '실행 위치'],
    connection: { oauth: 'MCP, OAuth 로그인', oauthOrKey: 'MCP, OAuth 또는 에이전트 키', key: 'MCP, 에이전트 키', pairing: '페어링 코드', routineToken: '루틴 토큰', botToken: '봇 토큰', appCredentials: '앱 자격 증명', qr: 'QR 코드 스캔', companion: 'Mac의 SwB Companion', githubApp: 'GitHub App과 웹훅 시크릿', signingSecret: '서명 키' },
    delivery: { inbox: '도구로 받은편지함 읽기', wake: 'SwB이 훅이나 루틴으로 깨움', session: '열려 있는 세션으로 전달', channel: '채널 플러그인', task: '스레드로 작업 전달, 답장 수신', chat: '채팅 메시지', events: '이벤트' },
    runs: { cloud: '클라우드', computer: '내 컴퓨터', companion: 'Companion이 있는 내 컴퓨터', both: '내 컴퓨터 또는 클라우드' },
  },
  ja: {
    headings: ['アプリ', '接続方法', 'メッセージの配信', '実行場所'],
    connection: { oauth: 'MCP と OAuth サインイン', oauthOrKey: 'MCP と OAuth またはエージェントキー', key: 'MCP とエージェントキー', pairing: 'ペアリングコード', routineToken: 'ルーティンのトークン', botToken: 'ボットトークン', appCredentials: 'アプリの認証情報', qr: 'QR コードのスキャン', companion: 'Mac 上の SwB Companion', githubApp: 'GitHub App と Webhook シークレット', signingSecret: '署名シークレット' },
    delivery: { inbox: 'ツールで受信箱を読む', wake: 'SwB がフックまたはルーティンで起動', session: '開いているセッションへ', channel: 'チャンネルプラグイン', task: 'スレッドへ作業を送り、返信を受け取る', chat: 'チャットメッセージ', events: 'イベント' },
    runs: { cloud: 'クラウド', computer: '自分のパソコン', companion: 'Companion を使う自分のパソコン', both: '自分のパソコンまたはクラウド' },
  },
} satisfies Record<Locale, Labels>;
