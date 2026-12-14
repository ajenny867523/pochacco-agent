import React, { useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  title?: string;
  onChange: (value: string) => void;
  className?: string;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  options,
  title = '請選擇',
  onChange,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) || options[0];

  return (
    <>
      <button
        type="button"
        className={`custom-select-trigger ${className}`}
        onClick={() => setOpen(true)}
      >
        <span className="custom-select-label">{current?.label || value}</span>
        <ChevronDown size={15} className="custom-select-arrow" />
      </button>

      {open && (
        <div className="picker-backdrop" onClick={() => setOpen(false)}>
          <div className="picker-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="picker-header">
              <span>{title}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setOpen(false)}
                aria-label="關閉"
              >
                <X size={16} />
              </button>
            </div>
            <div className="picker-option-list">
              {options.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`picker-option-btn ${selected ? 'selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check size={16} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
