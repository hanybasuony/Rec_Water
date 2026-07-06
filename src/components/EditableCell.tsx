import { useState, useEffect } from 'react';

interface EditableCellProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}

export function EditableCell({ 
  value, 
  onChange, 
  placeholder = '-', 
  className = '' 
}: EditableCellProps) {
  const [localVal, setLocalVal] = useState(value || '');

  useEffect(() => {
    setLocalVal(value || '');
  }, [value]);

  return (
    <div className="w-full h-full relative flex items-center justify-center">
      {/* Print-only static text representation */}
      <span className="hidden print:block font-bold text-[9px] text-black text-center w-full truncate px-1">
        {localVal || placeholder}
      </span>
      
      {/* Screen-only interactive input */}
      <input
        type="text"
        value={localVal}
        placeholder={placeholder}
        onChange={(e) => setLocalVal(e.target.value)}
        onBlur={() => {
          if (localVal !== (value || '')) {
            onChange(localVal);
          }
        }}
        className={`print:hidden w-full h-full bg-transparent text-center border-none outline-none focus:bg-brand-cyan/15 focus:text-white font-extrabold text-xs select-all placeholder-text-dim/20 transition-all text-text-main ${className}`}
      />
    </div>
  );
}
