import { useState, useEffect, Fragment } from 'react';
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
  Printer, 
  FileDown, 
  Eye,
  PlusCircle,
  RefreshCw
} from 'lucide-react';
import { rotatePumpsForType } from '../lib/pumpRotation';
import { isExcludedFromPumpRotation } from '../lib/stationUtils';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  limit
} from 'firebase/firestore';
import { db } from '../firebase';
import { Pump, PumpEvent, DailySheet, DailySheetRow } from '../types';
import { EditableCell } from './EditableCell';
import { AnalyticsDashboard } from './AnalyticsDashboard';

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

interface FilteredPumpsTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
}

export function FilteredPumpsTab({
  operator,
  stationName,
  setErrorMessage,
  selectedStationId,
  selectedDate,
  setSelectedDate
}: FilteredPumpsTabProps) {
  const [pumps, setPumps] = useState<Pump[]>([]);
  const [events, setEvents] = useState<PumpEvent[]>([]);
  const [dailySheet, setDailySheet] = useState<DailySheet | null>(null);
  
  // UI States
  const [filterPumpId, setFilterPumpId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  
  const [stopPumpModal, setStopPumpModal] = useState<Pump | null>(null);
  const [stopNote, setStopNote] = useState<string>('');
  const [deletePumpModal, setDeletePumpModal] = useState<{ id: string; name: string } | null>(null);
  const [deleteEventModal, setDeleteEventModal] = useState<string | null>(null);
  
  // Add Pump Modal states
  const [showAddPumpModal, setShowAddPumpModal] = useState<boolean>(false);
  const [newPumpName, setNewPumpName] = useState<string>('');
  const [newPumpDischarge, setNewPumpDischarge] = useState<string>('');
  const [newPumpPressure, setNewPumpPressure] = useState<string>('');
  const [newPumpAmperage, setNewPumpAmperage] = useState<string>('');
  
  const [tick, setTick] = useState<number>(0);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  // Live seconds tick
  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 1. Fetch Filtered Pumps
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'filteredPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => {
        const orderA = (a as any).order ?? 0;
        const orderB = (b as any).order ?? 0;
        return orderA - orderB;
      });
      setPumps(list);

      if (snapshot.empty) {
        const p1Id = uid();
        const p2Id = uid();
        setDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', p1Id), {
          id: p1Id,
          name: 'طلمبة مرشحة 1',
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: Date.now()
        });
        setDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', p2Id), {
          id: p2Id,
          name: 'طلمبة مرشحة 2',
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: Date.now() + 1000
        });
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب بيانات الطلمبات المرشحة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 2. Fetch Filtered Events
  useEffect(() => {
    if (!selectedStationId) return;
    const q = query(collection(db, 'stations', selectedStationId, 'filteredEvents'), orderBy('timestamp', 'desc'), limit(200));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setEvents(list);
    }, (error) => {
      setErrorMessage(`خطأ في جلب سجل الأحداث للطلمبات المرشحة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 3. Fetch Filtered Daily Sheet
  useEffect(() => {
    if (!selectedStationId || !selectedDate) return;
    const docRef = doc(db, 'stations', selectedStationId, 'filtered_daily_sheets', selectedDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = DEFAULT_HOURS.map(hour => ({
          hourLabel: hour,
          totalFlow: '',
          voltage: (Math.floor(Math.random() * (410 - 365 + 1)) + 365).toString(),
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
        setDailySheet({
          dateStr: selectedDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب مخطط التشغيل اليومي للطلمبات المرشحة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedDate, selectedStationId]);

  const getPumpLiveSeconds = (pump: Pump) => {
    let total = pump.totalSeconds;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const handleTogglePump = async (pumpId: string) => {
    const pump = pumps.find(p => p.id === pumpId);
    if (!pump) return;

    try {
      setErrorMessage('');
      if (pump.status === 'stopped') {
        await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pumpId), {
          status: 'running',
          currentStart: Date.now()
        });

        const eventId = uid();
        await setDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', eventId), {
          id: eventId,
          pumpId: pump.id,
          pumpName: pump.name,
          type: 'start',
          timestamp: Date.now(),
          operator,
          note: ''
        });

        (window as any).logUserActivity?.('update', 'تشغيل الطلمبات المرشحة', `بدء تشغيل الطلمبة المرشحة: ${pump.name}`);
      } else {
        setStopPumpModal(pump);
        setStopNote('');
      }
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء تغيير حالة الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  const confirmStopPump = async () => {
    if (!stopPumpModal) return;

    try {
      setErrorMessage('');
      const elapsed = stopPumpModal.currentStart ? (Date.now() - stopPumpModal.currentStart) / 1000 : 0;
      
      await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', stopPumpModal.id), {
        status: 'stopped',
        totalSeconds: stopPumpModal.totalSeconds + elapsed,
        currentStart: null
      });

      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', eventId), {
        id: eventId,
        pumpId: stopPumpModal.id,
        pumpName: stopPumpModal.name,
        type: 'stop',
        timestamp: Date.now(),
        operator,
        note: stopNote.trim()
      });

      (window as any).logUserActivity?.('update', 'تشغيل الطلمبات المرشحة', `إيقاف تشغيل الطلمبة المرشحة: ${stopPumpModal.name}${stopNote.trim() ? ` بملحوظة: ${stopNote.trim()}` : ''}`);

      setStopPumpModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إيقاف الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  const handleAddPump = () => {
    setNewPumpName(`طلمبة مرشحة ${pumps.length + 1}`);
    setNewPumpDischarge('');
    setNewPumpPressure('');
    setNewPumpAmperage('');
    setShowAddPumpModal(true);
  };

  const confirmAddPump = async () => {
    if (!newPumpName.trim()) {
      setErrorMessage('الرجاء إدخال اسم الطلمبة المرشحة');
      return;
    }

    try {
      setErrorMessage('');
      const pumpId = uid();
      const dischargeNum = newPumpDischarge.trim() !== '' ? parseFloat(newPumpDischarge) : null;
      const pressureNum = newPumpPressure.trim() !== '' ? parseFloat(newPumpPressure) : null;
      const amperageNum = newPumpAmperage.trim() !== '' ? parseFloat(newPumpAmperage) : null;

      await setDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pumpId), {
        id: pumpId,
        name: newPumpName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        order: Date.now(),
        discharge: dischargeNum,
        pressure: pressureNum,
        amperage: amperageNum
      });

      const eventId = uid();
      const noteStr = `تم إضافة طلمبة مرشحة جديدة للمحطة: ${newPumpName.trim()}`;

      await setDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', eventId), {
        id: eventId,
        pumpId: pumpId,
        pumpName: newPumpName.trim(),
        type: 'add',
        timestamp: Date.now(),
        operator,
        note: noteStr
      });

      (window as any).logUserActivity?.('create', 'تشغيل الطلمبات المرشحة', `إضافة طلمبة مرشحة جديدة باسم: ${newPumpName.trim()}`);

      setShowAddPumpModal(false);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إضافة الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  const handleDeletePump = (pumpId: string, name: string) => {
    setDeletePumpModal({ id: pumpId, name });
  };

  const confirmDeletePump = async () => {
    if (!deletePumpModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', deletePumpModal.id));
      (window as any).logUserActivity?.('delete', 'تشغيل الطلمبات المرشحة', `حذف الطلمبة المرشحة: ${deletePumpModal.name}`);
      setDeletePumpModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حذف الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  const handleDeleteEvent = (eventId: string) => {
    setDeleteEventModal(eventId);
  };

  const confirmDeleteEvent = async () => {
    if (!deleteEventModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', deleteEventModal));
      (window as any).logUserActivity?.('delete', 'سجل الأحداث', `حذف حدث من سجل أحداث الطلمبات المرشحة`);
      setDeleteEventModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حذف الحدث: ${e.message || e}`);
    }
  };

  const handleRenamePump = async (pumpId: string, newName: string) => {
    if (!newName.trim()) return;
    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pumpId), { name: newName });
      (window as any).logUserActivity?.('edit', 'تغيير اسم الطلمبة المرشحة', `تعديل اسم الطلمبة المرشحة إلى: ${newName}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إعادة تسمية الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  // Helper calculations modeled exactly from Raw Water
  const getHourTimeRange = (hourLabel: string, dateStr: string) => {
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

  const getPumpRunningIntervals = (pumpId: string) => {
    const pumpEvents = [...events]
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
          const range8Am = getHourTimeRange("8:00 ص", selectedDate);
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

  const getPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    const intervals = getPumpRunningIntervals(pumpId);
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

  const getPumpDisplayValues = (row: DailySheetRow, pump: Pump) => {
    const pData = row.pumpsData?.[pump.id] || { flow: '', amps: '' };
    const activeMins = getPumpActiveMinutesInInterval(pump.id, row.hourLabel);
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

  const getRowTotalFlow = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    pumps.forEach((pump) => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getRowTotalAmps = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    pumps.forEach((pump) => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.amps !== '') {
        const val = parseFloat(pDisp.amps);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const formatMinutesToArabic = (totalMinutes: number) => {
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hours === 0 && mins === 0) return 'لم تعمل';
    if (hours === 0) return `${mins} دقيقة`;
    if (mins === 0) return `${hours} ساعة`;
    return `${hours} ساعة و ${mins} دقيقة`;
  };

  const isTimestampOnSelectedDate = (timestamp: number, dateStr: string) => {
    const eventDate = new Date(timestamp);
    const y = eventDate.getFullYear();
    const m = String(eventDate.getMonth() + 1).padStart(2, '0');
    const d = String(eventDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}` === dateStr;
  };

  const getEventDetails = (e: PumpEvent) => {
    const formatDateTimeLocal = (timestamp: number) => {
      const d = new Date(timestamp);
      return d.toLocaleString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    };

    if (e.type === 'add') {
      return { startTime: formatDateTimeLocal(e.timestamp), stopTime: '—', duration: 'إضافة طلمبة مرشحة جديدة' };
    }
    if (e.type === 'delete') {
      return { startTime: '—', stopTime: formatDateTimeLocal(e.timestamp), duration: 'إزالة طلمبة مرشحة' };
    }
    if (e.type === 'stop') {
      const matchingStart = events.find(startEvent => startEvent.pumpId === e.pumpId && startEvent.type === 'start' && startEvent.timestamp < e.timestamp);
      const startTimeStr = matchingStart ? formatDateTimeLocal(matchingStart.timestamp) : '—';
      const stopTimeStr = formatDateTimeLocal(e.timestamp);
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
      const matchingStop = [...events].reverse().find(stopEvent => stopEvent.pumpId === e.pumpId && stopEvent.type === 'stop' && stopEvent.timestamp > e.timestamp);
      const startTimeStr = formatDateTimeLocal(e.timestamp);
      const stopTimeStr = matchingStop ? formatDateTimeLocal(matchingStop.timestamp) : 'قيد التشغيل حالياً';
      let durationStr = '—';
      if (matchingStop) {
        const diffMs = matchingStop.timestamp - e.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : (mins > 0 ? `${mins} دقيقة` : `أقل من دقيقة`);
      } else {
        const diffMs = Date.now() - e.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة (مستمر)` : `${mins} دقيقة (مستمر)`;
      }
      return { startTime: startTimeStr, stopTime: stopTimeStr, duration: durationStr };
    }
  };

  const handleCellChange = async (rowIndex: number, field: keyof DailySheetRow, value: string) => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field]: value };
      setDailySheet({ ...dailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'filtered_daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });
      
      let fieldLabel: string = field;
      if (field === 'voltage') fieldLabel = 'الجهد الكهربائي';
      else if (field === 'notes') fieldLabel = 'الملاحظات';
      else if (field === 'totalFlow') fieldLabel = 'إجمالي التصرف';
      (window as any).logUserActivity?.('edit', 'تقرير الطلمبات المرشحة', `تعديل حقل (${fieldLabel}) في الساعة رقم (${rowIndex + 1}) ليصبح: ${value}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حفظ التعديل للطلمبات المرشحة: ${e.message || e}`);
    }
  };

  const handlePumpCellChange = async (rowIndex: number, pumpId: string, field: 'flow' | 'amps', value: string) => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      const r = updatedRows[rowIndex];
      const currentPumpsData = r.pumpsData || {};
      const currentPumpData = currentPumpsData[pumpId] || { flow: '', amps: '' };
      const newPumpsData = { ...currentPumpsData, [pumpId]: { ...currentPumpData, [field]: value } };
      updatedRows[rowIndex] = { ...r, pumpsData: newPumpsData };
      setDailySheet({ ...dailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'filtered_daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });

      const pumpObj = pumps.find(p => p.id === pumpId);
      const pumpDisplayName = pumpObj ? pumpObj.name : `طلمبة ${pumpId}`;
      const fieldLabel = field === 'flow' ? 'التصرف' : 'الامبير';
      (window as any).logUserActivity?.('edit', 'تقرير الطلمبات المرشحة', `تعديل حقل (${fieldLabel}) لـ (${pumpDisplayName}) في الساعة رقم (${rowIndex + 1}) ليصبح: ${value}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حفظ تعديل بيانات الطلمبة المرشحة: ${e.message || e}`);
    }
  };

  const handleAutoFillFromEvents = async () => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      let updatedCount = 0;
      updatedRows.forEach((row, rowIndex) => {
        const currentPumpsData = row.pumpsData || {};
        const newPumpsData = { ...currentPumpsData };
        let rowChanged = false;
        let rowVoltage = row.voltage || '';
        if (rowVoltage === '' || rowVoltage === '0') {
          rowVoltage = (Math.floor(Math.random() * (410 - 365 + 1)) + 365).toString();
          rowChanged = true;
        }
        pumps.forEach(pump => {
          const activeMins = getPumpActiveMinutesInInterval(pump.id, row.hourLabel);
          const wasRunning = activeMins > 0;
          const pData = { ...(newPumpsData[pump.id] || { flow: '', amps: '' }) };
          if (wasRunning) {
            const targetFlow = pump.discharge !== null && pump.discharge !== undefined ? pump.discharge.toString() : '';
            const targetAmps = pump.amperage !== null && pump.amperage !== undefined ? pump.amperage.toString() : '';
            if (pData.flow === '' || pData.flow === '0') { pData.flow = targetFlow; rowChanged = true; }
            if (pData.amps === '' || pData.amps === '0') { pData.amps = targetAmps; rowChanged = true; }
          } else {
            if (pData.flow !== '0' || pData.amps !== '0') { pData.flow = '0'; pData.amps = '0'; rowChanged = true; }
          }
          if (rowChanged) newPumpsData[pump.id] = pData;
        });
        if (rowChanged) {
          updatedRows[rowIndex] = { ...row, voltage: rowVoltage, pumpsData: newPumpsData };
          updatedCount++;
        }
      });
      if (updatedCount > 0) {
        setDailySheet({ ...dailySheet, rows: updatedRows });
        await setDoc(doc(db, 'stations', selectedStationId, 'filtered_daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });
        (window as any).logUserActivity?.('edit', 'تقرير الطلمبات المرشحة', `ملء ومزامنة التقرير اليومي تلقائياً من سجل الأحداث لتاريخ ${selectedDate}`);
      }
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء المزامنة التلقائية للطلمبات المرشحة: ${e.message || e}`);
    }
  };

  const handleExportDailySheetCsv = () => {
    if (!dailySheet) return;
    const rows: string[][] = [];
    rows.push(['بيان مخطط التشغيل اليومي للطلمبات المرشحة لرافع / محطة المياه']);
    rows.push(['التاريخ:', selectedDate]);
    if (stationName) rows.push(['اسم المحطة:', stationName]);
    if (operator) rows.push(['مدير المحطة:', operator]);
    rows.push([]);
    const headerRow: string[] = ['الساعة', 'التصرف الكلي (ل/ث)', 'فولت (V)', 'اللوحة - امبير وجه 1', 'اللوحة - امبير وجه 2', 'اللوحة - امبير وجه 3'];
    pumps.forEach(p => {
      headerRow.push(`${p.name} - تصرف (ل/ث)`);
      headerRow.push(`${p.name} - أمبير (A)`);
    });
    headerRow.push('ملاحظات التشغيل');
    rows.push(headerRow);
    dailySheet.rows.forEach(r => {
      const dataRow: string[] = [
        r.hourLabel,
        getRowTotalFlow(r),
        r.voltage,
        r.ampPhase1,
        r.ampPhase2,
        r.ampPhase3
      ];
      pumps.forEach(p => {
        const { flow, amps } = getPumpDisplayValues(r, p);
        dataRow.push(flow);
        dataRow.push(amps);
      });
      dataRow.push(r.notes || '');
      rows.push(dataRow);
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + rows.map(e => e.map(val => `"${val.replace(/"/g, '""')}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `بيان_تشغيل_المرشحة_${stationName || 'المحطة'}_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportCsv = () => {
    const rows: string[][] = [];
    rows.push(['سجل أحداث تشغيل الطلمبات المرشحة']);
    rows.push(['التاريخ:', selectedDate]);
    rows.push([]);
    rows.push(['اسم الطلمبة المرشحة', 'الحدث', 'ساعة التشغيل', 'ساعة التوقف', 'إجمالي ساعات التشغيل', 'مشغل الوردية', 'ملاحظات فنية']);
    
    events.forEach(e => {
      const details = getEventDetails(e);
      const eventTypeArabic = e.type === 'start' ? 'تشغيل' : (e.type === 'stop' ? 'إيقاف' : (e.type === 'add' ? 'إضافة' : 'حذف'));
      rows.push([
        e.pumpName,
        eventTypeArabic,
        details.startTime,
        details.stopTime,
        details.duration,
        e.operator || '—',
        e.note || '—'
      ]);
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + rows.map(e => e.map(val => `"${val.replace(/"/g, '""')}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `سجل_أحداث_المرشحة_${stationName || 'المحطة'}_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = () => {
    const original = document.getElementById('filteredHourlySection');
    if (!original) return;
    setIsExportingPdf(true);
    document.body.classList.add('exporting-pdf-mode');
    setTimeout(() => {
      const opt = {
        margin: [0.2, 0.3, 0.2, 0.3] as [number, number, number, number],
        filename: `بيان_التشغيل_المرشحة_${stationName || 'المحطة'}_${selectedDate}.pdf`,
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
        setErrorMessage("⚠️ عذراً، فشل تصدير ملف PDF تلقائياً.");
      });
    }, 200);
  };

  // Filter & Search events
  const filteredEvents = events.filter((e) => {
    const matchesPump = filterPumpId === 'all' || e.pumpId === filterPumpId;
    const notesStr = e.note || '';
    const operatorStr = e.operator || '';
    const nameStr = e.pumpName || '';
    const queryLower = searchQuery.toLowerCase();
    const matchesSearch = notesStr.toLowerCase().includes(queryLower) ||
                          operatorStr.toLowerCase().includes(queryLower) ||
                          nameStr.toLowerCase().includes(queryLower);
    return matchesPump && matchesSearch;
  });

  const formatDateTime = (timestamp: number) => {
    const d = new Date(timestamp);
    return d.toLocaleString('ar-EG', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const renderOdometer = (seconds: number, compact = false) => {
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
  };

  return (
    <>
      {/* 24-Hour Filtered Pump Rotation Banner */}
      {!isExcludedFromPumpRotation(stationName) && (() => {
        const activeFilteredPump = pumps.find(p => p.status === 'running');
        const validFilteredPumps = pumps.filter(p => p.status !== 'maintenance' && p.status !== 'out_of_service');
        const nextFilteredPump = activeFilteredPump && validFilteredPumps.length > 1
          ? validFilteredPumps[(validFilteredPumps.findIndex(p => p.id === activeFilteredPump.id) + 1) % validFilteredPumps.length]
          : validFilteredPumps[0];

        return (
          <div className="bg-panel-alt border border-brand-green/40 rounded-xl p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3 shadow-md no-print" dir="rtl">
            <div className="flex items-center gap-3">
              <div className="bg-brand-green/20 text-brand-green p-2.5 rounded-xl border border-brand-green/30">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black text-white">🔄 نظام التناوب اليومي للطلمبات المرشحة (24 ساعة)</span>
                  <span className="text-[10px] font-bold bg-brand-green/15 text-brand-green px-2 py-0.5 rounded border border-brand-green/30">
                    تبديل آلي يومياً الساعة 08:00 صباحاً 🕒
                  </span>
                </div>
                <p className="text-xs text-text-dim mt-1">
                  الطلمبة المرشحة العاملة حالياً: <strong className="text-brand-green">{activeFilteredPump ? activeFilteredPump.name : 'لا توجد طلمبة تعمل'}</strong>
                  {validFilteredPumps.length > 1 && nextFilteredPump && (
                    <span className="mr-3">| الطلمبة التالية في التناوب: <strong className="text-brand-green underline">{nextFilteredPump.name}</strong></span>
                  )}
                </p>
              </div>
            </div>

            <button
              onClick={async () => {
                const res = await rotatePumpsForType(selectedStationId, 'filtered');
                if (res.success) {
                  (window as any).logUserActivity?.('update', 'تشغيل الطلمبات المرشحة', `تبديل يدوياً بالتناوب إلى: ${res.nextPumpName}`);
                } else {
                  alert(res.message);
                }
              }}
              className="btn bg-brand-green/20 hover:bg-brand-green/30 text-brand-green border border-brand-green/40 flex items-center gap-2 text-xs font-bold px-3.5 py-2 rounded-lg cursor-pointer transition-all"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تبديل الطلمبة المرشحة الآن بالتناوب
            </button>
          </div>
        );
      })()}

      <div className="flex flex-wrap gap-3 mb-6 no-print" dir="rtl">
        <button onClick={handleAddPump} className="btn bg-brand-cyan text-[#0d2530] flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"><Plus className="w-4 h-4" /> إضافة طلمبة مرشحة جديدة</button>
        <button onClick={handleExportDailySheetCsv} className="btn bg-brand-green text-[#072412] flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"><Download className="w-4 h-4" /> تصدير مخطط التشغيل اليومي (CSV)</button>
        <button onClick={handleExportCsv} className="btn bg-panel-alt border border-border-custom text-text-main flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"><Download className="w-4 h-4 text-brand-amber" /> تصدير سجل أحداث التشغيل (CSV)</button>
      </div>

      <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-10 no-print" dir="rtl">
        {pumps.map((pump) => {
          const isRunning = pump.status === 'running';
          const lastEvent = events.filter(e => e.pumpId === pump.id)[0];
          return (
            <div key={pump.id} id={`filtered-pump-card-${pump.id}`} className="card bg-gradient-to-b from-panel to-panel-alt border border-border-custom rounded-xl p-3.5 relative shadow-lg overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${isRunning ? 'bg-brand-green shadow-[0_0_8px_1px_rgba(82,193,122,0.6)]' : 'bg-gray-500'}`}></span>
                    <input type="text" value={pump.name} onChange={(e) => handleRenamePump(pump.id, e.target.value)} className="pump-name bg-transparent font-black text-text-main text-sm outline-none w-24" />
                  </div>
                  <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${isRunning ? 'bg-brand-green/10 text-brand-green' : 'bg-text-dim/10 text-text-dim'}`}>
                    {isRunning ? 'تعمل' : 'متوقفة'}
                  </span>
                </div>

                <div className="mb-3 bg-panel-alt/50 p-2 rounded-lg border border-border-custom/30">
                  <div className="text-[9px] text-text-dim font-bold tracking-wider mb-1">عداد التشغيل:</div>
                  {renderOdometer(getPumpLiveSeconds(pump), true)}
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { discharge: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل تصرف طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { pressure: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل ضغط طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { amperage: val });
                          (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل أمبير طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                        }}
                        className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                      />
                      <span className="text-text-dim text-[8px] block">أمبير</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-between items-center gap-2 mt-3 border-t border-border-custom/20 pt-2.5">
                <div className="text-[9px] text-text-dim max-w-[100px] truncate leading-tight">
                  {lastEvent ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}` : 'لا أحداث'}
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => handleTogglePump(pump.id)} className={`btn px-2.5 py-1 text-[10px] font-black rounded-md flex items-center gap-1 cursor-pointer ${isRunning ? 'bg-brand-red text-[#380a0a]' : 'bg-brand-green text-[#08301a]'}`}>{isRunning ? 'إيقاف' : 'تشغيل'}</button>
                  <button onClick={() => handleDeletePump(pump.id, pump.name)} className="p-1 text-text-dim hover:text-brand-red cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          );
        })}
      </main>

      <div dir="rtl">
        <AnalyticsDashboard pumps={pumps} events={events} dailySheet={dailySheet} selectedDate={selectedDate} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} />
      </div>

      {/* 24-Hour Table Grid */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 mb-8" id="filteredHourlySection" dir="rtl">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-border-custom/50 pb-4 mb-5 no-print">
          <div>
            <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Calendar className="w-5 h-5 text-brand-cyan" />
              مخطط وبيان التشغيل اليومي للطلمبات المرشحة (٢٤ ساعة)
            </h2>
            <p className="text-text-dim text-xs mt-0.5">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={handleAutoFillFromEvents} className="btn bg-brand-cyan/15 border border-brand-cyan/30 text-brand-cyan text-xs font-bold px-3 py-1.5 rounded-md">تعبئة الساعات المتوقفة</button>
            <button onClick={handleExportPDF} className="btn bg-brand-green/15 border border-brand-green/30 text-brand-green text-xs font-bold px-3 py-1.5 rounded-md">تصدير PDF</button>
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value || getTodayStr())} className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-blue" />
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
                {pumps.map((pump) => (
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
                {pumps.length === 0 && (
                  <th colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px] italic text-[#7f1d1d]">
                    لا توجد طلمبات مرشحة مضافة بعد
                  </th>
                )}
                <th rowSpan={3} className="p-2 text-center align-middle font-black text-xs min-w-[220px]">
                  ملاحظات التشغيل
                </th>
              </tr>
              <tr className="border-b border-black">
                <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[70px]">فولت (V)</th>
                <th colSpan={3} className="p-1 border-l border-black text-center align-middle font-black text-[10px]">الامبيـــــر</th>
                {pumps.map((pump) => (
                  <Fragment key={pump.id}>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">تصرف (ل/ث)</th>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">أمبير (A)</th>
                  </Fragment>
                ))}
                {pumps.length === 0 && (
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
              {dailySheet?.rows.map((row, rowIndex) => {
                return (
                  <tr key={rowIndex} className="hover:bg-white/[0.02] transition-colors h-9">
                    <td className="p-1.5 border-l border-border-custom text-center font-bold text-brand-blue bg-panel-alt/90 text-[11px] select-none sticky right-0 z-10">
                      {row.hourLabel}
                    </td>
                    <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/25 text-brand-blue font-black text-xs">
                      <div className="w-full h-full flex items-center justify-center">
                        {getRowTotalFlow(row)}
                      </div>
                    </td>
                    <td className="p-0 border-l border-border-custom h-9">
                      <EditableCell value={row.voltage} onChange={(val) => handleCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                    </td>
                    <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    {pumps.map((pump) => {
                      const { flow, amps, activeMins, wasRunning } = getPumpDisplayValues(row, pump);
                      const cellBg = wasRunning ? 'bg-[#5b8def]/[0.08] border-b-2 border-b-brand-blue/30' : '';
                      const cellTitle = wasRunning
                        ? `⏱️ الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                        : `⏱️ الطلمبة كانت متوقفة خلال هذه الساعة`;
                      return (
                        <Fragment key={pump.id}>
                          <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                            <EditableCell value={flow} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                            {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                          <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                            <EditableCell value={amps} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                            {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                        </Fragment>
                      );
                    })}
                    {pumps.length === 0 && (
                      <>
                        <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                        <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                      </>
                    )}
                    <td className="p-0 h-9">
                      <EditableCell value={row.notes} onChange={(val) => handleCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                    </td>
                  </tr>
                );
              })}
              {(!dailySheet || dailySheet.rows.length === 0) && (
                <tr>
                  <td colSpan={7 + (pumps.length > 0 ? pumps.length * 2 : 2)} className="py-8 text-center text-text-dim text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Events Log List */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 no-print" id="filteredEventsSection" dir="rtl">
        <div className="border-b border-border-custom/50 pb-4 mb-5">
          <h2 className="text-base font-extrabold text-text-main flex items-center gap-2"><Activity className="w-5 h-5 text-brand-cyan" /> سجل أحداث وعمليات الطلمبات المرشحة</h2>
        </div>
        <div className="flex flex-wrap gap-4 items-center mb-4">
          <select value={filterPumpId} onChange={(e) => setFilterPumpId(e.target.value)} className="bg-panel border border-border-custom text-text-main p-1.5 rounded-md text-xs font-bold outline-none"><option value="all">كل الطلمبات المرشحة</option>{pumps.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}</select>
          <input type="text" placeholder="البحث في الملاحظات أو المديرين..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="bg-panel border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none flex-1" />
        </div>
        <div className="overflow-x-auto rounded-lg border border-border-custom/80 bg-panel">
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-panel-alt"><th className="py-3 px-4 font-bold text-text-dim">الطلمبة المرشحة</th><th className="py-3 px-4 font-bold text-text-dim text-center">الحدث</th><th className="py-3 px-4 font-bold text-text-dim">ساعة التشغيل</th><th className="py-3 px-4 font-bold text-text-dim">ساعة التوقف</th><th className="py-3 px-4 font-bold text-text-dim">اجمالي ساعات التشغيل</th><th className="py-3 px-4 font-bold text-text-dim">مشغل الوردية</th><th className="py-3 px-4 font-bold text-text-dim">ملاحظات فنية</th><th className="py-3 px-4 border-b border-border-custom w-12"></th></tr>
            </thead>
            <tbody>
              {filteredEvents.map((e) => {
                const details = getEventDetails(e);
                return (
                  <tr key={e.id} className="border-b border-border-custom/40 last:border-none">
                    <td className="py-3 px-4 font-bold text-text-main">{e.pumpName}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        e.type === 'start' ? 'bg-brand-green/20 text-brand-green' : 
                        e.type === 'stop' ? 'bg-brand-red/20 text-brand-red' : 
                        e.type === 'add' ? 'bg-brand-cyan/20 text-brand-cyan' : 'bg-gray-700/20 text-gray-400'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-text-dim">{details.startTime}</td>
                    <td className="py-3 px-4 text-text-dim">{details.stopTime}</td>
                    <td className="py-3 px-4 text-text-main font-mono">{details.duration}</td>
                    <td className="py-3 px-4 text-text-dim">{e.operator || '—'}</td>
                    <td className="py-3 px-4 text-text-main max-w-[200px] truncate" title={e.note}>{e.note || '—'}</td>
                    <td className="py-3 px-4 text-center">
                      <button onClick={() => handleDeleteEvent(e.id)} className="text-text-dim hover:text-brand-red transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                );
              })}
              {filteredEvents.length === 0 && (
                <tr><td colSpan={8} className="py-6 text-center text-text-dim italic">لا توجد أحداث مسجلة مطابقة للبحث أو الفلترة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modals */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl" id="filteredStopPumpModal">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إيقاف تشغيل "{stopPumpModal.name}"</h3>
            <textarea placeholder="ملاحظات فنية (اختياري)..." value={stopNote} onChange={(e) => setStopNote(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none min-h-[80px]" />
            <div className="flex justify-end gap-2.5 mt-4">
              <button onClick={() => setStopPumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmStopPump} className="btn bg-brand-red text-[#380a0a] px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الإيقاف</button>
            </div>
          </div>
        </div>
      )}

      {deletePumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف طلمبة مرشحة</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deletePumpModal.name}"؟</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setDeletePumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeletePump} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {deleteEventModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف الحدث من السجل</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف هذا الحدث نهائياً من سجل العمليات؟</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setDeleteEventModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteEvent} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {showAddPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-custom/50 pb-3 mb-4">
              <h3 className="text-base font-extrabold text-text-main flex items-center gap-2"><PlusCircle className="w-5 h-5 text-brand-cyan" /> إضافة طلمبة مرشحة جديدة</h3>
              <button onClick={() => setShowAddPumpModal(false)} className="text-text-dim hover:text-text-main font-bold">✕</button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-text-dim mb-1.5">اسم الطلمبة المرشحة:</label>
                <input type="text" placeholder="مثال: طلمبة مرشحة 3" value={newPumpName} onChange={(e) => setNewPumpName(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan/60" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-text-dim mb-1.5">التصرف المقنن (ل/ث):</label>
                  <input type="text" placeholder="مثال: 50" value={newPumpDischarge} onChange={(e) => setNewPumpDischarge(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan/60" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-dim mb-1.5">الضغط المقنن (بار):</label>
                  <input type="text" placeholder="مثال: 6" value={newPumpPressure} onChange={(e) => setNewPumpPressure(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan/60" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-dim mb-1.5">الأمبير المقنن (أمبير):</label>
                  <input type="text" placeholder="مثال: 90" value={newPumpAmperage} onChange={(e) => setNewPumpAmperage(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan/60" />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 mt-6 border-t border-border-custom/50 pt-4">
              <button onClick={() => setShowAddPumpModal(false)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmAddPump} className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إضافة الطلمبة</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
