import React, { useState, useEffect, Fragment } from 'react';
import html2pdf from 'html2pdf.js';
import { 
  Play, 
  Square, 
  Plus, 
  Download, 
  Trash2, 
  Clock, 
  User, 
  Search, 
  Filter, 
  Activity, 
  Calendar, 
  Eye,
  Droplet,
  GripVertical,
  Printer
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  limit,
  getDocs
} from 'firebase/firestore';
import { db } from '../firebase';
import { Pump, PumpEvent, DailySheet, DailySheetRow, UserPermissions } from '../types';
import { EditableCell } from './EditableCell';
import { processBackwashAutomationForStation } from '../lib/backwashAutomation';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

const DEFAULT_HOURS = [
  "8:00 ص", "9:00 ص", "10:00 ص", "11:00 ص", "12:00 م", "1:00 م", "2:00 م", "3:00 م",
  "4:00 م", "5:00 م", "6:00 م", "7:00 م", "8:00 م", "9:00 م", "10:00 م", "11:00 م",
  "12:00 ص", "1:00 ص", "2:00 ص", "3:00 ص", "4:00 ص", "5:00 ص", "6:00 ص", "7:00 ص"
];

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function getTodayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function renderOdometer(seconds: number, compact = false) {
  const hours = seconds / 3600;
  const [intPart, decPart] = hours.toFixed(1).split('.');
  return (
    <div className={`flex items-center gap-[1.5px] bg-slate-900 border border-slate-700 rounded-md shadow-inner w-fit font-mono tabular-nums ${compact ? 'px-1.5 py-0.5 text-[11px]' : 'p-1 text-sm'}`} style={{ direction: 'ltr' }}>
      {intPart.padStart(5, '0').split('').map((char, idx) => (
        <span key={idx} className={`bg-slate-800 text-emerald-300 text-center font-bold rounded-[2px] border-r border-slate-950/60 ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{char}</span>
      ))}
      <span className="text-slate-400 font-bold self-end pb-0.5 px-0.5">.</span>
      <span className={`bg-slate-800 text-rose-400 text-center font-bold rounded-[2px] ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{decPart}</span>
      <span className={`text-slate-300 font-sans self-center pl-1 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[10px]'}`}>س</span>
    </div>
  );
}

function isExcludedStation(name: string): boolean {
  if (!name) return false;
  const clean = (str: string) => {
    return str
      .replace(/[أإآا]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, '')
      .trim();
  };
  
  const cleanName = clean(name);
  const excludedKeywords = [
    clean('محطة مياه الكشلة'),
    clean('محطة مياه محلة ابوعلي'),
    clean('محطة مياه دسوق'),
    clean('محطة مياه محلة ابوعلي المدمجة'),
    clean('الكشلة'),
    clean('محلة ابوعلي'),
    clean('دسوق'),
    clean('محلة ابوعلي المدمجة')
  ];
  
  return excludedKeywords.some(keyword => cleanName.includes(keyword));
}

interface WashPumpsTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function WashPumpsTab({ operator, stationName, setErrorMessage, selectedStationId, permissions, logoUrl, isEmbedded }: WashPumpsTabProps) {
  const canTogglePumps = permissions?.actions.togglePumps ?? true;
  const canAddDelete = permissions?.actions.addDeleteEquipment ?? true;
  const canEditSpecs = permissions?.actions.editEquipmentSpecs ?? true;
  const canEditSheets = permissions?.actions.editHourlySheets ?? true;
  const canExport = permissions?.actions.exportAndPrint ?? true;
  const canDeleteLogs = permissions?.actions.deleteLogs ?? true;
  const [washPumps, setWashPumps] = useState<Pump[]>([]);
  const [washEvents, setWashEvents] = useState<PumpEvent[]>([]);
  const [washDailySheet, setWashDailySheet] = useState<DailySheet | null>(null);
  const [selectedWashDate, setSelectedWashDate] = useState<string>(getTodayStr());
  
  const [washFilterPumpId, setWashFilterPumpId] = useState<string>('all');
  const [washSearchQuery, setWashSearchQuery] = useState<string>('');
  
  const [washStopPumpModal, setWashStopPumpModal] = useState<Pump | null>(null);
  const [washStopNote, setWashStopNote] = useState<string>('');
  const [washDeletePumpModal, setWashDeletePumpModal] = useState<{ id: string; name: string } | null>(null);
  const [washDeleteEventModal, setWashDeleteEventModal] = useState<string | null>(null);
  
  const [showAddWashPumpModal, setShowAddWashPumpModal] = useState<boolean>(false);
  const [newWashPumpName, setNewWashPumpName] = useState<string>('');
  const [newWashPumpDischarge, setNewWashPumpDischarge] = useState<string>('');
  const [newWashPumpPressure, setNewWashPumpPressure] = useState<string>('');
  const [newWashPumpAmperage, setNewWashPumpAmperage] = useState<string>('');
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [tick, setTick] = useState<number>(0);

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      return;
    }

    const updatedList = [...washPumps];
    const [draggedItem] = updatedList.splice(draggedIndex, 1);
    updatedList.splice(targetIndex, 0, draggedItem);

    setWashPumps(updatedList);
    setDraggedIndex(null);

    try {
      const promises = updatedList.map((pump, idx) => {
        return updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), {
          order: idx
        });
      });
      await Promise.all(promises);
    } catch (err: any) {
      console.error("Error updating pump orders:", err);
      setErrorMessage(`خطأ أثناء حفظ الترتيب الجديد: ${err.message || err}`);
    }
  };

  // Live timer tick for active pumps & backwash automation sequence
  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
      processBackwashAutomationForStation(selectedStationId);
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedStationId]);

  // Real-time listener for Wash Pumps
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'washPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => {
        const orderA = (a as any).order ?? 0;
        const orderB = (b as any).order ?? 0;
        return orderA - orderB;
      });
      setWashPumps(list);

      if (snapshot.empty) {
        const seeds = ['طلمبة غسيل 1', 'طلمبة غسيل 2', 'بلاور 1', 'بلاور 2'];
        seeds.forEach((name, idx) => {
          const pId = uid();
          setDoc(doc(db, 'stations', selectedStationId, 'washPumps', pId), {
            id: pId,
            name,
            status: 'stopped',
            currentStart: null,
            totalSeconds: 0,
            order: Date.now() + idx * 1000
          }).catch(err => {
            console.error("Error seeding default wash equipment:", err);
            setErrorMessage(`فشل إعداد معدات الغسيل والبلاورات التلقائية: ${err.message || err}`);
          });
        });
      }
    }, (error) => {
      console.error("Wash pumps listener error:", error);
      setErrorMessage(`خطأ في جلب بيانات طلمبات الغسيل والبلاورات: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Real-time listener for Wash Events
  useEffect(() => {
    const q = query(collection(db, 'stations', selectedStationId, 'washEvents'), orderBy('timestamp', 'desc'), limit(200));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setWashEvents(list);
    }, (error) => {
      console.error("Wash events listener error:", error);
      setErrorMessage(`خطأ في جلب سجل أحداث الغسيل والبلاورات: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Real-time listener for the Wash 24-hour Daily Sheet
  useEffect(() => {
    const docRef = doc(db, 'stations', selectedStationId, 'wash_daily_sheets', selectedWashDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setWashDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = DEFAULT_HOURS.map(hour => ({
          hourLabel: hour,
          totalFlow: '',
          voltage: '',
          ampPhase1: '',
          ampPhase2: '',
          ampPhase3: '',
          pump1Flow: '',
          pump1Amps: '',
          pump2Flow: '',
          pump2Amps: '',
          pump3Flow: '',
          pump3Amps: '',
          notes: ''
        }));
        setWashDailySheet({
          dateStr: selectedWashDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      console.error("Wash daily sheet listener error:", error);
      setErrorMessage(`خطأ في جلب مخطط تشغيل الغسيل والبلاورات اليومي: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedWashDate, selectedStationId, setErrorMessage]);

  // Helpers
  const formatDateTime = (timestamp: number) => {
    const d = new Date(timestamp);
    return d.toLocaleString('ar-EG', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getWashPumpLiveSeconds = (pump: Pump) => {
    let total = pump.totalSeconds || 0;
    const isBlower = pump.name.includes('بلاور') || pump.name.toLowerCase().includes('blower');
    const maxCycleSecs = isBlower ? 10 * 60 : 14 * 60;

    if (pump.status === 'running' && pump.currentStart) {
      const elapsedSecs = (Date.now() - pump.currentStart) / 1000;
      total += Math.min(elapsedSecs, maxCycleSecs);
    }
    return total;
  };

  const handleToggleWashPump = async (pumpId: string) => {
    if (!canTogglePumps) {
      setErrorMessage('عذراً، غير مصرح لك بتشغيل أو إيقاف معدات الغسيل.');
      return;
    }
    const pump = washPumps.find(p => p.id === pumpId);
    if (!pump) return;
    try {
      setErrorMessage('');
      if (pump.status === 'stopped') {
        await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pumpId), {
          status: 'running',
          currentStart: Date.now()
        });
        const eventId = uid();
        await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', eventId), {
          id: eventId,
          pumpId: pump.id,
          pumpName: pump.name,
          type: 'start',
          timestamp: Date.now(),
          operator,
          note: ''
        });
        (window as any).logUserActivity?.('update', 'معدات غسيل المرشحات والبلورات', `بدء تشغيل معدة الغسيل: ${pump.name}`);

        // Check if starting blower 1 or 2
        const isBlower1Or2 = pump.name.includes('بلاور 1') || pump.name.includes('بلاور 2') || 
                             pump.name.toLowerCase().includes('blower 1') || pump.name.toLowerCase().includes('blower 2');
        if (isBlower1Or2 && !isExcludedStation(stationName)) {
          try {
            const unitsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'treatmentUnits'));
            const updatePromises = unitsSnap.docs.map(uDoc => {
              const uData = uDoc.data();
              const isClarifier = uData.type === 'clarifier' || uData.type === 'clarifier_rect';
              const targetStatus = isClarifier ? 'out_of_service' : 'backwashing';
              return updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', uDoc.id), {
                status: targetStatus
              });
            });
            await Promise.all(updatePromises);
            (window as any).logUserActivity?.('update', 'وحدات المعالجة', `تغيير حالة الفلاتر تلقائياً إلى (غسيل عكسي) والمروبات إلى (توقف) بسبب بدء تشغيل ${pump.name}`);
          } catch (err: any) {
            console.error("Error setting units status on blower start:", err);
          }
        }
      } else {
        setWashStopPumpModal(pump);
        setWashStopNote('');
      }
    } catch (e: any) {
      console.error("Error toggling wash pump status:", e);
      setErrorMessage(`حدث خطأ أثناء تغيير حالة معدة الغسيل/البلاور: ${e.message || e}`);
    }
  };

  const confirmStopWashPump = async () => {
    if (!washStopPumpModal) return;
    try {
      setErrorMessage('');
      const elapsed = washStopPumpModal.currentStart ? (Date.now() - washStopPumpModal.currentStart) / 1000 : 0;
      await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', washStopPumpModal.id), {
        status: 'stopped',
        totalSeconds: washStopPumpModal.totalSeconds + elapsed,
        currentStart: null
      });
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', eventId), {
        id: eventId,
        pumpId: washStopPumpModal.id,
        pumpName: washStopPumpModal.name,
        type: 'stop',
        timestamp: Date.now(),
        operator,
        note: washStopNote.trim()
      });
      (window as any).logUserActivity?.('update', 'معدات غسيل المرشحات والبلورات', `إيقاف تشغيل معدة الغسيل: ${washStopPumpModal.name}${washStopNote.trim() ? ` بملحوظة: ${washStopNote.trim()}` : ''}`);

      // Check if stopping wash pump 1 or 2
      const isWashPump1Or2 = washStopPumpModal.name.includes('طلمبة غسيل 1') || washStopPumpModal.name.includes('طلمبة غسيل 2') ||
                             washStopPumpModal.name.toLowerCase().includes('wash pump 1') || washStopPumpModal.name.toLowerCase().includes('wash pump 2');
      if (isWashPump1Or2 && !isExcludedStation(stationName)) {
        try {
          const unitsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'treatmentUnits'));
          const updatePromises = unitsSnap.docs.map(uDoc => 
            updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', uDoc.id), {
              status: 'active'
            })
          );
          await Promise.all(updatePromises);
          (window as any).logUserActivity?.('update', 'وحدات المعالجة', `تغيير حالة جميع وحدات المعالجة تلقائياً إلى (نشط / يعمل) بسبب إيقاف تشغيل ${washStopPumpModal.name}`);
        } catch (err: any) {
          console.error("Error setting units to active:", err);
        }
      }

      setWashStopPumpModal(null);
    } catch (e: any) {
      console.error("Error stopping wash pump:", e);
      setErrorMessage(`حدث خطأ أثناء إيقاف معدة الغسيل/البلاور: ${e.message || e}`);
    }
  };

  const handleAddWashPump = () => {
    if (!canAddDelete) {
      setErrorMessage('عذراً، غير مصرح لك بإضافة معدات غسيل جديدة.');
      return;
    }
    setNewWashPumpName(`معدة ${washPumps.length + 1}`);
    setNewWashPumpDischarge('');
    setNewWashPumpPressure('');
    setNewWashPumpAmperage('');
    setShowAddWashPumpModal(true);
  };

  const confirmAddWashPump = async () => {
    if (!newWashPumpName.trim()) {
      setErrorMessage('الرجاء إدخال اسم المعدة');
      return;
    }
    try {
      setErrorMessage('');
      const pumpId = uid();
      const dischargeNum = newWashPumpDischarge.trim() !== '' ? parseFloat(newWashPumpDischarge) : null;
      const pressureNum = newWashPumpPressure.trim() !== '' ? parseFloat(newWashPumpPressure) : null;
      const amperageNum = newWashPumpAmperage.trim() !== '' ? parseFloat(newWashPumpAmperage) : null;

      await setDoc(doc(db, 'stations', selectedStationId, 'washPumps', pumpId), {
        id: pumpId,
        name: newWashPumpName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        order: Date.now(),
        discharge: dischargeNum,
        pressure: pressureNum,
        amperage: amperageNum
      });

      const eventId = uid();
      const detailParts = [];
      if (dischargeNum !== null) detailParts.push(`تصرف: ${dischargeNum} لتر/ثانية`);
      if (pressureNum !== null) detailParts.push(`ضغط: ${pressureNum} بار`);
      if (amperageNum !== null) detailParts.push(`أمبير: ${amperageNum} أمبير`);
      const detailsStr = detailParts.length > 0 ? ` (${detailParts.join(' - ')})` : '';
      const noteStr = `تم إضافة معدة جديدة: ${newWashPumpName.trim()}${detailsStr}`;

      await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', eventId), {
        id: eventId,
        pumpId: pumpId,
        pumpName: newWashPumpName.trim(),
        type: 'add',
        timestamp: Date.now(),
        operator,
        note: noteStr
      });

      (window as any).logUserActivity?.('create', 'معدات غسيل المرشحات والبلورات', `تم إضافة معدة غسيل/بلاور جديدة باسم: ${newWashPumpName.trim()}`);

      setShowAddWashPumpModal(false);
      setNewWashPumpName('');
      setNewWashPumpDischarge('');
      setNewWashPumpPressure('');
      setNewWashPumpAmperage('');
    } catch (e: any) {
      console.error("Error adding wash pump:", e);
      setErrorMessage(`حدث خطأ أثناء إضافة المعدة: ${e.message || e}`);
    }
  };

  const handleDeleteWashPump = (pumpId: string, name: string) => {
    if (!canAddDelete) {
      setErrorMessage('عذراً، غير مصرح لك بحذف معدات الغسيل.');
      return;
    }
    setWashDeletePumpModal({ id: pumpId, name });
  };

  const confirmDeleteWashPump = async () => {
    if (!washDeletePumpModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'washPumps', washDeletePumpModal.id));
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', eventId), {
        id: eventId,
        pumpId: washDeletePumpModal.id,
        pumpName: washDeletePumpModal.name,
        type: 'delete',
        timestamp: Date.now(),
        operator,
        note: `تم إزالة المعدة`
      });
      (window as any).logUserActivity?.('delete', 'معدات غسيل المرشحات والبلورات', `تم حذف معدة الغسيل: ${washDeletePumpModal.name}`);
      setWashDeletePumpModal(null);
    } catch (e: any) {
      console.error("Error deleting wash pump:", e);
      setErrorMessage(`حدث خطأ أثناء حذف المعدة: ${e.message || e}`);
    }
  };

  const handleRenameWashPump = async (pumpId: string, newName: string) => {
    if (!canEditSpecs) return;
    if (!newName.trim()) return;
    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pumpId), { name: newName });
      (window as any).logUserActivity?.('edit', 'معدات غسيل المرشحات والبلورات', `تم تعديل اسم معدة الغسيل إلى: ${newName}`);
    } catch (e: any) {
      console.error("Error renaming wash pump:", e);
      setErrorMessage(`حدث خطأ أثناء إعادة تسمية المعدة: ${e.message || e}`);
    }
  };

  const handleDeleteWashEvent = (eventId: string) => {
    if (!canDeleteLogs) {
      setErrorMessage('عذراً، غير مصرح لك بحذف سجلات الأحداث.');
      return;
    }
    setWashDeleteEventModal(eventId);
  };

  const confirmDeleteWashEvent = async () => {
    if (!washDeleteEventModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'washEvents', washDeleteEventModal));
      setWashDeleteEventModal(null);
    } catch (e: any) {
      console.error("Error deleting wash event:", e);
      setErrorMessage(`حدث خطأ أثناء حذف الحدث: ${e.message || e}`);
    }
  };

  const getWashHourTimeRange = (hourLabel: string, dateStr: string) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const match = hourLabel.match(/(\d+):00\s+(ص|م)/);
    if (!match) return null;
    let hr = parseInt(match[1], 10);
    const period = match[2];
    if (period === 'م' && hr !== 12) {
      hr += 12;
    } else if (period === 'ص' && hr === 12) {
      hr = 0;
    }
    const targetDate = new Date(year, month - 1, day, hr, 0, 0, 0);
    if (hr < 8) {
      targetDate.setDate(targetDate.getDate() + 1);
    }
    const startMs = targetDate.getTime();
    const endMs = startMs + 60 * 60 * 1000;
    return { startMs, endMs };
  };

  const getWashPumpRunningIntervals = (pumpId: string) => {
    const pump = washPumps.find(p => p.id === pumpId);
    const pumpName = pump?.name || '';
    const isBlowerName = pumpName.includes('بلاور') || pumpName.toLowerCase().includes('blower');
    const defaultRunMs = isBlowerName ? 10 * 60 * 1000 : 14 * 60 * 1000;
    const maxCycleMs = isBlowerName ? 10 * 60 * 1000 : 14 * 60 * 1000;

    const pumpEvents = [...washEvents]
      .filter(e => e.pumpId === pumpId && (e.type === 'start' || e.type === 'stop'))
      .sort((a, b) => a.timestamp - b.timestamp);

    const intervals: { start: number; end: number }[] = [];
    let activeStart: number | null = null;

    pumpEvents.forEach(e => {
      if (e.type === 'start') {
        activeStart = e.timestamp;
      } else if (e.type === 'stop') {
        if (activeStart !== null) {
          const duration = e.timestamp - activeStart;
          const cappedEnd = duration > (maxCycleMs + 2 * 60 * 1000) ? activeStart + maxCycleMs : e.timestamp;
          intervals.push({ start: activeStart, end: cappedEnd });
          activeStart = null;
        } else {
          // Orphaned stop event: estimate realistic start based on wash cycle duration
          const estimatedStart = Math.max(0, e.timestamp - defaultRunMs);
          intervals.push({ start: estimatedStart, end: e.timestamp });
        }
      }
    });

    if (activeStart !== null) {
      const nowMs = Date.now();
      const elapsed = nowMs - activeStart;
      const cappedEnd = elapsed > maxCycleMs ? activeStart + maxCycleMs : nowMs;
      intervals.push({ start: activeStart, end: cappedEnd });
    }

    return intervals;
  };

  const getWashPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getWashHourTimeRange(hourLabel, selectedWashDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    const intervals = getWashPumpRunningIntervals(pumpId);
    let totalOverlapMs = 0;
    intervals.forEach(interval => {
      const overlapStart = Math.max(interval.start, startMs);
      const overlapEnd = Math.min(interval.end, endMs);
      if (overlapStart < overlapEnd) {
        totalOverlapMs += (overlapEnd - overlapStart);
      }
    });
    return Math.round(totalOverlapMs / (60 * 1000));
  };

  const getWashPumpDisplayValues = (row: DailySheetRow, pump: Pump) => {
    const pData = row.pumpsData?.[pump.id] || { flow: '', amps: '' };
    const activeMins = getWashPumpActiveMinutesInInterval(pump.id, row.hourLabel);
    const wasRunning = activeMins > 0;
    let displayFlow = pData.flow;
    let displayAmps = pData.amps;
    if (wasRunning) {
      if (displayFlow === '') {
        displayFlow = pump.discharge !== null && pump.discharge !== undefined ? pump.discharge.toString() : '';
      }
      if (displayAmps === '') {
        displayAmps = pump.amperage !== null && pump.amperage !== undefined ? pump.amperage.toString() : '';
      }
    } else {
      if (displayFlow === '') displayFlow = '0';
      if (displayAmps === '') displayAmps = '0';
    }
    return { flow: displayFlow, amps: displayAmps, activeMins, wasRunning };
  };

  const getWashRowTotalFlow = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    washPumps.forEach((pump) => {
      const pDisp = getWashPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getWashRowTotalAmps = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    washPumps.forEach((pump) => {
      const pDisp = getWashPumpDisplayValues(row, pump);
      if (pDisp.amps !== '') {
        const val = parseFloat(pDisp.amps);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const handleWashCellChange = async (rowIndex: number, field: keyof DailySheetRow, value: string) => {
    if (!washDailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...washDailySheet.rows];
      updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field]: value };
      setWashDailySheet({ ...washDailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'wash_daily_sheets', selectedWashDate), {
        dateStr: selectedWashDate,
        rows: updatedRows
      });

      let fieldLabel: string = field;
      if (field === 'voltage') fieldLabel = 'الجهد الكهربائي';
      else if (field === 'notes') fieldLabel = 'الملاحظات';
      else if (field === 'totalFlow') fieldLabel = 'إجمالي التصرف';
      (window as any).logUserActivity?.('edit', 'تقرير غسيل المرشحات والبلورات', `تعديل حقل (${fieldLabel}) في الساعة رقم (${rowIndex + 1}) ليصبح: ${value}`);
    } catch (e: any) {
      console.error("Error saving wash daily sheet cell:", e);
      setErrorMessage(`حدث خطأ أثناء حفظ التعديل: ${e.message || e}`);
    }
  };

  const handleWashPumpCellChange = async (rowIndex: number, pumpId: string, field: 'flow' | 'amps', value: string) => {
    if (!washDailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...washDailySheet.rows];
      const r = updatedRows[rowIndex];
      const currentPumpsData = r.pumpsData || {};
      const currentPumpData = currentPumpsData[pumpId] || { flow: '', amps: '' };
      const newPumpsData = {
        ...currentPumpsData,
        [pumpId]: { ...currentPumpData, [field]: value }
      };
      updatedRows[rowIndex] = { ...r, pumpsData: newPumpsData };
      setWashDailySheet({ ...washDailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'wash_daily_sheets', selectedWashDate), {
        dateStr: selectedWashDate,
        rows: updatedRows
      });

      const pumpObj = washPumps.find(p => p.id === pumpId);
      const pumpDisplayName = pumpObj ? pumpObj.name : `معدة ${pumpId}`;
      const fieldLabel = field === 'flow' ? 'التصرف' : 'الامبير';
      (window as any).logUserActivity?.('edit', 'تقرير غسيل المرشحات والبلورات', `تعديل حقل (${fieldLabel}) لـ (${pumpDisplayName}) في الساعة رقم (${rowIndex + 1}) ليصبح: ${value}`);
    } catch (e: any) {
      console.error("Error saving wash daily sheet pump cell:", e);
      setErrorMessage(`حدث خطأ أثناء حفظ تعديل بيانات المعدة: ${e.message || e}`);
    }
  };

  const getWashEventDetails = (e: PumpEvent) => {
    if (e.type === 'add') {
      return { startTime: formatDateTime(e.timestamp), stopTime: '—', duration: 'إضافة معدة جديدة' };
    }
    if (e.type === 'delete') {
      return { startTime: '—', stopTime: formatDateTime(e.timestamp), duration: 'إزالة معدة' };
    }
    if (e.type === 'stop') {
      const matchingStart = washEvents.find(startEvent =>
        startEvent.pumpId === e.pumpId && startEvent.type === 'start' && startEvent.timestamp < e.timestamp
      );
      const startTimeStr = matchingStart ? formatDateTime(matchingStart.timestamp) : '—';
      const stopTimeStr = formatDateTime(e.timestamp);
      let durationStr = '—';
      if (matchingStart) {
        const diffMs = e.timestamp - matchingStart.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : (mins > 0 ? `${mins} دقيقة` : `أقل من دقيقة`);
      }
      return { startTime: startTimeStr, stopTime: stopTimeStr, duration: durationStr };
    } else {
      const matchingStop = [...washEvents].reverse().find(stopEvent =>
        stopEvent.pumpId === e.pumpId && stopEvent.type === 'stop' && stopEvent.timestamp > e.timestamp
      );
      const startTimeStr = formatDateTime(e.timestamp);
      const stopTimeStr = matchingStop ? formatDateTime(matchingStop.timestamp) : 'قيد التشغيل حالياً';
      let durationStr = '—';
      if (matchingStop) {
        const diffMs = matchingStop.timestamp - e.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : (mins > 0 ? `${mins} دقيقة` : `أقل من دقيقة`);
      } else {
        const pump = washPumps.find(p => p.id === e.pumpId);
        if (pump && pump.status === 'running') {
          const diffMs = Date.now() - e.timestamp;
          const totalSeconds = diffMs / 1000;
          const hrs = Math.floor(totalSeconds / 3600);
          const mins = Math.floor((totalSeconds % 3600) / 60);
          durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة (نشط)` : (mins > 0 ? `${mins} دقيقة (نشط)` : `أقل من دقيقة (نشط)`);
        }
      }
      return { startTime: startTimeStr, stopTime: stopTimeStr, duration: durationStr };
    }
  };

  const handleExportWashCsv = () => {
    const rows: string[][] = [];
    if (stationName) rows.push(['المحطة / الرافع:', stationName]);
    if (operator) rows.push(['مدير المحطة الحالي:', operator]);
    rows.push([]);
    rows.push(['اسم المعدة', 'الحدث', 'ساعة التشغيل', 'ساعة التوقف', 'اجمالي ساعات التشغيل', 'مدير المحطة', 'الملاحظات']);
    const sortedEvents = [...washEvents].sort((a, b) => b.timestamp - a.timestamp);
    sortedEvents.forEach(e => {
      const details = getWashEventDetails(e);
      rows.push([
        e.pumpName,
        e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة',
        details.startTime,
        details.stopTime,
        details.duration,
        e.operator || '',
        e.note || ''
      ]);
    });
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `سجل_أحداث_الغسيل_والبلاورات_${stationName || 'المحطة'}_${selectedWashDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportWashDailySheetCsv = () => {
    if (!washDailySheet) return;
    const rows: string[][] = [];
    rows.push(['بيان مخطط تشغيل طلمبات الغسيل والبلاورات اليومي']);
    rows.push(['التاريخ:', selectedWashDate]);
    if (stationName) rows.push(['اسم المحطة:', stationName]);
    if (operator) rows.push(['مدير المحطة:', operator]);
    rows.push([]);
    const headerRow: string[] = ['الساعة', 'التصرف الكلي (ل/ث)', 'فولت (V)', 'اللوحة - امبير وجه 1', 'اللوحة - امبير وجه 2', 'اللوحة - امبير وجه 3'];
    washPumps.forEach(p => {
      headerRow.push(`${p.name} - تصرف (ل/ث)`);
      headerRow.push(`${p.name} - أمبير (A)`);
    });
    headerRow.push('ملاحظات التشغيل');
    rows.push(headerRow);
    washDailySheet.rows.forEach(r => {
      const rowData = [
        r.hourLabel,
        getWashRowTotalFlow(r) || '0',
        r.voltage || '',
        getWashRowTotalAmps(r) || '0',
        getWashRowTotalAmps(r) || '0',
        getWashRowTotalAmps(r) || '0'
      ];
      washPumps.forEach(p => {
        const pDisp = getWashPumpDisplayValues(r, p);
        rowData.push(pDisp.flow || '');
        rowData.push(pDisp.amps || '');
      });
      rowData.push(r.notes || '');
      rows.push(rowData);
    });
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `مخطط_تشغيل_الغسيل_والبلاورات_${stationName || 'المحطة'}_${selectedWashDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportWashPDF = () => {
    if (!canExport) {
      setErrorMessage('عذراً، غير مصرح لك بتصدير التقارير.');
      return;
    }
    const original = document.getElementById('washHourlySection');
    if (!original) return;
    setIsExportingPdf(true);
    document.body.classList.add('exporting-pdf-mode');
    setTimeout(() => {
      const opt = {
        margin: [0.2, 0.3, 0.2, 0.3] as [number, number, number, number],
        filename: `تقرير_الغسيل_والبلاورات_${stationName || 'المحطة'}_${selectedWashDate}.pdf`,
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2.2, useCORS: true, backgroundColor: '#ffffff', logging: false },
        jsPDF: { unit: 'in' as const, format: 'a4' as const, orientation: 'landscape' as const }
      };
      html2pdf().set(opt).from(original).save().then(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
      }).catch(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
        setErrorMessage('⚠️ عذراً، فشل تصدير تقرير الغسيل والبلاورات كملف PDF تلقائياً.');
      });
    }, 200);
  };

  const filteredWashEvents = washEvents.filter(e => {
    const matchPump = washFilterPumpId === 'all' || e.pumpId === washFilterPumpId;
    const searchLower = washSearchQuery.toLowerCase();
    const matchSearch = !searchLower ||
      (e.note || '').toLowerCase().includes(searchLower) ||
      (e.operator || '').toLowerCase().includes(searchLower) ||
      (e.pumpName || '').toLowerCase().includes(searchLower);
    return matchPump && matchSearch;
  });

  return (
    <div className="space-y-3" dir="rtl">
      {/* Wash Pumps & Blowers Section */}
      <section className="bg-gradient-to-b from-blue-50/40 via-white to-white border border-blue-200/80 rounded-xl p-3.5 shadow-2xs no-print" id="washActionRow">
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3 pb-2.5 border-b border-blue-100">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-600 text-white rounded-lg shadow-2xs">
              <Droplet className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">قسم طلمبات الغسيل والبلاورات</h2>
                <span className="text-[10px] bg-blue-100 text-blue-800 border border-blue-200 px-1.5 py-0.5 rounded font-bold tabular-nums">{washPumps.length} معدة</span>
              </div>
              <p className="text-[11px] text-slate-500">إدارة وتشغيل طلمبات غسيل المرشحات ونفخ الهواء (اسحب البطاقات لإعادة الترتيب)</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canAddDelete && (
              <button
                onClick={handleAddWashPump}
                className="btn bg-sky-700 hover:bg-sky-800 text-white flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة معدة غسيل / بلاور
              </button>
            )}
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    triggerInstitutionalPrint({
                      isEmbedded,
                      setErrorMessage,
                      sectionTitle: 'طلمبات الغسيل والبلاورات',
                      details: `طباعة التقرير المؤسسي لمعدات الغسيل والبلاورات بتاريخ ${selectedWashDate}`,
                    })
                  }
                  className="btn bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة التقرير المؤسسي
                </button>
                <button
                  onClick={handleExportWashDailySheetCsv}
                  className="btn bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  مخطط اليوم (CSV)
                </button>
                <button
                  onClick={handleExportWashCsv}
                  className="btn bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-amber-600" />
                  الأحداث (CSV)
                </button>
              </>
            )}
          </div>
        </div>

        <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5" id="washPumpCardsGrid">
          {washPumps.map((pump, index) => {
            const isRunning = pump.status === 'running';
            const liveSecs = getWashPumpLiveSeconds(pump);
            const pumpEvents = washEvents.filter(e => e.pumpId === pump.id);
            const lastEvent = pumpEvents[0];

            return (
              <div
                key={pump.id}
                id={`wash-pump-card-${pump.id}`}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={() => setDraggedIndex(null)}
                className={`border rounded-xl p-3 flex flex-col justify-between transition-all cursor-grab active:cursor-grabbing ${
                  draggedIndex === index
                    ? 'opacity-40 border-dashed border-sky-400 scale-95 bg-white'
                    : isRunning
                      ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-[3px] border-t-emerald-600 shadow-xs'
                      : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-[3px] border-t-slate-400 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-emerald-600' : 'bg-slate-400'}`}></span>
                      <input
                        type="text"
                        readOnly={!canEditSpecs}
                        value={pump.name}
                        title={canEditSpecs ? "انقر لتعديل الاسم" : "عرض فقط"}
                        onChange={(e) => handleRenameWashPump(pump.id, e.target.value)}
                        className="pump-name bg-transparent font-extrabold text-slate-900 text-xs outline-none focus:border-b focus:border-sky-600 w-24 truncate"
                      />
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                      isRunning
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
                    }`}>
                      {isRunning ? 'تعمل' : 'متوقفة'}
                    </span>
                  </div>

                  <div className={`mb-2 p-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                    isRunning ? 'bg-white border-emerald-200/80' : 'bg-white border-slate-200'
                  }`}>
                    <span className="text-[10px] text-slate-600 font-bold">التشغيل:</span>
                    {renderOdometer(liveSecs, true)}
                  </div>

                  <div className="grid grid-cols-3 gap-1 text-[11px] text-center mb-1">
                    <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-semibold block">التصرف</span>
                      <div className="flex items-center justify-center gap-0.5">
                        <input
                          type="number"
                          step="any"
                          readOnly={!canEditSpecs}
                          value={pump.discharge ?? ''}
                          placeholder="-"
                          title={canEditSpecs ? "انقر لتعديل التصرف" : "عرض فقط"}
                          onChange={async (e) => {
                            if (!canEditSpecs) return;
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { discharge: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل تصرف معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[9px]">ل/ث</span>
                      </div>
                    </div>

                    <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-semibold block">الضغط</span>
                      <div className="flex items-center justify-center gap-0.5">
                        <input
                          type="number"
                          step="any"
                          readOnly={!canEditSpecs}
                          value={pump.pressure ?? ''}
                          placeholder="-"
                          title={canEditSpecs ? "انقر لتعديل الضغط" : "عرض فقط"}
                          onChange={async (e) => {
                            if (!canEditSpecs) return;
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { pressure: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل ضغط معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[9px]">بار</span>
                      </div>
                    </div>

                    <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-semibold block">الأمبير</span>
                      <div className="flex items-center justify-center gap-0.5">
                        <input
                          type="number"
                          step="any"
                          readOnly={!canEditSpecs}
                          value={pump.amperage ?? ''}
                          placeholder="-"
                          title={canEditSpecs ? "انقر لتعديل الأمبير" : "عرض فقط"}
                          onChange={async (e) => {
                            if (!canEditSpecs) return;
                            const val = e.target.value === '' ? null : parseFloat(e.target.value);
                            await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { amperage: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل أمبير معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[9px]">أ</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`flex flex-col gap-1.5 mt-2 border-t pt-2 ${isRunning ? 'border-emerald-200/60' : 'border-slate-200/70'}`}>
                  <div className="flex justify-between items-center gap-1.5">
                    <button
                      onClick={() => {
                        const element = document.getElementById('washHourlySection');
                        if (element) element.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="text-[10px] font-bold text-sky-800 hover:bg-sky-100 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors"
                      title="عرض في مخطط التشغيل الـ 24 ساعة"
                    >
                      <Eye className="w-3 h-3" />
                      المخطط
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {canTogglePumps && (
                        <button
                          onClick={() => handleToggleWashPump(pump.id)}
                          className={`px-2.5 py-1 text-[10px] font-bold rounded flex items-center gap-1 cursor-pointer transition-colors ${
                            isRunning
                              ? 'bg-red-600 hover:bg-red-700 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {isRunning ? (
                            <>
                              <Square className="w-2.5 h-2.5 fill-current" />
                              إيقاف
                            </>
                          ) : (
                            <>
                              <Play className="w-2.5 h-2.5 fill-current" />
                              تشغيل
                            </>
                          )}
                        </button>
                      )}
                      {canAddDelete && (
                        <button
                          title="حذف المعدة"
                          onClick={() => handleDeleteWashPump(pump.id, pump.name)}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[9px] text-slate-500 flex items-center gap-1 truncate">
                    <Clock className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                    <span className="truncate">
                      {lastEvent
                        ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}`
                        : 'لا أحداث'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          {washPumps.length === 0 && (
            <div className="col-span-full bg-slate-50 border border-dashed border-slate-300 rounded-lg py-6 text-center text-slate-500 text-xs">
              لا توجد معدات مضافة بعد. اضغط على "إضافة معدة غسيل / بلاور" للبدء.
            </div>
          )}
        </main>
      </section>

      {/* Wash 24-hour Daily Sheet */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs" id="washHourlySection">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-100 pb-2.5 mb-3 no-print">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sky-700" />
              مخطط تشغيل الغسيل والبلاورات اليومي (٢٤ ساعة)
            </h2>
            <p className="text-slate-500 text-[11px]">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات ساعة بساعة</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    triggerInstitutionalPrint({
                      isEmbedded,
                      setErrorMessage,
                      sectionTitle: 'طلمبات الغسيل والبلاورات',
                      details: `طباعة التقرير المؤسسي لمعدات الغسيل والبلاورات بتاريخ ${selectedWashDate}`,
                    })
                  }
                  className="bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold px-2.5 py-1 rounded-md cursor-pointer inline-flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة التقرير المؤسسي
                </button>
                <button
                  type="button"
                  onClick={handleExportWashPDF}
                  disabled={isExportingPdf}
                  className={`bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold px-2.5 py-1 rounded-md cursor-pointer ${isExportingPdf ? 'opacity-50 cursor-wait' : ''}`}
                >
                  {isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}
                </button>
              </>
            )}
            <span className="text-[11px] font-bold text-slate-600">التاريخ:</span>
            <input
              type="date"
              value={selectedWashDate}
              onChange={(e) => setSelectedWashDate(e.target.value || getTodayStr())}
              className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1 rounded-md text-[11px] font-bold outline-none focus:border-sky-600"
            />
          </div>
        </div>

        <PrintReportLayout
          docCode="WOLS-WSH-01"
          title="التقرير المؤسسي لتشغيل طلمبات الغسيل العكسي والبلاورات"
          subtitle="حالة معدات غسيل المرشحات ونوافيخ الهواء وساعات التشغيل والأحمال"
          stationName={stationName}
          reportDate={selectedWashDate}
          preparedBy={operator}
          logoUrl={logoUrl}
        >
          {/* Printable Equipment Summary */}
          <div className="hidden print:block mb-1.5">
            {(() => {
              const isBlower = (p: Pump) => p.name.includes('بلاور') || p.name.toLowerCase().includes('blower');
              const blowers = washPumps.filter(isBlower);
              const washOnly = washPumps.filter(p => !isBlower(p));
              const runningCount = washPumps.filter(p => p.status === 'running').length;
              const dayEventsCount = washEvents.filter(e => {
                const d = new Date(e.timestamp);
                const str = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                return str === selectedWashDate;
              }).length;
              return (
                <div className="space-y-1.5 mb-1.5">
                  <div className="border-2 border-sky-950 border-t-[3px] border-t-cyan-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums bg-white">
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">طلمبات الغسيل</span>
                      <span className="text-[13px] font-black text-cyan-900">{washOnly.length} وحدة</span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">نوافيخ الهواء (البلاورات)</span>
                      <span className="text-[13px] font-black text-indigo-800">{blowers.length} وحدة</span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">حالة التشغيل الآن</span>
                      <span className="text-[13px] font-black text-emerald-800">{runningCount} نشطة · <span className="text-slate-700">{washPumps.length - runningCount} متوقفة</span></span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">عمليات الغسيل باليوم</span>
                      <span className="text-[13px] font-black text-amber-800">{dayEventsCount} حدث</span>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-[12px] font-black text-cyan-950 border-b-2 border-cyan-800 pb-0.5 mb-1 text-right">
                      أولاً: بيان كفاءة طلمبات الغسيل والبلاورات ({washPumps.length} وحدة)
                    </h3>
                    <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                      <thead className="font-black">
                        <tr>
                          <th className="p-1.5 border border-slate-400 text-right">المعدة</th>
                          <th className="p-1.5 border border-slate-400">التصنيف</th>
                          <th className="p-1.5 border border-slate-400">الحالة</th>
                          <th className="p-1.5 border border-slate-400">التصرف (ل/ث)</th>
                          <th className="p-1.5 border border-slate-400">الضغط (بار)</th>
                          <th className="p-1.5 border border-slate-400">الأمبير (أ)</th>
                          <th className="p-1.5 border border-slate-400">العداد التراكمي (ساعة)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {washPumps.map(p => (
                          <tr key={p.id}>
                            <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                            <td className="p-1.5 border border-slate-400 font-bold text-cyan-900">{isBlower(p) ? 'بلاور هواء' : 'طلمبة غسيل'}</td>
                            <td className={`p-1.5 border border-slate-400 font-black ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-cyan-900">{p.discharge ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{p.pressure ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-amber-800">{p.amperage ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(getWashPumpLiveSeconds(p) / 3600).toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <h3 className="text-[12px] font-black text-cyan-950 border-b-2 border-cyan-800 pb-0.5 pt-0.5 text-right">
                    ثانياً: سجل القراءات والأحمال الكهربية الساعي لمنظومة الغسيل (٢٤ ساعة)
                  </h3>
                </div>
              );
            })()}
          </div>

          <div className="overflow-x-auto rounded-lg border-2 border-sky-900/75 shadow-xs print:hidden no-pdf" dir="rtl">
            <table className="w-full text-xs text-center border-collapse tabular-nums">
              <thead className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 font-sans select-none print:bg-transparent">
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[72px] sticky right-0 bg-sky-100 print:bg-transparent z-20">
                    الساعة
                  </th>
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[100px]">
                    التصرف الكلي (ل/ث)
                  </th>
                  <th colSpan={4} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs">
                    اللوحة الكهربية
                  </th>
                  {washPumps.map((pump) => (
                    <th key={pump.id} colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[130px]">
                      <div className="font-black text-sky-950">{pump.name}</div>
                      <div className="flex flex-wrap justify-center items-center gap-x-1.5 text-[10.5px] text-cyan-800 font-bold mt-0.5">
                        {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                        {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                        {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                      </div>
                    </th>
                  ))}
                  {washPumps.length === 0 && (
                    <th colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-bold text-xs min-w-[130px] text-red-700">
                      لا توجد معدات مضافة
                    </th>
                  )}
                  <th rowSpan={3} className="p-1.5 text-center align-middle font-black text-xs min-w-[180px]">
                    ملاحظات التشغيل
                  </th>
                </tr>
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[60px]">فولت (V)</th>
                  <th colSpan={3} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px]">الأمبير</th>
                  {washPumps.map((pump) => (
                    <Fragment key={pump.id}>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">تصرف (ل/ث)</th>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">أمبير (A)</th>
                    </Fragment>
                  ))}
                  {washPumps.length === 0 && (
                    <>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                    </>
                  )}
                </tr>
                <tr>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[44px]">وجه ١</th>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[44px]">وجه ٢</th>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[44px]">وجه ٣</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300 bg-white">
                {washDailySheet?.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="hover:bg-sky-50/40 transition-colors h-8">
                    <td className="px-1.5 py-1 border-l border-slate-300 text-center font-extrabold text-sky-950 bg-slate-100/80 print:bg-transparent text-[11.5px] select-none sticky right-0 z-10">
                      {row.hourLabel}
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-sky-50/50 print:bg-transparent text-cyan-900 font-black text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">
                        {getWashRowTotalFlow(row)}
                      </div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 print:text-slate-900">
                      <EditableCell readOnly={!canEditSheets} value={row.voltage} onChange={(val) => handleWashCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                    </td>
                    {washPumps.map((pump) => {
                      const { flow, amps, activeMins, wasRunning } = getWashPumpDisplayValues(row, pump);
                      const cellBg = wasRunning ? 'bg-sky-50/70 border-b-2 border-b-sky-300 print:bg-transparent print:border-b-0' : '';
                      const cellTitle = wasRunning
                        ? `المعدة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                        : `المعدة كانت متوقفة خلال هذه الساعة`;
                      return (
                        <Fragment key={pump.id}>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg} ${wasRunning ? 'print:text-cyan-900 font-bold' : 'print:text-slate-600'}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={flow} onChange={(val) => handleWashPumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                            {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg} ${wasRunning ? 'print:text-amber-800 font-bold' : 'print:text-slate-600'}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={amps} onChange={(val) => handleWashPumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                            {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                        </Fragment>
                      );
                    })}
                    {washPumps.length === 0 && (
                      <>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                      </>
                    )}
                    <td className="p-0 h-8 print:text-slate-900">
                      <EditableCell readOnly={!canEditSheets} value={row.notes} onChange={(val) => handleWashCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                    </td>
                  </tr>
                ))}
                {(!washDailySheet || washDailySheet.rows.length === 0) && (
                  <tr>
                    <td colSpan={7 + (washPumps.length > 0 ? washPumps.length * 2 : 2)} className="py-6 text-center text-slate-600 font-bold text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Print & PDF Auto-Split Hourly Tables (Max 5 units per block, preserving Fixed + Electrical Panel columns on every continuation table) */}
          <div className="hidden print:block space-y-2" dir="rtl">
            {(() => {
              const CHUNK_SIZE = 5;
              const pumpChunks: Pump[][] = washPumps.length === 0
                ? [[]]
                : Array.from({ length: Math.ceil(washPumps.length / CHUNK_SIZE) }, (_, i) =>
                    washPumps.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
                  );

              return pumpChunks.map((pumpChunk, chunkIdx) => {
                const isLastChunk = chunkIdx === pumpChunks.length - 1;
                return (
                  <div key={`wash-print-chunk-${chunkIdx}`}>
                    {pumpChunks.length > 1 && (
                      <div className="flex items-center justify-between border-b-2 border-cyan-800 pb-0.5 mb-1 text-[10px] font-black text-cyan-950">
                        <span>
                          تابع سجل الغسيل والبلاورات — الجزء ({chunkIdx + 1} من {pumpChunks.length}): {pumpChunk.map((p) => p.name).join('، ')}
                          {isLastChunk ? ' وملاحظات التشغيل' : ''}
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-700">
                          الأعمدة الثابتة واللوحة الكهربية متكررة لسهولة المطابقة
                        </span>
                      </div>
                    )}
                    <table className="w-full text-[10px] text-center border-collapse tabular-nums">
                      <thead>
                        <tr>
                          <th rowSpan={3} className="text-center align-middle font-black text-sky-950">الساعة</th>
                          <th rowSpan={3} className="text-center align-middle font-black text-sky-950">التصرف الكلي (ل/ث)</th>
                          <th colSpan={4} className="text-center align-middle font-black text-sky-950">اللوحة الكهربية</th>
                          {pumpChunk.map((pump) => (
                            <th key={pump.id} colSpan={2} className="text-center align-middle font-black">
                              <div className="font-black text-sky-950">{pump.name}</div>
                              <div className="flex flex-wrap justify-center items-center gap-x-1 text-[9px] text-cyan-800 font-extrabold">
                                {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                                {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                                {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                              </div>
                            </th>
                          ))}
                          {pumpChunk.length === 0 && (
                            <th colSpan={2} className="text-center align-middle font-bold italic text-red-700">
                              لا توجد معدات مضافة
                            </th>
                          )}
                          {isLastChunk && (
                            <th rowSpan={3} className="text-center align-middle font-black text-sky-950">ملاحظات التشغيل</th>
                          )}
                        </tr>
                        <tr>
                          <th rowSpan={2} className="text-center align-middle font-extrabold">فولت (V)</th>
                          <th colSpan={3} className="text-center align-middle font-extrabold">الأمبير</th>
                          {pumpChunk.map((pump) => (
                            <Fragment key={pump.id}>
                              <th rowSpan={2} className="text-center align-middle font-extrabold">تصرف (ل/ث)</th>
                              <th rowSpan={2} className="text-center align-middle font-extrabold">أمبير (A)</th>
                            </Fragment>
                          ))}
                          {pumpChunk.length === 0 && (
                            <>
                              <th rowSpan={2} className="text-center align-middle opacity-60">-</th>
                              <th rowSpan={2} className="text-center align-middle opacity-60">-</th>
                            </>
                          )}
                        </tr>
                        <tr>
                          <th className="text-center align-middle font-extrabold">وجه ١</th>
                          <th className="text-center align-middle font-extrabold">وجه ٢</th>
                          <th className="text-center align-middle font-extrabold">وجه ٣</th>
                        </tr>
                      </thead>
                      <tbody>
                        {washDailySheet?.rows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            <td className="font-black text-sky-950 whitespace-nowrap">{row.hourLabel}</td>
                            <td className="font-mono font-black text-cyan-900">{getWashRowTotalFlow(row)}</td>
                            <td className="font-mono font-bold text-slate-900">{row.voltage || '-'}</td>
                            <td className="font-mono font-bold text-amber-800">{getWashRowTotalAmps(row)}</td>
                            <td className="font-mono font-bold text-amber-800">{getWashRowTotalAmps(row)}</td>
                            <td className="font-mono font-bold text-amber-800">{getWashRowTotalAmps(row)}</td>
                            {pumpChunk.map((pump) => {
                              const { flow, amps, wasRunning } = getWashPumpDisplayValues(row, pump);
                              return (
                                <Fragment key={pump.id}>
                                  <td className={`font-mono ${wasRunning ? 'font-black text-cyan-900' : 'font-semibold text-slate-600'}`}>
                                    {flow || '-'}
                                  </td>
                                  <td className={`font-mono ${wasRunning ? 'font-black text-amber-800' : 'font-semibold text-slate-600'}`}>
                                    {amps || '-'}
                                  </td>
                                </Fragment>
                              );
                            })}
                            {pumpChunk.length === 0 && (
                              <>
                                <td className="text-slate-600">-</td>
                                <td className="text-slate-600">-</td>
                              </>
                            )}
                            {isLastChunk && (
                              <td className="text-right font-semibold text-slate-900 whitespace-normal break-words min-w-[110px]">
                                {row.notes || '-'}
                              </td>
                            )}
                          </tr>
                        ))}
                        {(!washDailySheet || washDailySheet.rows.length === 0) && (
                          <tr>
                            <td
                              colSpan={6 + (pumpChunk.length > 0 ? pumpChunk.length * 2 : 2) + (isLastChunk ? 1 : 0)}
                              className="py-4 text-center font-bold text-slate-700"
                            >
                              لا توجد قراءات مسجلة لهذا التاريخ
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                );
              });
            })()}
          </div>
          <p className="text-[11px] text-sky-700 mt-2.5 no-print">يتم حفظ البيانات تلقائياً بمجرد الانتقال بين الخلايا أو الضغط خارج الخلية.</p>

          {/* Printable Wash Day Events & Official Signatures */}
          <div className="hidden print:block mt-2 text-right">
            <h3 className="text-[12px] font-black text-cyan-950 border-b-2 border-cyan-800 pb-0.5 mb-1">
              ثالثاً: سجل عمليات الغسيل والبلاورات بتاريخ {selectedWashDate}
            </h3>
            {(() => {
              const dayEvs = washEvents.filter(e => {
                const d = new Date(e.timestamp);
                const str = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                return str === selectedWashDate;
              });
              return (
                <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                  <thead className="font-black">
                    <tr>
                      <th className="p-1.5 border border-slate-400 text-right">المعدة</th>
                      <th className="p-1.5 border border-slate-400">الحدث</th>
                      <th className="p-1.5 border border-slate-400">التشغيل</th>
                      <th className="p-1.5 border border-slate-400">الإيقاف</th>
                      <th className="p-1.5 border border-slate-400">المدة</th>
                      <th className="p-1.5 border border-slate-400 text-right">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayEvs.slice(0, 30).map(ev => {
                      const d = getWashEventDetails(ev);
                      return (
                        <tr key={ev.id}>
                          <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{ev.pumpName}</td>
                          <td className={`p-1.5 border border-slate-400 font-extrabold ${ev.type === 'start' || ev.type === 'add' ? 'text-emerald-800' : 'text-rose-800'}`}>{ev.type === 'start' ? 'تشغيل' : ev.type === 'stop' ? 'إيقاف' : ev.type === 'add' ? 'إضافة' : 'إزالة'}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.startTime}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.stopTime}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-cyan-900">{d.duration}</td>
                          <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-800">{ev.note || '—'}</td>
                        </tr>
                      );
                    })}
                    {dayEvs.length === 0 && (
                      <tr><td colSpan={6} className="p-2 font-bold text-slate-700">لا توجد أحداث تشغيل/إيقاف مسجلة في هذا التاريخ</td></tr>
                    )}
                  </tbody>
                </table>
              );
            })()}
            <PrintReportSignatures preparedBy={operator} />
          </div>
        </PrintReportLayout>
      </section>

      {/* Wash Events Log */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print" id="washEventsSection">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-sky-700" />
              سجل أحداث تشغيل الغسيل والبلاورات
            </h2>
            <p className="text-slate-500 text-[11px]">تتبع زمني لجميع عمليات التشغيل والإيقاف لمعدات الغسيل والبلاورات</p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-md px-2.5 py-1">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={washFilterPumpId}
                onChange={(e) => setWashFilterPumpId(e.target.value)}
                className="bg-transparent text-xs text-slate-900 outline-none cursor-pointer border-none font-bold"
              >
                <option value="all">كل المعدات</option>
                {washPumps.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-md px-2.5 py-1">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="البحث في الملاحظات أو المديرين..."
                value={washSearchQuery}
                onChange={(e) => setWashSearchQuery(e.target.value)}
                className="bg-transparent text-xs text-slate-900 border-none outline-none w-48"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-[11px] text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-bold">المعدة</th>
                <th className="py-2 px-3 font-bold text-center">الحدث</th>
                <th className="py-2 px-3 font-bold">ساعة التشغيل</th>
                <th className="py-2 px-3 font-bold">ساعة التوقف</th>
                <th className="py-2 px-3 font-bold">إجمالي ساعات التشغيل</th>
                <th className="py-2 px-3 font-bold">مدير المحطة</th>
                <th className="py-2 px-3 font-bold">ملاحظات فنية</th>
                <th className="py-2 px-3 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredWashEvents.map((e) => {
                const details = getWashEventDetails(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-3 font-bold text-slate-900">{e.pumpName}</td>
                    <td className="py-2 px-3 text-center">
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded ${
                        e.type === 'start'
                          ? 'bg-emerald-100 text-emerald-800'
                          : e.type === 'stop'
                          ? 'bg-red-100 text-red-800'
                          : e.type === 'add'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-700 tabular-nums">{details.startTime}</td>
                    <td className="py-2 px-3 text-slate-700 tabular-nums">
                      {details.stopTime === 'قيد التشغيل حالياً' ? (
                        <span className="text-emerald-700 font-bold">قيد التشغيل</span>
                      ) : (
                        details.stopTime
                      )}
                    </td>
                    <td className="py-2 px-3 text-sky-700 font-bold font-mono tabular-nums">{details.duration}</td>
                    <td className="py-2 px-3 text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3 h-3 text-sky-700" />
                        {e.operator || '—'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-600 max-w-xs truncate" title={e.note}>{e.note || '—'}</td>
                    <td className="py-2 px-3 text-center">
                      {canDeleteLogs && (
                        <button title="حذف الحدث من السجل" onClick={() => handleDeleteWashEvent(e.id)} className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredWashEvents.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-5 text-center text-slate-500 text-xs">لا توجد أحداث مطابقة للبحث أو تصفية المعدات.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-2 mt-2.5 text-[11px] text-slate-500">
          <span>{filteredWashEvents.length} من {washEvents.length} سجل حدث</span>
          <span>مزامنة لحظية مع قاعدة البيانات السحابية</span>
        </div>
      </section>

      {/* Wash Pump Stop Notes Modal */}
      {washStopPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">إيقاف تشغيل "{washStopPumpModal.name}"</h3>
            <p className="text-slate-500 text-xs mb-3">هل ترغب في تسجيل أي ملاحظات فنية أو فحص لأسباب الإيقاف؟</p>
            <div className="mb-3">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ملاحظات فنية (اختياري):</label>
              <textarea
                placeholder="مثال: انتهاء عملية الغسيل، فحص دوري..."
                value={washStopNote}
                onChange={(e) => setWashStopNote(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none focus:border-red-500 min-h-[76px] resize-y"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setWashStopPumpModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmStopWashPump} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإيقاف والتدوين</button>
            </div>
          </div>
        </div>
      )}

      {/* Wash Delete Pump Confirm Modal */}
      {washDeletePumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف معدة</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{washDeletePumpModal.name}"؟ (سيتم الاحتفاظ بسجل الأحداث السابق لتوثيق القراءات)</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setWashDeletePumpModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteWashPump} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Wash Delete Event Confirm Modal */}
      {washDeleteEventModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف حدث من السجل</h3>
            <p className="text-slate-600 text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟ لا يمكن التراجع عن هذا الإجراء.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setWashDeleteEventModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteWashEvent} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Wash Pump/Blower Modal */}
      {showAddWashPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1">إضافة معدة جديدة (طلمبة غسيل / بلاور)</h3>
            <p className="text-slate-500 text-xs mb-3.5">أدخل تفاصيل المعدة الجديدة لحفظها وتتبع قراءاتها.</p>
            <div className="space-y-3 mb-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم المعدة:</label>
                <input
                  type="text"
                  placeholder="مثال: طلمبة غسيل 3 أو بلاور 3"
                  value={newWashPumpName}
                  onChange={(e) => setNewWashPumpName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">التصرف (ل/ث):</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="15"
                    value={newWashPumpDischarge}
                    onChange={(e) => setNewWashPumpDischarge(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 text-left font-bold"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">الضغط (بار):</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="3"
                    value={newWashPumpPressure}
                    onChange={(e) => setNewWashPumpPressure(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 text-left font-bold"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">الأمبير (A):</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="30"
                    value={newWashPumpAmperage}
                    onChange={(e) => setNewWashPumpAmperage(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 text-left font-bold"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAddWashPumpModal(false)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmAddWashPump} className="bg-sky-700 hover:bg-sky-800 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
