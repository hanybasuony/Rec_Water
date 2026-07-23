import React, { useState, useEffect, Fragment } from 'react';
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
  GripVertical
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
import { Pump, PumpEvent, DailySheet, DailySheetRow } from '../types';
import { EditableCell } from './EditableCell';
import { processBackwashAutomationForStation } from '../lib/backwashAutomation';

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
    <div className={`flex items-center gap-[1.5px] bg-[#0c0f12] border border-[#040608] rounded-lg shadow-inner w-fit font-mono ${compact ? 'p-1 text-xs' : 'p-1.5 text-base'}`} style={{ direction: 'ltr' }}>
      {intPart.padStart(5, '0').split('').map((char, idx) => (
        <span key={idx} className={`bg-[#181c20] text-[#d7f5e2] text-center font-extrabold rounded-sm border-r border-black/30 ${compact ? 'w-[13px] text-[11px]' : 'w-[16px] text-[14px]'}`}>{char}</span>
      ))}
      <span className="text-gray-500 font-bold self-end pb-0.5 px-0.5">.</span>
      <span className={`bg-[#181c20] text-brand-red text-center font-extrabold rounded-sm ${compact ? 'w-[13px] text-[11px]' : 'w-[16px] text-[14px]'}`}>{decPart}</span>
      <span className={`text-text-dim font-sans self-center pl-1.5 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[11px]'}`}>ساعة</span>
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
}

export function WashPumpsTab({ operator, stationName, setErrorMessage, selectedStationId }: WashPumpsTabProps) {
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
    let total = pump.totalSeconds;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const handleToggleWashPump = async (pumpId: string) => {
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
          intervals.push({ start: activeStart, end: e.timestamp });
          activeStart = null;
        } else {
          const range8Am = getWashHourTimeRange("8:00 ص", selectedWashDate);
          const startOfShift = range8Am ? range8Am.startMs : 0;
          intervals.push({ start: startOfShift, end: e.timestamp });
        }
      }
    });
    if (activeStart !== null) {
      intervals.push({ start: activeStart, end: Date.now() });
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

  const filteredWashEvents = washEvents.filter(e => {
    const matchPump = washFilterPumpId === 'all' || e.pumpId === washFilterPumpId;
    const searchLower = washSearchQuery.toLowerCase();
    const matchSearch = !searchLower ||
      e.note.toLowerCase().includes(searchLower) ||
      e.operator.toLowerCase().includes(searchLower) ||
      e.pumpName.toLowerCase().includes(searchLower);
    return matchPump && matchSearch;
  });

  return (
    <>
      {/* Wash Pumps & Blowers Action Buttons */}
      <div className="flex flex-wrap gap-3 mb-6 no-print" id="washActionRow">
        <button
          onClick={handleAddWashPump}
          className="btn bg-brand-blue text-[#0a1c3d] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          إضافة معدة جديدة (طلمبة غسيل / بلاور)
        </button>
        <button
          onClick={handleExportWashDailySheetCsv}
          className="btn bg-brand-green text-[#072412] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Download className="w-4 h-4" />
          تصدير مخطط التشغيل اليومي (CSV)
        </button>
        <button
          onClick={handleExportWashCsv}
          className="btn bg-panel-alt border border-border-custom text-text-main hover:brightness-110 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Download className="w-4 h-4 text-brand-amber" />
          تصدير سجل أحداث التشغيل (CSV)
        </button>
      </div>

      <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-10 no-print" id="washPumpCardsGrid">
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
              className={`card bg-gradient-to-b from-panel to-panel-alt border rounded-xl p-3.5 relative shadow-lg overflow-hidden flex flex-col justify-between transition-all duration-200 cursor-grab active:cursor-grabbing ${
                draggedIndex === index 
                  ? 'opacity-40 border-dashed border-brand-blue/60 scale-95 shadow-none' 
                  : 'border-border-custom hover:border-border-custom/80 hover:translate-y-[-2px]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1.5">
                    <GripVertical className="w-3.5 h-3.5 text-text-dim/40 hover:text-text-dim cursor-grab shrink-0" />
                    <span className={`w-2.5 h-2.5 rounded-full transition-all duration-500 shrink-0 ${isRunning ? 'bg-brand-green shadow-[0_0_8px_1px_rgba(82,193,122,0.6)]' : 'bg-gray-500'}`}></span>
                    <input
                      type="text"
                      value={pump.name}
                      title="انقر لتعديل الاسم"
                      onChange={(e) => handleRenameWashPump(pump.id, e.target.value)}
                      className="pump-name bg-transparent font-black text-text-main text-sm border-none outline-none focus:border-b focus:border-dashed focus:border-brand-blue/60 w-24"
                    />
                  </div>
                  <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${isRunning ? 'bg-brand-green/10 text-brand-green' : 'bg-text-dim/10 text-text-dim'}`}>
                    {isRunning ? 'تعمل' : 'متوقفة'}
                  </span>
                </div>

                <div className="mb-3 bg-panel-alt/50 p-2 rounded-lg border border-border-custom/30">
                  <div className="text-[9px] text-text-dim font-bold tracking-wider mb-1">عداد التشغيل:</div>
                  {renderOdometer(liveSecs, true)}
                </div>

                <div className="grid grid-cols-3 gap-1 text-[11px] text-center mb-1">
                  <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                    <span className="text-[8px] text-text-dim block">التصرف</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        step="any"
                        value={pump.discharge ?? ''}
                        placeholder="-"
                        title="انقر لتعديل التصرف"
                        onChange={async (e) => {
                          const val = e.target.value === '' ? null : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { discharge: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل تصرف معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
                        }}
                        className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                      />
                      <span className="text-text-dim text-[8px] block">ل/ث</span>
                    </div>
                  </div>

                  <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                    <span className="text-[8px] text-text-dim block">الضغط</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        step="any"
                        value={pump.pressure ?? ''}
                        placeholder="-"
                        title="انقر لتعديل الضغط"
                        onChange={async (e) => {
                          const val = e.target.value === '' ? null : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { pressure: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل ضغط معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
                        }}
                        className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                      />
                      <span className="text-text-dim text-[8px] block">بار</span>
                    </div>
                  </div>

                  <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                    <span className="text-[8px] text-text-dim block">الأمبير</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        step="any"
                        value={pump.amperage ?? ''}
                        placeholder="-"
                        title="انقر لتعديل الأمبير"
                        onChange={async (e) => {
                          const val = e.target.value === '' ? null : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pump.id), { amperage: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات معدة غسيل', `تعديل أمبير معدة الغسيل (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                        }}
                        className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                      />
                      <span className="text-text-dim text-[8px] block">أمبير</span>
                    </div>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  const element = document.getElementById('washHourlySection');
                  if (element) element.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full mt-2.5 bg-panel-alt hover:bg-panel-alt/80 border border-border-custom/40 hover:border-brand-blue/30 text-text-dim hover:text-brand-blue text-[10px] font-bold py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all duration-200 cursor-pointer no-print"
                title="عرض وتعديل قراءات هذه المعدة في مخطط التشغيل الـ 24 ساعة"
              >
                <Eye className="w-3 h-3" />
                عرض ومتابعة في المخطط
              </button>

              <div className="flex justify-between items-center gap-2 mt-3 border-t border-border-custom/20 pt-2.5">
                <div className="text-[9px] text-text-dim flex items-center gap-1 max-w-[100px] truncate leading-tight">
                  <Clock className="w-3 h-3 text-brand-blue shrink-0" />
                  <span>
                    {lastEvent
                      ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}`
                      : 'لا أحداث'}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleToggleWashPump(pump.id)}
                    className={`btn px-2.5 py-1 text-[10px] font-black rounded-md flex items-center gap-1 transition-all cursor-pointer ${
                      isRunning
                        ? 'bg-brand-red text-[#380a0a]'
                        : 'bg-brand-green text-[#08301a]'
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
                  <button
                    title="حذف المعدة"
                    onClick={() => handleDeleteWashPump(pump.id, pump.name)}
                    className="p-1 text-text-dim hover:text-brand-red rounded-md hover:bg-brand-red/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {washPumps.length === 0 && (
          <div className="col-span-full bg-panel/30 border border-dashed border-border-custom rounded-xl py-12 text-center text-text-dim text-sm">
            لا توجد معدات مضافة بعد. اضغط على "إضافة معدة جديدة" للبدء.
          </div>
        )}
      </main>


      {/* Wash 24-hour Daily Sheet */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 mb-8" id="washHourlySection">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-border-custom/50 pb-4 mb-5 no-print">
          <div>
            <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Calendar className="w-5 h-5 text-brand-blue" />
              مخطط وبيان تشغيل الغسيل والبلاورات اليومي (٢٤ ساعة)
            </h2>
            <p className="text-text-dim text-xs mt-0.5">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-text-dim">تاريخ البيان:</span>
            <input
              type="date"
              value={selectedWashDate}
              onChange={(e) => setSelectedWashDate(e.target.value || getTodayStr())}
              className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-blue"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-custom" dir="rtl">
          <table className="w-full text-xs text-center border-collapse">
            <thead className="bg-[#dbe8fb] text-[#0a1c3d] border-b-2 border-black font-sans select-none">
              <tr className="border-b border-black">
                <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[80px] sticky right-0 bg-[#dbe8fb] z-20">
                  الساعة
                </th>
                <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[120px]">
                  التصرف الكلي (ل/ث)
                </th>
                <th colSpan={4} className="p-2 border-l border-black text-center align-middle font-black text-xs">
                  اللوحة الكهربية
                </th>
                {washPumps.map((pump) => (
                  <th key={pump.id} colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px]">
                    <div className="flex items-center gap-1 font-black justify-center">
                      <span>{pump.name}</span>
                    </div>
                    <div className="flex flex-wrap justify-center items-center gap-x-1.5 text-[9.5px] text-[#233a5e] font-extrabold mt-0.5">
                      {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} لتر/ث)</span>}
                      {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                      {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                    </div>
                  </th>
                ))}
                {washPumps.length === 0 && (
                  <th colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px] italic text-[#7f1d1d]">
                    لا توجد معدات مضافة بعد
                  </th>
                )}
                <th rowSpan={3} className="p-2 text-center align-middle font-black text-xs min-w-[220px]">
                  ملاحظات التشغيل
                </th>
              </tr>
              <tr className="border-b border-black">
                <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[70px]">فولت (V)</th>
                <th colSpan={3} className="p-1 border-l border-black text-center align-middle font-black text-[10px]">الامبيـــــر</th>
                {washPumps.map((pump) => (
                  <Fragment key={pump.id}>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">تصرف (ل/ث)</th>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">أمبير (A)</th>
                  </Fragment>
                ))}
                {washPumps.length === 0 && (
                  <>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px] opacity-50">-</th>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px] opacity-50">-</th>
                  </>
                )}
              </tr>
              <tr className="border-b border-black">
                <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (1)</th>
                <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (2)</th>
                <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (3)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-custom/50">
              {washDailySheet?.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="hover:bg-white/[0.02] transition-colors h-9">
                  <td className="p-1.5 border-l border-border-custom text-center font-bold text-brand-blue bg-panel-alt/90 text-[11px] select-none sticky right-0 z-10">
                    {row.hourLabel}
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/25 text-brand-blue font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">
                      {getWashRowTotalFlow(row)}
                    </div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9">
                    <EditableCell value={row.voltage} onChange={(val) => handleWashCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getWashRowTotalAmps(row)}</div>
                  </td>
                  {washPumps.map((pump) => {
                    const { flow, amps, activeMins, wasRunning } = getWashPumpDisplayValues(row, pump);
                    const cellBg = wasRunning ? 'bg-[#5b8def]/[0.08] border-b-2 border-b-brand-blue/30' : '';
                    const cellTitle = wasRunning
                      ? `⏱️ المعدة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                      : `⏱️ المعدة كانت متوقفة خلال هذه الساعة`;
                    return (
                      <Fragment key={pump.id}>
                        <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                          <EditableCell value={flow} onChange={(val) => handleWashPumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                          {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                        </td>
                        <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                          <EditableCell value={amps} onChange={(val) => handleWashPumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                          {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                        </td>
                      </Fragment>
                    );
                  })}
                  {washPumps.length === 0 && (
                    <>
                      <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                      <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                    </>
                  )}
                  <td className="p-0 h-9">
                    <EditableCell value={row.notes} onChange={(val) => handleWashCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                  </td>
                </tr>
              ))}
              {(!washDailySheet || washDailySheet.rows.length === 0) && (
                <tr>
                  <td colSpan={7 + (washPumps.length > 0 ? washPumps.length * 2 : 2)} className="py-8 text-center text-text-dim text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-brand-blue italic mt-4 no-print">💡 يتم حفظ البيانات تلقائياً بمجرد الانتقال بين الخلايا أو الضغط خارج الخلية.</p>
      </section>

      {/* Wash Events Log */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 no-print" id="washEventsSection">
        <div className="border-b border-border-custom/50 pb-4 mb-5">
          <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
            <Activity className="w-5 h-5 text-brand-blue" />
            سجل أحداث تشغيل الغسيل والبلاورات
          </h2>
          <p className="text-text-dim text-xs mt-0.5">تتبع زمني لجميع عمليات التشغيل والإيقاف لمعدات الغسيل والبلاورات</p>
        </div>

        <div className="flex flex-wrap gap-4 items-center mb-4">
          <div className="flex items-center gap-2 bg-panel-alt border border-border-custom rounded-md px-3 py-1.5 shrink-0">
            <Filter className="w-3.5 h-3.5 text-text-dim" />
            <select
              value={washFilterPumpId}
              onChange={(e) => setWashFilterPumpId(e.target.value)}
              className="bg-transparent text-xs text-text-main outline-none cursor-pointer border-none font-bold"
            >
              <option value="all">كل المعدات</option>
              {washPumps.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 bg-panel-alt border border-border-custom rounded-md px-3 py-1.5 flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-text-dim" />
            <input
              type="text"
              placeholder="البحث في الملاحظات أو المديرين..."
              value={washSearchQuery}
              onChange={(e) => setNewWashPumpName(e.target.value)}
              className="bg-transparent text-xs text-text-main border-none outline-none w-full"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-custom/80 bg-panel animate-in fade-in duration-300">
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-panel-alt">
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">المعدة</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom text-center">الحدث</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">ساعة التشغيل</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">ساعة التوقف</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">اجمالي ساعات التشغيل</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">مدير المحطة</th>
                <th className="py-3 px-4 font-bold text-text-dim border-b border-border-custom">ملاحظات فنية</th>
                <th className="py-3 px-4 border-b border-border-custom w-12"></th>
              </tr>
            </thead>
            <tbody>
              {filteredWashEvents.map((e) => {
                const details = getWashEventDetails(e);
                return (
                  <tr key={e.id} className="hover:bg-white/[0.01] transition-colors border-b border-border-custom/40 last:border-none">
                    <td className="py-3 px-4 font-bold text-text-main">{e.pumpName}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`inline-block text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                        e.type === 'start'
                          ? 'bg-brand-green/10 text-brand-green border border-brand-green/20'
                          : e.type === 'stop'
                          ? 'bg-brand-red/10 text-brand-red border border-brand-red/20'
                          : e.type === 'add'
                          ? 'bg-brand-blue/10 text-brand-blue border border-brand-blue/20'
                          : 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-text-main font-semibold">{details.startTime}</td>
                    <td className="py-3 px-4 text-text-main font-semibold">
                      {details.stopTime === 'قيد التشغيل حالياً' ? (
                        <span className="text-brand-green font-bold animate-pulse">● قيد التشغيل</span>
                      ) : (
                        details.stopTime
                      )}
                    </td>
                    <td className="py-3 px-4 text-brand-blue font-bold font-mono">{details.duration}</td>
                    <td className="py-3 px-4 text-text-main font-medium flex items-center gap-1.5 h-full mt-2.5">
                      <User className="w-3 h-3 text-brand-blue" />
                      {e.operator || '—'}
                    </td>
                    <td className="py-3 px-4 text-text-dim max-w-xs truncate" title={e.note}>{e.note || '—'}</td>
                    <td className="py-3 px-4 text-left">
                      <button title="حذف الحدث من السجل" onClick={() => handleDeleteWashEvent(e.id)} className="text-text-dim hover:text-brand-red transition-colors p-1">✕</button>
                    </td>
                  </tr>
                );
              })}
              {filteredWashEvents.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-text-dim text-sm">لا توجد أحداث مطابقة للبحث أو تصفية المعدات.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-4 mt-4 text-xs text-text-dim">
          <span>{filteredWashEvents.length} من {washEvents.length} سجل حدث</span>
          <span>يتم المزامنة التلقائية لكل إجراء مع قاعدة البيانات السحابية بشكل آمن ولحظي</span>
        </div>
      </section>

      {/* Wash Pump Stop Notes Modal */}
      {washStopPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
            <h3 className="text-base font-extrabold text-text-main mb-2">إيقاف تشغيل "{washStopPumpModal.name}"</h3>
            <p className="text-text-dim text-xs mb-4">هل ترغب في تسجيل أي ملاحظات فنية أو فحص لأسباب الإيقاف؟</p>
            <div className="mb-4">
              <label className="block text-xs font-bold text-text-dim mb-1.5">ملاحظات فنية (اختياري):</label>
              <textarea
                placeholder="مثال: انتهاء عملية الغسيل، فحص دوري..."
                value={washStopNote}
                onChange={(e) => setWashStopNote(e.target.value)}
                className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-red min-h-[80px] resize-y"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setWashStopPumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-panel-alt/80">إلغاء</button>
              <button onClick={confirmStopWashPump} className="btn bg-brand-red text-[#380a0a] px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:brightness-110">تأكيد الإيقاف والتدوين</button>
            </div>
          </div>
        </div>
      )}

      {/* Wash Delete Pump Confirm Modal */}
      {washDeletePumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف معدة</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{washDeletePumpModal.name}"؟ (سيتم الاحتفاظ بسجل الأحداث السابق لتوثيق القراءات)</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setWashDeletePumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-panel-alt/80">إلغاء</button>
              <button onClick={confirmDeleteWashPump} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:brightness-110">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Wash Delete Event Confirm Modal */}
      {washDeleteEventModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف حدث من السجل</h3>
            <p className="text-text-dim text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟ لا يمكن التراجع عن هذا الإجراء.</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setWashDeleteEventModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-panel-alt/80">إلغاء</button>
              <button onClick={confirmDeleteWashEvent} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:brightness-110">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Wash Pump/Blower Modal */}
      {showAddWashPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
            <h3 className="text-base font-extrabold text-text-main mb-2">إضافة معدة جديدة (طلمبة غسيل / بلاور)</h3>
            <p className="text-text-dim text-xs mb-4">أدخل تفاصيل المعدة الجديدة لحفظها وتتبع قراءاتها.</p>
            <div className="space-y-4 mb-5">
              <div>
                <label className="block text-xs font-bold text-text-dim mb-1.5">اسم المعدة:</label>
                <input
                  type="text"
                  placeholder="مثال: طلمبة غسيل 3 أو بلاور 3"
                  value={newWashPumpName}
                  onChange={(e) => setNewWashPumpName(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-dim mb-1.5">تصرف/سعة المعدة (لتر/ثانية):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="مثال: ١٥"
                  value={newWashPumpDischarge}
                  onChange={(e) => setNewWashPumpDischarge(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue text-left font-sans font-bold"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-dim mb-1.5">ضغط المعدة (بار):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="مثال: ٣"
                  value={newWashPumpPressure}
                  onChange={(e) => setNewWashPumpPressure(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue text-left font-sans font-bold"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-text-dim mb-1.5">أمبير المعدة (أمبير):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="مثال: ٣٠"
                  value={newWashPumpAmperage}
                  onChange={(e) => setNewWashPumpAmperage(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue text-left font-sans font-bold"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowAddWashPumpModal(false)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-panel-alt/80">إلغاء</button>
              <button onClick={confirmAddWashPump} className="btn bg-brand-blue text-[#0a1c3d] px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:brightness-110">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
