import { useState, useEffect } from 'react';
import { 
  Plus, 
  Trash2, 
  User, 
  Calendar, 
  Layers,
  Copy,
  Users,
  Sun,
  Moon,
  Coffee,
  X
} from 'lucide-react';
import { 
  doc, 
  onSnapshot, 
  setDoc, 
  getDocFromServer 
} from 'firebase/firestore';
import { db } from '../firebase';
import { MonthlyShift } from '../types';

export interface ShiftEntry {
  operatorName: string;
  status: string; // "عمل" | "راحة" | "إجازة" | "مأمورية" | "مرضي" or custom
}

export const parseShiftString = (val: string): ShiftEntry[] => {
  if (!val || val.trim() === '' || val.trim() === '—') return [];
  
  // Split by comma (handles both Arabic comma '،' and English comma ',')
  const parts = val.split(/[،,]/);
  const entries: ShiftEntry[] = [];
  
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    
    // Check if it has a status in parentheses, like "أحمد (إجازة)" or "أحمد [إجازة]"
    const match = trimmed.match(/^([^(]+)(?:\(([^)]+)\))?$/) || trimmed.match(/^([^[]+)(?:\[([^\]]+)\])?$/);
    if (match) {
      const name = match[1].trim();
      const status = match[2] ? match[2].trim() : 'عمل';
      entries.push({ operatorName: name, status });
    } else {
      entries.push({ operatorName: trimmed, status: 'عمل' });
    }
  }
  return entries;
};

export const formatShiftString = (entries: ShiftEntry[]): string => {
  return entries
    .map(entry => {
      const name = entry.operatorName.trim();
      if (!name) return '';
      const status = entry.status ? entry.status.trim() : '';
      if (status && status !== 'عمل') {
        return `${name} (${status})`;
      }
      return name;
    })
    .filter(Boolean)
    .join('، ');
};

function getTodayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

interface ShiftsTabProps {
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedMonth: string;
  setSelectedMonth: (month: string) => void;
  handleExportShiftsPDF: () => void;
  isExportingPdf: boolean;
  selectedStationId: string;
}

export function ShiftsTab({ 
  stationName, 
  setErrorMessage, 
  selectedMonth, 
  setSelectedMonth,
  handleExportShiftsPDF,
  isExportingPdf,
  selectedStationId
}: ShiftsTabProps) {
  const [monthlyShift, setMonthlyShift] = useState<MonthlyShift | null>(null);
  const [newOperatorName, setNewOperatorName] = useState<string>('');
  const [newOperatorName1, setNewOperatorName1] = useState<string>('');
  const [newOperatorName2, setNewOperatorName2] = useState<string>('');
  const [newOperatorName3, setNewOperatorName3] = useState<string>('');
  const [editingShiftCell, setEditingShiftCell] = useState<{ day: string; shift: 'morning' | 'afternoon' | 'night' } | null>(null);
  const [editingEntries, setEditingEntries] = useState<ShiftEntry[]>([]);
  const [customShiftOperator, setCustomShiftOperator] = useState<string>('');
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);

  // Calculates shift quantities and statistics for all operators
  const calculateOperatorStats = () => {
    if (!monthlyShift) return [];

    const statsMap: {
      [name: string]: {
        name: string;
        morning: number;
        afternoon: number;
        night: number;
        rest: number;
        vacation: number;
        sick: number;
        mission: number;
        totalWork: number;
      }
    } = {};

    const allOps = new Set<string>();
    if (monthlyShift.operators) monthlyShift.operators.forEach(op => { if (op.trim()) allOps.add(op.trim()); });
    if (monthlyShift.operators1) monthlyShift.operators1.forEach(op => { if (op.trim()) allOps.add(op.trim()); });
    if (monthlyShift.operators2) monthlyShift.operators2.forEach(op => { if (op.trim()) allOps.add(op.trim()); });
    if (monthlyShift.operators3) monthlyShift.operators3.forEach(op => { if (op.trim()) allOps.add(op.trim()); });

    allOps.forEach(name => {
      statsMap[name] = {
        name,
        morning: 0,
        afternoon: 0,
        night: 0,
        rest: 0,
        vacation: 0,
        sick: 0,
        mission: 0,
        totalWork: 0
      };
    });

    Object.keys(monthlyShift.days).forEach(dayKey => {
      const dayData = monthlyShift.days[dayKey];
      
      const processShift = (shiftVal: string, shiftType: 'morning' | 'afternoon' | 'night') => {
        const entries = parseShiftString(shiftVal);
        entries.forEach(entry => {
          const name = entry.operatorName.trim();
          if (!name) return;

          if (!statsMap[name]) {
            statsMap[name] = {
              name,
              morning: 0,
              afternoon: 0,
              night: 0,
              rest: 0,
              vacation: 0,
              sick: 0,
              mission: 0,
              totalWork: 0
            };
          }

          const status = entry.status ? entry.status.trim() : 'عمل';
          if (status === 'عمل') {
            statsMap[name][shiftType]++;
            statsMap[name].totalWork++;
          } else if (status === 'راحة') {
            statsMap[name].rest++;
          } else if (status === 'إجازة') {
            statsMap[name].vacation++;
          } else if (status === 'مرضي') {
            statsMap[name].sick++;
          } else if (status === 'مأمورية') {
            statsMap[name].mission++;
          } else {
            statsMap[name].vacation++;
          }
        });
      };

      processShift(dayData.morning || '', 'morning');
      processShift(dayData.afternoon || '', 'afternoon');
      processShift(dayData.night || '', 'night');
    });

    return Object.values(statsMap).sort((a, b) => b.totalWork - a.totalWork);
  };

  // Real-time listener for Monthly Shifts Schedule
  useEffect(() => {
    const docRef = doc(db, 'stations', selectedStationId, 'monthly_shifts', selectedMonth);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setMonthlyShift({
          yearMonth: data.yearMonth || selectedMonth,
          days: data.days || {},
          operators: data.operators || [],
          operators1: data.operators1 || ['أحمد السيد', 'علي حسن'],
          operators2: data.operators2 || ['بلال حمدي', 'عمر فاروق'],
          operators3: data.operators3 || ['محمد علي', 'خالد مصطفى']
        });
      } else {
        const parts = selectedMonth.split('-');
        const year = parseInt(parts[0]) || 2026;
        const month = parseInt(parts[1]) || 7;
        const daysInMonth = new Date(year, month, 0).getDate();
        
        const defaultDays: { [key: string]: any } = {};
        for (let i = 1; i <= daysInMonth; i++) {
          defaultDays[String(i)] = {
            morning: '',
            afternoon: '',
            night: '',
            note: ''
          };
        }

        const defaultOperators = ['أحمد السيد', 'بلال حمدي', 'محمد علي'];
        
        setMonthlyShift({
          yearMonth: selectedMonth,
          days: defaultDays,
          operators: defaultOperators,
          operators1: ['أحمد السيد', 'علي حسن'],
          operators2: ['بلال حمدي', 'عمر فاروق'],
          operators3: ['محمد علي', 'خالد مصطفى']
        });
      }
    }, (error) => {
      console.error("Monthly shifts listener error:", error);
      setErrorMessage(`خطأ في جلب جدول الورديات: ${error.message}`);
    });

    return () => unsubscribe();
  }, [selectedMonth, selectedStationId, setErrorMessage]);

  const saveMonthlyShift = async (updatedShift: any) => {
    try {
      await setDoc(doc(db, 'stations', selectedStationId, 'monthly_shifts', selectedMonth), updatedShift);
      if ((window as any).logUserActivity) {
        (window as any).logUserActivity('update', 'جدول الورديات', `تم حفظ وتحديث جدول ورديات شهر ${selectedMonth}`);
      }
    } catch (error: any) {
      console.error("Error saving monthly shifts:", error);
      setErrorMessage(`فشل في حفظ جدول الورديات: ${error.message}`);
    }
  };

  const handleAddShiftOperator = async () => {
    if (!monthlyShift) return;
    const trimmed = newOperatorName.trim();
    if (!trimmed) return;
    if (monthlyShift.operators.includes(trimmed)) {
      setErrorMessage("⚠️ هذا الاسم موجود بالفعل في قائمة المناوبين العامة.");
      return;
    }
    const updatedOperators = [...monthlyShift.operators, trimmed];
    const updatedShift = { ...monthlyShift, operators: updatedOperators };
    setMonthlyShift(updatedShift);
    setNewOperatorName('');
    await saveMonthlyShift(updatedShift);
  };

  const handleDeleteShiftOperator = async (operatorToDelete: string) => {
    if (!monthlyShift) return;
    const updatedOperators = monthlyShift.operators.filter(op => op !== operatorToDelete);
    const updatedShift = { ...monthlyShift, operators: updatedOperators };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleAddShift1Operator = async () => {
    if (!monthlyShift) return;
    const trimmed = newOperatorName1.trim();
    if (!trimmed) return;
    const currentOps = monthlyShift.operators1 || [];
    if (currentOps.includes(trimmed)) {
      setErrorMessage("⚠️ هذا الاسم موجود بالفعل في قائمة الوردية الأولى.");
      return;
    }
    const updatedOperators1 = [...currentOps, trimmed];
    // Also include in general list for global search/fallback
    const updatedGeneral = monthlyShift.operators.includes(trimmed)
      ? monthlyShift.operators
      : [...monthlyShift.operators, trimmed];
    const updatedShift = { ...monthlyShift, operators1: updatedOperators1, operators: updatedGeneral };
    setMonthlyShift(updatedShift);
    setNewOperatorName1('');
    await saveMonthlyShift(updatedShift);
  };

  const handleDeleteShift1Operator = async (operatorToDelete: string) => {
    if (!monthlyShift) return;
    const updatedOperators1 = (monthlyShift.operators1 || []).filter(op => op !== operatorToDelete);
    const updatedShift = { ...monthlyShift, operators1: updatedOperators1 };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleAddShift2Operator = async () => {
    if (!monthlyShift) return;
    const trimmed = newOperatorName2.trim();
    if (!trimmed) return;
    const currentOps = monthlyShift.operators2 || [];
    if (currentOps.includes(trimmed)) {
      setErrorMessage("⚠️ هذا الاسم موجود بالفعل في قائمة الوردية الثانية.");
      return;
    }
    const updatedOperators2 = [...currentOps, trimmed];
    const updatedGeneral = monthlyShift.operators.includes(trimmed)
      ? monthlyShift.operators
      : [...monthlyShift.operators, trimmed];
    const updatedShift = { ...monthlyShift, operators2: updatedOperators2, operators: updatedGeneral };
    setMonthlyShift(updatedShift);
    setNewOperatorName2('');
    await saveMonthlyShift(updatedShift);
  };

  const handleDeleteShift2Operator = async (operatorToDelete: string) => {
    if (!monthlyShift) return;
    const updatedOperators2 = (monthlyShift.operators2 || []).filter(op => op !== operatorToDelete);
    const updatedShift = { ...monthlyShift, operators2: updatedOperators2 };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleAddShift3Operator = async () => {
    if (!monthlyShift) return;
    const trimmed = newOperatorName3.trim();
    if (!trimmed) return;
    const currentOps = monthlyShift.operators3 || [];
    if (currentOps.includes(trimmed)) {
      setErrorMessage("⚠️ هذا الاسم موجود بالفعل في قائمة الوردية الثالثة.");
      return;
    }
    const updatedOperators3 = [...currentOps, trimmed];
    const updatedGeneral = monthlyShift.operators.includes(trimmed)
      ? monthlyShift.operators
      : [...monthlyShift.operators, trimmed];
    const updatedShift = { ...monthlyShift, operators3: updatedOperators3, operators: updatedGeneral };
    setMonthlyShift(updatedShift);
    setNewOperatorName3('');
    await saveMonthlyShift(updatedShift);
  };

  const handleDeleteShift3Operator = async (operatorToDelete: string) => {
    if (!monthlyShift) return;
    const updatedOperators3 = (monthlyShift.operators3 || []).filter(op => op !== operatorToDelete);
    const updatedShift = { ...monthlyShift, operators3: updatedOperators3 };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };



  const handleUpdateShiftCell = async (day: string, shift: 'morning' | 'afternoon' | 'night', val: string) => {
    if (!monthlyShift) return;

    let otherShiftsToUpdate: Partial<Record<'morning' | 'afternoon' | 'night', string>> = {};

    // Helper to check if a shift has active working operator(s)
    const isShiftActive = (str: string): boolean => {
      const trimmed = str.trim();
      if (!trimmed || trimmed === '—') return false;
      if (trimmed === 'راحة' || trimmed === 'إجازة' || trimmed === 'مرضي' || trimmed === 'مأمورية') return false;

      const entries = parseShiftString(str);
      if (entries.length === 0) return false;

      return entries.some(e => {
        const name = e.operatorName.trim();
        if (!name) return false;
        const status = e.status ? e.status.trim() : 'عمل';
        return status !== 'راحة' && status !== 'إجازة' && status !== 'مرضي' && status !== 'مأمورية';
      });
    };

    if (isShiftActive(val)) {
      if (shift === 'morning') {
        otherShiftsToUpdate = { afternoon: 'راحة', night: 'راحة' };
      } else if (shift === 'afternoon') {
        otherShiftsToUpdate = { morning: 'راحة', night: 'راحة' };
      } else if (shift === 'night') {
        otherShiftsToUpdate = { morning: 'راحة', afternoon: 'راحة' };
      }
    }

    const updatedDays = {
      ...monthlyShift.days,
      [day]: {
        ...monthlyShift.days[day],
        [shift]: val,
        ...otherShiftsToUpdate
      }
    };
    const updatedShift = { ...monthlyShift, days: updatedDays };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleSaveEditingEntries = async () => {
    if (!editingShiftCell) return;
    const formatted = formatShiftString(editingEntries);
    await handleUpdateShiftCell(editingShiftCell.day, editingShiftCell.shift, formatted);
    setEditingShiftCell(null);
  };

  const handleUpdateShiftDayNote = async (day: string, noteVal: string) => {
    if (!monthlyShift) return;
    const updatedDays = {
      ...monthlyShift.days,
      [day]: {
        ...monthlyShift.days[day],
        note: noteVal
      }
    };
    const updatedShift = { ...monthlyShift, days: updatedDays };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleAutoDistributeShifts = async () => {
    if (!monthlyShift) return;
    const ops1 = monthlyShift.operators1 || [];
    const ops2 = monthlyShift.operators2 || [];
    const ops3 = monthlyShift.operators3 || [];
    const generalOps = monthlyShift.operators || [];

    if (ops1.length === 0 && ops2.length === 0 && ops3.length === 0 && generalOps.length === 0) {
      setErrorMessage("⚠️ يرجى إضافة مشغل واحد على الأقل في أي وردية أولاً لتوزيع العمل.");
      return;
    }

    const updatedDays = { ...monthlyShift.days };
    const daysInMonth = Object.keys(monthlyShift.days).length;
    
    for (let d = 1; d <= daysInMonth; d++) {
      const dayKey = String(d);
      
      const morningOp = ops1.length > 0 ? ops1[(d - 1) % ops1.length] : (generalOps.length > 0 ? generalOps[(d - 1) % generalOps.length] : '');
      const afternoonOp = ops2.length > 0 ? ops2[(d - 1) % ops2.length] : (generalOps.length > 0 ? generalOps[(d) % generalOps.length] : '');
      const nightOp = ops3.length > 0 ? ops3[(d - 1) % ops3.length] : (generalOps.length > 0 ? generalOps[(d + 1) % generalOps.length] : '');

      updatedDays[dayKey] = {
        morning: morningOp,
        afternoon: afternoonOp,
        night: nightOp,
        note: updatedDays[dayKey]?.note || ''
      };
    }

    const updatedShift = { ...monthlyShift, days: updatedDays };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
  };

  const handleCopyFromPreviousMonth = async () => {
    if (!monthlyShift) return;
    const parts = selectedMonth.split('-').map(Number);
    let prevYear = parts[0];
    let prevMonth = parts[1] - 1;
    if (prevMonth === 0) {
      prevMonth = 12;
      prevYear = prevYear - 1;
    }
    const prevMonthStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
    
    try {
      const prevDocRef = doc(db, 'stations', selectedStationId, 'monthly_shifts', prevMonthStr);
      const prevSnap = await getDocFromServer(prevDocRef);
      if (prevSnap.exists()) {
        const prevData = prevSnap.data();
        const updatedDays = { ...monthlyShift.days };
        const daysInMonth = Object.keys(monthlyShift.days).length;
        
        for (let d = 1; d <= daysInMonth; d++) {
          const dayKey = String(d);
          if (prevData.days && prevData.days[dayKey]) {
            updatedDays[dayKey] = {
              morning: prevData.days[dayKey].morning || '',
              afternoon: prevData.days[dayKey].afternoon || '',
              night: prevData.days[dayKey].night || '',
              note: prevData.days[dayKey].note || ''
            };
          }
        }

        const updatedShift = {
          ...monthlyShift,
          days: updatedDays,
          operators: prevData.operators || monthlyShift.operators
        };
        setMonthlyShift(updatedShift);
        await saveMonthlyShift(updatedShift);
      } else {
        setErrorMessage(`⚠️ لا توجد بيانات مسجلة للشهر السابق (${prevMonthStr}) لنسخها.`);
      }
    } catch (e: any) {
      console.error("Error copying from previous month:", e);
      setErrorMessage(`حدث خطأ أثناء النسخ من الشهر السابق: ${e.message}`);
    }
  };

  const handleClearShifts = async () => {
    if (!monthlyShift) return;
    const updatedDays = { ...monthlyShift.days };
    Object.keys(updatedDays).forEach(day => {
      updatedDays[day] = {
        morning: '',
        afternoon: '',
        night: '',
        note: ''
      };
    });
    const updatedShift = { ...monthlyShift, days: updatedDays };
    setMonthlyShift(updatedShift);
    await saveMonthlyShift(updatedShift);
    setShowClearConfirm(false);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200" id="shiftsTab" dir="rtl">
      {/* Header Action Bar */}
      <div className="flex flex-wrap justify-between items-center gap-4 bg-panel border border-border-custom rounded-xl p-4 no-print">
        <div>
          <h3 className="text-base font-extrabold text-text-main flex items-center gap-2">
            <Users className="text-brand-amber w-5 h-5 animate-pulse" />
            جدول الورديات والورادي الشهرية المعتمد للمحطة
          </h3>
          <p className="text-text-dim text-xs mt-0.5 font-bold">تخطيط وتوزيع نوبجيات العمل ومسؤولي الوردية ساعة بساعة بشكل متكامل</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-text-dim">تحديد الشهر:</span>
            <input 
              type="month" 
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || getTodayStr().substring(0, 7))}
              className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-amber font-sans"
            />
          </div>

          <button
            onClick={() => window.print()}
            className="btn bg-brand-amber text-[#2b1b04] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-md cursor-pointer shadow-lg shadow-brand-amber/5 font-sans"
          >
            طباعة الجدول الشهري
          </button>

          <button
            onClick={handleExportShiftsPDF}
            disabled={isExportingPdf}
            className={`btn bg-brand-green text-[#052b14] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-md cursor-pointer shadow-lg shadow-brand-green/5 font-sans ${isExportingPdf ? 'opacity-50 cursor-wait' : ''}`}
          >
            {isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6 items-start no-print">
        {/* Left side: Quick Management and Info */}
        <div className="xl:col-span-1 space-y-6">
          
          {/* 3 Shift Operators Cards */}
          <div className="space-y-4">
            
            {/* Shift 1 Card */}
            <div className="bg-panel border border-border-custom rounded-xl p-4 shadow-md">
              <h4 className="text-xs font-black text-brand-cyan mb-2.5 flex items-center gap-1.5 pb-2 border-b border-border-custom/40 font-sans">
                <Sun className="w-4 h-4 text-brand-cyan animate-spin-slow" />
                مشغلو الوردية الأولى (٢٤ ساعة تبدأ ٨:٠٠ ص)
              </h4>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newOperatorName1}
                  onChange={(e) => setNewOperatorName1(e.target.value)}
                  placeholder="مشغل جديد للوردية ١..."
                  className="flex-1 bg-panel-alt border border-border-custom text-text-main px-2.5 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-cyan font-sans"
                />
                <button
                  onClick={handleAddShift1Operator}
                  className="bg-brand-cyan/10 hover:bg-brand-cyan/20 text-brand-cyan border border-brand-cyan/20 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {(!monthlyShift || !monthlyShift.operators1 || monthlyShift.operators1.length === 0) ? (
                <p className="text-text-dim text-[10px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto">
                  {monthlyShift.operators1.map((op, idx) => (
                    <span key={idx} className="flex items-center gap-1 bg-panel-alt border border-border-custom/40 text-text-main text-[10px] px-2 py-0.5 rounded-full group">
                      <span className="font-bold">{op}</span>
                      <button onClick={() => handleDeleteShift1Operator(op)} className="text-text-dim hover:text-brand-red cursor-pointer transition-colors opacity-60 group-hover:opacity-100">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Shift 2 Card */}
            <div className="bg-panel border border-border-custom rounded-xl p-4 shadow-md">
              <h4 className="text-xs font-black text-brand-amber mb-2.5 flex items-center gap-1.5 pb-2 border-b border-border-custom/40 font-sans">
                <Coffee className="w-4 h-4 text-brand-amber" />
                مشغلو الوردية الثانية (٢٤ ساعة تبدأ ٨:٠٠ ص)
              </h4>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newOperatorName2}
                  onChange={(e) => setNewOperatorName2(e.target.value)}
                  placeholder="مشغل جديد للوردية ٢..."
                  className="flex-1 bg-panel-alt border border-border-custom text-text-main px-2.5 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-amber font-sans"
                />
                <button
                  onClick={handleAddShift2Operator}
                  className="bg-brand-amber/10 hover:bg-brand-amber/20 text-brand-amber border border-brand-amber/20 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {(!monthlyShift || !monthlyShift.operators2 || monthlyShift.operators2.length === 0) ? (
                <p className="text-text-dim text-[10px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto">
                  {monthlyShift.operators2.map((op, idx) => (
                    <span key={idx} className="flex items-center gap-1 bg-panel-alt border border-border-custom/40 text-text-main text-[10px] px-2 py-0.5 rounded-full group">
                      <span className="font-bold">{op}</span>
                      <button onClick={() => handleDeleteShift2Operator(op)} className="text-text-dim hover:text-brand-red cursor-pointer transition-colors opacity-60 group-hover:opacity-100">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Shift 3 Card */}
            <div className="bg-panel border border-border-custom rounded-xl p-4 shadow-md">
              <h4 className="text-xs font-black text-indigo-400 mb-2.5 flex items-center gap-1.5 pb-2 border-b border-border-custom/40 font-sans">
                <Moon className="w-4 h-4 text-indigo-400" />
                مشغلو الوردية الثالثة (٢٤ ساعة تبدأ ٨:٠٠ ص)
              </h4>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newOperatorName3}
                  onChange={(e) => setNewOperatorName3(e.target.value)}
                  placeholder="مشغل جديد للوردية ٣..."
                  className="flex-1 bg-panel-alt border border-border-custom text-text-main px-2.5 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-indigo-400 font-sans"
                />
                <button
                  onClick={handleAddShift3Operator}
                  className="bg-indigo-400/10 hover:bg-indigo-400/20 text-indigo-400 border border-indigo-400/20 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {(!monthlyShift || !monthlyShift.operators3 || monthlyShift.operators3.length === 0) ? (
                <p className="text-text-dim text-[10px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto">
                  {monthlyShift.operators3.map((op, idx) => (
                    <span key={idx} className="flex items-center gap-1 bg-panel-alt border border-border-custom/40 text-text-main text-[10px] px-2 py-0.5 rounded-full group">
                      <span className="font-bold">{op}</span>
                      <button onClick={() => handleDeleteShift3Operator(op)} className="text-text-dim hover:text-brand-red cursor-pointer transition-colors opacity-60 group-hover:opacity-100">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* General Operators Card as fallback/management */}
            <div className="bg-panel border border-border-custom rounded-xl p-4 shadow-md">
              <h4 className="text-xs font-black text-text-main mb-2.5 flex items-center gap-1.5 pb-2 border-b border-border-custom/40 font-sans">
                <Users className="w-4 h-4 text-brand-amber" />
                قائمة المناوبين العامة للمحطة
              </h4>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newOperatorName}
                  onChange={(e) => setNewOperatorName(e.target.value)}
                  placeholder="اسم مناوب جديد..."
                  className="flex-1 bg-panel-alt border border-border-custom text-text-main px-2.5 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-amber font-sans"
                />
                <button
                  onClick={handleAddShiftOperator}
                  className="bg-brand-amber/10 hover:bg-brand-amber/20 text-brand-amber border border-brand-amber/20 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-all flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {(!monthlyShift || monthlyShift.operators.length === 0) ? (
                <p className="text-text-dim text-[10px] py-1 text-center italic">لا يوجد مناوبون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto">
                  {monthlyShift.operators.map((op, idx) => (
                    <span key={idx} className="flex items-center gap-1 bg-panel-alt border border-border-custom/40 text-text-main text-[10px] px-2 py-0.5 rounded-full group">
                      <span className="font-bold">{op}</span>
                      <button onClick={() => handleDeleteShiftOperator(op)} className="text-text-dim hover:text-brand-red cursor-pointer transition-colors opacity-60 group-hover:opacity-100">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* Automation Card */}
          <div className="bg-panel border border-border-custom rounded-xl p-5 shadow-lg space-y-3.5">
            <h4 className="text-xs font-black text-text-main flex items-center gap-1.5 pb-2 border-b border-border-custom/40 font-sans">
              <Layers className="w-4 h-4 text-brand-cyan" />
              أدوات وجدولة ذكية للورديات
            </h4>

            <p className="text-text-dim text-[11px] leading-relaxed">
              استخدم هذه الأدوات لتسريع ملء الجدول الشهري دفعة واحدة بدلاً من التدوين اليدوي لكل يوم على حدة:
            </p>

            <div className="space-y-2">
              <button
                onClick={handleAutoDistributeShifts}
                className="w-full bg-brand-cyan/10 hover:bg-brand-cyan/20 text-brand-cyan border border-brand-cyan/20 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 font-sans"
              >
                توزيع دوري تلقائي ذكي
              </button>

              <button
                onClick={handleCopyFromPreviousMonth}
                className="w-full bg-brand-green/10 hover:bg-brand-green/20 text-brand-green border border-brand-green/20 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 font-sans"
              >
                نسخ نوبجيات الشهر السابق
              </button>

              {!showClearConfirm ? (
                <button
                  onClick={() => setShowClearConfirm(true)}
                  className="w-full bg-brand-red/10 hover:bg-brand-red/20 text-brand-red border border-brand-red/20 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 font-sans"
                >
                  تفريغ جدول الشهر بالكامل
                </button>
              ) : (
                <div className="bg-brand-red/5 border border-brand-red/20 rounded-lg p-2.5 space-y-2 animate-in zoom-in duration-150">
                  <p className="text-[10px] text-brand-red font-black text-center">⚠️ هل أنت متأكد من تفريغ نوبجيات الشهر بالكامل؟</p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleClearShifts}
                      className="flex-1 bg-brand-red hover:bg-brand-red/90 text-white font-sans py-1 rounded text-[11px] font-black cursor-pointer transition-all text-center"
                    >
                      تأكيد التفريغ
                    </button>
                    <button
                      onClick={() => setShowClearConfirm(false)}
                      className="flex-1 bg-panel-alt hover:bg-panel border border-border-custom text-text-main py-1 rounded text-[11px] font-bold cursor-pointer transition-all text-center"
                    >
                      تراجع
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right side: Main Calendar Sheet */}
        <div className="xl:col-span-3">
          
          <div className="bg-panel border border-border-custom rounded-xl p-6 shadow-xl text-text-main">
              
              <div className="border-b-2 border-border-custom/40 pb-5 mb-5">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="flex items-center gap-4">
                    <h4 className="text-xs font-black text-brand-green">الشركة القابضة لمياه الشرب والصرف الصحي</h4>
                    <h2 className="text-xl font-black text-text-main mt-0.5">جدول توزيع الورديات والمناوبات الشهرية المعتمد (٣ ورادي)</h2>
                    <p className="text-text-dim text-xs font-bold mt-1">
                      المحطة: <span className="text-brand-cyan font-black">{stationName || "غير محدد"}</span> | الشهر: <span className="text-brand-amber font-black font-sans">{selectedMonth}</span> | <span className="text-brand-green font-black ml-1 bg-brand-green/10 px-2 py-0.5 rounded">الورديات تعمل ٢٤ ساعة كاملة تبدأ من الساعة ٨:٠٠ صباحاً</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border-custom/60">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt text-text-dim border-b border-border-custom/60 font-bold font-sans">
                      <th className="py-2.5 px-3 text-right w-32 font-sans">التاريخ واليوم</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-cyan font-sans w-48">الوردية الأولى (٢٤ ساعة تبدأ ٨ ص)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-amber font-sans w-48">الوردية الثانية (٢٤ ساعة تبدأ ٨ ص)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-indigo-400 font-sans w-48">الوردية الثالثة (٢٤ ساعة تبدأ ٨ ص)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 w-64 font-sans">ملاحظات ومهام خاصة باليوم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/40">
                    {!monthlyShift ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-text-dim">جاري تحميل بيانات جدول الورديات...</td>
                      </tr>
                    ) : (
                      Object.keys(monthlyShift.days)
                        .sort((a, b) => parseInt(a) - parseInt(b))
                        .map((day) => {
                          const shiftDay = monthlyShift.days[day];
                          const [yStr, mStr] = selectedMonth.split('-');
                          const dateObj = new Date(parseInt(yStr), parseInt(mStr) - 1, parseInt(day));
                          const dayNameAr = dateObj.toLocaleDateString('ar-EG', { weekday: 'long' });
                          const fullDateStr = `${yStr}/${mStr.padStart(2, '0')}/${day.padStart(2, '0')}`;
                          
                          return (
                            <tr key={day} className="hover:bg-white/[0.01] text-text-main border-b border-border-custom/40 font-sans">
                              <td className="py-2 px-3 text-right font-black bg-panel-alt/30 w-32">
                                <span className="text-brand-amber text-xs font-bold font-mono">{fullDateStr}</span>
                                <span className="block text-[9px] text-text-dim font-bold">{dayNameAr}</span>
                              </td>

                              {/* Shift 1 Cell */}
                              <td 
                                onClick={() => {
                                  setEditingShiftCell({ day, shift: 'morning' });
                                  setEditingEntries(parseShiftString(shiftDay.morning || ''));
                                }}
                                className="py-2.5 px-3 border-r border-border-custom/30 cursor-pointer text-brand-cyan font-bold hover:bg-brand-cyan/5 transition-all text-xs"
                              >
                                {shiftDay.morning || '—'}
                              </td>

                              {/* Shift 2 Cell */}
                              <td 
                                onClick={() => {
                                  setEditingShiftCell({ day, shift: 'afternoon' });
                                  setEditingEntries(parseShiftString(shiftDay.afternoon || ''));
                                }}
                                className="py-2.5 px-3 border-r border-border-custom/30 cursor-pointer text-brand-amber font-bold hover:bg-brand-amber/5 transition-all text-xs"
                              >
                                {shiftDay.afternoon || '—'}
                              </td>

                              {/* Shift 3 Cell */}
                              <td 
                                onClick={() => {
                                  setEditingShiftCell({ day, shift: 'night' });
                                  setEditingEntries(parseShiftString(shiftDay.night || ''));
                                }}
                                className="py-2.5 px-3 border-r border-border-custom/30 cursor-pointer text-indigo-400 font-bold hover:bg-indigo-400/5 transition-all text-xs"
                              >
                                {shiftDay.night || '—'}
                              </td>

                              {/* Notes */}
                              <td className="py-2 px-3 border-r border-border-custom/30 w-64">
                                <input
                                  type="text"
                                  value={shiftDay.note || ''}
                                  onChange={(e) => handleUpdateShiftDayNote(day, e.target.value)}
                                  placeholder="إضافة مهام أو ملاحظات..."
                                  className="w-full bg-transparent border-none text-text-main focus:ring-1 focus:ring-brand-amber rounded text-xs text-right font-sans"
                                />
                              </td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Shift Statistics & Quantities Card */}
            <div className="bg-panel border border-border-custom rounded-xl p-6 shadow-xl text-text-main mt-6 no-print">
              <div className="border-b border-border-custom/40 pb-3 mb-4 flex justify-between items-center">
                <div>
                  <h3 className="text-base font-extrabold text-text-main flex items-center gap-2">
                    <Users className="text-brand-cyan w-5 h-5" />
                    جدول كميات وإحصائيات نوبجيات المشغلين لشهر {selectedMonth}
                  </h3>
                  <p className="text-text-dim text-[11px] font-bold mt-0.5">حساب تلقائي لعدد أيام العمل والراحات والإجازات لكل مشغل بناءً على جدول الورديات المعتمد</p>
                </div>
              </div>
              
              <div className="overflow-x-auto rounded-lg border border-border-custom/60">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt text-text-dim border-b border-border-custom/60 font-bold font-sans">
                      <th className="py-2.5 px-3 text-right font-sans">اسم المشغل</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-cyan font-sans">الوردية الأولى (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-amber font-sans">الوردية الثانية (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-indigo-400 font-sans">الوردية الثالثة (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-green font-sans">إجمالي أيام العمل</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-text-dim font-sans">أيام الراحة</th>
                      <th className="py-2.5 px-3 border-r border-border-custom/40 text-brand-red/80 font-sans">الغياب والإجازات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/40 font-mono">
                    {calculateOperatorStats().length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-text-dim italic">لا يوجد مشغلون أو بيانات لحساب إحصائياتهم حالياً.</td>
                      </tr>
                    ) : (
                      calculateOperatorStats().map((row) => (
                        <tr key={row.name} className="hover:bg-white/[0.01] text-text-main border-b border-border-custom/40">
                          <td className="py-2.5 px-3 text-right font-black font-sans text-xs">{row.name}</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 text-brand-cyan font-bold">{row.morning.toLocaleString('ar-EG')}</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 text-brand-amber font-bold">{row.afternoon.toLocaleString('ar-EG')}</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 text-indigo-400 font-bold">{row.night.toLocaleString('ar-EG')}</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 bg-brand-green/5 text-brand-green font-extrabold text-xs">{row.totalWork.toLocaleString('ar-EG')} أيام</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 text-text-dim font-bold">{row.rest.toLocaleString('ar-EG')}</td>
                          <td className="py-2.5 px-3 border-r border-border-custom/30 text-brand-red font-bold">{(row.vacation + row.sick + row.mission).toLocaleString('ar-EG')}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

        </div>
      </div>

      {/* Complete consolidated calendar report for print & PDF export */}
      <div className="hidden print:block text-black bg-white p-0 font-sans" id="printableShiftsReport" dir="rtl">
        <div className="border-b-2 border-black pb-4 mb-4">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="text-xs font-black">الشركة القابضة لمياه الشرب والصرف الصحي</h4>
              <h2 className="text-xl font-black mt-1">جدول توزيع الورديات والمناوبات الشهرية المعتمد (٣ ورادي)</h2>
              <p className="text-xs font-bold mt-1">المحطة: {stationName || "غير محدد"} | الشهر: {selectedMonth} | الورديات تعمل ٢٤ ساعة كاملة تبدأ من الساعة ٨:٠٠ صباحاً</p>
            </div>
          </div>
        </div>

        <table className="w-full text-xs text-center border-collapse border border-black">
          <thead>
            <tr className="bg-gray-100 font-bold border-b border-black">
              <th className="py-2 px-2 border-l border-black text-right w-32">التاريخ واليوم</th>
              <th className="py-2 px-2 border-l border-black w-48">الوردية الأولى (٢٤ ساعة تبدأ ٨ ص)</th>
              <th className="py-2 px-2 border-l border-black w-48">الوردية الثانية (٢٤ ساعة تبدأ ٨ ص)</th>
              <th className="py-2 px-2 border-l border-black w-48">الوردية الثالثة (٢٤ ساعة تبدأ ٨ ص)</th>
              <th className="py-2 px-2 border-l border-black text-right">ملاحظات ومهام خاصة باليوم</th>
            </tr>
          </thead>
          <tbody>
            {!monthlyShift ? (
              <tr>
                <td colSpan={5} className="py-8 text-center">جاري تحميل بيانات جدول الورديات...</td>
              </tr>
            ) : (
              Object.keys(monthlyShift.days)
                .sort((a, b) => parseInt(a) - parseInt(b))
                .map((day) => {
                  const shiftDay = monthlyShift.days[day];
                  const [yStr, mStr] = selectedMonth.split('-');
                  const dateObj = new Date(parseInt(yStr), parseInt(mStr) - 1, parseInt(day));
                  const dayNameAr = dateObj.toLocaleDateString('ar-EG', { weekday: 'long' });
                  const fullDateStr = `${yStr}/${mStr.padStart(2, '0')}/${day.padStart(2, '0')}`;
                  
                  return (
                    <tr key={day} className="border-b border-black">
                      <td className="py-1.5 px-2 text-right font-bold w-32 border-l border-black">
                        <span className="font-mono">{fullDateStr}</span>
                        <span className="block text-[10px] text-gray-700">{dayNameAr}</span>
                      </td>
                      <td className="py-1.5 px-2 border-l border-black">{shiftDay.morning || '—'}</td>
                      <td className="py-1.5 px-2 border-l border-black">{shiftDay.afternoon || '—'}</td>
                      <td className="py-1.5 px-2 border-l border-black">{shiftDay.night || '—'}</td>
                      <td className="py-1.5 px-2 text-right">{shiftDay.note || ''}</td>
                    </tr>
                  );
                })
            )}
          </tbody>
        </table>

        {/* Printable Operator Stats Table */}
        <div className="mt-8 border-t-2 border-black pt-4 page-break-before">
          <h3 className="text-sm font-black mb-3">جدول كميات وإحصائيات نوبجيات المشغلين لشهر {selectedMonth}</h3>
          <table className="w-full text-xs text-center border-collapse border border-black">
            <thead>
              <tr className="bg-gray-100 font-bold border-b border-black">
                <th className="py-2 px-2 border-l border-black text-right">اسم المشغل</th>
                <th className="py-2 px-2 border-l border-black">الوردية الأولى (٢٤ ساعة)</th>
                <th className="py-2 px-2 border-l border-black">الوردية الثانية (٢٤ ساعة)</th>
                <th className="py-2 px-2 border-l border-black">الوردية الثالثة (٢٤ ساعة)</th>
                <th className="py-2 px-2 border-l border-black bg-gray-200 font-sans">إجمالي أيام العمل</th>
                <th className="py-2 px-2 border-l border-black">أيام الراحة</th>
                <th className="py-2 px-2">الغياب والإجازات</th>
              </tr>
            </thead>
            <tbody>
              {calculateOperatorStats().length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-center">لا توجد بيانات حالياً.</td>
                </tr>
              ) : (
                calculateOperatorStats().map((row) => (
                  <tr key={row.name} className="border-b border-black">
                    <td className="py-2 px-2 text-right font-bold border-l border-black">{row.name}</td>
                    <td className="py-2 px-2 border-l border-black">{row.morning}</td>
                    <td className="py-2 px-2 border-l border-black">{row.afternoon}</td>
                    <td className="py-2 px-2 border-l border-black">{row.night}</td>
                    <td className="py-2 px-2 border-l border-black font-black bg-gray-100">{row.totalWork} يوم</td>
                    <td className="py-2 px-2 border-l border-black">{row.rest}</td>
                    <td className="py-2 px-2">{row.vacation + row.sick + row.mission}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Person and Multi-Status Edit Modal */}
      {editingShiftCell && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[100] p-4 no-print animate-in fade-in duration-200" onClick={() => setEditingShiftCell(null)}>
          <div className="bg-panel border border-border-custom rounded-2xl w-full max-w-lg shadow-2xl p-6 relative overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()} dir="rtl">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-border-custom/60 mb-5">
              <div>
                <h3 className="text-sm font-black text-text-main flex items-center gap-2">
                  <Users className="w-5 h-5 text-brand-amber" />
                  تعديل مناوبي وحالات الوردية
                </h3>
                <p className="text-[11px] text-text-dim mt-1 font-bold">
                  يوم {editingShiftCell.day} من {selectedMonth} | {editingShiftCell.shift === 'morning' ? 'الوردية الأولى (٢٤ ساعة)' : editingShiftCell.shift === 'afternoon' ? 'الوردية الثانية (٢٤ ساعة)' : 'الوردية الثالثة (٢٤ ساعة)'}
                </p>
              </div>
              <button 
                onClick={() => setEditingShiftCell(null)} 
                className="text-text-dim hover:text-text-main hover:bg-panel-alt p-1.5 rounded-lg transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Entries list */}
            <div className="space-y-4 overflow-y-auto mb-6 flex-1 pr-1 pl-1">
              {editingEntries.length === 0 ? (
                <div className="text-center py-8 text-text-dim text-xs italic bg-panel-alt/30 border border-dashed border-border-custom/40 rounded-xl">
                  لم يتم تعيين أي مناوب أو حالة لهذه الوردية بعد.
                </div>
              ) : (
                <div className="space-y-3">
                  {editingEntries.map((entry, index) => {
                    const isPredefined = monthlyShift?.operators.includes(entry.operatorName) || false;
                    const showCustomNameInput = entry.operatorName === 'custom-input' || (!isPredefined && entry.operatorName !== '' && entry.operatorName !== 'راحة' && entry.operatorName !== 'إجازة' && entry.operatorName !== 'مرضي' && entry.operatorName !== 'مأمورية');

                    const predefinedStatuses = ['عمل', 'راحة', 'إجازة', 'مأمورية', 'مرضي'];
                    const isStatusPredefined = predefinedStatuses.includes(entry.status);
                    const showCustomStatusInput = entry.status === 'custom-status' || (!isStatusPredefined && entry.status !== '');

                    return (
                      <div key={index} className="bg-panel-alt/40 p-3 rounded-xl border border-border-custom/60 space-y-3">
                        <div className="flex gap-3 items-start">
                          
                          {/* Name Dropdown */}
                          <div className="flex-1">
                            <label className="block text-[10px] text-text-dim font-black mb-1">اسم المناوب / المسمى</label>
                            <select
                              value={showCustomNameInput ? 'custom-input' : entry.operatorName}
                              onChange={(e) => {
                                const val = e.target.value;
                                const updated = [...editingEntries];
                                if (val === 'custom-input') {
                                  updated[index].operatorName = '';
                                } else {
                                  updated[index].operatorName = val;
                                }
                                setEditingEntries(updated);
                              }}
                              className="bg-panel border border-border-custom text-text-main px-2 py-1.5 rounded-md text-[11px] outline-none focus:ring-1 focus:ring-brand-amber font-sans w-full cursor-pointer"
                            >
                              <option value="">-- تفريغ / عام --</option>
                              {editingShiftCell.shift === 'morning' && (
                                <optgroup label="مشغلي الوردية الأولى الموصى بهم">
                                  {(monthlyShift?.operators1 || []).map((op, idx) => (
                                    <option key={`m-op1-${idx}`} value={op}>{op}</option>
                                  ))}
                                </optgroup>
                              )}
                              {editingShiftCell.shift === 'afternoon' && (
                                <optgroup label="مشغلي الوردية الثانية الموصى بهم">
                                  {(monthlyShift?.operators2 || []).map((op, idx) => (
                                    <option key={`m-op2-${idx}`} value={op}>{op}</option>
                                  ))}
                                </optgroup>
                              )}
                              {editingShiftCell.shift === 'night' && (
                                <optgroup label="مشغلي الوردية الثالثة الموصى بهم">
                                  {(monthlyShift?.operators3 || []).map((op, idx) => (
                                    <option key={`m-op3-${idx}`} value={op}>{op}</option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="باقي المناوبين">
                                {(monthlyShift?.operators || []).filter(op => {
                                  const list = editingShiftCell.shift === 'morning' ? (monthlyShift?.operators1 || []) :
                                               editingShiftCell.shift === 'afternoon' ? (monthlyShift?.operators2 || []) :
                                               (monthlyShift?.operators3 || []);
                                  return !list.includes(op);
                                }).map((op, idx) => (
                                  <option key={`m-gen-${idx}`} value={op}>{op}</option>
                                ))}
                              </optgroup>
                              <option value="custom-input">✍️ اسم أو مسمى مخصص...</option>
                            </select>
                            
                            {showCustomNameInput && (
                              <input
                                type="text"
                                placeholder="اكتب الاسم أو المسمى المخصص..."
                                value={entry.operatorName}
                                onChange={(e) => {
                                  const updated = [...editingEntries];
                                  updated[index].operatorName = e.target.value;
                                  setEditingEntries(updated);
                                }}
                                className="mt-1.5 bg-panel border border-border-custom text-text-main px-2 py-1 rounded text-xs outline-none focus:ring-1 focus:ring-brand-amber font-sans w-full"
                                autoFocus
                              />
                            )}
                          </div>

                          {/* Status Dropdown */}
                          <div className="w-36">
                            <label className="block text-[10px] text-text-dim font-black mb-1">الحالة / الوضع</label>
                            <select
                              value={showCustomStatusInput ? 'custom-status' : (entry.status || 'عمل')}
                              onChange={(e) => {
                                const val = e.target.value;
                                const updated = [...editingEntries];
                                if (val === 'custom-status') {
                                  updated[index].status = '';
                                } else {
                                  updated[index].status = val;
                                }
                                setEditingEntries(updated);
                              }}
                              className="bg-panel border border-border-custom text-text-main px-2 py-1.5 rounded-md text-[11px] outline-none focus:ring-1 focus:ring-brand-amber font-sans w-full cursor-pointer"
                            >
                              <option value="عمل">عمل / مناوب</option>
                              <option value="راحة">راحة</option>
                              <option value="إجازة">إجازة</option>
                              <option value="مأمورية font-sans">مأمورية</option>
                              <option value="مرضي">مرضي</option>
                              <option value="custom-status">✍️ حالة مخصصة...</option>
                            </select>

                            {showCustomStatusInput && (
                              <input
                                type="text"
                                placeholder="اكتب حالة مخصصة..."
                                value={entry.status}
                                onChange={(e) => {
                                  const updated = [...editingEntries];
                                  updated[index].status = e.target.value;
                                  setEditingEntries(updated);
                                }}
                                className="mt-1.5 bg-panel border border-border-custom text-text-main px-2 py-1 rounded text-xs outline-none focus:ring-1 focus:ring-brand-amber font-sans w-full"
                                autoFocus
                              />
                            )}
                          </div>

                          {/* Delete Item Button */}
                          <button
                            type="button"
                            onClick={() => {
                              const updated = editingEntries.filter((_, i) => i !== index);
                              setEditingEntries(updated);
                            }}
                            className="mt-5 bg-brand-red/10 hover:bg-brand-red/20 text-brand-red p-1.5 rounded-lg border border-brand-red/20 transition-all cursor-pointer self-start"
                            title="حذف المدخل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const recommended = editingShiftCell.shift === 'morning' ? (monthlyShift?.operators1 || []) :
                                        editingShiftCell.shift === 'afternoon' ? (monthlyShift?.operators2 || []) :
                                        (monthlyShift?.operators3 || []);
                    const assignedNames = editingEntries.map(e => e.operatorName);
                    const firstUnassigned = recommended.find(name => !assignedNames.includes(name)) || '';
                    
                    setEditingEntries([...editingEntries, { operatorName: firstUnassigned, status: 'عمل' }]);
                  }}
                  className="bg-brand-green/10 hover:bg-brand-green/20 border border-brand-green/20 text-brand-green text-[11px] font-black py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  إضافة مناوب إضافي
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEntries([...editingEntries, { operatorName: '', status: 'راحة' }]);
                  }}
                  className="bg-brand-cyan/10 hover:bg-brand-cyan/20 border border-brand-cyan/20 text-brand-cyan text-[11px] font-black py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <Coffee className="w-4 h-4" />
                  إضافة حالة مخصصة
                </button>
              </div>

            </div>

            {/* Modal Actions */}
            <div className="flex gap-3 pt-4 border-t border-border-custom/60">
              <button
                type="button"
                onClick={handleSaveEditingEntries}
                className="flex-1 bg-brand-green hover:brightness-105 active:scale-95 text-[#052b14] font-black py-2 px-4 rounded-lg text-xs cursor-pointer transition-all text-center shadow-md"
              >
                حفظ التغييرات
              </button>
              <button
                type="button"
                onClick={() => setEditingShiftCell(null)}
                className="flex-1 bg-panel-alt hover:bg-panel border border-border-custom text-text-main font-bold py-2 px-4 rounded-lg text-xs cursor-pointer transition-all text-center"
              >
                تراجع
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
