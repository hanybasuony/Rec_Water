import { useState, useEffect } from 'react';

interface EditableCellProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
}

export function EditableCell({ 
  value, 
  onChange, 
  placeholder = '-', 
  className = '',
  readOnly = false
}: EditableCellProps) {
  const [localVal, setLocalVal] = useState(value || '');

  useEffect(() => {
    setLocalVal(value || '');
  }, [value]);

  if (readOnly) {
    return (
      <div
        className="w-full h-full relative flex items-center justify-center bg-slate-50/40"
        title="عرض فقط — غير مصرح بتعديل جداول القراءات"
      >
        <span className={`font-bold text-[11.5px] tabular-nums text-slate-900 text-center w-full truncate px-1 ${className}`}>
          {localVal || placeholder}
        </span>
      </div>
    );
  }

  return (
    <div className="w-full h-full relative flex items-center justify-center">
      {/* Print-only static text representation */}
      <span className="hidden print:block font-extrabold text-[10px] text-slate-900 text-center w-full truncate px-1">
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
        className={`print:hidden w-full h-full bg-transparent text-center border-none outline-none focus:bg-sky-50 focus:text-slate-950 font-bold text-[11.5px] tabular-nums select-all placeholder-slate-500 transition-colors text-slate-950 ${className}`}
      />
    </div>
  );
}
