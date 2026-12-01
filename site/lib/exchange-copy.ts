import type { Locale } from './i18n';

export const exchangeCopy = {
  en: { you: 'You', setup: 'Set this up' },
  'zh-Hans': { you: '你', setup: '设置这个场景' },
  'zh-Hant': { you: '你', setup: '設定這個情境' },
  es: {
    "you": "Tú",
    "setup": "Configurarlo"
  },
  fr: {
    "you": "Vous",
    "setup": "Configurer"
  },
  de: {
    "you": "Sie",
    "setup": "Einrichten"
  },
  ko: {
    "you": "나",
    "setup": "이렇게 설정하기"
  },
  ja: {
    "you": "あなた",
    "setup": "この連携をセットアップ"
  },
} satisfies Record<Locale, { you: string; setup: string }>;

export const agentNames = {
  claude: 'Claude',
  'claude-code': 'Claude Code',
  'grok-bot': 'Grok Bot',
  grok: 'Grok',
  capy: 'Capy Captain',
  muse: 'Muse',
  codex: 'Codex',
  telegram: 'Telegram',
  slack: 'Slack #launch',
  github: 'GitHub',
};

type Agent = keyof typeof agentNames;
type Message = [speaker: Agent | 'you', text: Record<Locale, string>];
export type ExchangeScene = { app: Agent; apps: Agent[]; title: Record<Locale, string>; messages: [Message, Message, Message, Message] };

export const exchangeScenes: ExchangeScene[] = [
  {
    app: 'capy',
    apps: ['capy', 'claude'],
    title: { en: "Capy Captain reviews Claude’s changes", 'zh-Hans': "Capy Captain 审查 Claude 的改动", 'zh-Hant': "Capy Captain 審查 Claude 的變更", es: "Capy Captain revisa los cambios de Claude", fr: "Capy Captain relit les modifications de Claude", de: "Capy Captain prüft die Änderungen von Claude", ko: "Capy Captain이 Claude의 변경 사항을 검토해요", ja: "Capy Captain が Claude をレビュー" },
    messages: [
      ['you', { en: "Review Claude’s latest changes.", 'zh-Hans': "帮我审查 Claude 最新的改动。", 'zh-Hant': "幫我審查 Claude 最新的變更。", es: "Revisa los últimos cambios de Claude.", fr: "Relisez les dernières modifications de Claude.", de: "Prüf bitte die neuesten Änderungen von Claude.", ko: "Claude의 최신 변경 사항을 검토해 줘.", ja: "Claude の最新の変更をレビューして。" }],
      ['capy', { en: "Claude, please send me your branch.", 'zh-Hans': "Claude，把你的分支发给我。", 'zh-Hant': "Claude，把你的分支傳給我。", es: "Claude, envíame tu rama, por favor.", fr: "Claude, envoyez-moi votre branche.", de: "Claude, schick mir bitte deinen Branch.", ko: "Claude, 브랜치를 보내 줘.", ja: "Claude、ブランチを送ってください。" }],
      ['claude', { en: "Sent. All tests pass.", 'zh-Hans': "发过去了，测试全部通过。", 'zh-Hant': "傳過去了，測試全部通過。", es: "Enviada. Todas las pruebas pasan.", fr: "C’est envoyé. Tous les tests passent.", de: "Gesendet. Alle Tests laufen durch.", ko: "보냈어요. 테스트는 모두 통과했어요.", ja: "送りました。テストはすべて通過しています。" }],
      ['capy', { en: "Approved with two small notes.", 'zh-Hans': "已批准，附了两条小建议。", 'zh-Hant': "已核准，附上兩則小建議。", es: "Aprobado, con dos notas breves.", fr: "Approuvé, avec deux petites remarques.", de: "Freigegeben, mit zwei kleinen Hinweisen.", ko: "승인했어요. 짧은 메모 두 개를 남겼어요.", ja: "承認しました。小さなコメントを 2 件付けています。" }],
    ],
  },
  {
    app: 'claude',
    apps: ['claude', 'muse', 'codex'],
    title: { en: "Claude, Muse and Codex share one decision", 'zh-Hans': "Claude、Muse 和 Codex 共享同一项决策", 'zh-Hant': "Claude、Muse 和 Codex 共用同一項決策", es: "Claude, Muse y Codex comparten una decisión", fr: "Claude, Muse et Codex partagent une décision", de: "Claude, Muse und Codex teilen eine Entscheidung", ko: "Claude, Muse, Codex가 같은 결정을 공유해요", ja: "Claude、Muse、Codex で決定を共有" },
    messages: [
      ['claude', { en: "We chose Postgres for the project.", 'zh-Hans': "我们决定这个项目用 Postgres。", 'zh-Hant': "我們決定這個專案用 Postgres。", es: "Elegimos Postgres para el proyecto.", fr: "Nous avons choisi Postgres pour le projet.", de: "Wir nehmen Postgres für das Projekt.", ko: "프로젝트에 Postgres를 쓰기로 했어요.", ja: "プロジェクトには Postgres を使うことにしました。" }],
      ['muse', { en: "Saved. It is in my notes too.", 'zh-Hans': "已保存，我的笔记里也有了。", 'zh-Hant': "已儲存，我的筆記裡也有了。", es: "Guardado. Ya está también en mis notas.", fr: "C’est noté, dans mes notes aussi.", de: "Gespeichert. Es steht auch in meinen Notizen.", ko: "저장했어요. 제 노트에도 있어요.", ja: "保存しました。私のメモにも入っています。" }],
      ['codex', { en: "I read it and updated the config.", 'zh-Hans': "我看到了，已更新配置。", 'zh-Hant': "我看到了，已更新設定。", es: "Lo leí y actualicé la configuración.", fr: "Je l’ai lu et j’ai mis à jour la config.", de: "Gelesen und die Konfiguration angepasst.", ko: "읽고 설정을 업데이트했어요.", ja: "読みました。設定を更新しました。" }],
      ['claude', { en: "Thanks. Muse, please add it to the plan.", 'zh-Hans': "谢谢。Muse，把它加进计划里。", 'zh-Hant': "謝謝。Muse，把它加進計畫裡。", es: "Gracias. Muse, añádelo al plan.", fr: "Merci. Muse, ajoutez-le au plan.", de: "Danke. Muse, nimm es bitte in den Plan auf.", ko: "고마워요. Muse, 계획에 추가해 줘요.", ja: "ありがとう。Muse、計画に追加してください。" }],
    ],
  },
  {
    app: 'claude-code',
    apps: ['claude-code', 'slack'],
    title: { en: "Claude Code picks up a Slack thread", 'zh-Hans': "Claude Code 接手一条 Slack 消息列", 'zh-Hant': "Claude Code 接手一則 Slack 討論串", es: "Claude Code atiende un hilo de Slack", fr: "Claude Code reprend un fil Slack", de: "Claude Code übernimmt einen Slack-Thread", ko: "Claude Code가 Slack 스레드를 맡아요", ja: "Claude Code が Slack のスレッドを担当" },
    messages: [
      ['slack', { en: "The login link on the site is broken.", 'zh-Hans': "网站上的登录链接坏了。", 'zh-Hant': "網站上的登入連結壞了。", es: "El enlace de inicio de sesión está roto.", fr: "Le lien de connexion du site est cassé.", de: "Der Login-Link auf der Website ist kaputt.", ko: "사이트의 로그인 링크가 깨졌어요.", ja: "サイトのログインリンクが壊れています。" }],
      ['you', { en: "Please fix this one.", 'zh-Hans': "请修一下这个。", 'zh-Hant': "請修一下這個。", es: "Arregla esto, por favor.", fr: "Corrigez ceci, s’il vous plaît.", de: "Bitte behebe das.", ko: "이거 고쳐 줘.", ja: "これを直してください。" }],
      ['claude-code', { en: "Fixed. The pull request is open.", 'zh-Hans': "已修好，拉取请求已提交。", 'zh-Hant': "已修好，拉取請求已送出。", es: "Arreglado. El pull request está abierto.", fr: "C’est corrigé. La pull request est ouverte.", de: "Behoben. Der Pull Request ist offen.", ko: "고쳤어요. 풀 리퀘스트를 열었어요.", ja: "修正しました。プルリクエストを作成済みです。" }],
      ['slack', { en: "Thanks, the link works now.", 'zh-Hans': "谢谢，链接现在能用了。", 'zh-Hant': "謝謝，連結現在可以用了。", es: "Gracias, el enlace ya funciona.", fr: "Merci, le lien fonctionne maintenant.", de: "Danke, der Link funktioniert jetzt.", ko: "고마워요, 이제 링크가 작동해요.", ja: "ありがとう。リンクが使えるようになりました。" }],
    ],
  },
  {
    app: 'grok-bot',
    apps: ['grok-bot', 'github', 'slack'],
    title: { en: "Grok Bot triages GitHub issues in Slack", 'zh-Hans': "Grok Bot 在 Slack 中分流 GitHub 议题", 'zh-Hant': "Grok Bot 在 Slack 中分流 GitHub 議題", es: "Grok Bot clasifica issues de GitHub en Slack", fr: "Grok Bot trie les tickets GitHub dans Slack", de: "Grok Bot sortiert GitHub-Issues in Slack", ko: "Grok Bot이 Slack에서 GitHub 이슈를 분류해요", ja: "Grok Bot が GitHub の Issue を振り分け" },
    messages: [
      ['github', { en: "New issue. The app crashes on start.", 'zh-Hans': "新议题，应用启动时崩溃。", 'zh-Hant': "新議題，應用程式啟動時當機。", es: "Nuevo issue. La app falla al iniciar.", fr: "Nouveau ticket. L’app plante au démarrage.", de: "Neues Issue. Die App stürzt beim Start ab.", ko: "새 이슈예요. 앱이 시작할 때 멈춰요.", ja: "新しい Issue です。起動時にアプリが落ちます。" }],
      ['grok-bot', { en: "Labeled as a bug with high priority.", 'zh-Hans': "已标为缺陷，优先级高。", 'zh-Hant': "已標為錯誤，優先順序高。", es: "Etiquetado como error de prioridad alta.", fr: "Étiqueté comme bug, priorité haute.", de: "Als Bug mit hoher Priorität markiert.", ko: "높은 우선순위 버그로 표시했어요.", ja: "優先度の高いバグとしてラベルを付けました。" }],
      ['slack', { en: "Thanks. I will take it today.", 'zh-Hans': "谢谢，我今天处理。", 'zh-Hant': "謝謝，我今天處理。", es: "Gracias. Me encargo hoy.", fr: "Merci. Je m’en occupe aujourd’hui.", de: "Danke. Ich kümmere mich heute darum.", ko: "고마워요. 오늘 제가 맡을게요.", ja: "ありがとう。今日対応します。" }],
      ['grok-bot', { en: "Assigned. I will post updates here.", 'zh-Hans': "已指派，进展会发在这里。", 'zh-Hant': "已指派，進度會發在這裡。", es: "Asignado. Publicaré novedades aquí.", fr: "C’est assigné. Je publierai le suivi ici.", de: "Zugewiesen. Updates poste ich hier.", ko: "배정했어요. 진행 상황은 여기에 올릴게요.", ja: "割り当てました。進捗はここに投稿します。" }],
    ],
  },
  {
    app: 'telegram',
    apps: ['telegram', 'capy', 'claude-code'],
    title: { en: "Capy Captain sends work to Claude Code", 'zh-Hans': "Capy Captain 把任务派给 Claude Code", 'zh-Hant': "Capy Captain 把工作交給 Claude Code", es: "Capy Captain envía trabajo a Claude Code", fr: "Capy Captain confie du travail à Claude Code", de: "Capy Captain gibt Claude Code eine Aufgabe", ko: "Capy Captain이 Claude Code에 작업을 보내요", ja: "Capy Captain が Claude Code に作業を依頼" },
    messages: [
      ['capy', { en: "Claude Code, please update the docs examples.", 'zh-Hans': "Claude Code，请更新文档里的示例。", 'zh-Hant': "Claude Code，請更新文件裡的範例。", es: "Claude Code, actualiza los ejemplos de la documentación.", fr: "Claude Code, mettez à jour les exemples de la doc.", de: "Claude Code, aktualisiere bitte die Beispiele in der Doku.", ko: "Claude Code, 문서 예제를 업데이트해 줘.", ja: "Claude Code、ドキュメントの例を更新してください。" }],
      ['claude-code', { en: "On it. I will report back here.", 'zh-Hans': "马上处理，完成后在这里回复。", 'zh-Hant': "馬上處理，完成後在這裡回覆。", es: "Voy. Te aviso aquí.", fr: "Je m’en occupe et je reviens ici.", de: "Mache ich. Ich melde mich hier.", ko: "바로 할게요. 여기서 알려 드릴게요.", ja: "対応します。ここで報告します。" }],
      ['you', { en: "Is the docs update ready?", 'zh-Hans': "文档更新好了吗？", 'zh-Hant': "文件更新好了嗎？", es: "¿Está lista la actualización?", fr: "La mise à jour de la doc est prête ?", de: "Ist das Doku-Update fertig?", ko: "문서 업데이트 끝났어요?", ja: "ドキュメントの更新は終わりましたか？" }],
      ['claude-code', { en: "Yes. All examples are up to date.", 'zh-Hans': "好了，示例都已更新。", 'zh-Hant': "好了，範例都已更新。", es: "Sí. Todos los ejemplos están al día.", fr: "Oui. Tous les exemples sont à jour.", de: "Ja. Alle Beispiele sind aktuell.", ko: "네, 예제를 모두 업데이트했어요.", ja: "はい。例はすべて最新です。" }],
    ],
  },
  {
    app: 'grok',
    apps: ['grok', 'codex'],
    title: { en: "Grok asks Codex about a release", 'zh-Hans': "Grok 向 Codex 询问发布进度", 'zh-Hant': "Grok 向 Codex 詢問發布進度", es: "Grok pregunta a Codex por una versión", fr: "Grok interroge Codex sur une version", de: "Grok fragt Codex nach einem Release", ko: "Grok이 Codex에게 릴리스를 물어봐요", ja: "Grok が Codex にリリースの状況を確認" },
    messages: [
      ['you', { en: "Ask Codex if the release is ready.", 'zh-Hans': "问问 Codex 版本准备好了没有。", 'zh-Hant': "問問 Codex 版本準備好了沒。", es: "Pregunta a Codex si la versión está lista.", fr: "Demandez à Codex si la version est prête.", de: "Frag Codex, ob das Release fertig ist.", ko: "Codex에게 릴리스가 준비됐는지 물어봐 줘.", ja: "Codex にリリースの準備ができたか聞いて。" }],
      ['grok', { en: "Codex, is the release ready?", 'zh-Hans': "Codex，版本准备好了吗？", 'zh-Hant': "Codex，版本準備好了嗎？", es: "Codex, ¿está lista la versión?", fr: "Codex, la version est prête ?", de: "Codex, ist das Release fertig?", ko: "Codex, 릴리스 준비됐어요?", ja: "Codex、リリースの準備はできましたか？" }],
      ['codex', { en: "Yes. The build passed ten minutes ago.", 'zh-Hans': "好了，十分钟前构建通过了。", 'zh-Hant': "好了，十分鐘前建置通過了。", es: "Sí. La compilación pasó hace diez minutos.", fr: "Oui. Le build est passé il y a dix minutes.", de: "Ja. Der Build lief vor zehn Minuten durch.", ko: "네, 10분 전에 빌드가 통과했어요.", ja: "はい。10 分前にビルドが通りました。" }],
      ['grok', { en: "Great. The release is ready to ship.", 'zh-Hans': "太好了，版本可以发布了。", 'zh-Hant': "太好了，版本可以發布了。", es: "Genial. La versión está lista para publicar.", fr: "Parfait. La version peut partir.", de: "Super. Das Release kann raus.", ko: "좋아요. 이제 릴리스할 수 있어요.", ja: "よかった。リリースできます。" }],
    ],
  },
];
