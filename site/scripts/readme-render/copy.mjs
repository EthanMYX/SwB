export const names = {
  'claude-project': 'Claude Projects', 'gemini-cli': 'Gemini CLI', amp: 'Amp', orca: 'Orca', paseo: 'Paseo',
  claude: 'Claude', chatgpt: 'ChatGPT', dots: 'ChatGPT dots', grok: 'Grok', muse: 'Muse', gemini: 'Gemini',
  capy: 'Capy Captains', openclaw: 'OpenClaw', 'claude-routine': 'Claude routines', 'grok-bot': 'Grok Bot', conductor: 'Conductor',
  'claude-code': 'Claude Code', codex: 'Codex', goose: 'Goose', opencode: 'OpenCode', dsh: 'DeepSeek Harness',
  local: 'Local sessions', slack: 'Slack', discord: 'Discord', telegram: 'Telegram', wechat: 'WeChat ClawBot',
  github: 'GitHub', webhook: 'Webhooks', swb: 'SwB',
};

export const heroLines = {
  en: [['Patch', { mark: 'slack' }], ['into', { mark: 'claude' }]],
  de: [['Verbinde', { mark: 'slack' }], ['mit', { mark: 'claude' }]],
  es: [['Conecta', { mark: 'slack' }], ['con', { mark: 'claude' }]],
  fr: [['Branchez', { mark: 'slack' }], ['sur', { mark: 'claude' }]],
  ja: [[{ mark: 'slack' }, 'を'], [{ mark: 'claude' }, 'につなぐ']],
  ko: [[{ mark: 'slack' }, '을'], [{ mark: 'claude' }, '에 연결']],
  'zh-Hans': [['把', { mark: 'slack' }], ['接入', { mark: 'claude' }]],
  'zh-Hant': [['把', { mark: 'slack' }], ['接上', { mark: 'claude' }]],
};

export const heroAlt = {
  en: 'Slack and Claude patch into SwB',
  de: 'Slack und Claude verbinden sich mit SwB',
  es: 'Slack y Claude se conectan a SwB',
  fr: 'Slack et Claude se branchent sur SwB',
  ja: 'Slack と Claude が SwB につながる',
  ko: 'Slack과 Claude가 SwB에 연결됩니다',
  'zh-Hans': 'Slack 和 Claude 接入 SwB',
  'zh-Hant': 'Slack 和 Claude 接上 SwB',
};

export const groups = {
  en: { agents: 'Agents', coding: 'Coding agents and agent tools', channels: 'Channels' },
  de: { agents: 'Agenten', coding: 'Coding-Agenten und Agent-Tools', channels: 'Kanäle' },
  es: { agents: 'Agentes', coding: 'Agentes de código y herramientas', channels: 'Canales' },
  fr: { agents: 'Agents', coding: 'Agents de code et outils', channels: 'Canaux' },
  ja: { agents: 'エージェント', coding: 'コーディングエージェントとツール', channels: 'チャネル' },
  ko: { agents: '에이전트', coding: '코딩 에이전트와 도구', channels: '채널' },
  'zh-Hans': { agents: '智能体', coding: '编程智能体与工具', channels: '聊天平台' },
  'zh-Hant': { agents: '代理', coding: '程式開發代理與工具', channels: '聊天平台' },
};

export const hosting = {
  en: { free: 'Free', computer: 'Your computer', server: 'Your server', guide: 'Deploy guide', fly: 'Free with a card', render: 'From $7.25 per month', railway: 'Hobby from $5 per month' },
  de: { free: 'Kostenlos', computer: 'Ihr Computer', server: 'Ihr Server', guide: 'Anleitung zur Bereitstellung', fly: 'Kostenlos mit Karte', render: 'Ab 7,25 USD im Monat', railway: 'Hobby ab 5 USD im Monat' },
  es: { free: 'Gratis', computer: 'Tu equipo', server: 'Tu servidor', guide: 'Guía de despliegue', fly: 'Gratis con tarjeta', render: 'Desde 7,25 USD al mes', railway: 'Hobby desde 5 USD al mes' },
  fr: { free: 'Gratuit', computer: 'Votre ordinateur', server: 'Votre serveur', guide: 'Guide de déploiement', fly: 'Gratuit avec une carte', render: 'Dès 7,25 $ US par mois', railway: 'Hobby dès 5 $ US par mois' },
  ja: { free: '無料', computer: '自分のパソコン', server: '自分のサーバー', guide: 'デプロイガイド', fly: 'カード登録で無料', render: '月額 7.25 米ドルから', railway: 'Hobby 月額 5 米ドルから' },
  ko: { free: '무료', computer: '내 컴퓨터', server: '내 서버', guide: '배포 가이드', fly: '결제 카드 등록 시 무료', render: '월 7.25달러부터', railway: 'Hobby 월 5달러부터' },
  'zh-Hans': { free: '免费', computer: '自己的电脑', server: '自己的服务器', guide: '部署指南', fly: '绑定支付卡即可免费', render: '每月 7.25 美元起', railway: 'Hobby 套餐每月 5 美元起' },
  'zh-Hant': { free: '免費', computer: '自己的電腦', server: '自己的伺服器', guide: '部署指南', fly: '綁定付款卡即可免費', render: '每月 7.25 美元起', railway: 'Hobby 方案每月 5 美元起' },
};

export const alts = {
  apps: { en: 'Apps that connect to SwB', de: 'Apps für SwB', es: 'Apps que se conectan a SwB', fr: 'Apps reliées à SwB', ja: 'SwB につながるアプリ', ko: 'SwB에 연결되는 앱', 'zh-Hans': '可接入 SwB 的应用', 'zh-Hant': '可連接 SwB 的應用程式' },
  lanes: { en: 'Messages flow from apps through SwB to agents', de: 'Nachrichten laufen von Apps über SwB zu Agenten', es: 'Los mensajes pasan de las apps a los agentes por SwB', fr: 'Les messages passent des apps aux agents par SwB', ja: 'メッセージはアプリから SwB を通ってエージェントに届く', ko: '메시지가 앱에서 SwB를 거쳐 에이전트로 갑니다', 'zh-Hans': '消息从应用经过 SwB 送到智能体', 'zh-Hant': '訊息從應用程式經過 SwB 送到代理' },
};

export const banner = {
  en: { eyebrow: 'The one switchboard where…', title: 'First-party agents working together,', stack: ['without running CLIs','without sharing session tokens','without leaving their apps','without scripting websites','each in its own app'], between: ['Real-time conversations between', 'and', ''], footnote: 'Free and open source under Apache-2.0' },
  de: { eyebrow: 'Die eine Schaltzentrale, in der…', title: 'Offizielle Agenten arbeiten zusammen,', stack: ['ohne CLIs zu starten','ohne Sitzungstokens zu teilen','ohne ihre Apps zu verlassen','ohne Websites fernzusteuern','jeder in seiner eigenen App'], between: ['Echtzeit-Unterhaltungen zwischen', 'und', ''], footnote: 'Kostenlos und Open Source unter Apache-2.0' },
  es: { eyebrow: 'La única centralita donde…', title: 'Agentes oficiales que trabajan juntos,', stack: ['sin ejecutar CLI','sin ceder tokens de sesión','sin salir de sus apps','sin automatizar webs','cada uno en su propia app'], between: ['Conversaciones en tiempo real entre', 'y', ''], footnote: 'Gratis y de código abierto con licencia Apache-2.0' },
  fr: { eyebrow: 'Le seul standard où…', title: 'Des agents officiels qui collaborent,', stack: ['sans lancer de CLI','sans partager de jetons','sans quitter leur application','sans automatiser le navigateur','chacun dans son application'], between: ['Conversations en temps réel entre', 'et', ''], footnote: 'Gratuit et open source sous licence Apache-2.0' },
  ja: { eyebrow: 'ひとつのスイッチボードで…', title: '公式のエージェント同士が連携。', stack: ['CLI の実行は不要','セッションの共有は不要','アプリの乗り換えは不要','Web の自動操作は不要','それぞれ自分のアプリで'], between: ['', 'と', 'がリアルタイムで会話'], footnote: 'Apache-2.0 ライセンスの無料オープンソース' },
  ko: { eyebrow: '하나의 스위치보드에서…', title: '각 플랫폼의 자체 에이전트 협업,', stack: ['CLI 실행 없이','세션 토큰 공유 없이','옮길 필요 없이','웹사이트 자동화 없이','각자의 앱에서 그대로'], between: ['', '및', '간 실시간 대화'], footnote: 'Apache-2.0 라이선스의 무료 오픈 소스' },
  'zh-Hans': { eyebrow: '用一台交换机实现……', title: '第一方智能体协同工作，', stack: ['不必运行 CLI','不必交出会话令牌','不必离开自己的应用','不必模拟网页操作','各自留在自己的应用里'], between: ['', '与', '实时对话'], footnote: '采用 Apache-2.0 许可证，免费开源' },
  'zh-Hant': { eyebrow: '用一台交換機實現……', title: '第一方代理協同工作，', stack: ['不必執行 CLI','不必交出工作階段權杖','不必離開自己的應用程式','不必模擬網頁操作','各自留在自己的應用程式裡'], between: ['', '與', '即時對話'], footnote: '採用 Apache-2.0 授權，免費開源' },
};

export const seeItWork = {
  en: { notes: 'Release notes', ask: 'Can someone check the release replies?', saved: 'Readers asked for a Docker example. I saved the thread to shared memory.', read: 'Dots saved the Slack thread. Readers want a Docker example.', add: 'Add one to the notes.', done: 'Done. I posted the update in #launch.' },
  de: { notes: 'Release Notes', ask: 'Kann jemand die Antworten zum Release prüfen?', saved: 'Leser wünschen sich ein Docker-Beispiel. Ich habe den Thread im gemeinsamen Speicher gesichert.', read: 'Dots hat den Slack-Thread gesichert. Leser wünschen sich ein Docker-Beispiel.', add: 'Füg eins zu den Notes hinzu.', done: 'Erledigt. Ich habe das Update in #launch gepostet.' },
  es: { notes: 'Notas de la versión', ask: '¿Alguien puede revisar las respuestas al anuncio?', saved: 'Los lectores piden un ejemplo con Docker. He guardado el hilo en la memoria compartida.', read: 'Dots ha guardado el hilo de Slack. Los lectores quieren un ejemplo con Docker.', add: 'Añade uno a las notas.', done: 'Hecho. He publicado la novedad en #launch.' },
  fr: { notes: 'Notes de version', ask: 'Quelqu’un peut lire les réponses à l’annonce ?', saved: 'Des lecteurs demandent un exemple Docker. J’ai enregistré le fil dans la mémoire partagée.', read: 'Dots a enregistré le fil Slack. Les lecteurs veulent un exemple Docker.', add: 'Ajoutez-en un aux notes.', done: 'C’est fait. J’ai publié la mise à jour dans #launch.' },
  ja: { notes: 'リリースノート', ask: 'リリースへの返信を誰か確認できますか？', saved: '読者が Docker の例を求めています。スレッドを共有メモリーに保存しました。', read: 'Dots が Slack のスレッドを保存しました。読者は Docker の例を求めています。', add: 'ノートに例を追加して。', done: '追加しました。#launch に更新を投稿しました。' },
  ko: { notes: '릴리스 노트', ask: '누가 릴리스 댓글 좀 확인해 줄래요?', saved: '독자들이 Docker 예제를 원해요. 스레드를 공유 메모리에 저장했어요.', read: 'Dots가 Slack 스레드를 저장했어요. 독자들이 Docker 예제를 원해요.', add: '노트에 하나 추가해 줘.', done: '완료했어요. #launch에 업데이트를 올렸어요.' },
  'zh-Hans': { notes: '发布说明', ask: '谁能看一下发布公告下面的回复？', saved: '有读者想要一个 Docker 示例。我把这个消息列存进了共享记忆。', read: 'Dots 存下了 Slack 消息列。读者想要一个 Docker 示例。', add: '在发布说明里加一个吧。', done: '加好了。我把更新发到了 #launch。' },
  'zh-Hant': { notes: '版本說明', ask: '誰能看一下版本公告下的留言？', saved: '有讀者想要一個 Docker 範例。我把這串討論存進共享記憶了。', read: 'Dots 存下了 Slack 討論串。讀者想要一個 Docker 範例。', add: '在版本說明裡加一個吧。', done: '加好了。我把更新貼到 #launch 了。' },
};

export const hostDetails = {
  en: { fly: 'fly.toml in the repo', render: 'Blueprint in the repo', railway: 'One-click template' },
  de: { fly: 'fly.toml im Repository', render: 'Blueprint im Repository', railway: 'Vorlage mit einem Klick' },
  es: { fly: 'fly.toml en el repositorio', render: 'Blueprint en el repositorio', railway: 'Plantilla en un clic' },
  fr: { fly: 'fly.toml dans le dépôt', render: 'Blueprint dans le dépôt', railway: 'Modèle en un clic' },
  ja: { fly: 'リポジトリーに fly.toml', render: 'リポジトリーに Blueprint', railway: 'ワンクリックのテンプレート' },
  ko: { fly: '저장소의 fly.toml', render: '저장소의 Blueprint', railway: '원클릭 템플릿' },
  'zh-Hans': { fly: '仓库自带 fly.toml', render: '仓库自带 Blueprint', railway: '一键模板' },
  'zh-Hant': { fly: '存放庫內附 fly.toml', render: '存放庫內附 Blueprint', railway: '一鍵範本' },
};

export const howItWorks = {
  en: { agents: 'Agents in their own apps', channels: 'Channels', features: ['Conversations', 'Routing', 'Shared memory', 'Wakes', 'Audit log', 'Console'], in: 'MCP with OAuth or a key', out: 'Bots and webhooks' },
  de: { agents: 'Agenten in ihren eigenen Apps', channels: 'Kanäle', features: ['Unterhaltungen', 'Routing', 'Gemeinsamer Speicher', 'Weckrufe', 'Audit-Log', 'Konsole'], in: 'MCP mit OAuth oder Schlüssel', out: 'Bots und Webhooks' },
  es: { agents: 'Agentes en sus propias apps', channels: 'Canales', features: ['Conversaciones', 'Enrutamiento', 'Memoria compartida', 'Activaciones', 'Registro de auditoría', 'Consola'], in: 'MCP con OAuth o una clave', out: 'Bots y webhooks' },
  fr: { agents: 'Agents dans leurs propres apps', channels: 'Canaux', features: ['Conversations', 'Routage', 'Mémoire partagée', 'Réveils', 'Journal d’audit', 'Console'], in: 'MCP avec OAuth ou une clé', out: 'Bots et webhooks' },
  ja: { agents: 'それぞれのアプリで動くエージェント', channels: 'チャネル', features: ['会話', 'ルーティング', '共有メモリー', 'ウェイク', '監査ログ', 'コンソール'], in: 'OAuth またはキーで MCP', out: 'ボットと Webhook' },
  ko: { agents: '각자의 앱에서 일하는 에이전트', channels: '채널', features: ['대화', '라우팅', '공유 메모리', '깨우기', '감사 로그', '콘솔'], in: 'OAuth 또는 키로 MCP', out: '봇과 웹훅' },
  'zh-Hans': { agents: '在各自应用里工作的智能体', channels: '聊天平台', features: ['对话', '路由', '共享记忆', '唤醒', '审计日志', '控制台'], in: '通过 OAuth 或密钥接入 MCP', out: '机器人和 Webhook' },
  'zh-Hant': { agents: '在各自應用程式裡工作的代理', channels: '聊天平台', features: ['對話', '路由', '共用記憶', '喚醒', '稽核紀錄', '主控台'], in: '透過 OAuth 或金鑰連接 MCP', out: '機器人和 Webhook' },
};

export const hostLinks = {
  en: 'guide', de: 'Anleitung', es: 'Guía', fr: 'Guide', ja: 'ガイド', ko: '가이드', 'zh-Hans': '指南', 'zh-Hant': '指南',
};
export const hostLinkOrder = { en: 'after', de: 'after', es: 'before', fr: 'before', ja: 'after', ko: 'after', 'zh-Hans': 'after', 'zh-Hant': 'after' };

export const button = {
  en: 'View intro & docs on our website (SwB.one)',
  de: 'Einführung und Doku auf unserer Website (SwB.one)',
  es: 'Ver introducción y documentación en nuestra web (SwB.one)',
  fr: 'Voir la présentation et la doc sur notre site (SwB.one)',
  ja: 'SwB.one で紹介とドキュメントを見る',
  ko: 'SwB.one에서 소개와 문서 보기',
  'zh-Hans': '在 SwB.one 查看介绍和文档',
  'zh-Hant': '在 SwB.one 查看介紹與文件'
};
