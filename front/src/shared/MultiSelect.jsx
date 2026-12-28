// Searchable multi-select dropdown with checkboxes and removable chips.
import { useEffect, useMemo, useRef, useState } from 'react';
import { fill } from '../i18n';
import { AppText } from '../theme/text';
import { Icon } from '../theme/widgets';
import './multiSelect.css';

export function MultiSelect({ id, options, selected, onChange, placeholder, emptyText, removeLabel }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const labelByValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const needle = input.trim().toLocaleLowerCase();
  const filtered = useMemo(
    () => (needle ? options.filter((o) => o.label.toLocaleLowerCase().includes(needle)) : options),
    [options, needle],
  );

  const toggle = (value) => {
    if (selectedSet.has(value)) onChange(selected.filter((v) => v !== value));
    else onChange([...selected, value]);
  };

  const remove = (value) => {
    onChange(selected.filter((v) => v !== value));
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Backspace' && !input && selected.length) {
      onChange(selected.slice(0, -1));
    }
  };

  const menuId = `${id}-menu`;

  return (
    <div className={`ms${open ? ' is-open' : ''}`} ref={rootRef}>
      <div
        className="ms__control"
        onClick={() => {
          inputRef.current?.focus();
          setOpen(true);
        }}
      >
        {selected.map((value) => {
          const label = labelByValue.get(value) ?? String(value);
          return (
            <span key={String(value)} className="ms__chip" dir="auto" style={AppText.body({ percent: 1.5, color: null, weight: 600, height: 1.2 })}>
              <span>{label}</span>
              <button
                type="button"
                className="ms__chip-remove"
                aria-label={fill(removeLabel, { label })}
                onClick={(e) => {
                  e.stopPropagation();
                  remove(value);
                }}
              >
                <Icon name="close" size="14px" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          id={id}
          type="text"
          className="ms__input"
          value={input}
          placeholder={selected.length ? '' : placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-autocomplete="list"
          style={AppText.body({ percent: 1.9, color: null })}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setInput(e.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="ms__toggle"
          tabIndex={-1}
          aria-label={placeholder}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
        >
          <Icon name="expand_more" size="20px" />
        </button>
      </div>

      {open && (
        <ul id={menuId} className="ms__menu" role="listbox" aria-multiselectable="true">
          {filtered.length ? (
            filtered.map((opt) => {
              const isSelected = selectedSet.has(opt.value);
              return (
                <li key={String(opt.value)} role="option" aria-selected={isSelected}>
                  <label
                    className={`ms__option${isSelected ? ' is-selected' : ''}`}
                    style={AppText.body({ percent: 1.7, color: null, weight: isSelected ? 600 : 400 })}
                  >
                    <input
                      type="checkbox"
                      className="ms__checkbox"
                      checked={isSelected}
                      onChange={() => toggle(opt.value)}
                    />
                    <span className="ms__label" dir="auto">
                      {opt.label}
                    </span>
                  </label>
                </li>
              );
            })
          ) : (
            <li className="ms__empty" style={AppText.body({ percent: 1.6, color: null })}>
              {emptyText}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
