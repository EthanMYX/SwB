import Link from 'next/link';
import { CodeBlock, Pre } from 'fumadocs-ui/components/codeblock';
import { appChoices } from '@/lib/app-groups';
import { localize, type Locale } from '@/lib/i18n';

const agents = ['claude-code', 'codex', 'antigravity-cli'] as const;

const copy = {
  en: [
    'Open a terminal in {app}. For each agent you run there, enter this command from your SwB folder.',
    'Use `codex` or `antigravity-cli` in place of `claude-code` for those agents.',
    'Apply the settings SwB returns. Approve access when SwB asks.',
    'Each agent has its own page with exact settings. Open {claude-code}, {codex} or {antigravity-cli}.',
    'Open {coding-agent} to connect any other terminal agent.',
  ],
  'zh-Hans': [
    '在 {app} 中打开终端。对你在其中使用的每个智能体，在 SwB 文件夹中运行这条命令。',
    '使用 Codex 或 Antigravity CLI 时，把 `claude-code` 换成 `codex` 或 `antigravity-cli`。',
    '应用 SwB 返回的设置。SwB 请求访问权限时，选择批准。',
    '每个智能体都有自己的页面，列出确切的设置。打开 {claude-code}、{codex} 或 {antigravity-cli}。',
    '要连接其他终端智能体，请打开 {coding-agent}。',
  ],
  'zh-Hant': [
    '在 {app} 中開啟終端機。對你在其中使用的每個代理，在 SwB 資料夾中執行這個指令。',
    '使用 Codex 或 Antigravity CLI 時，將 `claude-code` 換成 `codex` 或 `antigravity-cli`。',
    '套用 SwB 傳回的設定。SwB 要求存取時，選擇核准。',
    '每個代理都有自己的頁面，列出確切的設定。開啟 {claude-code}、{codex} 或 {antigravity-cli}。',
    '要連接其他終端機代理，請開啟 {coding-agent}。',
  ],
  es: [
    'Abre un terminal en {app}. Para cada agente que uses allí, ejecuta este comando desde tu carpeta de SwB.',
    'Para Codex o Antigravity CLI, cambia `claude-code` por `codex` o `antigravity-cli`.',
    'Aplica los ajustes que devuelve SwB. Aprueba el acceso cuando SwB lo pida.',
    'Cada agente tiene su propia página con los ajustes exactos. Abre {claude-code}, {codex} o {antigravity-cli}.',
    'Abre {coding-agent} para conectar cualquier otro agente de terminal.',
  ],
  fr: [
    'Ouvrez un terminal dans {app}. Pour chaque agent que vous y utilisez, exécutez cette commande depuis votre dossier SwB.',
    'Pour Codex ou Antigravity CLI, remplacez `claude-code` par `codex` ou `antigravity-cli`.',
    'Appliquez les paramètres renvoyés par SwB. Approuvez l’accès quand SwB le demande.',
    'Chaque agent a sa propre page avec les paramètres exacts. Ouvrez {claude-code}, {codex} ou {antigravity-cli}.',
    'Ouvrez {coding-agent} pour connecter un autre agent de terminal.',
  ],
  de: [
    'Öffnen Sie ein Terminal in {app}. Führen Sie für jeden Agenten, den Sie dort nutzen, diesen Befehl in Ihrem SwB-Ordner aus.',
    'Ersetzen Sie für Codex oder Antigravity CLI `claude-code` durch `codex` oder `antigravity-cli`.',
    'Übernehmen Sie die Einstellungen, die SwB zurückgibt. Bestätigen Sie den Zugriff, wenn SwB Sie darum bittet.',
    'Jeder Agent hat eine eigene Seite mit den genauen Einstellungen. Öffnen Sie {claude-code}, {codex} oder {antigravity-cli}.',
    'Öffnen Sie {coding-agent}, um einen anderen Terminal-Agenten zu verbinden.',
  ],
  ko: [
    '{app}에서 터미널을 여세요. 그곳에서 쓰는 에이전트마다 SwB 폴더에서 이 명령을 실행하세요.',
    'Codex나 Antigravity CLI를 쓸 때는 `claude-code`를 `codex` 또는 `antigravity-cli`로 바꾸세요.',
    'SwB가 돌려주는 설정을 적용하세요. SwB에서 접근을 요청하면 승인하세요.',
    '에이전트마다 정확한 설정이 담긴 페이지가 있습니다. {claude-code}, {codex} 또는 {antigravity-cli}를 여세요.',
    '다른 터미널 에이전트를 연결하려면 {coding-agent}를 여세요.',
  ],
  ja: [
    '{app} でターミナルを開いてください。そこで使うエージェントごとに、SwB のフォルダーでこのコマンドを実行してください。',
    'Codex や Antigravity CLI では、`claude-code` を `codex` または `antigravity-cli` に置き換えてください。',
    'SwB が返す設定を適用してください。SwB がアクセスを求めたら承認してください。',
    'エージェントごとに、正確な設定を載せたページがあります。{claude-code}、{codex}、{antigravity-cli} を開いてください。',
    'ほかのターミナルエージェントを接続するには、{coding-agent} を開いてください。',
  ],
} satisfies Record<Locale, readonly [string, string, string, string, string]>;

const pageTitle = {
  en: 'Terminal agents',
  de: 'Terminal-Agenten',
  es: 'Agentes de terminal',
  fr: 'Agents de terminal',
  ja: 'ターミナルエージェント',
  ko: '터미널 에이전트',
  'zh-Hans': '终端智能体',
  'zh-Hant': '終端機代理',
} satisfies Record<Locale, string>;

export function CodingAgentSteps({ app, lang = 'en' }: { app: string; lang?: Locale }) {
  const names = Object.fromEntries(appChoices.map(({ id, name }) => [id, name]));
  const links: Record<string, [string, string]> = {
    ...Object.fromEntries(agents.map((id) => [id, [names[id], `/docs/setup/${id}`]])),
    'coding-agent': [pageTitle[lang], '/docs/setup/coding-agent'],
  };
  function render(text: string) {
    return text.split(/(\{[a-z-]+\}|`[^`]+`)/).map((part, index) => {
      if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
      if (part === '{app}') return names[app];
      const link = links[part.slice(1, -1)];
      if (!link || !part.startsWith('{')) return part;
      return <Link key={index} href={localize(lang, link[1])}>{link[0]}</Link>;
    });
  }
  const [open, other, apply, pages, overview] = copy[lang];
  return (
    <>
      <p>{render(open)}</p>
      <CodeBlock><Pre>swb connect coding-agent --choose agent=claude-code</Pre></CodeBlock>
      <p>{render(other)}</p>
      <p>{render(apply)}</p>
      <p>{render(pages)}</p>
      <p>{render(overview)}</p>
    </>
  );
}
