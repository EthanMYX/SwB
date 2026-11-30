import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { MarkTile, type MarkKind } from './mark-tile';
import styles from './app-picker.module.css';

type App<Id extends string, Mark = MarkKind> = { id: Id; name: string; mark: Mark };

type Props<Id extends string, Mark> = {
  apps: readonly App<Id, Mark>[];
  mark?: (mark: Mark) => ReactNode;
  tileClassName?: string;
  selected: readonly Id[];
  onChange: (id: Id, selected: boolean) => void;
} & (
  | { mode: 'toggle'; labelledBy: string }
  | { mode: 'checkbox'; label: string }
);

export function AppPicker<Id extends string, Mark = MarkKind>(props: Props<Id, Mark>) {
  const tiles = props.apps.map(({ id, name, mark }) => {
    const selected = props.selected.includes(id);
    const content = (
      <>
        {props.mark ? props.mark(mark) : <MarkTile kind={mark as MarkKind} className={styles.mark} />}
        <span className={styles.name} data-app-picker-name>{name}</span>
        <Check className={styles.check} size={14} aria-hidden="true" />
      </>
    );

    if (props.mode === 'toggle') {
      return (
        <button key={id} type="button" title={name} className={`${styles.tile} ${props.tileClassName ?? ''}`} data-selected={selected}
          aria-pressed={selected} aria-controls={id} onClick={() => props.onChange(id, !selected)}>
          {content}
        </button>
      );
    }

    return (
      <label key={id} title={name} className={`${styles.tile} ${props.tileClassName ?? ''}`} data-selected={selected}>
        <input className={styles.checkbox} type="checkbox" checked={selected}
          onChange={({ currentTarget }) => props.onChange(id, currentTarget.checked)} />
        {content}
      </label>
    );
  });

  return props.mode === 'toggle' ? (
    <div className={styles.grid} data-app-picker={props.mode} role="group" aria-labelledby={props.labelledBy}>
      {tiles}
    </div>
  ) : (
    <fieldset className={styles.grid} data-app-picker={props.mode}>
      <legend className="sr-only">{props.label}</legend>
      {tiles}
    </fieldset>
  );
}
