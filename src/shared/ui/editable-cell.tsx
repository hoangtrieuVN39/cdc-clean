'use client';

import {useState} from 'react';

import {COLOR} from '@/shared/ui/design-tokens';

interface EditableCellProps {
  value: string;
  label: string;
  unsaved: boolean;
  invalid: boolean;
  /** Shown under the cell while it is invalid; also read out by screen readers. */
  errorText: string;
  onChange: (value: string) => void;
}

/** A table cell that is an input: click and type, no edit-mode switch. */
export function EditableCell({
  value,
  label,
  unsaved,
  invalid,
  errorText,
  onChange,
}: EditableCellProps) {
  // Raw text of the cell being edited: `value` is trimmed when compared, which would swallow a trailing space.
  const [typedText, setTypedText] = useState<string | null>(null);
  // A half-typed code is not an error yet: wait until the user leaves the cell.
  const showError = invalid && typedText === null;

  return (
    <div className="flex w-full flex-col gap-0.5">
      <input
        type="text"
        value={typedText ?? value}
        aria-label={label}
        aria-invalid={showError}
        onChange={event => {
          setTypedText(event.target.value);
          onChange(event.target.value);
        }}
        onBlur={() => setTypedText(null)}
        className="h-8 w-full rounded-[4px] border border-transparent bg-transparent px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
        style={{
          borderColor: showError ? COLOR.orange : undefined,
          color: unsaved ? COLOR.grey : undefined,
        }}
      />
      {showError && (
        <span
          role="alert"
          className="px-2 text-[11px]"
          style={{color: COLOR.orange}}
        >
          {errorText}
        </span>
      )}
    </div>
  );
}
