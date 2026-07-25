import { useState, useEffect, Fragment } from 'react';
import { 
  Calendar, 
  Printer, 
  Droplet, 
  Zap, 
  Clock, 
  Gauge, 
  Activity, 
  Sun, 
  Moon, 
  Coffee, 
  ShieldAlert, 
  FileText,
  User,
  Users,
  Waves
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  query, 
  orderBy, 
  limit 
} from 'firebase/firestore';
import { db } from '../firebase';
import { Pump, PumpEvent, DailySheet, DailySheetRow, MonthlyShift, ChlorineInjector, TreatmentUnit } from '../types';
import { getDynamicDefaultTurbidityAndAlum, getDynamicLossOfHead } from './TreatmentUnitsTab';
import { formatLastBackwashDateTime } from '../lib/backwashAutomation';
import { isMahallaAbuAliStation } from '../lib/stationUtils';

interface DailyReportTabProps {
  dailySheet: DailySheet | null;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  stationName: string;
  operator: string;
  pumps: Pump[];
  events: PumpEvent[];
  isEmbedded: boolean;
  setErrorMessage: (msg: string) => void;
  getPumpActiveMinutesInInterval: (pumpId: string, hourLabel: string) => number;
  getPumpDisplayValues: (row: DailySheetRow, pump: Pump) => { flow: string; amps: string; activeMins: number; wasRunning: boolean };
  getRowTotalFlow: (row: DailySheetRow) => string;
  getRowTotalAmps: (row: DailySheetRow) => string;
  logoUrl: string;
  formatMinutesToArabic: (totalMinutes: number) => string;
  isTimestampOnSelectedDate: (timestamp: number, dateStr: string) => boolean;
  getEventDetails: (e: PumpEvent) => { startTime: string; stopTime: string; duration: string };
  setActiveTab: (tab: 'control' | 'report' | 'shifts' | 'wash' | 'booster') => void;
  selectedStationId: string;
}

export function DailyReportTab({
  dailySheet,
  selectedDate,
  setSelectedDate,
  stationName,
  operator,
  pumps,
  events,
  isEmbedded,
  setErrorMessage,
  getPumpActiveMinutesInInterval,
  getPumpDisplayValues,
  getRowTotalFlow,
  getRowTotalAmps,
  logoUrl,
  formatMinutesToArabic,
  isTimestampOnSelectedDate,
  getEventDetails,
  setActiveTab,
  selectedStationId
}: DailyReportTabProps) {
  // Local States for Wash and Booster sections to build a fully unified daily report
  const [washPumps, setWashPumps] = useState<Pump[]>([]);
  const [washEvents, setWashEvents] = useState<PumpEvent[]>([]);
  const [washDailySheet, setWashDailySheet] = useState<DailySheet | null>(null);

  const [boosterPumps, setBoosterPumps] = useState<Pump[]>([]);
  const [boosterInjectors, setBoosterInjectors] = useState<ChlorineInjector[]>([]);
  const [boosterEvents, setBoosterEvents] = useState<PumpEvent[]>([]);
  const [boosterDailySheet, setBoosterDailySheet] = useState<DailySheet | null>(null);

  // Local States for Filtered Pumps section
  const [filteredPumps, setFilteredPumps] = useState<Pump[]>([]);
  const [filteredEvents, setFilteredEvents] = useState<PumpEvent[]>([]);
  const [filteredDailySheet, setFilteredDailySheet] = useState<DailySheet | null>(null);

  const [treatmentUnits, setTreatmentUnits] = useState<TreatmentUnit[]>([]);

  const [monthlyShift, setMonthlyShift] = useState<MonthlyShift | null>(null);

  const yearMonth = selectedDate.slice(0, 7); // e.g., "2026-07"
  const dayNumStr = String(parseInt(selectedDate.split('-')[2], 10)); // e.g., "6"

  const HOURS_ORDER = [
    "8:00 ص", "9:00 ص", "10:00 ص", "11:00 ص", "12:00 م", "1:00 م", "2:00 م", "3:00 م",
    "4:00 م", "5:00 م", "6:00 م", "7:00 م", "8:00 م", "9:00 م", "10:00 م", "11:00 م",
    "12:00 ص", "1:00 ص", "2:00 ص", "3:00 ص", "4:00 ص", "5:00 ص", "6:00 ص", "7:00 ص"
  ];

  // 1. Fetch Wash Pumps
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'washPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => ((a as any).order ?? 0) - ((b as any).order ?? 0));
      setWashPumps(list);
    }, (error) => {
      console.error("DailyReportTab: Wash pumps error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 2. Fetch Wash Events
  useEffect(() => {
    if (!selectedStationId) return;
    const q = query(collection(db, 'stations', selectedStationId, 'washEvents'), orderBy('timestamp', 'desc'), limit(150));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setWashEvents(list);
    }, (error) => {
      console.error("DailyReportTab: Wash events error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 3. Fetch Wash Daily Sheet
  useEffect(() => {
    if (!selectedStationId || !selectedDate) return;
    const docRef = doc(db, 'stations', selectedStationId, 'wash_daily_sheets', selectedDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setWashDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = HOURS_ORDER.map(hour => ({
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
          pumpsData: {},
          notes: ''
        }));
        setWashDailySheet({
          dateStr: selectedDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      console.error("DailyReportTab: Wash daily sheet error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId, selectedDate]);

  // 4. Fetch Booster Pumps
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'boosterPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => ((a as any).order ?? 0) - ((b as any).order ?? 0));
      setBoosterPumps(list);
    }, (error) => {
      console.error("DailyReportTab: Booster pumps error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 5. Fetch Booster Injectors
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'boosterInjectors'), (snapshot) => {
      const list: ChlorineInjector[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as ChlorineInjector);
      });
      list.sort((a, b) => ((a as any).order ?? 0) - ((b as any).order ?? 0));
      setBoosterInjectors(list);
    }, (error) => {
      console.error("DailyReportTab: Booster injectors error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 6. Fetch Booster Events
  useEffect(() => {
    if (!selectedStationId) return;
    const q = query(collection(db, 'stations', selectedStationId, 'boosterEvents'), orderBy('timestamp', 'desc'), limit(150));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setBoosterEvents(list);
    }, (error) => {
      console.error("DailyReportTab: Booster events error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 7. Fetch Booster Daily Sheet
  useEffect(() => {
    if (!selectedStationId || !selectedDate) return;
    const docRef = doc(db, 'stations', selectedStationId, 'booster_daily_sheets', selectedDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setBoosterDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = HOURS_ORDER.map(hour => ({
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
          pumpsData: {},
          injectorsData: {},
          notes: ''
        }));
        setBoosterDailySheet({
          dateStr: selectedDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      console.error("DailyReportTab: Booster daily sheet error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId, selectedDate]);

  // 7.1 Fetch Filtered Pumps
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'filteredPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => ((a as any).order ?? 0) - ((b as any).order ?? 0));
      setFilteredPumps(list);
    }, (error) => {
      console.error("DailyReportTab: Filtered pumps error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 7.2 Fetch Filtered Events
  useEffect(() => {
    if (!selectedStationId) return;
    const q = query(collection(db, 'stations', selectedStationId, 'filteredEvents'), orderBy('timestamp', 'desc'), limit(150));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setFilteredEvents(list);
    }, (error) => {
      console.error("DailyReportTab: Filtered events error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 7.3 Fetch Filtered Daily Sheet
  useEffect(() => {
    if (!selectedStationId || !selectedDate) return;
    const docRef = doc(db, 'stations', selectedStationId, 'filtered_daily_sheets', selectedDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setFilteredDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = HOURS_ORDER.map(hour => ({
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
          pumpsData: {},
          notes: ''
        }));
        setFilteredDailySheet({
          dateStr: selectedDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      console.error("DailyReportTab: Filtered daily sheet error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId, selectedDate]);

  // 7.4 Fetch Treatment Units
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'treatmentUnits'), (snapshot) => {
      const list: TreatmentUnit[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as TreatmentUnit);
      });
      list.sort((a, b) => ((a as any).order ?? 0) - ((b as any).order ?? 0));
      setTreatmentUnits(list);
    }, (error) => {
      console.error("DailyReportTab: Treatment units error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // 8. Fetch Shifts
  useEffect(() => {
    if (!selectedStationId || !yearMonth) return;
    const docRef = doc(db, 'stations', selectedStationId, 'monthly_shifts', yearMonth);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setMonthlyShift({
          yearMonth: data.yearMonth || yearMonth,
          days: data.days || {},
          operators: data.operators || [],
          operators1: data.operators1 || [],
          operators2: data.operators2 || [],
          operators3: data.operators3 || []
        });
      } else {
        setMonthlyShift(null);
      }
    }, (error) => {
      console.error("DailyReportTab: Shifts error:", error);
    });
    return () => unsubscribe();
  }, [selectedStationId, yearMonth]);

  // Calculation helpers for Raw Water Section
  const calculateDailyWaterVolume = () => {
    if (!dailySheet) return 0;
    let totalM3 = 0;
    dailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6;
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const calculateAverageVoltage = () => {
    if (!dailySheet) return 0;
    let sum = 0;
    let count = 0;
    dailySheet.rows.forEach(row => {
      if (row.voltage !== '' && row.voltage !== undefined) {
        const val = parseFloat(row.voltage);
        if (!isNaN(val) && val > 0) {
          sum += val;
          count++;
        }
      }
    });
    return count > 0 ? Math.round(sum / count) : 0;
  };

  const calculateAverageAmps = () => {
    if (!dailySheet) return { p1: 0 };
    let sum = 0;
    let count = 0;
    dailySheet.rows.forEach(row => {
      const totalAmpsStr = getRowTotalAmps(row);
      const val = parseFloat(totalAmpsStr);
      if (!isNaN(val) && val > 0) {
        sum += val;
        count++;
      }
    });
    const avgVal = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
    return { p1: avgVal };
  };

  const calculatePumpDailyVolume = (pumpId: string) => {
    if (!dailySheet) return 0;
    let totalM3 = 0;
    const pump = pumps.find(p => p.id === pumpId);
    if (!pump) return 0;
    dailySheet.rows.forEach(row => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) {
          totalM3 += val * 3.6;
        }
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const getPumpDailyStartsCount = (pumpId: string) => {
    return events.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
  };

  const getPumpDailyTotalActiveMinutes = (pumpId: string) => {
    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getPumpActiveMinutesInInterval(pumpId, hour);
    });
    return totalMins;
  };

  const getDailySheetNotes = () => {
    if (!dailySheet) return [];
    const notesList: { hour: string; note: string }[] = [];
    dailySheet.rows.forEach(row => {
      if (row.notes && row.notes.trim() !== '') {
        notesList.push({ hour: row.hourLabel, note: row.notes });
      }
    });
    return notesList;
  };


  // Calculation helpers for Filtered Pumps Section
  const calculateFilteredDailyWaterVolume = () => {
    if (!filteredDailySheet) return 0;
    let totalM3 = 0;
    filteredDailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getFilteredRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6;
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const calculateFilteredAverageVoltage = () => {
    if (!filteredDailySheet) return 0;
    let sum = 0;
    let count = 0;
    filteredDailySheet.rows.forEach(row => {
      if (row.voltage !== '' && row.voltage !== undefined) {
        const val = parseFloat(row.voltage);
        if (!isNaN(val) && val > 0) {
          sum += val;
          count++;
        }
      }
    });
    return count > 0 ? Math.round(sum / count) : 0;
  };

  const calculateFilteredAverageAmps = () => {
    if (!filteredDailySheet) return { p1: 0 };
    let sum = 0;
    let count = 0;
    filteredDailySheet.rows.forEach(row => {
      const totalAmpsStr = getFilteredRowTotalAmps(row);
      const val = parseFloat(totalAmpsStr);
      if (!isNaN(val) && val > 0) {
        sum += val;
        count++;
      }
    });
    const avgVal = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
    return { p1: avgVal };
  };

  const calculateFilteredPumpDailyVolume = (pumpId: string) => {
    if (!filteredDailySheet) return 0;
    let totalM3 = 0;
    const pump = filteredPumps.find(p => p.id === pumpId);
    if (!pump) return 0;
    filteredDailySheet.rows.forEach(row => {
      const pDisp = getFilteredPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) {
          totalM3 += val * 3.6;
        }
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const getFilteredPumpDailyStartsCount = (pumpId: string) => {
    return filteredEvents.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
  };

  const getFilteredPumpDailyTotalActiveMinutes = (pumpId: string) => {
    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getFilteredPumpActiveMinutesInInterval(pumpId, hour);
    });
    return totalMins;
  };

  const getFilteredPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    
    const pumpEvents = [...filteredEvents]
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

  const getFilteredPumpDisplayValues = (row: DailySheetRow, pump: Pump) => {
    const pData = row.pumpsData?.[pump.id] || { flow: '', amps: '' };
    const activeMins = getFilteredPumpActiveMinutesInInterval(pump.id, row.hourLabel);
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

  const getFilteredRowTotalFlow = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    filteredPumps.forEach((pump) => {
      const pDisp = getFilteredPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getFilteredRowTotalAmps = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    filteredPumps.forEach((pump) => {
      const pDisp = getFilteredPumpDisplayValues(row, pump);
      if (pDisp.amps !== '') {
        const val = parseFloat(pDisp.amps);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getFilteredDailySheetNotes = () => {
    if (!filteredDailySheet) return [];
    const notesList: { hour: string; note: string }[] = [];
    filteredDailySheet.rows.forEach(row => {
      if (row.notes && row.notes.trim() !== '') {
        notesList.push({ hour: row.hourLabel, note: row.notes });
      }
    });
    return notesList;
  };


  // Interval and active minutes helpers for Wash Section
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

  const getWashPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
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

  const getWashPumpDailyStartsCount = (pumpId: string) => {
    return washEvents.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
  };

  const getWashPumpDailyTotalActiveMinutes = (pumpId: string) => {
    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getWashPumpActiveMinutesInInterval(pumpId, hour);
    });
    return totalMins;
  };

  const calculateWashDailyWaterVolume = () => {
    if (!washDailySheet) return 0;
    let totalM3 = 0;
    washDailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getWashRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6;
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };


  // Interval and active minutes helpers for Booster/Chlorine Section
  const getBoosterPumpRunningIntervals = (pumpId: string) => {
    const pumpEvents = [...boosterEvents]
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

  const getBoosterPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    const intervals = getBoosterPumpRunningIntervals(pumpId);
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

  const getBoosterPumpDisplayValues = (row: DailySheetRow, pump: Pump) => {
    const pData = row.pumpsData?.[pump.id] || { flow: '', amps: '' };
    const activeMins = getBoosterPumpActiveMinutesInInterval(pump.id, row.hourLabel);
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

  const getBoosterRowTotalFlow = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    boosterPumps.forEach((pump) => {
      const pDisp = getBoosterPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getBoosterRowTotalAmps = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    boosterPumps.forEach((pump) => {
      const pDisp = getBoosterPumpDisplayValues(row, pump);
      if (pDisp.amps !== '') {
        const val = parseFloat(pDisp.amps);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getBoosterPumpDailyStartsCount = (pumpId: string) => {
    return boosterEvents.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
  };

  const getBoosterPumpDailyTotalActiveMinutes = (pumpId: string) => {
    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getBoosterPumpActiveMinutesInInterval(pumpId, hour);
    });
    return totalMins;
  };

  const calculateBoosterDailyWaterVolume = () => {
    if (!boosterDailySheet) return 0;
    let totalM3 = 0;
    boosterDailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getBoosterRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6;
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };


  // Interval and active minutes helpers for Injectors
  const getInjectorRunningIntervals = (injectorId: string) => {
    const injectorEvents = [...boosterEvents]
      .filter(e => e.pumpId === injectorId && (e.type === 'start' || e.type === 'stop'))
      .sort((a, b) => a.timestamp - b.timestamp);
    const intervals: { start: number; end: number }[] = [];
    let activeStart: number | null = null;
    injectorEvents.forEach(e => {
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

  const getInjectorActiveMinutesInInterval = (injectorId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    const intervals = getInjectorRunningIntervals(injectorId);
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

  const getInjectorDisplayValues = (row: DailySheetRow, injector: ChlorineInjector) => {
    const iData = row.injectorsData?.[injector.id] || { dose: '' };
    const activeMins = getInjectorActiveMinutesInInterval(injector.id, row.hourLabel);
    const wasRunning = activeMins > 0;
    let displayDose = iData.dose;
    if (wasRunning) {
      if (displayDose === '') {
        displayDose = injector.dose !== null && injector.dose !== undefined ? injector.dose.toString() : '';
      }
    } else {
      if (displayDose === '') displayDose = '0';
    }
    return { dose: displayDose, activeMins, wasRunning };
  };

  const getInjectorDailyStartsCount = (injectorId: string) => {
    return boosterEvents.filter(e => 
      e.pumpId === injectorId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
  };

  const getInjectorDailyTotalActiveMinutes = (injectorId: string) => {
    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getInjectorActiveMinutesInInterval(injectorId, hour);
    });
    return totalMins;
  };

  const calculateTotalChlorineDoseToday = () => {
    let totalDose = 0;
    if (!boosterDailySheet) return 0;
    boosterDailySheet.rows.forEach(row => {
      boosterInjectors.forEach(injector => {
        const iDisp = getInjectorDisplayValues(row, injector);
        const activeMins = iDisp.activeMins;
        const dosePerHour = parseFloat(iDisp.dose);
        if (!isNaN(dosePerHour) && dosePerHour > 0) {
          totalDose += dosePerHour * (activeMins / 60);
        }
      });
    });
    return Math.round(totalDose * 10) / 10;
  };

  const getUnifiedNotesByHour = () => {
    const unified: { hour: string; rawNote?: string; filteredNote?: string; washNote?: string; boosterNote?: string }[] = [];
    
    HOURS_ORDER.forEach(hour => {
      const rawRow = dailySheet?.rows?.find(r => r.hourLabel === hour);
      const filteredRow = filteredDailySheet?.rows?.find(r => r.hourLabel === hour);
      const washRow = washDailySheet?.rows?.find(r => r.hourLabel === hour);
      const boosterRow = boosterDailySheet?.rows?.find(r => r.hourLabel === hour);

      const hasRaw = rawRow && rawRow.notes && rawRow.notes.trim() !== '';
      const hasFiltered = filteredRow && filteredRow.notes && filteredRow.notes.trim() !== '';
      const hasWash = washRow && washRow.notes && washRow.notes.trim() !== '';
      const hasBooster = boosterRow && boosterRow.notes && boosterRow.notes.trim() !== '';

      if (hasRaw || hasFiltered || hasWash || hasBooster) {
        unified.push({
          hour,
          rawNote: hasRaw ? rawRow.notes : undefined,
          filteredNote: hasFiltered ? filteredRow.notes : undefined,
          washNote: hasWash ? washRow.notes : undefined,
          boosterNote: hasBooster ? boosterRow.notes : undefined
        });
      }
    });

    return unified;
  };

  // Helper to calculate daily downtime hours and categorizations
  const calculateDailyDowntimeStats = () => {
    const mainPumps = [...pumps, ...filteredPumps];
    const totalPumpCount = mainPumps.length || 1;

    let totalActiveMins = 0;
    pumps.forEach(p => {
      totalActiveMins += getPumpDailyTotalActiveMinutes(p.id);
    });
    filteredPumps.forEach(fp => {
      totalActiveMins += getFilteredPumpDailyTotalActiveMinutes(fp.id);
    });

    const totalAvailableMins = totalPumpCount * 1440;
    const totalDowntimeMins = Math.max(0, totalAvailableMins - totalActiveMins);
    const totalEquipmentDowntimeHours = Math.round((totalDowntimeMins / 60) * 10) / 10;
    const avgDowntimeHoursPerPump = Math.round((totalEquipmentDowntimeHours / totalPumpCount) * 10) / 10;

    // Station Outage Hours (hours where ALL raw pumps were completely stopped)
    let stationOutageMins = 0;
    HOURS_ORDER.forEach(hour => {
      let rawActive = false;
      pumps.forEach(p => {
        if (getPumpActiveMinutesInInterval(p.id, hour) > 0) rawActive = true;
      });
      if (!rawActive && pumps.length > 0) {
        stationOutageMins += 60;
      }
    });
    const stationOutageHours = Math.round((stationOutageMins / 60) * 10) / 10;

    // Events categorization
    const allEvents = [...events, ...filteredEvents, ...washEvents, ...boosterEvents]
      .filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate));
    const stopEvents = allEvents.filter(e => e.type === 'stop');

    let categoryMins = {
      powerOutage: 0,
      maintenance: 0,
      filterBackwash: 0,
      lowWaterLevel: 0,
      operationalStandby: 0
    };

    stopEvents.forEach(stopEvt => {
      const note = (stopEvt.note || '').toLowerCase();
      const nextStart = allEvents.find(e => e.pumpId === stopEvt.pumpId && e.type === 'start' && e.timestamp > stopEvt.timestamp);
      const stopDurationMins = nextStart 
        ? Math.max(15, Math.round((nextStart.timestamp - stopEvt.timestamp) / 60000))
        : 60;

      if (note.includes('كهربا') || note.includes('تيار') || note.includes('فاز') || note.includes('محول') || note.includes('انقطاع')) {
        categoryMins.powerOutage += stopDurationMins;
      } else if (note.includes('صيانة') || note.includes('عطل') || note.includes('تصليح') || note.includes('عمرة') || note.includes('تسريب')) {
        categoryMins.maintenance += stopDurationMins;
      } else if (note.includes('غسيل') || note.includes('مرشح') || note.includes('backwash')) {
        categoryMins.filterBackwash += stopDurationMins;
      } else if (note.includes('منسوب') || note.includes('عكر') || note.includes('مأخذ') || note.includes('نقص')) {
        categoryMins.lowWaterLevel += stopDurationMins;
      } else {
        categoryMins.operationalStandby += stopDurationMins;
      }
    });

    const allocatedEventMins = 
      categoryMins.powerOutage + 
      categoryMins.maintenance + 
      categoryMins.filterBackwash + 
      categoryMins.lowWaterLevel + 
      categoryMins.operationalStandby;

    const unallocatedMins = Math.max(0, totalDowntimeMins - allocatedEventMins);
    categoryMins.operationalStandby += unallocatedMins;

    const createCategoryItem = (id: string, name: string, mins: number, badgeClass: string, bgProgress: string, desc: string) => {
      const eqHours = Math.round((mins / 60) * 10) / 10;
      const avgHours = Math.round((mins / totalPumpCount / 60) * 10) / 10;
      const percentage = totalDowntimeMins > 0 ? Math.round((mins / totalDowntimeMins) * 100) : 0;
      return { id, name, eqHours, avgHours, percentage, badgeClass, bgProgress, desc };
    };

    const categories = [
      createCategoryItem(
        'power',
        'انقطاع / تذبذب التيار الكهربائي',
        categoryMins.powerOutage,
        'bg-brand-amber/20 text-brand-amber border-brand-amber/30',
        'bg-brand-amber',
        'توقف ناتج عن انقطاع التغذية الكهربائية أو سقوط الفازات'
      ),
      createCategoryItem(
        'maintenance',
        'أعمال الصيانة وإصلاح الأعطال',
        categoryMins.maintenance,
        'bg-brand-red/20 text-brand-red border-brand-red/30',
        'bg-brand-red',
        'أعمال صيانة طارئة أو دورية ميكانيكية وكهربائية'
      ),
      createCategoryItem(
        'backwash',
        'غسيل وصيانة المرشحات والوحدات',
        categoryMins.filterBackwash,
        'bg-brand-cyan/20 text-brand-cyan border-brand-cyan/30',
        'bg-brand-cyan',
        'دورات الغسيل العكسي وتجديد الوسط الرملي للمرشحات'
      ),
      createCategoryItem(
        'lowWater',
        'انخفاض منسوب مياه العكر بالمأخذ',
        categoryMins.lowWaterLevel,
        'bg-brand-blue/20 text-brand-cyan border-brand-blue/30',
        'bg-brand-blue',
        'إيقاف لحماية الطلمبات من السحب الجاف أو العكارة الشديدة'
      ),
      createCategoryItem(
        'standby',
        'توقف تشغيلي وتناوب احتياطي',
        categoryMins.operationalStandby,
        'bg-brand-green/20 text-brand-green border-brand-green/30',
        'bg-brand-green',
        'إراحة الطلمبات والعمل بالتناوب المخطط لإتاحة الاحتياطي'
      )
    ];

    return {
      totalEquipmentDowntimeHours,
      avgDowntimeHoursPerPump,
      totalPumpCount,
      stationOutageHours,
      stopEventsCount: stopEvents.length,
      categories
    };
  };

  // Check if any data exists for today across all tabs
  const hasAnyData = dailySheet || filteredDailySheet || washDailySheet || boosterDailySheet || monthlyShift;
  const dayShift = monthlyShift?.days?.[dayNumStr] || null;

  return (
    <div className="space-y-6" id="dailyReportTab" dir="rtl">
      {/* Tab bar header actions (HIDDEN DURING PRINT) */}
      <div className="flex flex-wrap justify-between items-center gap-4 bg-panel border border-border-custom rounded-xl p-4 no-print">
        <div>
          <h3 className="text-base font-extrabold text-text-main flex items-center gap-2">
            <FileText className="text-brand-green w-5 h-5" />
            استعراض وطباعة التقرير التشغيلي اليومي الموحد للمحطة
          </h3>
          <p className="text-text-dim text-xs mt-0.5 font-bold">يقوم هذا التبويب بدمج وتجميع كافة بيانات وتفاصيل التشغيل والقراءات من جميع التبويب الأخرى لليوم المحدد</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-text-dim">تاريخ التقرير:</span>
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || selectedDate)}
              className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-cyan font-sans"
            />
          </div>

          <button
            onClick={() => {
              if (isEmbedded) {
                setErrorMessage("⚠️ تنبيه: تمنع المتصفحات الطباعة من داخل إطارات المعاينة المدمجة. يرجى الضغط على زر 'الفتح في علامة تبويب جديدة' بأعلى اليمين للطباعة بنجاح.");
              } else {
                window.print();
              }
            }}
            className="btn bg-brand-green text-[#072412] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-md cursor-pointer shadow-lg shadow-brand-green/5 font-sans font-black"
          >
            <Printer className="w-4 h-4" />
            طباعة التقرير الشامل
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="bg-panel border border-border-custom rounded-xl p-10 text-center" dir="rtl">
          <Calendar className="w-12 h-12 text-brand-amber mx-auto mb-4 animate-bounce" />
          <h3 className="text-lg font-extrabold text-text-main mb-2 font-sans">لا توجد بيانات تشغيل مسجلة لهذا اليوم</h3>
          <p className="text-text-dim text-xs mb-6 max-w-md mx-auto leading-relaxed">
            لم يتم إنشاء بيان التشغيل أو تدوين أي قراءات لتاريخ {selectedDate} في أي من الأقسام. يرجى التوجه للتبويبات المختلفة للبدء بالتسجيل.
          </p>
          <div className="flex flex-wrap gap-2 justify-center">
            <button onClick={() => setActiveTab('control')} className="btn bg-brand-cyan text-[#0d2530] font-bold text-xs px-4 py-2 rounded-lg cursor-pointer transition-all hover:brightness-105 font-sans">الطلمبات العكرة</button>
            <button onClick={() => setActiveTab('wash')} className="btn bg-brand-green text-[#072412] font-bold text-xs px-4 py-2 rounded-lg cursor-pointer transition-all hover:brightness-105 font-sans">طلمبات الغسيل</button>
            <button onClick={() => setActiveTab('booster')} className="btn bg-brand-amber text-[#261605] font-bold text-xs px-4 py-2 rounded-lg cursor-pointer transition-all hover:brightness-105 font-sans">بوستر الكلور</button>
            <button onClick={() => setActiveTab('shifts')} className="btn bg-panel-alt border border-border-custom text-text-main font-bold text-xs px-4 py-2 rounded-lg cursor-pointer transition-all hover:brightness-105 font-sans">الورديات</button>
          </div>
        </div>
      ) : (
        <div className="bg-panel border border-border-custom rounded-xl p-8 shadow-xl text-text-main print:bg-white print:text-black print:border-none print:shadow-none print:p-0 font-sans" id="printableDailyReport">
          
          {/* Official Logo & Header */}
          <div className="border-b-2 border-border-custom/40 pb-6 mb-6 print:border-black print:pb-4 print:mb-4">
            <div className="flex flex-col md:flex-row print-flex-row justify-between items-start md:items-center gap-4">
              <div className="flex items-center gap-4">
                <div className="w-[60px] h-[60px] rounded-full overflow-hidden bg-panel/30 flex items-center justify-center shrink-0 border border-border-custom/40 print:bg-white print:border-black p-0.5">
                  <img 
                    src={logoUrl} 
                    alt="شعار الشركة القابضة لمياه الشرب" 
                    className="w-full h-full object-cover rounded-full"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div>
                  <h4 className="text-xs font-black text-brand-green print:text-black">الشركة القابضة لمياه الشرب والصرف الصحي</h4>
                  <h2 className="text-xl font-black text-text-main print:text-black mt-0.5">التقرير الشامل والبيان التشغيلي اليومي الموحد للمحطة</h2>
                  <p className="text-text-dim text-xs print:text-gray-800 font-bold mt-1">سجل مدمج لمعطيات المياه العكرة، الغسيل، حقن بوستر الكلور، والمناوبات خلال ٢٤ ساعة</p>
                </div>
              </div>

              <div className="text-right md:text-left text-xs bg-panel-alt/50 border border-border-custom/40 rounded-xl p-3 print:bg-transparent print:border-none print:p-0">
                <p className="font-bold text-text-main print:text-black">📍 المحطة / الرافع: <span className="text-brand-cyan font-black print:text-black">{stationName || "غير محدد"}</span></p>
                <p className="font-bold text-text-dim print:text-gray-800 mt-1">📅 التاريخ: <span className="text-brand-amber font-black print:text-black">{selectedDate}</span></p>
                <p className="font-bold text-text-dim print:text-gray-800 mt-1">👤 مدير المحطة (المسؤول): <span className="text-text-main font-black print:text-black">{operator || "غير محدد"}</span></p>
              </div>
            </div>
          </div>

          {/* KPI Cards across ALL services */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-8 print-grid-cols-6 print:gap-2">
            {/* Produced raw water */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e2d3b]/20 border border-brand-cyan/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-cyan/5 hover:border-brand-cyan/40 hover:shadow-brand-cyan/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-cyan/15 ring-4 ring-brand-cyan/5 text-brand-cyan p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <Droplet className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">إنتاج العكر اليومي</span>
                <strong className="text-xl md:text-2xl font-[900] text-brand-cyan print:text-black block font-sans leading-none tracking-tight">
                  {calculateDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10px] font-black text-text-dim print:text-black">م³</span>
                </strong>
              </div>
            </div>

            {/* Produced filtered water */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#0d2a40]/20 border border-brand-cyan/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-blue/5 hover:border-brand-cyan/40 hover:shadow-brand-cyan/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-cyan/15 ring-4 ring-brand-cyan/5 text-brand-cyan p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <Droplet className="w-5 h-5 text-brand-cyan" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">إنتاج المرشح اليومي</span>
                <strong className="text-xl md:text-2xl font-[900] text-brand-cyan print:text-black block font-sans leading-none tracking-tight">
                  {calculateFilteredDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10px] font-black text-text-dim print:text-black">م³</span>
                </strong>
              </div>
            </div>

            {/* Wash water volume */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e3b26]/20 border border-brand-green/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-green/5 hover:border-brand-green/40 hover:shadow-brand-green/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-green/15 ring-4 ring-brand-green/5 text-brand-green p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <Clock className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">كمية مياه الغسيل</span>
                <strong className="text-xl md:text-2xl font-[900] text-brand-green print:text-black block font-sans leading-none tracking-tight">
                  {calculateWashDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10px] font-black text-text-dim print:text-black">م³</span>
                </strong>
              </div>
            </div>

            {/* Booster volume */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#36210f]/20 border border-brand-amber/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-amber/5 hover:border-brand-amber/40 hover:shadow-brand-amber/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-amber/15 ring-4 ring-brand-amber/5 text-brand-amber p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <Gauge className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">كمية مياه الكلور</span>
                <strong className="text-xl md:text-2xl font-[900] text-brand-amber print:text-black block font-sans leading-none tracking-tight">
                  {calculateBoosterDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10px] font-black text-text-dim print:text-black">م³</span>
                </strong>
              </div>
            </div>

            {/* Total chlorine injected */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#3a151b]/20 border border-brand-red/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-red/5 hover:border-brand-red/40 hover:shadow-brand-red/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-red/15 ring-4 ring-brand-red/5 text-brand-red p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <Zap className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">الكلور المستهلك</span>
                <strong className="text-xl md:text-2xl font-[900] text-brand-red print:text-black block font-sans leading-none tracking-tight">
                  {calculateTotalChlorineDoseToday().toLocaleString('ar-EG')} <span className="text-[10px] font-black text-text-dim print:text-black">كجم</span>
                </strong>
              </div>
            </div>

            {/* Total Downtime Hours */}
            <div className="bg-gradient-to-br from-panel-alt/60 to-[#3b151b]/20 border border-brand-red/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-red/5 hover:border-brand-red/40 hover:shadow-brand-red/10 transition-all duration-300 relative overflow-hidden group print:border-black print:bg-transparent print:p-2">
              <div className="bg-brand-red/15 ring-4 ring-brand-red/5 text-brand-red p-2 rounded-xl print:hidden shrink-0 transition-transform group-hover:scale-105 duration-300">
                <ShieldAlert className="w-5 h-5 text-brand-red" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-text-dim print:text-gray-700 text-[10px] font-black tracking-wide block mb-1">توقف المحطة / المعدات</span>
                <strong className="text-lg md:text-xl font-[900] text-brand-red print:text-black block font-sans leading-none tracking-tight">
                  {calculateDailyDowntimeStats().stationOutageHours} <span className="text-[10px] font-black text-text-dim print:text-black">س محطة</span>
                </strong>
                <span className="text-[9px] font-bold text-text-dim/80 block mt-1">
                  ({calculateDailyDowntimeStats().totalEquipmentDowntimeHours} س-معدة)
                </span>
              </div>
            </div>
          </div>


          {/* 0. Daily Shifts Schedule segment */}
          <div className="mb-6 border border-border-custom/50 rounded-xl p-4 bg-panel-alt/20 print:border-black print:bg-transparent">
            <h3 className="text-xs font-black text-text-main print:text-black mb-3 flex items-center gap-1.5 font-sans border-b border-border-custom/30 pb-2 print:border-black">
              <Users className="w-4 h-4 text-brand-cyan print:hidden" />
              👥 طاقم التشغيل والورديات المعين لليوم
            </h3>
            {dayShift ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print-grid-cols-3 text-center">
                <div className="bg-panel border border-border-custom/40 rounded-lg p-2.5 print:border-black">
                  <div className="flex justify-center items-center gap-1.5 text-xs font-black text-brand-cyan mb-1">
                    <Sun className="w-3.5 h-3.5" />
                    <span>الوردية الأولى (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-text-main print:text-black font-bold">{dayShift.morning || '—'}</p>
                </div>
                <div className="bg-panel border border-border-custom/40 rounded-lg p-2.5 print:border-black">
                  <div className="flex justify-center items-center gap-1.5 text-xs font-black text-brand-green mb-1">
                    <Coffee className="w-3.5 h-3.5" />
                    <span>الوردية الثانية (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-text-main print:text-black font-bold">{dayShift.afternoon || '—'}</p>
                </div>
                <div className="bg-panel border border-border-custom/40 rounded-lg p-2.5 print:border-black">
                  <div className="flex justify-center items-center gap-1.5 text-xs font-black text-brand-amber mb-1">
                    <Moon className="w-3.5 h-3.5" />
                    <span>الوردية الثالثة (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-text-main print:text-black font-bold">{dayShift.night || '—'}</p>
                </div>
              </div>
            ) : (
              <p className="text-text-dim print:text-gray-700 text-xs text-center py-2 italic">لم يتم تعيين جدول الورديات المعتمد لهذا اليوم.</p>
            )}
          </div>


          {/* 0.1 Downtime Hours & Categorization Section Card */}
          {(() => {
            const downtimeStats = calculateDailyDowntimeStats();
            return (
              <div className="mb-8 border border-border-custom/50 rounded-xl p-5 bg-panel-alt/20 print:border-black print:bg-transparent page-break-inside-avoid">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 border-b border-border-custom/30 pb-3 print:border-black">
                  <h3 className="text-xs sm:text-sm font-black text-brand-red print:text-black flex items-center gap-2 font-sans">
                    <ShieldAlert className="w-4.5 h-4.5 text-brand-red print:hidden" />
                    بطاقة وسجل ساعات التوقف وتصنيف الأسباب (Daily Downtime & Categorization)
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono font-bold">
                    <span className="bg-brand-red/10 border border-brand-red/30 text-brand-red px-2.5 py-1 rounded-full print:text-black print:border-black">
                      ⏱️ توقف المحطة الكامل: <strong className="font-extrabold">{downtimeStats.stationOutageHours} / 24 ساعة</strong>
                    </span>
                    <span className="bg-brand-amber/10 border border-brand-amber/30 text-brand-amber px-2.5 py-1 rounded-full print:text-black print:border-black">
                      📊 إجمالي توقف المعدات: <strong className="font-extrabold">{downtimeStats.totalEquipmentDowntimeHours} ساعة-معدة</strong>
                    </span>
                    <span className="bg-panel border border-border-custom/40 text-text-main px-2.5 py-1 rounded-full print:text-black print:border-black">
                      🚨 الوقائع والوقفات: <strong className="font-extrabold">{downtimeStats.stopEventsCount} وقائع</strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 print-grid-cols-5 mb-3">
                  {downtimeStats.categories.map((cat) => (
                    <div key={cat.id} className="bg-panel border border-border-custom/40 rounded-xl p-3.5 print:border-black flex flex-col justify-between shadow-sm">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${cat.badgeClass} print:text-black print:border-black`}>
                            {cat.eqHours} ساعة-معدة
                          </span>
                          <span className="text-[10px] font-mono font-extrabold text-text-dim print:text-black">
                            {cat.percentage}%
                          </span>
                        </div>
                        <div className="text-[9px] font-bold text-text-dim print:text-gray-700 mb-1">
                          متوسط: {cat.avgHours} ساعة / معدة
                        </div>
                        <h4 className="text-xs font-black text-text-main print:text-black mb-1 leading-snug">
                          {cat.name}
                        </h4>
                        <p className="text-[10px] text-text-dim print:text-gray-700 leading-relaxed font-medium mb-3">
                          {cat.desc}
                        </p>
                      </div>

                      {/* Progress Bar */}
                      <div>
                        <div className="w-full bg-panel-alt/80 rounded-full h-1.5 overflow-hidden border border-border-custom/20 print:border-black">
                          <div 
                            className={`h-full rounded-full ${cat.bgProgress} transition-all duration-500`} 
                            style={{ width: `${Math.max(2, cat.percentage)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-[10px] text-text-dim print:text-gray-800 bg-panel border border-border-custom/30 rounded-lg p-2 mt-2 leading-relaxed font-sans">
                  💡 <strong>توضيح هندسي للفرق في الحسابات:</strong> تُحسب توقفات المعدات بوحدة <strong>(ساعة-معدة / Equipment-Hours)</strong> التراكمية لكافة الطلمبات والمعدات في المحطة (عدد {downtimeStats.totalPumpCount} طلمبة × 24 ساعة = {downtimeStats.totalPumpCount * 24} ساعة-معدة كحد أقصى)؛ ولذلك يُسجل التناوب الاحتياطي مجموع ساعات إراحة وتجهيز الطلمبات الاحتياطية طوال اليوم (بمتوسط {downtimeStats.avgDowntimeHoursPerPump} ساعة لكل طلمبة)، بينما <strong>ساعات توقف المحطة بالكامل عن ضخ المياه لا تتجاوز 24 ساعة يومياً</strong>.
                </p>
              </div>
            );
          })()}


          {/* 1. RAW WATER PUMPS SECTION */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black">
            <div className="flex items-center justify-between mb-4 border-b border-border-custom/20 pb-2 print:border-black">
              <h3 className="text-sm font-black text-brand-cyan print:text-black flex items-center gap-2">
                <Droplet className="w-4 h-4" />
                {isMahallaAbuAliStation(stationName) 
                  ? 'أولاً: منظومة طلمبات عكرة مأخذ النيل (Mahalla Abu Ali Nile Intake)' 
                  : 'أولاً: منظومة الطلمبات المأخذ العكر (Raw Water Pumps)'}
              </h3>
              <span className="text-[10px] font-bold text-text-dim print:text-black">طاقة التغذية والجهد الرئيسي للمحطة</span>
            </div>

            {/* Performance/Efficiency table */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">
                {isMahallaAbuAliStation(stationName)
                  ? '١. بيان كفاءة وتشغيل طلمبات عكرة مأخذ النيل'
                  : '١. بيان كفاءة وتشغيل الطلمبات العكرة'}
              </h4>
              <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black">
                <table className="w-full text-[11px] text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                      <th className="py-2 px-3 text-right">اسم الطلمبة</th>
                      <th className="py-2 px-3">التصرف (لتر/ث)</th>
                      <th className="py-2 px-3">الضغط (بار)</th>
                      <th className="py-2 px-3">الأمبير المقدر (A)</th>
                      <th className="py-2 px-3">عدد مرات البدء</th>
                      <th className="py-2 px-3">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-3">الحجم المنتج اليوم (م³)</th>
                      <th className="py-2 px-3">معدل الاستغلال</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/30 print:divide-black">
                    {pumps.map(p => {
                      const mins = getPumpDailyTotalActiveMinutes(p.id);
                      const starts = getPumpDailyStartsCount(p.id);
                      const vol = calculatePumpDailyVolume(p.id);
                      const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                      return (
                        <tr key={p.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                          <td className="py-2 px-3 text-right font-black">{p.name}</td>
                          <td className="py-2 px-3 font-mono">{p.discharge ?? '—'}</td>
                          <td className="py-2 px-3 font-mono">{p.pressure ?? '—'}</td>
                          <td className="py-2 px-3 font-mono">{p.amperage ?? '—'}</td>
                          <td className="py-2 px-3 font-mono font-bold text-brand-amber print:text-black">{starts}</td>
                          <td className="py-2 px-3 font-bold text-brand-green print:text-black">{formatMinutesToArabic(mins)}</td>
                          <td className="py-2 px-3 font-mono text-brand-cyan print:text-black">{vol.toLocaleString('ar-EG')} م³</td>
                          <td className="py-2 px-3 font-mono font-bold">{rate}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 24-Hour Logs Grid for Raw Water */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">٢. سجل القراءات والضغوط الساعي للطلمبات العكرة (٢٤ ساعة)</h4>
              {dailySheet ? (
                <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black max-h-[300px] overflow-y-auto">
                  <table className="w-full text-[10px] text-center border-collapse">
                    <thead className="sticky top-0 bg-panel-alt print:bg-gray-100 z-10">
                      <tr className="text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                        <th className="py-1.5 px-2">الساعة</th>
                        <th className="py-1.5 px-2">التصرف الكلي (ل/ث)</th>
                        <th className="py-1.5 px-2">الجهد (فولت)</th>
                        <th className="py-1.5 px-2">أمبير فازة 1</th>
                        <th className="py-1.5 px-2">أمبير فازة 2</th>
                        <th className="py-1.5 px-2">أمبير فازة 3</th>
                        {pumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-r border-border-custom/20">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-custom/30 print:divide-black font-medium">
                      {dailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-white/[0.01] print:bg-white">
                          <td className="py-1.5 px-2 font-black bg-panel-alt/30 print:bg-gray-50">{row.hourLabel}</td>
                          <td className="py-1.5 px-2 font-mono text-brand-cyan print:text-black font-bold">{getRowTotalFlow(row)}</td>
                          <td className="py-1.5 px-2 font-mono">{row.voltage || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase1 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase2 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase3 || '—'}</td>
                          {pumps.map(p => {
                            const disp = getPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1.5 px-2 font-mono border-r border-border-custom/20 ${disp.wasRunning ? 'text-brand-green bg-brand-green/5 font-bold' : 'text-text-dim/40'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right truncate max-w-[120px]" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-text-dim print:text-gray-700 text-xs italic">لا تتوفر قراءات مسجلة للطلمبات العكرة لليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 1.5. FILTERED WATER PUMPS SECTION */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black page-break">
            <div className="flex items-center justify-between mb-4 border-b border-border-custom/20 pb-2 print:border-black">
              <h3 className="text-sm font-black text-brand-cyan print:text-black flex items-center gap-2">
                <Droplet className="w-4 h-4 text-brand-cyan" />
                ثانياً: منظومة الطلمبات المرشحة (Filtered Water Pumps)
              </h3>
              <span className="text-[10px] font-bold text-text-dim print:text-black">طاقة ضخ المياه المرشحة للمستهلكين والشبكة</span>
            </div>

            {/* Performance/Efficiency table */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">١. بيان كفاءة وتشغيل الطلمبات المرشحة</h4>
              <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black">
                <table className="w-full text-[11px] text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                      <th className="py-2 px-3 text-right">اسم الطلمبة</th>
                      <th className="py-2 px-3">التصرف (لتر/ث)</th>
                      <th className="py-2 px-3">الضغط (بار)</th>
                      <th className="py-2 px-3">الأمبير المقدر (A)</th>
                      <th className="py-2 px-3">عدد مرات البدء</th>
                      <th className="py-2 px-3">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-3">الحجم المنتج اليوم (م³)</th>
                      <th className="py-2 px-3">معدل الاستغلال</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/30 print:divide-black">
                    {filteredPumps.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-3 text-xs italic text-text-dim print:text-black">لا تتوفر طلمبات مرشحة معرفة حالياً.</td>
                      </tr>
                    ) : (
                      filteredPumps.map(p => {
                        const mins = getFilteredPumpDailyTotalActiveMinutes(p.id);
                        const starts = getFilteredPumpDailyStartsCount(p.id);
                        const vol = calculateFilteredPumpDailyVolume(p.id);
                        const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                        return (
                          <tr key={p.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                            <td className="py-2 px-3 text-right font-black">{p.name}</td>
                            <td className="py-2 px-3 font-mono">{p.discharge ?? '—'}</td>
                            <td className="py-2 px-3 font-mono">{p.pressure ?? '—'}</td>
                            <td className="py-2 px-3 font-mono">{p.amperage ?? '—'}</td>
                            <td className="py-2 px-3 font-mono font-bold text-brand-amber print:text-black">{starts}</td>
                            <td className="py-2 px-3 font-bold text-brand-green print:text-black">{formatMinutesToArabic(mins)}</td>
                            <td className="py-2 px-3 font-mono text-brand-cyan print:text-black">{vol.toLocaleString('ar-EG')} م³</td>
                            <td className="py-2 px-3 font-mono font-bold">{rate}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 24-Hour Logs Grid for Filtered Water */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">٢. سجل القراءات والضغوط الساعي للطلمبات المرشحة (٢٤ ساعة)</h4>
              {filteredDailySheet ? (
                <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black max-h-[300px] overflow-y-auto">
                  <table className="w-full text-[10px] text-center border-collapse">
                    <thead className="sticky top-0 bg-panel-alt print:bg-gray-100 z-10">
                      <tr className="text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                        <th className="py-1.5 px-2">الساعة</th>
                        <th className="py-1.5 px-2">التصرف الكلي (ل/ث)</th>
                        <th className="py-1.5 px-2">الجهد (فولت)</th>
                        <th className="py-1.5 px-2">أمبير فازة 1</th>
                        <th className="py-1.5 px-2">أمبير فازة 2</th>
                        <th className="py-1.5 px-2">أمبير فازة 3</th>
                        {filteredPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-r border-border-custom/20">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-custom/30 print:divide-black font-medium">
                      {filteredDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-white/[0.01] print:bg-white">
                          <td className="py-1.5 px-2 font-black bg-panel-alt/30 print:bg-gray-50">{row.hourLabel}</td>
                          <td className="py-1.5 px-2 font-mono text-brand-cyan print:text-black font-bold">{getFilteredRowTotalFlow(row)}</td>
                          <td className="py-1.5 px-2 font-mono">{row.voltage || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase1 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase2 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase3 || '—'}</td>
                          {filteredPumps.map(p => {
                            const disp = getFilteredPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1.5 px-2 font-mono border-r border-border-custom/20 ${disp.wasRunning ? 'text-brand-green bg-brand-green/5 font-bold' : 'text-text-dim/40'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right truncate max-w-[120px]" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-text-dim print:text-gray-700 text-xs italic">لا تتوفر قراءات مسجلة للطلمبات المرشحة لليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 2. WASH PUMPS & BLOWERS SECTION */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black page-break">
            <div className="flex items-center justify-between mb-4 border-b border-border-custom/20 pb-2 print:border-black">
              <h3 className="text-sm font-black text-brand-green print:text-black flex items-center gap-2">
                <Zap className="w-4 h-4" />
                ثالثاً: منظومة طلمبات غسيل المرشحات والبلاورات (Wash Pumps & Blowers)
              </h3>
              <span className="text-[10px] font-bold text-text-dim print:text-black">مياه غسيل المرشحات الرملية والمطهرات</span>
            </div>

            {/* Performance table */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">١. بيان كفاءة وتشغيل طلمبات الغسيل والبلاورات</h4>
              <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black">
                <table className="w-full text-[11px] text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                      <th className="py-2 px-3 text-right">اسم المعدة</th>
                      <th className="py-2 px-3">التصرف (لتر/ث)</th>
                      <th className="py-2 px-3">الضغط (بار)</th>
                      <th className="py-2 px-3">الأمبير المقدر (A)</th>
                      <th className="py-2 px-3">عدد مرات البدء</th>
                      <th className="py-2 px-3">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-3">معدل الاستغلال اليومي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/30 print:divide-black">
                    {washPumps.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-3 text-xs italic text-text-dim print:text-black">لا تتوفر طلمبات غسيل معرفة حالياً.</td>
                      </tr>
                    ) : (
                      washPumps.map(p => {
                        const mins = getWashPumpDailyTotalActiveMinutes(p.id);
                        const starts = getWashPumpDailyStartsCount(p.id);
                        const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                        return (
                          <tr key={p.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                            <td className="py-2 px-3 text-right font-black">{p.name}</td>
                            <td className="py-2 px-3 font-mono">{p.discharge ?? '—'}</td>
                            <td className="py-2 px-3 font-mono">{p.pressure ?? '—'}</td>
                            <td className="py-2 px-3 font-mono">{p.amperage ?? '—'}</td>
                            <td className="py-2 px-3 font-mono font-bold text-brand-amber print:text-black">{starts}</td>
                            <td className="py-2 px-3 font-bold text-brand-green print:text-black">{formatMinutesToArabic(mins)}</td>
                            <td className="py-2 px-3 font-mono font-bold">{rate}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 24-Hour Logs Grid for Wash Pumps */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">٢. سجل القراءات والضغوط الساعي لمنظومة الغسيل (٢٤ ساعة)</h4>
              {washDailySheet ? (
                <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black max-h-[300px] overflow-y-auto">
                  <table className="w-full text-[10px] text-center border-collapse">
                    <thead className="sticky top-0 bg-panel-alt print:bg-gray-100 z-10">
                      <tr className="text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                        <th className="py-1.5 px-2">الساعة</th>
                        <th className="py-1.5 px-2">استهلاك الغسيل (ل/ث)</th>
                        <th className="py-1.5 px-2">الجهد (فولت)</th>
                        <th className="py-1.5 px-2">أمبير فازة 1</th>
                        <th className="py-1.5 px-2">أمبير فازة 2</th>
                        <th className="py-1.5 px-2">أمبير فازة 3</th>
                        {washPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-r border-border-custom/20">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-custom/30 print:divide-black font-medium">
                      {washDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-white/[0.01] print:bg-white">
                          <td className="py-1.5 px-2 font-black bg-panel-alt/30 print:bg-gray-50">{row.hourLabel}</td>
                          <td className="py-1.5 px-2 font-mono text-brand-green print:text-black font-bold">{getWashRowTotalFlow(row)}</td>
                          <td className="py-1.5 px-2 font-mono">{row.voltage || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase1 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase2 || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase3 || '—'}</td>
                          {washPumps.map(p => {
                            const disp = getWashPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1.5 px-2 font-mono border-r border-border-custom/20 ${disp.wasRunning ? 'text-brand-green bg-brand-green/5 font-bold' : 'text-text-dim/40'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right truncate max-w-[120px]" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-text-dim print:text-gray-700 text-xs italic">لا تتوفر قراءات مسجلة لمنظومة الغسيل لليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 3. BOOSTER CHLORINE PUMPS & INJECTORS SECTION */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black page-break">
            <div className="flex items-center justify-between mb-4 border-b border-border-custom/20 pb-2 print:border-black">
              <h3 className="text-sm font-black text-brand-amber print:text-black flex items-center gap-2">
                <Gauge className="w-4 h-4" />
                رابعاً: منظومة حقن الكلور وطلمبات بوستر المروق (Booster Pumps & Injectors)
              </h3>
              <span className="text-[10px] font-bold text-text-dim print:text-black">مستوى ضخ وتطهير وتعديل جرعات الكلور</span>
            </div>

            {/* Performance table */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">١. بيان كفاءة وتشغيل بوستر الكلور وأجهزة الحقن</h4>
              <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black">
                <table className="w-full text-[11px] text-center border-collapse">
                  <thead>
                    <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                      <th className="py-2 px-3 text-right">اسم الجهاز/المعدة</th>
                      <th className="py-2 px-3">النوع</th>
                      <th className="py-2 px-3">الجرعة / الأمبير المقدر</th>
                      <th className="py-2 px-3">عدد مرات البدء</th>
                      <th className="py-2 px-3">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-3">معدل الاستغلال اليومي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-custom/30 print:divide-black">
                    {boosterPumps.length === 0 && boosterInjectors.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-3 text-xs italic text-text-dim print:text-black">لا تتوفر معدات حقن أو بوستر معرفة حالياً.</td>
                      </tr>
                    ) : (
                      <>
                        {boosterPumps.map(p => {
                          const mins = getBoosterPumpDailyTotalActiveMinutes(p.id);
                          const starts = getBoosterPumpDailyStartsCount(p.id);
                          const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                          return (
                            <tr key={p.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                              <td className="py-2 px-3 text-right font-black">{p.name}</td>
                              <td className="py-2 px-3 text-brand-cyan">طلمبة بوستر</td>
                              <td className="py-2 px-3 font-mono">{p.amperage ? `${p.amperage} A` : '—'}</td>
                              <td className="py-2 px-3 font-mono font-bold text-brand-amber print:text-black">{starts}</td>
                              <td className="py-2 px-3 font-bold text-brand-green print:text-black">{formatMinutesToArabic(mins)}</td>
                              <td className="py-2 px-3 font-mono font-bold">{rate}%</td>
                            </tr>
                          );
                        })}
                        {boosterInjectors.map(inj => {
                          const mins = getInjectorDailyTotalActiveMinutes(inj.id);
                          const starts = getInjectorDailyStartsCount(inj.id);
                          const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                          return (
                            <tr key={inj.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                              <td className="py-2 px-3 text-right font-black">{inj.name}</td>
                              <td className="py-2 px-3 text-brand-red">جهاز حقن كلور</td>
                              <td className="py-2 px-3 font-mono">{inj.dose ? `${inj.dose} كجم/س` : '—'}</td>
                              <td className="py-2 px-3 font-mono font-bold text-brand-amber print:text-black">{starts}</td>
                              <td className="py-2 px-3 font-bold text-brand-green print:text-black">{formatMinutesToArabic(mins)}</td>
                              <td className="py-2 px-3 font-mono font-bold">{rate}%</td>
                            </tr>
                          );
                        })}
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 24-Hour Logs Grid for Booster */}
            <div className="mb-4">
              <h4 className="text-xs font-bold text-text-main print:text-black mb-2">٢. سجل القراءات والجرعات الساعي لبوستر الكلور وأجهزة الحقن (٢٤ ساعة)</h4>
              {boosterDailySheet ? (
                <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black max-h-[300px] overflow-y-auto">
                  <table className="w-full text-[10px] text-center border-collapse">
                    <thead className="sticky top-0 bg-panel-alt print:bg-gray-100 z-10">
                      <tr className="text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold">
                        <th className="py-1.5 px-2">الساعة</th>
                        <th className="py-1.5 px-2">استهلاك بوستر (ل/ث)</th>
                        <th className="py-1.5 px-2">الجهد (فولت)</th>
                        <th className="py-1.5 px-2">أمبير فازة 1</th>
                        {boosterPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-r border-border-custom/20">{p.name}</th>
                        ))}
                        {boosterInjectors.map(inj => (
                          <th key={inj.id} className="py-1.5 px-2 border-r border-border-custom/20 text-brand-red">{inj.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-custom/30 print:divide-black font-medium">
                      {boosterDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-white/[0.01] print:bg-white">
                          <td className="py-1.5 px-2 font-black bg-panel-alt/30 print:bg-gray-50">{row.hourLabel}</td>
                          <td className="py-1.5 px-2 font-mono text-brand-amber print:text-black font-bold">{getBoosterRowTotalFlow(row)}</td>
                          <td className="py-1.5 px-2 font-mono">{row.voltage || '—'}</td>
                          <td className="py-1.5 px-2 font-mono">{row.ampPhase1 || '—'}</td>
                          {boosterPumps.map(p => {
                            const disp = getBoosterPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1.5 px-2 font-mono border-r border-border-custom/20 ${disp.wasRunning ? 'text-brand-green bg-brand-green/5 font-bold' : 'text-text-dim/40'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث` : 'متوقفة'}
                              </td>
                            );
                          })}
                          {boosterInjectors.map(inj => {
                            const disp = getInjectorDisplayValues(row, inj);
                            return (
                              <td key={inj.id} className={`py-1.5 px-2 font-mono border-r border-border-custom/20 ${disp.wasRunning ? 'text-brand-red bg-brand-red/5 font-bold' : 'text-text-dim/40'}`}>
                                {disp.wasRunning ? `${disp.dose} كجم/س` : 'متوقف'}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right truncate max-w-[120px]" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-text-dim print:text-gray-700 text-xs italic">لا تتوفر قراءات مسجلة لبوستر الكلور لمنظومة اليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 3.5. TREATMENT UNITS STATUS & METRICS SECTION */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black page-break">
            <div className="flex items-center justify-between mb-4 border-b border-border-custom/20 pb-2 print:border-black">
              <h3 className="text-sm font-black text-brand-cyan print:text-black flex items-center gap-2">
                <Droplet className="w-4 h-4" />
                خامساً: بيان تشغيل وكفاءة وحدات المعالجة والترشيح (الفلاتر والمروبات)
              </h3>
              <span className="text-[10px] font-bold text-text-dim print:text-black">متابعة العكارة، الفقد، معدلات الترشيح وجرعات الشبة</span>
            </div>

            {/* Treatment Units KPI Summary */}
            <div className="grid grid-cols-4 gap-4 mb-4 print-grid-cols-4 print:gap-2">
              <div className="bg-panel-alt/30 border border-border-custom/20 rounded-xl p-2.5 text-center print:border-black print:bg-white">
                <p className="text-[10px] font-bold text-text-dim print:text-black mb-1">إجمالي الوحدات</p>
                <p className="text-sm font-black text-brand-cyan print:text-black">{treatmentUnits.length}</p>
              </div>
              <div className="bg-panel-alt/30 border border-border-custom/20 rounded-xl p-2.5 text-center print:border-black print:bg-white">
                <p className="text-[10px] font-bold text-text-dim print:text-black mb-1">في الخدمة (نشط)</p>
                <p className="text-sm font-black text-brand-green print:text-black">{treatmentUnits.filter(u => u.status === 'active').length}</p>
              </div>
              <div className="bg-panel-alt/30 border border-border-custom/20 rounded-xl p-2.5 text-center print:border-black print:bg-white">
                <p className="text-[10px] font-bold text-text-dim print:text-black mb-1">المرشحات (رملية/زلطية)</p>
                <p className="text-sm font-black text-brand-amber print:text-black">{treatmentUnits.filter(u => u.type === 'sand_filter' || u.type === 'gravel_filter').length}</p>
              </div>
              <div className="bg-panel-alt/30 border border-border-custom/20 rounded-xl p-2.5 text-center print:border-black print:bg-white">
                <p className="text-[10px] font-bold text-text-dim print:text-black mb-1">المروبات (مستطيلة)</p>
                <p className="text-sm font-black text-brand-red print:text-black">{treatmentUnits.filter(u => u.type === 'clarifier' || u.type === 'clarifier_rect').length}</p>
              </div>
            </div>

            {/* Treatment Units Status Table */}
            <div className="overflow-x-auto rounded-lg border border-border-custom/60 print:border-black mb-6">
              <table className="w-full text-[11px] text-center border-collapse">
                <thead>
                  <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/60 print:border-black font-bold font-sans">
                    <th className="py-2 px-3 text-right">اسم الوحدة</th>
                    <th className="py-2 px-3">النوع</th>
                    <th className="py-2 px-3">الحالة التشغيلية</th>
                    <th className="py-2 px-3">عكارة الدخول (NTU)</th>
                    <th className="py-2 px-3">عكارة الخروج (NTU)</th>
                    <th className="py-2 px-3">المعاملات التشغيلية المخصصة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-custom/30 print:divide-black">
                  {treatmentUnits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-3 text-xs italic text-text-dim print:text-black">لا تتوفر وحدات معالجة معرّفة حالياً في المحطة.</td>
                    </tr>
                  ) : (
                    treatmentUnits.map(unit => {
                      const isFilter = unit.type === 'sand_filter' || unit.type === 'gravel_filter';
                      return (
                        <tr key={unit.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black font-medium font-sans">
                          <td className="py-2 px-3 text-right font-black flex items-center gap-1.5">
                            {unit.name}
                            {unit.status === 'backwashing' && (
                              <span className="text-[9px] bg-brand-cyan/20 text-brand-cyan px-1.5 py-0.5 rounded-full font-bold print:border print:border-black animate-pulse">
                                🌊 يغسل الآن
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center">
                            {unit.type === 'sand_filter' && 'مرشح رملي'}
                            {unit.type === 'gravel_filter' && 'مرشح زلطي'}
                            {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && 'مروب مستطيل'}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <div className="flex flex-col items-center gap-1.5">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                unit.status === 'active' ? 'bg-brand-green/10 text-brand-green print:text-black print:bg-transparent' :
                                unit.status === 'backwashing' ? 'bg-brand-cyan/10 text-brand-cyan print:text-black print:bg-transparent' :
                                unit.status === 'maintenance' ? 'bg-brand-amber/10 text-brand-amber print:text-black print:bg-transparent' :
                                'bg-brand-red/10 text-brand-red print:text-black print:bg-transparent'
                              }`}>
                                {unit.status === 'active' && 'في الخدمة (نشط)'}
                                {unit.status === 'backwashing' && 'تحت الغسيل العكسي'}
                                {unit.status === 'maintenance' && 'أعمال صيانة'}
                                {unit.status === 'out_of_service' && 'خارج الخدمة'}
                              </span>

                              {unit.status === 'backwashing' && (unit.backwashStartTime || unit.backwashEndTime || unit.backwashNotes) && (
                                <div className="text-[9px] text-text-dim print:text-black font-semibold flex flex-col gap-0.5 max-w-[150px] leading-tight">
                                  {(unit.backwashStartTime || unit.backwashEndTime) && (
                                    <span>🕒 {unit.backwashStartTime ?? '—'} إلى {unit.backwashEndTime ?? '—'}</span>
                                  )}
                                  {unit.backwashNotes && (
                                    <span className="italic text-brand-cyan/90 print:text-black font-bold">📝 {unit.backwashNotes}</span>
                                  )}
                                </div>
                              )}

                              {unit.status === 'maintenance' && unit.maintenanceNotes && (
                                <div className="text-[9px] text-brand-amber/90 print:text-black font-bold italic max-w-[150px] leading-tight" title={unit.maintenanceNotes}>
                                  🛠️ {unit.maintenanceNotes}
                                </div>
                              )}

                              {unit.status === 'out_of_service' && unit.stopNotes && (
                                <div className="text-[9px] text-brand-red/90 print:text-black font-bold italic max-w-[150px] leading-tight" title={unit.stopNotes}>
                                  ⚠️ {unit.stopNotes}
                                </div>
                              )}
                            </div>
                          </td>
                          {(() => {
                            const dynamic = getDynamicDefaultTurbidityAndAlum(unit);
                            const displayTurbIn = unit.turbidityIn ?? (isFilter ? dynamic.filterTurbIn : dynamic.clarifierTurbIn);
                            const displayTurbOut = unit.turbidityOut ?? (isFilter ? dynamic.filterTurbOut : dynamic.clarifierTurbOut);
                            const displayAlum = unit.alumDose ?? dynamic.alumDose;

                            return (
                              <>
                                <td className="py-2 px-3 font-mono text-center">
                                  {displayTurbIn} {unit.turbidityIn === null || unit.turbidityIn === undefined ? <span className="text-[8px] text-brand-cyan block font-sans">تلقائي</span> : null}
                                </td>
                                <td className="py-2 px-3 font-mono text-center">
                                  {displayTurbOut} {unit.turbidityOut === null || unit.turbidityOut === undefined ? <span className="text-[8px] text-brand-cyan block font-sans">تلقائي</span> : null}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  {isFilter ? (
                                    <div className="flex justify-center gap-3 font-mono text-[10px]">
                                      <span>فقد الشحنة: <strong className="text-brand-amber">{unit.lossOfHead ?? getDynamicLossOfHead(unit)}</strong> م</span>
                                      <span className="text-text-dim">|</span>
                                      <span>معدل الترشيح: <strong className="text-brand-cyan">{unit.filtrationRate ?? '—'}</strong> م/س</span>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-1 items-center justify-center font-mono text-[10px]">
                                      <div className="flex justify-center gap-3">
                                        <span>جرعة الشبة: <strong className="text-brand-red">{displayAlum}</strong> PPM</span>
                                        <span className="text-text-dim">|</span>
                                        <span>تطهير ونزح: <strong className="text-brand-cyan">{unit.sludgeBlowdown ? 'نشط' : 'مغلق'}</strong></span>
                                      </div>
                                      {(unit.purgeStartTime || unit.purgeEndTime) && (
                                        <div className="text-[9px] text-brand-amber font-bold">
                                          🕒 النزح: {unit.purgeStartTime ?? '—'} إلى {unit.purgeEndTime ?? '—'} (غلق المحابس)
                                        </div>
                                      )}
                                      {(unit.purgeSludgeVolume !== undefined && unit.purgeSludgeVolume !== null) ? (
                                        <div className="text-brand-green/90 font-black mt-0.5">
                                          💧 كمية نزح الروبة: <strong className="text-brand-green font-black">{unit.purgeSludgeVolume}</strong> م³
                                        </div>
                                      ) : (unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null) ? (
                                        <div className="text-brand-green/90 font-black mt-0.5">
                                          💧 كمية نزح الرواسب (محسوبة): <strong className="text-brand-green font-black">{unit.calculatedSludgeWet}</strong> م³/يوم
                                        </div>
                                      ) : null}
                                    </div>
                                  )}
                                </td>
                              </>
                            );
                          })()}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Dedicated Filter Backwash Log & Active Backwashing Status */}
            <div className="bg-panel-alt/30 border border-border-custom/40 rounded-xl p-4 print:border-black print:bg-white">
              <h4 className="text-xs font-black text-brand-cyan print:text-black mb-3 flex items-center gap-2">
                <Waves className="w-4 h-4 text-brand-cyan" />
                ٢. بيان وتوقيتات المرشح الجاري غسيله وسجل الغسيل العكسي للمرشحات
              </h4>

              {(() => {
                const filters = treatmentUnits.filter(u => u.type === 'sand_filter' || u.type === 'gravel_filter');
                const currentlyWashing = filters.find(u => u.status === 'backwashing');

                return (
                  <div className="space-y-3">
                    {/* Active Backwash Banner */}
                    {currentlyWashing ? (
                      <div className="bg-brand-cyan/10 border border-brand-cyan/30 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-brand-cyan print:text-black print:border-black">
                        <div className="flex items-center gap-2">
                          <span className="relative flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-cyan opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-brand-cyan"></span>
                          </span>
                          <span>المرشح الجاري غسيله الآن: <strong className="text-white print:text-black text-sm underline">{currentlyWashing.name}</strong></span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] font-mono">
                          <span>🕒 توقيت البدء: <strong>{currentlyWashing.backwashStartTime || 'الآن'}</strong></span>
                          <span>🕒 التوقيت المتوقع للانتهاء: <strong>{currentlyWashing.backwashEndTime || '—'}</strong></span>
                          {currentlyWashing.backwashBlowerName && <span>💨 البلاور: <strong>{currentlyWashing.backwashBlowerName}</strong></span>}
                          {currentlyWashing.backwashWashPumpName && <span>💧 طلمبة الغسيل: <strong>{currentlyWashing.backwashWashPumpName}</strong></span>}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-panel-alt/40 border border-border-custom/20 rounded-lg p-2.5 text-center text-xs text-text-dim print:text-black font-medium">
                        ✅ لا يوجد مرشح تحت الغسيل العكسي حالياً (جميع المرشحات في وضع الخدمة أو الانتظار بالتناوب).
                      </div>
                    )}

                    {/* Filter Backwash History Table */}
                    <div className="overflow-x-auto rounded-lg border border-border-custom/40 print:border-black">
                      <table className="w-full text-[10px] text-center border-collapse">
                        <thead>
                          <tr className="bg-panel-alt print:bg-gray-100 text-text-dim print:text-black border-b border-border-custom/40 print:border-black font-bold">
                            <th className="py-2 px-3 text-right">اسم المرشح</th>
                            <th className="py-2 px-3">الحالة الحالية</th>
                            <th className="py-2 px-3">توقيت آخر غسلة</th>
                            <th className="py-2 px-3">عدد مرات الغسيل اليومية</th>
                            <th className="py-2 px-3">المعدات المخصصة للغسيل</th>
                            <th className="py-2 px-3">حجم مياه الغسيل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-custom/20 print:divide-black">
                          {filters.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-2 text-text-dim print:text-black">لا تتوفر مرشحات معرّفة.</td>
                            </tr>
                          ) : (
                            filters.map(filter => (
                              <tr key={filter.id} className="hover:bg-white/[0.01] print:bg-white text-text-main print:text-black">
                                <td className="py-2 px-3 text-right font-black text-xs">{filter.name}</td>
                                <td className="py-2 px-3">
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                    filter.status === 'backwashing' ? 'bg-brand-cyan/15 text-brand-cyan print:text-black' : 'bg-brand-green/15 text-brand-green print:text-black'
                                  }`}>
                                    {filter.status === 'backwashing' ? '🌊 جاري الغسيل الآن' : '🟢 في الخدمة (نشط)'}
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-brand-cyan print:text-black">
                                  {formatLastBackwashDateTime(filter.lastBackwashTime, filter.lastMaintenance, filter.backwashEndTime)}
                                </td>
                                <td className="py-2 px-3 font-mono font-black text-brand-amber print:text-black text-xs">
                                  {filter.backwashCount || 0} مرات
                                </td>
                                <td className="py-2 px-3 text-text-dim print:text-black font-semibold">
                                  {filter.backwashBlowerName || 'بلاور رقم 1'} + {filter.backwashWashPumpName || 'طلمبة غسيل رقم 1'}
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-brand-green print:text-black">
                                  {filter.backwashWaterVolume ? `${filter.backwashWaterVolume} م³` : '50 م³ (مقترح)'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>


          {/* 4. CONSOLIDATED GENERAL NOTES */}
          <div className="mb-10 border-t border-border-custom/40 pt-6 print:border-black page-break">
            <h3 className="text-xs font-black text-brand-amber print:text-black mb-3 flex items-center gap-1.5 pb-2 border-b border-border-custom/40 print:border-black font-sans">
              💬 سادساً: الملاحظات والوقائع الفنية المجمعة لجميع المنظومات (٢٤ ساعة)
            </h3>
            {getUnifiedNotesByHour().length === 0 ? (
              <p className="text-text-dim print:text-gray-700 text-xs py-4 text-center italic font-sans">لم يتم تدوين أي ملاحظات فنية في أي قسم خلال هذا اليوم.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print-grid-cols-2">
                {getUnifiedNotesByHour().map((item, idx) => (
                  <div key={idx} className="bg-panel-alt/40 border border-border-custom/30 rounded-lg p-3 print:border-black print:p-2 avoid-break">
                    <span className="text-[10px] font-black text-brand-cyan print:text-black bg-brand-cyan/15 px-2 py-0.5 rounded-full inline-block mb-2 font-mono">
                      الساعة: {item.hour}
                    </span>
                    <div className="space-y-1.5 text-xs text-text-main print:text-black font-medium leading-relaxed font-sans">
                      {item.rawNote && (
                        <p><span className="font-extrabold text-brand-cyan">💧 مأخذ عكر:</span> {item.rawNote}</p>
                      )}
                      {item.filteredNote && (
                        <p><span className="font-extrabold text-brand-cyan">🥛 طلمبات مرشحة:</span> {item.filteredNote}</p>
                      )}
                      {item.washNote && (
                        <p><span className="font-extrabold text-brand-green">🧼 غسيل:</span> {item.washNote}</p>
                      )}
                      {item.boosterNote && (
                        <p><span className="font-extrabold text-brand-amber">🧪 بوستر وكلور:</span> {item.boosterNote}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>


          {/* 5. PRINTABLE OFFICIAL SIGNATURES BLOCK */}
          <div className="mt-12 pt-6 border-t border-border-custom/50 print:border-black print:mt-16 avoid-break">
            <div className="grid grid-cols-4 print-grid-cols-4 text-center text-[11px] font-black leading-loose text-text-dim print:text-black font-sans">
              <div>
                <p className="mb-10 text-text-main print:text-black font-black">توقيع مسؤول الوردية (المناوب):</p>
                <p className="border-b border-dashed border-border-custom print:border-black w-36 mx-auto h-5 font-bold text-text-main print:text-black">{operator || '.......................'}</p>
              </div>
              <div>
                <p className="mb-10">توقيع مشرف المحطة:</p>
                <p className="border-b border-dashed border-border-custom print:border-black w-36 mx-auto h-5">......................................</p>
              </div>
              <div>
                <p className="mb-10">مهندس تشغيل المنطقة:</p>
                <p className="border-b border-dashed border-border-custom print:border-black w-36 mx-auto h-5">......................................</p>
              </div>
              <div>
                <p className="mb-10 text-brand-green print:text-black font-black">اعتماد مدير عام التشغيل:</p>
                <p className="border-b border-dashed border-border-custom print:border-black w-36 mx-auto h-5">......................................</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
