import { BrandWord } from './brand-word';

export function Brand({ name }: { name: string }) {
  return (
    <span className="inline-flex w-[4.8125rem] items-center gap-2.5 font-display text-lg font-extrabold tracking-tight">
      <img className="swb-mark size-7" src="/swb.svg" width={28} height={28} alt="" />
      <span className="relative inline-flex"><BrandWord /><span className="sr-only">{name}</span></span>
    </span>
  );
}
