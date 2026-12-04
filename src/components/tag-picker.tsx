import { LIMITS } from '@/contracts';
import { OPTION_TAG_GROUPS, OPTION_TAGS, tagLabel } from '@/lib/option-tags';

/**
 * The dietary tags on one option. Multi-select: "what it is" is what a matching limit
 * rules out, and "it caters" is what keeps it in (a steakhouse with vegetarian options).
 * At most LIMITS.tagsPerOption, the same cap the API enforces.
 */
export function TagPicker({
  name,
  value,
  onChange,
  locked = [],
  compact = false,
}: {
  /** Accessible name, and the legend: "Tags for the new option". */
  name: string;
  value: readonly string[];
  onChange: (tags: string[]) => void;
  /** Tags the name implies. Shown on, and not removable: the server keeps them too. */
  locked?: readonly string[];
  /** Pills that already exist: chips only, no repeated explanation. */
  compact?: boolean;
}) {
  const known = new Set<string>(OPTION_TAGS);
  const fixed = new Set(locked);
  const selected = new Set([...value, ...locked]);
  const extras = [...selected].filter((tag) => !known.has(tag) && !fixed.has(tag));
  const full = selected.size >= LIMITS.tagsPerOption;

  function toggle(tag: string) {
    if (fixed.has(tag)) return;
    if (value.includes(tag)) onChange(value.filter((entry) => entry !== tag));
    else if (!full) onChange([...value, tag]);
  }

  return (
    <fieldset>
      <legend className={compact ? 'sr-only' : 'text-sm font-semibold'}>{name}</legend>
      {!compact && (
        <p className="mt-1 text-sm text-muted">
          Optional. A dietary limit rules out “what it is”. “It caters” keeps it in for that
          need. A tag the name itself implies stays on.
        </p>
      )}
      <div className={compact ? 'flex flex-col gap-2' : 'mt-3 space-y-3'}>
        {OPTION_TAG_GROUPS.map((group) => (
          <div key={group.id}>
            <p className="text-caption font-semibold text-muted">{group.legend}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {group.tags.map((tag) => (
                <TagChip
                  key={tag}
                  tag={tag}
                  pressed={selected.has(tag)}
                  locked={fixed.has(tag)}
                  disabled={fixed.has(tag) || (!selected.has(tag) && full)}
                  onToggle={toggle}
                />
              ))}
            </div>
          </div>
        ))}
        {extras.length > 0 && (
          <div>
            <p className="text-caption font-semibold text-muted">Also tagged</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {extras.map((tag) => (
                <TagChip key={tag} tag={tag} pressed onToggle={toggle} />
              ))}
            </div>
          </div>
        )}
      </div>
    </fieldset>
  );
}

function TagChip({
  tag,
  pressed,
  locked = false,
  disabled = false,
  onToggle,
}: {
  tag: string;
  pressed: boolean;
  locked?: boolean;
  disabled?: boolean;
  onToggle: (tag: string) => void;
}) {
  return (
    <label className={disabled && !locked ? 'cursor-not-allowed opacity-55' : undefined}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={pressed}
        disabled={disabled}
        aria-disabled={locked || undefined}
        onChange={() => onToggle(tag)}
      />
      <span className="chip text-sm" title={locked ? 'From the name' : undefined}>
        {tagLabel(tag)}
      </span>
    </label>
  );
}
