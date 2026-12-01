import Link from 'next/link';
import { factLabels } from '@/lib/app-facts';
import { appGroups, commonApps, commonLabel, groupLabels } from '@/lib/app-groups';
import { localize, type Locale } from '@/lib/i18n';
import { appFacts } from '@/lib/app-facts';
import { ConnectMark } from './app-mark';

const cell = 'px-3 py-2 align-top max-md:grid max-md:grid-cols-[7.5rem_minmax(0,1fr)] max-md:gap-x-3 max-md:px-0 max-md:py-1 max-md:before:font-medium max-md:before:text-fd-muted-foreground max-md:before:content-[attr(data-label)]';

export function AppCompat({ lang }: { lang: Locale }) {
  const labels = factLabels[lang];
  const [appHeading, ...factHeadings] = labels.headings;
  const keys = ['connection', 'delivery', 'runs'] as const;
  return (
    <div className="not-prose my-6 min-w-0" data-app-compat>
      <table className="w-full border-collapse text-sm max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b text-start">
            <th scope="col" className="px-3 py-2 text-start font-semibold">{appHeading}</th>
            {factHeadings.map((heading) => <th key={heading} scope="col" className="px-3 py-2 text-start font-semibold">{heading}</th>)}
          </tr>
        </thead>
        {[...Object.entries(appGroups).map(([group, entries], index) => [group, entries, groupLabels[lang][index]] as const),
          ['common', commonApps, commonLabel[lang]] as const].map(([group, entries, label]) => (
          <tbody key={group} className="max-md:block" data-app-group={group}>
            <tr className="max-md:block">
              <th scope="colgroup" colSpan={4} className="bg-fd-muted/50 px-3 py-1.5 text-start text-xs font-semibold uppercase tracking-wide text-fd-muted-foreground max-md:block max-md:px-0 max-md:pt-5 max-md:pb-1 max-md:bg-transparent">{label}</th>
            </tr>
            {entries.map(([name, id, mark]) => {
              const facts = appFacts[id];
              return (
                <tr key={id} className="border-b last:border-b-0 max-md:mb-3 max-md:block max-md:rounded-lg max-md:border max-md:p-3" data-app-row={id}>
                  <th scope="row" className={`${cell.split(' max-md:grid')[0]} text-start font-medium max-md:block max-md:px-0 max-md:pb-1`}>
                    <Link href={localize(lang, `/docs/setup/${id}`)} className="inline-flex items-center gap-2 hover:underline hover:underline-offset-4">
                      <ConnectMark mark={mark} size="size-6!" />
                      <span>{name}</span>
                    </Link>
                  </th>
                  {keys.map((key, column) => (
                    <td key={key} data-label={factHeadings[column]} className={cell}>{labels[key][facts[column] as keyof (typeof labels)[typeof key]]}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
