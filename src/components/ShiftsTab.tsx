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
import { MonthlyShift, UserPermissions } from '../types';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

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
  permissions?: UserPermissions;
  logoUrl?: string;
  operator?: string;
  isEmbedded?: boolean;
}

export function ShiftsTab({ 
  stationName, 
  setErrorMessage, 
  selectedMonth, 
  setSelectedMonth,
  handleExportShiftsPDF,
  isExportingPdf,
  selectedStationId,
  permissions,
  logoUrl,
  operator,
  isEmbedded = false,
}: ShiftsTabProps) {
  const canManageShifts = permissions?.actions.manageShifts ?? true;
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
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
    <div className="space-y-3" id="shiftsTab" dir="rtl">
      {/* Header Action Bar */}
      <div className="flex flex-wrap justify-between items-center gap-3 bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="text-amber-600 w-4 h-4 shrink-0" />
            جدول الورديات والورادي الشهرية المعتمد للمحطة
          </h3>
          <p className="text-slate-500 text-[11px] mt-0.5 font-medium">تخطيط وتوزيع نوبجيات العمل ومسؤولي الوردية ساعة بساعة بشكل متكامل</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1">
            <span className="text-[11px] font-bold text-slate-600">الشهر:</span>
            <input 
              type="month" 
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || getTodayStr().substring(0, 7))}
              className="bg-transparent text-slate-900 text-xs outline-none font-bold font-mono tabular-nums cursor-pointer"
            />
          </div>

          {canExportPrint && (
            <>
              <button
                onClick={() =>
                  triggerInstitutionalPrint({
                    isEmbedded,
                    setErrorMessage,
                    sectionTitle: 'جدول الورديات الشهري',
                    details: `طباعة جدول توزيع الورديات والمناوبات الشهرية لشهر ${selectedMonth}`,
                  })
                }
                className="bg-amber-600 hover:bg-amber-700 text-white transition-colors flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap"
              >
                طباعة الجدول المؤسسي
              </button>

              <button
                onClick={handleExportShiftsPDF}
                disabled={isExportingPdf}
                className={`bg-emerald-600 hover:bg-emerald-700 text-white transition-colors flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap ${isExportingPdf ? 'opacity-50 cursor-wait' : ''}`}
              >
                {isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-3 items-start no-print">
        {/* Left side: Quick Management and Info */}
        <div className="xl:col-span-1 space-y-3">
          
          {/* 3 Shift Operators Cards */}
          <div className="space-y-3">
            
            {/* Shift 1 Card */}
            <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-[3px] border-t-sky-600 rounded-xl p-3 shadow-2xs">
              <h4 className="text-xs font-extrabold text-sky-900 mb-2 flex items-center gap-1.5 pb-1.5 border-b border-sky-200/70">
                <Sun className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                مشغلو الوردية الأولى (٢٤ ساعة · ٨:٠٠ ص)
              </h4>
              {canManageShifts && (
                <div className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    value={newOperatorName1}
                    onChange={(e) => setNewOperatorName1(e.target.value)}
                    placeholder="مشغل جديد للوردية ١..."
                    className="flex-1 bg-white border border-sky-200 text-slate-900 px-2.5 py-1 rounded-md text-xs outline-none focus:border-sky-600"
                  />
                  <button
                    onClick={handleAddShift1Operator}
                    className="bg-sky-700 hover:bg-sky-800 text-white px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {(!monthlyShift || !monthlyShift.operators1 || monthlyShift.operators1.length === 0) ? (
                <p className="text-slate-400 text-[11px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[110px] overflow-y-auto">
                  {monthlyShift.operators1.map((op, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 bg-white border border-sky-200 text-sky-900 text-[11px] px-2 py-0.5 rounded-md group shadow-2xs">
                      <span className="font-bold">{op}</span>
                      {canManageShifts && (
                        <button onClick={() => handleDeleteShift1Operator(op)} className="text-slate-400 hover:text-red-600 cursor-pointer transition-colors">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Shift 2 Card */}
            <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-[3px] border-t-amber-500 rounded-xl p-3 shadow-2xs">
              <h4 className="text-xs font-extrabold text-amber-900 mb-2 flex items-center gap-1.5 pb-1.5 border-b border-amber-200/70">
                <Coffee className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                مشغلو الوردية الثانية (٢٤ ساعة · ٨:٠٠ ص)
              </h4>
              {canManageShifts && (
                <div className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    value={newOperatorName2}
                    onChange={(e) => setNewOperatorName2(e.target.value)}
                    placeholder="مشغل جديد للوردية ٢..."
                    className="flex-1 bg-white border border-amber-200 text-slate-900 px-2.5 py-1 rounded-md text-xs outline-none focus:border-amber-600"
                  />
                  <button
                    onClick={handleAddShift2Operator}
                    className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {(!monthlyShift || !monthlyShift.operators2 || monthlyShift.operators2.length === 0) ? (
                <p className="text-slate-400 text-[11px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[110px] overflow-y-auto">
                  {monthlyShift.operators2.map((op, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 bg-white border border-amber-200 text-amber-900 text-[11px] px-2 py-0.5 rounded-md group shadow-2xs">
                      <span className="font-bold">{op}</span>
                      {canManageShifts && (
                        <button onClick={() => handleDeleteShift2Operator(op)} className="text-slate-400 hover:text-red-600 cursor-pointer transition-colors">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Shift 3 Card */}
            <div className="bg-gradient-to-b from-indigo-50/85 via-white to-white border border-indigo-200 border-t-[3px] border-t-indigo-600 rounded-xl p-3 shadow-2xs">
              <h4 className="text-xs font-extrabold text-indigo-900 mb-2 flex items-center gap-1.5 pb-1.5 border-b border-indigo-200/70">
                <Moon className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                مشغلو الوردية الثالثة (٢٤ ساعة · ٨:٠٠ ص)
              </h4>
              {canManageShifts && (
                <div className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    value={newOperatorName3}
                    onChange={(e) => setNewOperatorName3(e.target.value)}
                    placeholder="مشغل جديد للوردية ٣..."
                    className="flex-1 bg-white border border-indigo-200 text-slate-900 px-2.5 py-1 rounded-md text-xs outline-none focus:border-indigo-600"
                  />
                  <button
                    onClick={handleAddShift3Operator}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {(!monthlyShift || !monthlyShift.operators3 || monthlyShift.operators3.length === 0) ? (
                <p className="text-slate-400 text-[11px] py-1 text-center italic">لا يوجد مشغلون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[110px] overflow-y-auto">
                  {monthlyShift.operators3.map((op, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 bg-white border border-indigo-200 text-indigo-900 text-[11px] px-2 py-0.5 rounded-md group shadow-2xs">
                      <span className="font-bold">{op}</span>
                      {canManageShifts && (
                        <button onClick={() => handleDeleteShift3Operator(op)} className="text-slate-400 hover:text-red-600 cursor-pointer transition-colors">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* General Operators Card */}
            <div className="bg-gradient-to-b from-slate-100/75 via-white to-white border border-slate-200 border-t-[3px] border-t-slate-500 rounded-xl p-3 shadow-2xs">
              <h4 className="text-xs font-extrabold text-slate-900 mb-2 flex items-center gap-1.5 pb-1.5 border-b border-slate-200/80">
                <Users className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                قائمة المناوبين العامة للمحطة
              </h4>
              {canManageShifts && (
                <div className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    value={newOperatorName}
                    onChange={(e) => setNewOperatorName(e.target.value)}
                    placeholder="اسم مناوب جديد..."
                    className="flex-1 bg-white border border-slate-300 text-slate-900 px-2.5 py-1 rounded-md text-xs outline-none focus:border-sky-600"
                  />
                  <button
                    onClick={handleAddShiftOperator}
                    className="bg-slate-700 hover:bg-slate-800 text-white px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {(!monthlyShift || monthlyShift.operators.length === 0) ? (
                <p className="text-slate-400 text-[11px] py-1 text-center italic">لا يوجد مناوبون مسجلون.</p>
              ) : (
                <div className="flex flex-wrap gap-1 max-h-[110px] overflow-y-auto">
                  {monthlyShift.operators.map((op, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 bg-white border border-slate-200 text-slate-800 text-[11px] px-2 py-0.5 rounded-md group shadow-2xs">
                      <span className="font-bold">{op}</span>
                      {canManageShifts && (
                        <button onClick={() => handleDeleteShiftOperator(op)} className="text-slate-400 hover:text-red-600 cursor-pointer transition-colors">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* Automation Card */}
          {canManageShifts && (
          <div className="bg-gradient-to-b from-teal-50/55 via-white to-white border border-teal-200 border-t-[3px] border-t-teal-600 rounded-xl p-3.5 shadow-2xs space-y-2.5">
            <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 pb-1.5 border-b border-teal-200/70">
              <Layers className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              أدوات وجدولة ذكية للورديات
            </h4>

            <p className="text-slate-600 text-[11px] leading-relaxed">
              استخدم هذه الأدوات لتسريع ملء الجدول الشهري دفعة واحدة بدلاً من التدوين اليدوي لكل يوم:
            </p>

            <div className="space-y-1.5">
              <button
                onClick={handleAutoDistributeShifts}
                className="w-full bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                توزيع دوري تلقائي ذكي
              </button>

              <button
                onClick={handleCopyFromPreviousMonth}
                className="w-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                نسخ نوبجيات الشهر السابق
              </button>

              {!showClearConfirm ? (
                <button
                  onClick={() => setShowClearConfirm(true)}
                  className="w-full bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  تفريغ جدول الشهر بالكامل
                </button>
              ) : (
                <div className="bg-red-50 border border-red-200 rounded-lg p-2 space-y-1.5">
                  <p className="text-[11px] text-red-800 font-bold text-center">هل أنت متأكد من تفريغ نوبجيات الشهر بالكامل؟</p>
                  <div className="flex gap-1.5">
                    <button
                      onClick={handleClearShifts}
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white py-1 rounded text-[11px] font-bold cursor-pointer transition-colors text-center"
                    >
                      تأكيد التفريغ
                    </button>
                    <button
                      onClick={() => setShowClearConfirm(false)}
                      className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 py-1 rounded text-[11px] font-bold cursor-pointer transition-colors text-center"
                    >
                      تراجع
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Right side: Main Calendar Sheet */}
        <div className="xl:col-span-3 space-y-3">
          
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs text-slate-900">
              
              <div className="border-b border-slate-200 pb-3 mb-3">
                <h4 className="text-[11px] font-bold text-emerald-700">الشركة القابضة لمياه الشرب والصرف الصحي</h4>
                <h2 className="text-sm font-extrabold text-slate-900 mt-0.5">جدول توزيع الورديات والمناوبات الشهرية المعتمد (٣ ورادي)</h2>
                <div className="flex flex-wrap items-center gap-2 text-slate-600 text-[11px] font-bold mt-1">
                  <span>المحطة: <span className="text-sky-800 font-extrabold">{stationName || "غير محدد"}</span></span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="tabular-nums">الشهر: <span className="text-amber-800 font-extrabold font-mono">{selectedMonth}</span></span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-emerald-700 font-bold">الورديات تعمل ٢٤ ساعة كاملة تبدأ من الساعة ٨:٠٠ صباحاً</span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-2.5 px-2.5 text-right w-32">التاريخ واليوم</th>
                      <th className="py-2.5 px-2.5 border-r border-slate-300 text-sky-900 w-44">الوردية الأولى (٢٤ ساعة · ٨ ص)</th>
                      <th className="py-2.5 px-2.5 border-r border-slate-300 text-amber-900 w-44">الوردية الثانية (٢٤ ساعة · ٨ ص)</th>
                      <th className="py-2.5 px-2.5 border-r border-slate-300 text-indigo-900 w-44">الوردية الثالثة (٢٤ ساعة · ٨ ص)</th>
                      <th className="py-2.5 px-2.5 border-r border-slate-300 w-56">ملاحظات ومهام خاصة باليوم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {!monthlyShift ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-600 font-semibold">جاري تحميل بيانات جدول الورديات...</td>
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
                            <tr key={day} className="hover:bg-slate-50 text-slate-900">
                              <td className="py-1.5 px-2.5 text-right font-bold bg-slate-50/70 w-32">
                                <span className="text-slate-950 text-xs font-extrabold font-mono tabular-nums">{fullDateStr}</span>
                                <span className="block text-[10.5px] text-slate-700 font-semibold">{dayNameAr}</span>
                              </td>

                              {/* Shift 1 Cell */}
                              <td 
                                onClick={() => {
                                  if (!canManageShifts) return;
                                  setEditingShiftCell({ day, shift: 'morning' });
                                  setEditingEntries(parseShiftString(shiftDay.morning || ''));
                                }}
                                className={`py-1.5 px-2.5 border-r border-slate-300 text-sky-900 font-bold transition-colors text-xs ${canManageShifts ? 'cursor-pointer hover:bg-sky-50' : ''}`}
                              >
                                {shiftDay.morning || '—'}
                              </td>

                              {/* Shift 2 Cell */}
                              <td 
                                onClick={() => {
                                  if (!canManageShifts) return;
                                  setEditingShiftCell({ day, shift: 'afternoon' });
                                  setEditingEntries(parseShiftString(shiftDay.afternoon || ''));
                                }}
                                className={`py-1.5 px-2.5 border-r border-slate-300 text-amber-900 font-bold transition-colors text-xs ${canManageShifts ? 'cursor-pointer hover:bg-amber-50' : ''}`}
                              >
                                {shiftDay.afternoon || '—'}
                              </td>

                              {/* Shift 3 Cell */}
                              <td 
                                onClick={() => {
                                  if (!canManageShifts) return;
                                  setEditingShiftCell({ day, shift: 'night' });
                                  setEditingEntries(parseShiftString(shiftDay.night || ''));
                                }}
                                className={`py-1.5 px-2.5 border-r border-slate-300 text-indigo-900 font-bold transition-colors text-xs ${canManageShifts ? 'cursor-pointer hover:bg-indigo-50' : ''}`}
                              >
                                {shiftDay.night || '—'}
                              </td>

                              {/* Notes */}
                              <td className="py-1.5 px-2.5 border-r border-slate-300 w-56">
                                <input
                                  type="text"
                                  readOnly={!canManageShifts}
                                  value={shiftDay.note || ''}
                                  onChange={(e) => canManageShifts && handleUpdateShiftDayNote(day, e.target.value)}
                                  placeholder={canManageShifts ? "إضافة مهام أو ملاحظات..." : "—"}
                                  className="w-full bg-transparent border-none text-slate-900 font-medium focus:bg-sky-50 focus:outline-none px-1.5 py-0.5 rounded text-xs text-right"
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
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs text-slate-900 no-print">
              <div className="border-b border-slate-200 pb-2.5 mb-3 flex justify-between items-center">
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Users className="text-sky-700 w-4 h-4" />
                    جدول كميات وإحصائيات نوبجيات المشغلين لشهر {selectedMonth}
                  </h3>
                  <p className="text-slate-600 text-[11px] font-medium mt-0.5">حساب تلقائي لعدد أيام العمل والراحات والإجازات لكل مشغل بناءً على جدول الورديات المعتمد</p>
                </div>
              </div>
              
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-2.5 px-3 text-right">اسم المشغل</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-sky-900">الوردية الأولى (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-amber-900">الوردية الثانية (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-indigo-900">الوردية الثالثة (٢٤ ساعة)</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-emerald-900">إجمالي أيام العمل</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-slate-700">أيام الراحة</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 text-rose-800">الغياب والإجازات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 font-mono tabular-nums">
                    {calculateOperatorStats().length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-600 italic font-sans">لا يوجد مشغلون أو بيانات لحساب إحصائياتهم حالياً.</td>
                      </tr>
                    ) : (
                      calculateOperatorStats().map((row) => (
                        <tr key={row.name} className="hover:bg-slate-50 text-slate-900">
                          <td className="py-2 px-3 text-right font-extrabold font-sans text-xs text-slate-950">{row.name}</td>
                          <td className="py-2 px-3 border-r border-slate-300 text-sky-900 font-bold">{row.morning.toLocaleString('ar-EG')}</td>
                          <td className="py-2 px-3 border-r border-slate-300 text-amber-900 font-bold">{row.afternoon.toLocaleString('ar-EG')}</td>
                          <td className="py-2 px-3 border-r border-slate-300 text-indigo-900 font-bold">{row.night.toLocaleString('ar-EG')}</td>
                          <td className="py-2 px-3 border-r border-slate-300 bg-emerald-50 text-emerald-900 font-extrabold text-xs">{row.totalWork.toLocaleString('ar-EG')} أيام</td>
                          <td className="py-2 px-3 border-r border-slate-300 text-slate-700 font-bold">{row.rest.toLocaleString('ar-EG')}</td>
                          <td className="py-2 px-3 border-r border-slate-300 text-rose-800 font-bold">{(row.vacation + row.sick + row.mission).toLocaleString('ar-EG')}</td>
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
      <div className="hidden print:block printable-report-sheet text-slate-900 bg-white p-0 font-sans" id="printableShiftsReport" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-SHF-01"
          title="جدول توزيع الورديات والمناوبات الشهرية المعتمد (٣ ورادي)"
          subtitle="نظام الورديات يعمل ٢٤ ساعة كاملة تبدأ من الساعة ٨:٠٠ صباحاً"
          stationName={stationName}
          reportDate={selectedMonth}
          preparedBy={operator}
          logoUrl={logoUrl}
          classification="سجل مناوبات رسمي"
        >
          <div className="mb-2.5">
            <h3 className="text-[12px] font-black text-sky-950 border-b-2 border-sky-800 pb-0.5 mb-1">
              أولاً: جدول توزيع الورديات والمناوبات الشهرية لشهر ({selectedMonth})
            </h3>
            <table className="w-full text-[10px] text-center border-collapse border-2 border-sky-950 bg-white">
              <thead>
                <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                  <th className="py-1 px-1.5 border border-slate-400 text-right w-28">التاريخ واليوم</th>
                  <th className="py-1 px-1.5 border border-slate-400 w-44 text-amber-900">الوردية الأولى (٢٤ ساعة تبدأ ٨ ص)</th>
                  <th className="py-1 px-1.5 border border-slate-400 w-44 text-sky-950">الوردية الثانية (٢٤ ساعة تبدأ ٨ ص)</th>
                  <th className="py-1 px-1.5 border border-slate-400 w-44 text-indigo-900">الوردية الثالثة (٢٤ ساعة تبدأ ٨ ص)</th>
                  <th className="py-1 px-1.5 border border-slate-400 text-right">ملاحظات ومهام خاصة باليوم</th>
                </tr>
              </thead>
              <tbody>
                {!monthlyShift ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-center border border-slate-400 text-slate-600 font-semibold">جاري تحميل بيانات جدول الورديات...</td>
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
                        <tr key={day}>
                          <td className="py-1 px-1.5 text-right font-extrabold w-28 border border-slate-400 whitespace-nowrap">
                            <span className="font-mono text-sky-950">{fullDateStr}</span>
                            <span className="inline-block mr-1.5 text-[9.5px] text-sky-900 font-bold">({dayNameAr})</span>
                          </td>
                          <td className="py-1 px-1.5 border border-slate-400 font-bold text-amber-950">{shiftDay.morning || '—'}</td>
                          <td className="py-1 px-1.5 border border-slate-400 font-bold text-sky-950">{shiftDay.afternoon || '—'}</td>
                          <td className="py-1 px-1.5 border border-slate-400 font-bold text-indigo-950">{shiftDay.night || '—'}</td>
                          <td className="py-1 px-1.5 text-right border border-slate-400 font-semibold text-slate-700">{shiftDay.note || ''}</td>
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>

          {/* Printable Operator Stats Table */}
          <div className="mt-2.5 pt-1">
            <h3 className="text-[12px] font-black text-emerald-950 border-b-2 border-emerald-800 pb-0.5 mb-1">
              ثانياً: جدول كميات وإحصائيات نوبتجيات المشغلين لشهر ({selectedMonth})
            </h3>
            <table className="w-full text-[10px] text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
              <thead>
                <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                  <th className="py-1 px-1.5 border border-slate-400 text-right">اسم المشغل</th>
                  <th className="py-1 px-1.5 border border-slate-400 text-amber-900">الوردية الأولى (٢٤ ساعة)</th>
                  <th className="py-1 px-1.5 border border-slate-400 text-sky-950">الوردية الثانية (٢٤ ساعة)</th>
                  <th className="py-1 px-1.5 border border-slate-400 text-indigo-900">الوردية الثالثة (٢٤ ساعة)</th>
                  <th className="py-1 px-1.5 border border-slate-400 font-black text-emerald-900">إجمالي أيام العمل</th>
                  <th className="py-1 px-1.5 border border-slate-400">أيام الراحة</th>
                  <th className="py-1 px-1.5 border border-slate-400 text-rose-800">الغياب والإجازات</th>
                </tr>
              </thead>
              <tbody>
                {calculateOperatorStats().length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-2 text-center border border-slate-400 text-slate-600 font-semibold">لا توجد بيانات حالياً.</td>
                  </tr>
                ) : (
                  calculateOperatorStats().map((row) => (
                    <tr key={row.name}>
                      <td className="py-1 px-1.5 text-right font-extrabold border border-slate-400 text-slate-950">{row.name}</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-mono text-amber-800 font-extrabold">{row.morning}</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-mono text-sky-900 font-extrabold">{row.afternoon}</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-mono text-indigo-800 font-extrabold">{row.night}</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-black text-emerald-800">{row.totalWork} يوم</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-mono font-bold text-slate-700">{row.rest}</td>
                      <td className="py-1 px-1.5 border border-slate-400 font-mono font-extrabold text-rose-800">{row.vacation + row.sick + row.mission}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            <PrintReportSignatures
              preparedBy={operator}
              roles={[
                'مسؤول إعداد الجدول',
                'مدير المحطة',
                'مراجع شؤون العاملين',
                'اعتماد مدير عام التشغيل',
              ]}
            />
          </div>
        </PrintReportLayout>
      </div>

      {/* Multi-Person and Multi-Status Edit Modal */}
      {editingShiftCell && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-[100] p-3 no-print" onClick={() => setEditingShiftCell(null)}>
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl p-4 sm:p-5 relative overflow-hidden flex flex-col max-h-[90vh] text-slate-900" onClick={(e) => e.stopPropagation()} dir="rtl">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-3.5">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-amber-600" />
                  تعديل مناوبي وحالات الوردية
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5 font-bold">
                  يوم <span className="tabular-nums font-mono">{editingShiftCell.day}</span> من <span className="tabular-nums font-mono">{selectedMonth}</span> · {editingShiftCell.shift === 'morning' ? 'الوردية الأولى (٢٤ ساعة)' : editingShiftCell.shift === 'afternoon' ? 'الوردية الثانية (٢٤ ساعة)' : 'الوردية الثالثة (٢٤ ساعة)'}
                </p>
              </div>
              <button 
                onClick={() => setEditingShiftCell(null)} 
                className="text-slate-500 hover:text-slate-900 hover:bg-slate-100 p-1.5 rounded-lg transition-colors cursor-pointer"
                aria-label="إغلاق النافذة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body / Entries list */}
            <div className="space-y-3 overflow-y-auto mb-4 flex-1 px-0.5">
              {editingEntries.length === 0 ? (
                <div className="text-center py-6 text-slate-500 text-xs bg-slate-50 border border-dashed border-slate-300 rounded-lg">
                  لم يتم تعيين أي مناوب أو حالة لهذه الوردية بعد.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {editingEntries.map((entry, index) => {
                    const isPredefined = monthlyShift?.operators.includes(entry.operatorName) || false;
                    const showCustomNameInput = entry.operatorName === 'custom-input' || (!isPredefined && entry.operatorName !== '' && entry.operatorName !== 'راحة' && entry.operatorName !== 'إجازة' && entry.operatorName !== 'مرضي' && entry.operatorName !== 'مأمورية');

                    const predefinedStatuses = ['عمل', 'راحة', 'إجازة', 'مأمورية', 'مرضي'];
                    const isStatusPredefined = predefinedStatuses.includes(entry.status);
                    const showCustomStatusInput = entry.status === 'custom-status' || (!isStatusPredefined && entry.status !== '');

                    return (
                      <div key={index} className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-2">
                        <div className="flex gap-2.5 items-start">
                          
                          {/* Name Dropdown */}
                          <div className="flex-1 min-w-0">
                            <label className="block text-[10px] text-slate-600 font-bold mb-1">اسم المناوب / المسمى</label>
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
                              className="bg-white border border-slate-300 text-slate-900 px-2 py-1.5 rounded-md text-xs outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 font-sans w-full cursor-pointer"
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
                              <option value="custom-input">اسم أو مسمى مخصص...</option>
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
                                className="mt-1.5 bg-white border border-slate-300 text-slate-900 px-2 py-1 rounded-md text-xs outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 font-sans w-full"
                                autoFocus
                              />
                            )}
                          </div>

                          {/* Status Dropdown */}
                          <div className="w-36 shrink-0">
                            <label className="block text-[10px] text-slate-600 font-bold mb-1">الحالة / الوضع</label>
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
                              className="bg-white border border-slate-300 text-slate-900 px-2 py-1.5 rounded-md text-xs outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 font-sans w-full cursor-pointer"
                            >
                              <option value="عمل">عمل / مناوب</option>
                              <option value="راحة">راحة</option>
                              <option value="إجازة">إجازة</option>
                              <option value="مأمورية">مأمورية</option>
                              <option value="مرضي">مرضي</option>
                              <option value="custom-status">حالة مخصصة...</option>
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
                                className="mt-1.5 bg-white border border-slate-300 text-slate-900 px-2 py-1 rounded-md text-xs outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 font-sans w-full"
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
                            className="mt-5 bg-red-50 hover:bg-red-100 text-red-700 p-1.5 rounded-md border border-red-200 transition-colors cursor-pointer self-start"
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
              <div className="grid grid-cols-2 gap-2.5 pt-1">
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
                  className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة مناوب إضافي
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEntries([...editingEntries, { operatorName: '', status: 'راحة' }]);
                  }}
                  className="bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Coffee className="w-3.5 h-3.5" />
                  إضافة حالة مخصصة
                </button>
              </div>

            </div>

            {/* Modal Actions */}
            <div className="flex gap-2.5 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSaveEditingEntries}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded-lg text-xs cursor-pointer transition-colors text-center shadow-2xs"
              >
                حفظ التغييرات
              </button>
              <button
                type="button"
                onClick={() => setEditingShiftCell(null)}
                className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold py-2 px-4 rounded-lg text-xs cursor-pointer transition-colors text-center"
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
