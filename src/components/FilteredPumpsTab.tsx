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
import { Pump, PumpEvent, DailySheet, DailySheetRow, UserPermissions } from '../types';
import { EditableCell } from './EditableCell';
import { AnalyticsDashboard } from './AnalyticsDashboard';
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

interface FilteredPumpsTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function FilteredPumpsTab({
  operator,
  stationName,
  setErrorMessage,
  selectedStationId,
  selectedDate,
  setSelectedDate,
  permissions,
  logoUrl,
  isEmbedded
}: FilteredPumpsTabProps) {
  const canTogglePumps = permissions?.actions.togglePumps ?? true;
  const canAddDelete = permissions?.actions.addDeleteEquipment ?? true;
  const canEditSpecs = permissions?.actions.editEquipmentSpecs ?? true;
  const canEditSheets = permissions?.actions.editHourlySheets ?? true;
  const canRotate = permissions?.actions.rotatePumps ?? true;
  const canExport = permissions?.actions.exportAndPrint ?? true;
  const canDeleteLogs = permissions?.actions.deleteLogs ?? true;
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
    if (!canTogglePumps) {
      setErrorMessage('عذراً، غير مصرح لك بتشغيل أو إيقاف الطلمبات.');
      return;
    }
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
    if (!canAddDelete) {
      setErrorMessage('عذراً، غير مصرح لك بإضافة طلمبات جديدة.');
      return;
    }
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
    if (!canAddDelete) {
      setErrorMessage('عذراً، غير مصرح لك بحذف الطلمبات.');
      return;
    }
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
    if (!canDeleteLogs) {
      setErrorMessage('عذراً، غير مصرح لك بحذف سجلات الأحداث.');
      return;
    }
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
      <div className={`flex items-center gap-[1.5px] bg-slate-900 border border-slate-700 rounded-md shadow-inner w-fit font-mono tabular-nums ${compact ? 'px-1.5 py-0.5 text-[11px]' : 'p-1 text-sm'}`} style={{ direction: 'ltr' }}>
        {intPart.padStart(5, '0').split('').map((char, idx) => (
          <span key={idx} className={`bg-slate-800 text-emerald-300 text-center font-bold rounded-[2px] border-r border-slate-950/60 ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{char}</span>
        ))}
        <span className="text-slate-400 font-bold self-end pb-0.5 px-0.5">.</span>
        <span className={`bg-slate-800 text-rose-400 text-center font-bold rounded-[2px] ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{decPart}</span>
        <span className={`text-slate-300 font-sans self-center pl-1 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[10px]'}`}>س</span>
      </div>
    );
  };

  return (
    <div className="space-y-3" dir="rtl">
      {/* 24-Hour Filtered Pump Rotation Banner */}
      {!isExcludedFromPumpRotation(stationName) && (() => {
        const activeFilteredPump = pumps.find(p => p.status === 'running');
        const validFilteredPumps = pumps.filter(p => p.status !== 'maintenance' && p.status !== 'out_of_service');
        const nextFilteredPump = activeFilteredPump && validFilteredPumps.length > 1
          ? validFilteredPumps[(validFilteredPumps.findIndex(p => p.id === activeFilteredPump.id) + 1) % validFilteredPumps.length]
          : validFilteredPumps[0];

        return (
          <div className="bg-gradient-to-l from-emerald-50 via-white to-white border border-emerald-200 border-t-[3px] border-t-emerald-600 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs no-print">
            <div className="flex items-center gap-2.5">
              <div className="bg-emerald-600 text-white p-2 rounded-lg shadow-2xs shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold text-emerald-950">نظام التناوب اليومي للطلمبات المرشحة (٢٤ ساعة)</span>
                  <span className="text-[10px] font-bold bg-emerald-100/80 text-emerald-800 px-2 py-0.5 rounded border border-emerald-200">
                    تبديل آلي يومياً الساعة ٠٨:٠٠ ص
                  </span>
                </div>
                <p className="text-[11px] text-slate-700 mt-0.5">
                  العاملة حالياً: <strong className="text-emerald-700">{activeFilteredPump ? activeFilteredPump.name : 'لا توجد طلمبة تعمل'}</strong>
                  {validFilteredPumps.length > 1 && nextFilteredPump && (
                    <span className="mr-2.5 text-slate-600">· التالية في التناوب: <strong className="text-sky-700 underline">{nextFilteredPump.name}</strong></span>
                  )}
                </p>
              </div>
            </div>

            {canRotate && (
              <button
                onClick={async () => {
                  const res = await rotatePumpsForType(selectedStationId, 'filtered');
                  if (res.success) {
                    (window as any).logUserActivity?.('update', 'تشغيل الطلمبات المرشحة', `تبديل يدوياً بالتناوب إلى: ${res.nextPumpName}`);
                  } else {
                    setErrorMessage(res.message || 'تعذر تبديل الطلمبة');
                  }
                }}
                className="btn bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors whitespace-nowrap shadow-2xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                تبديل الطلمبة بالتناوب
              </button>
            )}
          </div>
        );
      })()}

      {/* Filtered Pumps Grid Section */}
      <section className="bg-gradient-to-b from-sky-50/40 via-white to-white border border-sky-200/80 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3 pb-2.5 border-b border-sky-100">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-sky-700 text-white rounded-lg shadow-2xs">
              <Filter className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">قسم الطلمبات المرشحة</h2>
                <span className="text-[10px] bg-sky-100 text-sky-800 border border-sky-200 px-1.5 py-0.5 rounded font-bold tabular-nums">{pumps.length} طلمبة</span>
              </div>
              <p className="text-[11px] text-slate-500">متابعة وتشغيل طلمبات دفع المياه المرشحة للشبكة</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canAddDelete && (
              <button onClick={handleAddPump} className="btn bg-sky-700 hover:bg-sky-800 text-white flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors">
                <Plus className="w-3.5 h-3.5" /> إضافة طلمبة مرشحة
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
                      sectionTitle: 'الطلمبات المرشحة',
                      details: `طباعة التقرير المؤسسي للطلمبات المرشحة بتاريخ ${selectedDate}`,
                    })
                  }
                  className="btn bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> طباعة التقرير المؤسسي
                </button>
                <button onClick={handleExportDailySheetCsv} className="btn bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer">
                  <Download className="w-3.5 h-3.5" /> مخطط اليوم (CSV)
                </button>
                <button onClick={handleExportCsv} className="btn bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer">
                  <Download className="w-3.5 h-3.5 text-amber-600" /> الأحداث (CSV)
                </button>
              </>
            )}
          </div>
        </div>

        <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
          {pumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const lastEvent = events.filter(e => e.pumpId === pump.id)[0];
            return (
              <div
                key={pump.id}
                id={`filtered-pump-card-${pump.id}`}
                className={`border rounded-xl p-3 flex flex-col justify-between transition-all ${
                  isRunning
                    ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-[3px] border-t-emerald-600 shadow-xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-[3px] border-t-slate-400 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-emerald-600' : 'bg-slate-400'}`}></span>
                      <input type="text" readOnly={!canEditSpecs} value={pump.name} onChange={(e) => handleRenamePump(pump.id, e.target.value)} className="pump-name bg-transparent font-extrabold text-slate-900 text-xs outline-none w-28 truncate focus:border-b focus:border-sky-600" />
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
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
                    {renderOdometer(getPumpLiveSeconds(pump), true)}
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { discharge: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل تصرف طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { pressure: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل ضغط طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pump.id), { amperage: val });
                            (window as any).logUserActivity?.('edit', 'تغيير مواصفات طلمبة مرشحة', `تعديل أمبير طلمبة مرشحة (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[9px]">أ</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`flex justify-between items-center gap-1.5 mt-2 border-t pt-2 ${isRunning ? 'border-emerald-200/60' : 'border-slate-200/70'}`}>
                  <div className="text-[9px] text-slate-500 max-w-[115px] truncate">
                    {lastEvent ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}` : 'لا أحداث'}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {canTogglePumps && (
                      <button onClick={() => handleTogglePump(pump.id)} className={`px-2.5 py-1 text-[10px] font-bold rounded flex items-center gap-1 cursor-pointer transition-colors ${isRunning ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`}>
                        {isRunning ? 'إيقاف' : 'تشغيل'}
                      </button>
                    )}
                    {canAddDelete && (
                      <button onClick={() => handleDeletePump(pump.id, pump.name)} className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </main>
      </section>

      <AnalyticsDashboard pumps={pumps} events={events} dailySheet={dailySheet} selectedDate={selectedDate} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} />

      {/* 24-Hour Table Grid */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs" id="filteredHourlySection">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-100 pb-2.5 mb-3 no-print">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sky-700" />
              مخطط التشغيل اليومي للطلمبات المرشحة (٢٤ ساعة)
            </h2>
            <p className="text-slate-500 text-[11px]">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEditSheets && (
              <button onClick={handleAutoFillFromEvents} className="btn bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold px-2.5 py-1 rounded-md cursor-pointer">تعبئة الساعات المتوقفة</button>
            )}
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    triggerInstitutionalPrint({
                      isEmbedded,
                      setErrorMessage,
                      sectionTitle: 'الطلمبات المرشحة',
                      details: `طباعة التقرير المؤسسي للطلمبات المرشحة بتاريخ ${selectedDate}`,
                    })
                  }
                  className="btn bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold px-2.5 py-1 rounded-md cursor-pointer inline-flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة التقرير المؤسسي
                </button>
                <button onClick={handleExportPDF} className="btn bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold px-2.5 py-1 rounded-md cursor-pointer">تصدير PDF</button>
              </>
            )}
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value || getTodayStr())} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1 rounded-md text-[11px] font-bold outline-none focus:border-sky-600" />
          </div>
        </div>

        <PrintReportLayout
          docCode="WOLS-FLT-01"
          title="التقرير المؤسسي لتشغيل الطلمبات المرشحة وضخ الشبكة"
          subtitle="حالة وحدات الضخ المرشحة ومعدلات التصرف والأحمال الكهربية على مدار ٢٤ ساعة"
          stationName={stationName}
          reportDate={selectedDate}
          preparedBy={operator}
          logoUrl={logoUrl}
        >
          {/* Printable Institutional Summary */}
          <div className="hidden print:block mb-1.5">
            {(() => {
              const runningCount = pumps.filter(p => p.status === 'running').length;
              let totalDailyM3 = 0;
              if (dailySheet?.rows) {
                dailySheet.rows.forEach(r => {
                  totalDailyM3 += (parseFloat(getRowTotalFlow(r)) || 0) * 3.6;
                });
              }
              const dayEventsCount = events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).length;
              return (
                <div className="space-y-1.5 mb-1.5">
                  <div className="border-2 border-sky-950 border-t-[3px] border-t-emerald-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums bg-white">
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">إجمالي الطلمبات المرشحة</span>
                      <span className="text-[13px] font-black text-sky-950">{pumps.length} وحدة</span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">حالة التشغيل الحالية</span>
                      <span className="text-[13px] font-black text-emerald-800">{runningCount} عاملة · <span className="text-slate-700">{pumps.length - runningCount} متوقفة</span></span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">إجمالي الضخ اليومي للشبكة</span>
                      <span className="text-[13px] font-black text-indigo-800">{Math.round(totalDailyM3).toLocaleString()} م³</span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">أحداث اليوم المسجلة</span>
                      <span className="text-[13px] font-black text-amber-800">{dayEventsCount} حدث</span>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-[12px] font-black text-emerald-900 border-b-2 border-emerald-700 pb-0.5 mb-1 text-right">
                      أولاً: بيان كفاءة ومواصفات الطلمبات المرشحة ({pumps.length} وحدة)
                    </h3>
                    <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                      <thead className="font-black">
                        <tr>
                          <th className="p-1.5 border border-slate-400 text-right">اسم الطلمبة</th>
                          <th className="p-1.5 border border-slate-400">الحالة</th>
                          <th className="p-1.5 border border-slate-400">التصرف (ل/ث)</th>
                          <th className="p-1.5 border border-slate-400">الضغط (بار)</th>
                          <th className="p-1.5 border border-slate-400">الأمبير (أ)</th>
                          <th className="p-1.5 border border-slate-400">العداد التراكمي (ساعة)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pumps.map(p => (
                          <tr key={p.id}>
                            <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                            <td className={`p-1.5 border border-slate-400 font-black ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-emerald-800">{p.discharge ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{p.pressure ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-amber-800">{p.amperage ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(getPumpLiveSeconds(p) / 3600).toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <h3 className="text-[12px] font-black text-emerald-900 border-b-2 border-emerald-700 pb-0.5 pt-0.5 text-right">
                    ثانياً: سجل القراءات والأحمال الكهربية الساعي للطلمبات المرشحة (٢٤ ساعة)
                  </h3>
                </div>
              );
            })()}
          </div>

          <div className="overflow-x-auto rounded-lg border-2 border-sky-900/75 shadow-xs print:hidden no-pdf" dir="rtl">
            <table className="w-full text-xs text-center border-collapse tabular-nums">
              <thead className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 font-sans select-none">
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[72px] sticky right-0 bg-sky-100 z-20">
                    الساعة
                  </th>
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[100px]">
                    التصرف الكلي (ل/ث)
                  </th>
                  <th colSpan={4} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs">
                    اللوحة الكهربية
                  </th>
                  {pumps.map((pump) => (
                    <th key={pump.id} colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[130px]">
                      <div className="font-black text-sky-950">{pump.name}</div>
                      <div className="flex flex-wrap justify-center items-center gap-x-1.5 text-[10.5px] text-emerald-800 font-bold mt-0.5">
                        {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                        {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                        {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                      </div>
                    </th>
                  ))}
                  {pumps.length === 0 && (
                    <th colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-bold text-xs min-w-[130px] text-red-700">
                      لا توجد طلمبات مرشحة مضافة
                    </th>
                  )}
                  <th rowSpan={3} className="p-1.5 text-center align-middle font-black text-xs min-w-[180px]">
                    ملاحظات التشغيل
                  </th>
                </tr>
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[60px]">فولت (V)</th>
                  <th colSpan={3} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px]">الأمبير</th>
                  {pumps.map((pump) => (
                    <Fragment key={pump.id}>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">تصرف (ل/ث)</th>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">أمبير (A)</th>
                    </Fragment>
                  ))}
                  {pumps.length === 0 && (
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
                {dailySheet?.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="hover:bg-sky-50/40 transition-colors h-8">
                    <td className="px-1.5 py-1 border-l border-slate-300 text-center font-extrabold text-sky-950 bg-slate-100/80 text-[11.5px] select-none sticky right-0 z-10">
                      {row.hourLabel}
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-sky-50/50 text-emerald-800 font-black text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalFlow(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8">
                      <EditableCell readOnly={!canEditSheets} value={row.voltage} onChange={(val) => handleCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                    </td>
                    {pumps.map((pump) => {
                      const { flow, amps, activeMins, wasRunning } = getPumpDisplayValues(row, pump);
                      const cellBg = wasRunning ? 'bg-sky-50/70 border-b-2 border-b-sky-300' : '';
                      const cellTitle = wasRunning
                        ? `الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                        : `الطلمبة كانت متوقفة خلال هذه الساعة`;
                      return (
                        <Fragment key={pump.id}>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={flow} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                            {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={amps} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                            {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                        </Fragment>
                      );
                    })}
                    {pumps.length === 0 && (
                      <>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                      </>
                    )}
                    <td className="p-0 h-8">
                      <EditableCell readOnly={!canEditSheets} value={row.notes} onChange={(val) => handleCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                    </td>
                  </tr>
                ))}
                {(!dailySheet || dailySheet.rows.length === 0) && (
                  <tr>
                    <td colSpan={7 + (pumps.length > 0 ? pumps.length * 2 : 2)} className="py-6 text-center text-slate-600 font-bold text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Print & PDF Auto-Split Hourly Tables (Max 5 pumps per block, preserving Fixed + Electrical Panel columns on every continuation table) */}
          <div className="hidden print:block space-y-2" dir="rtl">
            {(() => {
              const CHUNK_SIZE = 5;
              const pumpChunks: Pump[][] = pumps.length === 0
                ? [[]]
                : Array.from({ length: Math.ceil(pumps.length / CHUNK_SIZE) }, (_, i) =>
                    pumps.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
                  );

              return pumpChunks.map((pumpChunk, chunkIdx) => {
                const isLastChunk = chunkIdx === pumpChunks.length - 1;
                return (
                  <div key={`flt-print-chunk-${chunkIdx}`}>
                    {pumpChunks.length > 1 && (
                      <div className="flex items-center justify-between border-b-2 border-emerald-800 pb-0.5 mb-1 text-[10px] font-black text-emerald-950">
                        <span>
                          تابع سجل الطلمبات المرشحة — الجزء ({chunkIdx + 1} من {pumpChunks.length}): {pumpChunk.map((p) => p.name).join('، ')}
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
                              <div className="flex flex-wrap justify-center items-center gap-x-1 text-[9px] text-emerald-800 font-extrabold">
                                {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                                {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                                {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                              </div>
                            </th>
                          ))}
                          {pumpChunk.length === 0 && (
                            <th colSpan={2} className="text-center align-middle font-bold italic text-red-700">
                              لا توجد طلمبات مرشحة مضافة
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
                        {dailySheet?.rows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            <td className="font-black text-sky-950 whitespace-nowrap">{row.hourLabel}</td>
                            <td className="font-mono font-black text-emerald-800">{getRowTotalFlow(row)}</td>
                            <td className="font-mono font-bold text-slate-900">{row.voltage || '-'}</td>
                            <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                            <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                            <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                            {pumpChunk.map((pump) => {
                              const { flow, amps, wasRunning } = getPumpDisplayValues(row, pump);
                              return (
                                <Fragment key={pump.id}>
                                  <td className={`font-mono ${wasRunning ? 'font-black text-emerald-800' : 'font-semibold text-slate-600'}`}>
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
                      </tbody>
                    </table>
                  </div>
                );
              });
            })()}
          </div>

          {/* Printable Day Events & Official Signatures */}
          <div className="hidden print:block mt-2 text-right">
            <h3 className="text-[12px] font-black text-emerald-900 border-b-2 border-emerald-700 pb-0.5 mb-1">
              ثالثاً: ملخص أحداث تشغيل الطلمبات المرشحة بتاريخ {selectedDate}
            </h3>
            <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
              <thead className="font-black">
                <tr>
                  <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                  <th className="p-1.5 border border-slate-400">الحدث</th>
                  <th className="p-1.5 border border-slate-400">التشغيل</th>
                  <th className="p-1.5 border border-slate-400">الإيقاف</th>
                  <th className="p-1.5 border border-slate-400">المدة</th>
                  <th className="p-1.5 border border-slate-400 text-right">ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).slice(0, 30).map(ev => {
                  const d = getEventDetails(ev);
                  return (
                    <tr key={ev.id}>
                      <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{ev.pumpName}</td>
                      <td className={`p-1.5 border border-slate-400 font-extrabold ${ev.type === 'start' ? 'text-emerald-800' : 'text-rose-800'}`}>{ev.type === 'start' ? 'تشغيل' : ev.type === 'stop' ? 'إيقاف' : ev.type}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.startTime}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.stopTime}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{d.duration}</td>
                      <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-800">{ev.note || '—'}</td>
                    </tr>
                  );
                })}
                {events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).length === 0 && (
                  <tr><td colSpan={6} className="p-2 font-bold text-slate-700">لا توجد أحداث تشغيل/إيقاف مسجلة في هذا التاريخ</td></tr>
                )}
              </tbody>
            </table>
            <PrintReportSignatures preparedBy={operator} />
          </div>
        </PrintReportLayout>
      </section>

      {/* Events Log List */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print" id="filteredEventsSection">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-3">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-sky-700" />
            سجل أحداث وعمليات الطلمبات المرشحة
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select value={filterPumpId} onChange={(e) => setFilterPumpId(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1 rounded-md text-xs font-bold outline-none focus:border-sky-600">
              <option value="all">كل الطلمبات المرشحة</option>
              {pumps.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}
            </select>
            <input type="text" placeholder="البحث في الملاحظات أو المديرين..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1 rounded-md text-xs outline-none w-52 focus:border-sky-600" />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-[11px] text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-bold">الطلمبة المرشحة</th>
                <th className="py-2 px-3 font-bold text-center">الحدث</th>
                <th className="py-2 px-3 font-bold">ساعة التشغيل</th>
                <th className="py-2 px-3 font-bold">ساعة التوقف</th>
                <th className="py-2 px-3 font-bold">إجمالي ساعات التشغيل</th>
                <th className="py-2 px-3 font-bold">مشغل الوردية</th>
                <th className="py-2 px-3 font-bold">ملاحظات فنية</th>
                <th className="py-2 px-3 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredEvents.map((e) => {
                const details = getEventDetails(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-3 font-bold text-slate-900">{e.pumpName}</td>
                    <td className="py-2 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        e.type === 'start' ? 'bg-emerald-100 text-emerald-800' :
                        e.type === 'stop' ? 'bg-red-100 text-red-800' :
                        e.type === 'add' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-700 tabular-nums">{details.startTime}</td>
                    <td className="py-2 px-3 text-slate-700 tabular-nums">{details.stopTime}</td>
                    <td className="py-2 px-3 text-slate-900 font-mono tabular-nums">{details.duration}</td>
                    <td className="py-2 px-3 text-slate-600">{e.operator || '—'}</td>
                    <td className="py-2 px-3 text-slate-700 max-w-[200px] truncate" title={e.note}>{e.note || '—'}</td>
                    <td className="py-2 px-3 text-center">
                      {canDeleteLogs && (
                        <button onClick={() => handleDeleteEvent(e.id)} className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredEvents.length === 0 && (
                <tr><td colSpan={8} className="py-5 text-center text-slate-500 text-xs">لا توجد أحداث مسجلة مطابقة للبحث أو الفلترة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modals */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl" id="filteredStopPumpModal">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2">إيقاف تشغيل "{stopPumpModal.name}"</h3>
            <textarea placeholder="ملاحظات فنية (اختياري)..." value={stopNote} onChange={(e) => setStopNote(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none min-h-[76px] focus:border-red-500" />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setStopPumpModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmStopPump} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإيقاف</button>
            </div>
          </div>
        </div>
      )}

      {deletePumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف طلمبة مرشحة</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deletePumpModal.name}"؟</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeletePumpModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeletePump} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {deleteEventModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف الحدث من السجل</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف هذا الحدث نهائياً من سجل العمليات؟</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteEventModal(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteEvent} className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {showAddPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-md shadow-xl text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3.5">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2"><PlusCircle className="w-4 h-4 text-sky-700" /> إضافة طلمبة مرشحة جديدة</h3>
              <button onClick={() => setShowAddPumpModal(false)} className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer">✕</button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">اسم الطلمبة المرشحة:</label>
                <input type="text" placeholder="مثال: طلمبة مرشحة 3" value={newPumpName} onChange={(e) => setNewPumpName(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600" />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">التصرف (ل/ث):</label>
                  <input type="text" placeholder="50" value={newPumpDischarge} onChange={(e) => setNewPumpDischarge(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">الضغط (بار):</label>
                  <input type="text" placeholder="6" value={newPumpPressure} onChange={(e) => setNewPumpPressure(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">الأمبير (A):</label>
                  <input type="text" placeholder="90" value={newPumpAmperage} onChange={(e) => setNewPumpAmperage(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600" />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4 border-t border-slate-100 pt-3">
              <button onClick={() => setShowAddPumpModal(false)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmAddPump} className="bg-sky-700 hover:bg-sky-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer">إضافة الطلمبة</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
