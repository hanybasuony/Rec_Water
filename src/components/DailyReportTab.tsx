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
  Waves,
  FlaskConical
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
import {
  Pump,
  PumpEvent,
  DailySheet,
  DailySheetRow,
  MonthlyShift,
  ChlorineInjector,
  TreatmentUnit,
  UserPermissions,
  AlumDosingPump,
  AlumLiftingPump,
  AlumRawTank,
  AlumSolutionTank
} from '../types';
import { getDynamicDefaultTurbidityAndAlum, getDynamicLossOfHead } from './TreatmentUnitsTab';
import { formatLastBackwashDateTime } from '../lib/backwashAutomation';
import { isMahallaAbuAliStation } from '../lib/stationUtils';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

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
  permissions?: UserPermissions;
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
  selectedStationId,
  permissions
}: DailyReportTabProps) {
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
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

  const [alumDosingPumps, setAlumDosingPumps] = useState<AlumDosingPump[]>([]);
  const [alumLiftingPumps, setAlumLiftingPumps] = useState<AlumLiftingPump[]>([]);
  const [alumRawTanks, setAlumRawTanks] = useState<AlumRawTank[]>([]);
  const [alumSolutionTanks, setAlumSolutionTanks] = useState<AlumSolutionTank[]>([]);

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

  // 7.5 Fetch Alum House Units (Dosing, Lifting, Raw Tanks, Solution Tanks)
  useEffect(() => {
    if (!selectedStationId) return;
    const unsubDosing = onSnapshot(collection(db, 'stations', selectedStationId, 'alumDosingPumps'), (snapshot) => {
      const list: AlumDosingPump[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as AlumDosingPump));
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setAlumDosingPumps(list);
    }, (error) => {
      console.error("DailyReportTab: Alum dosing pumps error:", error);
    });
    const unsubLifting = onSnapshot(collection(db, 'stations', selectedStationId, 'alumLiftingPumps'), (snapshot) => {
      const list: AlumLiftingPump[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as AlumLiftingPump));
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setAlumLiftingPumps(list);
    }, (error) => {
      console.error("DailyReportTab: Alum lifting pumps error:", error);
    });
    const unsubRaw = onSnapshot(collection(db, 'stations', selectedStationId, 'alumRawTanks'), (snapshot) => {
      const list: AlumRawTank[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as AlumRawTank));
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setAlumRawTanks(list);
    }, (error) => {
      console.error("DailyReportTab: Alum raw tanks error:", error);
    });
    const unsubSol = onSnapshot(collection(db, 'stations', selectedStationId, 'alumSolutionTanks'), (snapshot) => {
      const list: AlumSolutionTank[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as AlumSolutionTank));
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setAlumSolutionTanks(list);
    }, (error) => {
      console.error("DailyReportTab: Alum solution tanks error:", error);
    });
    return () => {
      unsubDosing();
      unsubLifting();
      unsubRaw();
      unsubSol();
    };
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
    const starts = washEvents.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'start' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
    const stops = washEvents.filter(e => 
      e.pumpId === pumpId && 
      e.type === 'stop' && 
      isTimestampOnSelectedDate(e.timestamp, selectedDate)
    ).length;
    return Math.max(starts, stops);
  };

  const getWashPumpDailyTotalActiveMinutes = (pumpId: string) => {
    const pump = washPumps.find(p => p.id === pumpId);
    const pumpName = pump?.name || '';
    const isBlowerName = pumpName.includes('بلاور') || pumpName.toLowerCase().includes('blower');
    const maxMinutesPerCycle = isBlowerName ? 10 : 14;

    const startsCount = getWashPumpDailyStartsCount(pumpId);

    let totalMins = 0;
    HOURS_ORDER.forEach(hour => {
      totalMins += getWashPumpActiveMinutesInInterval(pumpId, hour);
    });

    if (startsCount === 0 && pump?.status !== 'running') {
      return 0;
    }

    if (startsCount > 0) {
      const expectedTotal = startsCount * maxMinutesPerCycle;
      if (totalMins > expectedTotal + 2 * startsCount || totalMins < expectedTotal - 2 * startsCount) {
        totalMins = expectedTotal;
      }
    }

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
        'bg-amber-50 text-amber-800 border-amber-200',
        'bg-amber-600',
        'توقف ناتج عن انقطاع التغذية الكهربائية أو سقوط الفازات'
      ),
      createCategoryItem(
        'maintenance',
        'أعمال الصيانة وإصلاح الأعطال',
        categoryMins.maintenance,
        'bg-red-50 text-red-800 border-red-200',
        'bg-red-600',
        'أعمال صيانة طارئة أو دورية ميكانيكية وكهربائية'
      ),
      createCategoryItem(
        'backwash',
        'غسيل وصيانة المرشحات والوحدات',
        categoryMins.filterBackwash,
        'bg-sky-50 text-sky-800 border-sky-200',
        'bg-sky-600',
        'دورات الغسيل العكسي وتجديد الوسط الرملي للمرشحات'
      ),
      createCategoryItem(
        'lowWater',
        'انخفاض منسوب مياه العكر بالمأخذ',
        categoryMins.lowWaterLevel,
        'bg-blue-50 text-blue-800 border-blue-200',
        'bg-blue-600',
        'إيقاف لحماية الطلمبات من السحب الجاف أو العكارة الشديدة'
      ),
      createCategoryItem(
        'standby',
        'توقف تشغيلي وتناوب احتياطي',
        categoryMins.operationalStandby,
        'bg-emerald-50 text-emerald-800 border-emerald-200',
        'bg-emerald-600',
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
    <div className="space-y-3" id="dailyReportTab" dir="rtl">
      {/* Tab bar header actions (HIDDEN DURING PRINT) */}
      <div className="flex flex-wrap justify-between items-center gap-3 bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <FileText className="text-emerald-700 w-4 h-4 shrink-0" />
            استعراض وطباعة التقرير التشغيلي اليومي الموحد للمحطة
          </h3>
          <p className="text-slate-500 text-[11px] mt-0.5 font-medium">يقوم هذا التبويب بدمج وتجميع كافة بيانات وتفاصيل التشغيل والقراءات من جميع التبويبات الأخرى لليوم المحدد</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center justify-between sm:justify-start gap-1.5 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 w-full sm:w-auto">
            <span className="text-[11px] font-bold text-slate-600">تاريخ التقرير:</span>
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || selectedDate)}
              className="bg-transparent text-slate-900 text-xs outline-none font-bold font-mono tabular-nums cursor-pointer"
            />
          </div>

          {canExportPrint && (
            <button
              onClick={() =>
                triggerInstitutionalPrint({
                  isEmbedded,
                  setErrorMessage,
                  sectionTitle: 'التقرير اليومي الشامل',
                  details: `طباعة التقرير التشغيلي اليومي الموحد لتاريخ ${selectedDate}`,
                })
              }
              className="bg-emerald-600 hover:bg-emerald-700 text-white transition-colors flex items-center justify-center gap-1.5 text-xs font-bold px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة التقرير
            </button>
          )}
        </div>
      </div>

      {!hasAnyData ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 text-center shadow-2xs" dir="rtl">
          <Calendar className="w-9 h-9 text-amber-600 mx-auto mb-3" />
          <h3 className="text-base font-extrabold text-slate-900 mb-1.5">لا توجد بيانات تشغيل مسجلة لهذا اليوم</h3>
          <p className="text-slate-500 text-xs mb-4 max-w-md mx-auto leading-relaxed">
            لم يتم إنشاء بيان التشغيل أو تدوين أي قراءات لتاريخ <span className="font-mono font-bold text-slate-700 tabular-nums">{selectedDate}</span> في أي من الأقسام. يرجى التوجه للتبويبات المختلفة للبدء بالتسجيل.
          </p>
          <div className="flex flex-wrap gap-2 justify-center">
            <button onClick={() => setActiveTab('control')} className="bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg cursor-pointer transition-colors">الطلمبات العكرة</button>
            <button onClick={() => setActiveTab('wash')} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg cursor-pointer transition-colors">طلمبات الغسيل</button>
            <button onClick={() => setActiveTab('booster')} className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg cursor-pointer transition-colors">بوستر الكلور</button>
            <button onClick={() => setActiveTab('shifts')} className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg cursor-pointer transition-colors">الورديات</button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-5 shadow-2xs text-slate-900 print:bg-white print:border-none print:shadow-none print:p-0 font-sans" id="printableDailyReport">
          <PrintReportLayout
            docCode="WOLS-DLY-01"
            title="التقرير الشامل والبيان التشغيلي اليومي الموحد للمحطة"
            subtitle="سجل مدمج للمياه العكرة والمرشحة والغسيل والكلور والشبة ووحدات المعالجة خلال ٢٤ ساعة"
            stationName={stationName}
            reportDate={selectedDate}
            preparedBy={operator}
            logoUrl={logoUrl}
          >

          {/* Screen Official Logo & Header */}
          <div className="border-b-2 border-slate-200 pb-4 mb-4 print:hidden">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-white flex items-center justify-center shrink-0 border border-slate-200 p-0.5 shadow-2xs">
                  <img 
                    src={logoUrl} 
                    alt="شعار الشركة القابضة لمياه الشرب" 
                    className="w-full h-full object-contain rounded-lg"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black tracking-tight" dir="ltr">
                      <span className="wols-letter-w">W</span>
                      <span className="wols-letter-o">O</span>
                      <span className="wols-letter-l">L</span>
                      <span className="wols-letter-s">S</span>
                    </span>
                    <span className="text-[11px] font-extrabold text-emerald-700">نظام سجلات تشغيل محطات مياه الشرب</span>
                  </div>
                  <h2 className="text-base font-extrabold text-slate-900 mt-0.5">التقرير الشامل والبيان التشغيلي اليومي الموحد للمحطة</h2>
                  <p className="text-slate-500 text-[11px] font-medium mt-0.5">سجل مدمج لمعطيات المياه العكرة، المرشحة، الغسيل، الكلور، الشبة، والمناوبات خلال ٢٤ ساعة</p>
                </div>
              </div>

              <div className="text-right md:text-left text-xs bg-emerald-600 text-white border border-emerald-700 rounded-xl px-3.5 py-2.5 shadow-2xs">
                <p className="font-bold text-emerald-50">المحطة / الرافع: <span className="text-white font-extrabold">{stationName || "غير محدد"}</span></p>
                <p className="font-semibold text-emerald-50 mt-0.5 tabular-nums">التاريخ: <span className="text-white font-bold font-mono">{selectedDate}</span></p>
                <p className="font-semibold text-emerald-50 mt-0.5">مدير المحطة (المسؤول): <span className="text-white font-bold">{operator || "غير محدد"}</span></p>
              </div>
            </div>
          </div>

          {/* KPI Cards across ALL services */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-5 print-grid-cols-6 print:gap-1.5 print:mb-2">
            {/* Produced raw water */}
            <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-2 border-t-sky-600 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-sky-800 print:border-t-2 print:border-t-sky-700 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-sky-600 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <Droplet className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">إنتاج العكر اليومي</span>
                <strong className="text-base font-black text-sky-950 block leading-tight tabular-nums">
                  {calculateDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10.5px] font-bold text-slate-700">م³</span>
                </strong>
              </div>
            </div>

            {/* Produced filtered water */}
            <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-2 print:border-emerald-900 print:border-t-[3px] print:border-t-emerald-700 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-emerald-600 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <Droplet className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">إنتاج المرشح اليومي</span>
                <strong className="text-base font-black text-emerald-900 block leading-tight tabular-nums">
                  {calculateFilteredDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10.5px] font-bold text-slate-700">م³</span>
                </strong>
              </div>
            </div>

            {/* Wash water volume */}
            <div className="bg-gradient-to-b from-cyan-50/85 via-white to-white border border-cyan-200 border-t-2 border-t-cyan-600 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-2 print:border-cyan-900 print:border-t-[3px] print:border-t-cyan-700 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-cyan-600 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <Clock className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">كمية مياه الغسيل</span>
                <strong className="text-base font-black text-cyan-900 block leading-tight tabular-nums">
                  {calculateWashDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10.5px] font-bold text-slate-700">م³</span>
                </strong>
              </div>
            </div>

            {/* Booster volume */}
            <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-2 print:border-amber-800 print:border-t-[3px] print:border-t-amber-600 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-amber-500 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <Gauge className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">كمية مياه الكلور</span>
                <strong className="text-base font-black text-amber-900 block leading-tight tabular-nums">
                  {calculateBoosterDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-[10.5px] font-bold text-slate-700">م³</span>
                </strong>
              </div>
            </div>

            {/* Total chlorine injected */}
            <div className="bg-gradient-to-b from-purple-50/85 via-white to-white border border-purple-200 border-t-2 border-t-purple-600 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-2 print:border-purple-900 print:border-t-[3px] print:border-t-purple-700 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-purple-600 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <Zap className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">الكلور المستهلك</span>
                <strong className="text-base font-black text-purple-900 block leading-tight tabular-nums">
                  {calculateTotalChlorineDoseToday().toLocaleString('ar-EG')} <span className="text-[10.5px] font-bold text-slate-700">كجم</span>
                </strong>
              </div>
            </div>

            {/* Total Downtime Hours */}
            <div className="bg-gradient-to-b from-rose-50/85 via-white to-white border border-rose-200 border-t-2 border-t-rose-600 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs print:rounded-none print:border-2 print:border-rose-900 print:border-t-[3px] print:border-t-rose-700 print:bg-none print:bg-transparent print:shadow-none print:p-2">
              <div className="bg-rose-600 text-white p-1.5 rounded-lg print:hidden shrink-0 shadow-2xs">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-slate-700 text-[10.5px] font-extrabold block mb-0.5">توقف المحطة / المعدات</span>
                <strong className="text-sm font-black text-rose-900 block leading-tight tabular-nums">
                  {calculateDailyDowntimeStats().stationOutageHours} <span className="text-[10.5px] font-bold text-slate-700">س محطة</span>
                </strong>
                <span className="text-[10.5px] font-bold text-slate-700 block mt-0.5 tabular-nums">
                  ({calculateDailyDowntimeStats().totalEquipmentDowntimeHours} س-معدة)
                </span>
              </div>
            </div>
          </div>

          {/* 0. Daily Shifts Schedule segment */}
          <div className="mb-4 border border-sky-200/80 border-t-[3px] border-t-sky-600 rounded-xl p-3 bg-gradient-to-b from-sky-50/40 via-white to-white print:rounded-none print:border-sky-900 print:border-t-2 print:border-t-sky-700 print:bg-none print:bg-transparent print:p-2 print:mb-2">
            <h3 className="text-xs font-extrabold text-sky-900 mb-2 flex items-center gap-1.5 border-b border-sky-200/70 pb-1 print:border-sky-700 print:mb-1.5">
              <Users className="w-3.5 h-3.5 text-sky-700 print:hidden" />
              طاقم التشغيل والورديات المعين لليوم
            </h3>
            {dayShift ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 print-grid-cols-3 text-center">
                <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-2 border-t-sky-600 rounded-lg p-2 print:rounded-none print:border-sky-800 print:border-t-2 print:bg-none print:bg-transparent print:p-1.5">
                  <div className="flex justify-center items-center gap-1 text-[11px] font-extrabold text-sky-900 mb-0.5">
                    <Sun className="w-3.5 h-3.5 text-sky-700 print:hidden" />
                    <span>الوردية الأولى (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-slate-900 font-bold">{dayShift.morning || '—'}</p>
                </div>
                <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-lg p-2 print:rounded-none print:border-emerald-800 print:border-t-2 print:bg-none print:bg-transparent print:p-1.5">
                  <div className="flex justify-center items-center gap-1 text-[11px] font-extrabold text-emerald-900 mb-0.5">
                    <Coffee className="w-3.5 h-3.5 text-emerald-700 print:hidden" />
                    <span>الوردية الثانية (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-slate-900 font-bold">{dayShift.afternoon || '—'}</p>
                </div>
                <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-lg p-2 print:rounded-none print:border-amber-700 print:border-t-2 print:bg-none print:bg-transparent print:p-1.5">
                  <div className="flex justify-center items-center gap-1 text-[11px] font-extrabold text-amber-900 mb-0.5">
                    <Moon className="w-3.5 h-3.5 text-amber-700 print:hidden" />
                    <span>الوردية الثالثة (٢٤ ساعة)</span>
                  </div>
                  <p className="text-xs text-slate-900 font-bold">{dayShift.night || '—'}</p>
                </div>
              </div>
            ) : (
              <p className="text-slate-500 text-xs text-center py-2 italic">لم يتم تعيين جدول الورديات المعتمد لهذا اليوم.</p>
            )}
          </div>

          {/* 0.1 Downtime Hours & Categorization Section Card */}
          {(() => {
            const downtimeStats = calculateDailyDowntimeStats();
            return (
              <div className="mb-5 border border-rose-200/80 border-t-[3px] border-t-rose-600 rounded-xl p-3.5 bg-gradient-to-b from-rose-50/35 via-white to-white print:rounded-none print:border-rose-800 print:border-t-2 print:border-t-rose-700 print:bg-none print:bg-transparent print:p-2 print:mb-2 page-break-inside-avoid">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 border-b border-rose-200/70 pb-2 print:border-rose-700 print:mb-1.5 print:pb-1">
                  <h3 className="text-xs font-extrabold text-rose-800 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-700 print:hidden" />
                    بطاقة وسجل ساعات التوقف وتصنيف الأسباب (Daily Downtime &amp; Categorization)
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono font-bold tabular-nums">
                    <span className="bg-red-50 border border-red-200 text-red-800 px-2 py-0.5 rounded-md print:rounded-none print:border-rose-700 print:bg-transparent">
                      توقف المحطة الكامل: <strong>{downtimeStats.stationOutageHours} / 24 ساعة</strong>
                    </span>
                    <span className="bg-amber-50 border border-amber-200 text-amber-800 px-2 py-0.5 rounded-md print:rounded-none print:border-amber-700 print:bg-transparent">
                      إجمالي توقف المعدات: <strong>{downtimeStats.totalEquipmentDowntimeHours} ساعة-معدة</strong>
                    </span>
                    <span className="bg-white border border-slate-200 text-slate-800 px-2 py-0.5 rounded-md print:rounded-none print:border-slate-500 print:bg-transparent">
                      الوقائع والوقفات: <strong>{downtimeStats.stopEventsCount} وقائع</strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5 print-grid-cols-5 mb-2.5">
                  {downtimeStats.categories.map((cat) => {
                    const cardTone =
                      cat.id === 'power'
                        ? 'bg-gradient-to-b from-amber-50/85 via-white to-white border-amber-200 border-t-amber-500 print:border-amber-700'
                        : cat.id === 'maintenance'
                        ? 'bg-gradient-to-b from-rose-50/85 via-white to-white border-rose-200 border-t-rose-600 print:border-rose-700'
                        : cat.id === 'backwash'
                        ? 'bg-gradient-to-b from-sky-50/85 via-white to-white border-sky-200 border-t-sky-600 print:border-sky-700'
                        : cat.id === 'lowWater'
                        ? 'bg-gradient-to-b from-blue-50/85 via-white to-white border-blue-200 border-t-blue-600 print:border-blue-700'
                        : 'bg-gradient-to-b from-emerald-50/85 via-white to-white border-emerald-200 border-t-emerald-600 print:border-emerald-700';

                    return (
                      <div key={cat.id} className={`${cardTone} border border-t-2 rounded-lg p-2.5 shadow-2xs print:rounded-none print:bg-none print:bg-transparent print:shadow-none flex flex-col justify-between`}>
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1.5">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border print:rounded-none print:bg-transparent tabular-nums ${cat.badgeClass}`}>
                              {cat.eqHours} ساعة-معدة
                            </span>
                            <span className="text-[10px] font-mono font-bold text-slate-700 tabular-nums">
                              {cat.percentage}%
                            </span>
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-0.5 tabular-nums">
                            متوسط: {cat.avgHours} ساعة / معدة
                          </div>
                          <h4 className="text-xs font-extrabold text-slate-900 mb-1 leading-snug">
                            {cat.name}
                          </h4>
                          <p className="text-[10px] text-slate-600 leading-relaxed mb-2 print:mb-0">
                            {cat.desc}
                          </p>
                        </div>

                        <div className="print:hidden">
                          <div className="w-full bg-white rounded-full h-1.5 overflow-hidden border border-slate-200">
                            <div 
                              className={`h-full rounded-full ${cat.bgProgress} transition-all duration-500`} 
                              style={{ width: `${Math.max(2, cat.percentage)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-700 bg-white border border-rose-200/70 rounded-lg p-2 mt-1 leading-relaxed print:rounded-none print:border-slate-300 print:bg-transparent">
                  <strong className="text-rose-800">توضيح هندسي للفرق في الحسابات:</strong> تُحسب توقفات المعدات بوحدة <strong>(ساعة-معدة / Equipment-Hours)</strong> التراكمية لكافة الطلمبات والمعدات في المحطة (عدد {downtimeStats.totalPumpCount} طلمبة × 24 ساعة = {downtimeStats.totalPumpCount * 24} ساعة-معدة كحد أقصى)؛ ولذلك يُسجل التناوب الاحتياطي مجموع ساعات إراحة وتجهيز الطلمبات الاحتياطية طوال اليوم (بمتوسط {downtimeStats.avgDowntimeHoursPerPump} ساعة لكل طلمبة)، بينما <strong className="text-rose-800">ساعات توقف المحطة بالكامل عن ضخ المياه لا تتجاوز 24 ساعة يومياً</strong>.
                </p>
              </div>
            );
          })()}

          {/* 1. RAW WATER PUMPS SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-sky-900 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-2.5 border-b-2 border-sky-800 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-sky-950 flex items-center gap-1.5">
                <Droplet className="w-3.5 h-3.5 text-sky-700 print:hidden" />
                {isMahallaAbuAliStation(stationName) 
                  ? 'أولاً: منظومة طلمبات عكرة مأخذ النيل (Mahalla Abu Ali Nile Intake)' 
                  : 'أولاً: منظومة الطلمبات المأخذ العكر (Raw Water Pumps)'}
              </h3>
              <span className="text-[11px] font-bold text-slate-700">طاقة التغذية والجهد الرئيسي للمحطة</span>
            </div>

            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-sky-900 mb-1.5">
                {isMahallaAbuAliStation(stationName)
                  ? '١. بيان كفاءة وتشغيل طلمبات عكرة مأخذ النيل'
                  : '١. بيان كفاءة وتشغيل الطلمبات العكرة'}
              </h4>
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11.5px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-2 px-2.5 text-right border-l border-slate-300">اسم الطلمبة</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">التصرف (لتر/ث)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الضغط (بار)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الأمبير المقدر (A)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">عدد مرات البدء</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الحجم المنتج اليوم (م³)</th>
                      <th className="py-2 px-2.5">معدل الاستغلال</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {pumps.map(p => {
                      const mins = getPumpDailyTotalActiveMinutes(p.id);
                      const starts = getPumpDailyStartsCount(p.id);
                      const vol = calculatePumpDailyVolume(p.id);
                      const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                      return (
                        <tr key={p.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                          <td className="py-1.5 px-2.5 text-right font-extrabold text-sky-950 border-l border-slate-300">{p.name}</td>
                          <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.discharge ?? '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.pressure ?? '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.amperage ?? '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-800 border-l border-slate-300">{starts}</td>
                          <td className="py-1.5 px-2.5 font-extrabold text-emerald-800 border-l border-slate-300">{formatMinutesToArabic(mins)}</td>
                          <td className="py-1.5 px-2.5 font-mono font-extrabold text-sky-900 border-l border-slate-300">{vol.toLocaleString('ar-EG')} م³</td>
                          <td className="py-1.5 px-2.5 font-mono font-extrabold text-indigo-800">{rate}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-sky-900 mb-1.5">٢. سجل القراءات والضغوط الساعي للطلمبات العكرة (٢٤ ساعة)</h4>
              {dailySheet ? (
                <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none max-h-[280px] overflow-y-auto print:max-h-none">
                  <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-sky-100 print:bg-transparent z-10">
                      <tr className="text-sky-950 border-b-2 border-sky-800 font-black">
                        <th className="py-1.5 px-2 border-l border-slate-300">الساعة</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">التصرف الكلي (ل/ث)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">الجهد (فولت)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 1</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 2</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 3</th>
                        {pumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-l border-slate-300">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300 font-semibold">
                      {dailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-sky-50/40 print:bg-white text-slate-900">
                          <td className="py-1 px-2 font-extrabold bg-slate-100/80 print:bg-transparent text-sky-950 border-l border-slate-300">{row.hourLabel}</td>
                          <td className="py-1 px-2 font-mono text-sky-900 font-extrabold border-l border-slate-300">{getRowTotalFlow(row)}</td>
                          <td className="py-1 px-2 font-mono text-amber-900 font-bold border-l border-slate-300">{row.voltage || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase1 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase2 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase3 || '—'}</td>
                          {pumps.map(p => {
                            const disp = getPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1 px-2 font-mono border-l border-slate-300 ${disp.wasRunning ? 'text-emerald-800 bg-emerald-50/80 font-extrabold print:bg-transparent' : 'text-slate-600'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1 px-2 text-right truncate max-w-[120px] text-slate-800" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-slate-600 font-bold text-xs italic">لا تتوفر قراءات مسجلة للطلمبات العكرة لليوم الحالي.</p>
              )}
            </div>
          </div>

          {/* 1.5. FILTERED WATER PUMPS SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-emerald-900 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-2.5 border-b-2 border-emerald-700 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-emerald-900 flex items-center gap-1.5">
                <Droplet className="w-3.5 h-3.5 text-emerald-700 print:hidden" />
                ثانياً: منظومة الطلمبات المرشحة (Filtered Water Pumps)
              </h3>
              <span className="text-[11px] font-bold text-slate-700">طاقة ضخ المياه المرشحة للمستهلكين والشبكة</span>
            </div>

            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-emerald-900 mb-1.5">١. بيان كفاءة وتشغيل الطلمبات المرشحة</h4>
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11.5px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-2 px-2.5 text-right border-l border-slate-300">اسم الطلمبة</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">التصرف (لتر/ث)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الضغط (بار)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الأمبير المقدر (A)</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">عدد مرات البدء</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">إجمالي ساعات التشغيل</th>
                      <th className="py-2 px-2.5 border-l border-slate-300">الحجم المنتج اليوم (م³)</th>
                      <th className="py-2 px-2.5">معدل الاستغلال</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {filteredPumps.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-3 text-xs font-bold text-slate-600">لا تتوفر طلمبات مرشحة معرفة حالياً.</td>
                      </tr>
                    ) : (
                      filteredPumps.map(p => {
                        const mins = getFilteredPumpDailyTotalActiveMinutes(p.id);
                        const starts = getFilteredPumpDailyStartsCount(p.id);
                        const vol = calculateFilteredPumpDailyVolume(p.id);
                        const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                        return (
                          <tr key={p.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                            <td className="py-1.5 px-2.5 text-right font-extrabold text-emerald-950 border-l border-slate-300">{p.name}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.discharge ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.pressure ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.amperage ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-800 border-l border-slate-300">{starts}</td>
                            <td className="py-1.5 px-2.5 font-extrabold text-emerald-800 border-l border-slate-300">{formatMinutesToArabic(mins)}</td>
                            <td className="py-1.5 px-2.5 font-mono font-extrabold text-sky-900 border-l border-slate-300">{vol.toLocaleString('ar-EG')} م³</td>
                            <td className="py-1.5 px-2.5 font-mono font-extrabold text-indigo-800">{rate}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-emerald-900 mb-1.5">٢. سجل القراءات والضغوط الساعي للطلمبات المرشحة (٢٤ ساعة)</h4>
              {filteredDailySheet ? (
                <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none max-h-[280px] overflow-y-auto print:max-h-none">
                  <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-sky-100 print:bg-transparent z-10">
                      <tr className="text-sky-950 border-b-2 border-sky-800 font-black">
                        <th className="py-1.5 px-2 border-l border-slate-300">الساعة</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">التصرف الكلي (ل/ث)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">الجهد (فولت)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 1</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 2</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 3</th>
                        {filteredPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-l border-slate-300">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300 font-semibold">
                      {filteredDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-sky-50/40 print:bg-white text-slate-900">
                          <td className="py-1 px-2 font-extrabold bg-slate-100/80 print:bg-transparent text-sky-950 border-l border-slate-300">{row.hourLabel}</td>
                          <td className="py-1 px-2 font-mono text-emerald-800 font-extrabold border-l border-slate-300">{getFilteredRowTotalFlow(row)}</td>
                          <td className="py-1 px-2 font-mono text-amber-900 font-bold border-l border-slate-300">{row.voltage || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase1 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase2 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase3 || '—'}</td>
                          {filteredPumps.map(p => {
                            const disp = getFilteredPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1 px-2 font-mono border-l border-slate-300 ${disp.wasRunning ? 'text-emerald-800 bg-emerald-50/80 font-extrabold print:bg-transparent' : 'text-slate-600'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1 px-2 text-right truncate max-w-[120px] text-slate-800" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-slate-600 font-bold text-xs italic">لا تتوفر قراءات مسجلة للطلمبات المرشحة لليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 2. WASH PUMPS & BLOWERS SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-cyan-900 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-3 border-b-2 border-cyan-700 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-cyan-900 flex items-center gap-1.5">
                <Zap className="w-4 h-4 print:hidden" />
                ثالثاً: منظومة طلمبات غسيل المرشحات والبلاورات (Wash Pumps &amp; Blowers)
              </h3>
              <span className="text-[11px] font-bold text-slate-700">مياه غسيل المرشحات الرملية والمطهرات</span>
            </div>

            {/* Performance table */}
            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-cyan-900 mb-1.5">١. بيان كفاءة وتشغيل طلمبات الغسيل والبلاورات</h4>
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11.5px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-1.5 px-2.5 text-right border-l border-slate-300">اسم المعدة</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">التصرف (لتر/ث)</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">الضغط (بار)</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">الأمبير المقدر (A)</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">عدد مرات البدء</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">إجمالي ساعات التشغيل</th>
                      <th className="py-1.5 px-2.5">معدل الاستغلال اليومي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {washPumps.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-2.5 text-xs font-bold text-slate-600">لا تتوفر طلمبات غسيل معرفة حالياً.</td>
                      </tr>
                    ) : (
                      washPumps.map(p => {
                        const mins = getWashPumpDailyTotalActiveMinutes(p.id);
                        const starts = getWashPumpDailyStartsCount(p.id);
                        const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                        return (
                          <tr key={p.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                            <td className="py-1.5 px-2.5 text-right font-black text-cyan-950 border-l border-slate-300">{p.name}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.discharge ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.pressure ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.amperage ?? '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-800 border-l border-slate-300">{starts}</td>
                            <td className="py-1.5 px-2.5 font-extrabold text-emerald-800 border-l border-slate-300">{formatMinutesToArabic(mins)}</td>
                            <td className="py-1.5 px-2.5 font-mono font-extrabold text-indigo-800">{rate}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 24-Hour Logs Grid for Wash Pumps */}
            <div>
              <h4 className="text-xs font-extrabold text-cyan-900 mb-1.5">٢. سجل القراءات والضغوط الساعي لمنظومة الغسيل (٢٤ ساعة)</h4>
              {washDailySheet ? (
                <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none max-h-[280px] overflow-y-auto print:max-h-none">
                  <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-sky-100 print:bg-transparent z-10">
                      <tr className="text-sky-950 border-b-2 border-sky-800 font-black">
                        <th className="py-1.5 px-2 border-l border-slate-300">الساعة</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">استهلاك الغسيل (ل/ث)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">الجهد (فولت)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 1</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 2</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 3</th>
                        {washPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-l border-slate-300">{p.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300 font-semibold text-slate-900">
                      {washDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-sky-50/40 print:bg-white">
                          <td className="py-1 px-2 font-black bg-slate-100/80 print:bg-transparent text-sky-950 border-l border-slate-300">{row.hourLabel}</td>
                          <td className="py-1 px-2 font-mono text-cyan-900 font-extrabold border-l border-slate-300">{getWashRowTotalFlow(row)}</td>
                          <td className="py-1 px-2 font-mono text-amber-900 font-bold border-l border-slate-300">{row.voltage || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase1 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase2 || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase3 || '—'}</td>
                          {washPumps.map(p => {
                            const disp = getWashPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1 px-2 font-mono border-l border-slate-300 ${disp.wasRunning ? 'text-emerald-800 bg-emerald-50/80 font-extrabold print:bg-transparent' : 'text-slate-600'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث | ${disp.amps} A` : 'متوقفة'}
                              </td>
                            );
                          })}
                          <td className="py-1 px-2 text-right truncate max-w-[120px] text-slate-800" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-slate-600 font-bold text-xs">لا تتوفر قراءات مسجلة لمنظومة الغسيل لليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 3. BOOSTER CHLORINE PUMPS & INJECTORS SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-amber-800 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-3 border-b-2 border-amber-700 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-amber-900 flex items-center gap-1.5">
                <Gauge className="w-4 h-4 print:hidden" />
                رابعاً: منظومة حقن الكلور وطلمبات بوستر المروق (Booster Pumps &amp; Injectors)
              </h3>
              <span className="text-[11px] font-bold text-slate-700">مستوى ضخ وتطهير وتعديل جرعات الكلور</span>
            </div>

            {/* Performance table */}
            <div className="mb-3">
              <h4 className="text-xs font-extrabold text-amber-900 mb-1.5">١. بيان كفاءة وتشغيل بوستر الكلور وأجهزة الحقن</h4>
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11.5px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-1.5 px-2.5 text-right border-l border-slate-300">اسم الجهاز/المعدة</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">النوع</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">الجرعة / الأمبير المقدر</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">عدد مرات البدء</th>
                      <th className="py-1.5 px-2.5 border-l border-slate-300">إجمالي ساعات التشغيل</th>
                      <th className="py-1.5 px-2.5">معدل الاستغلال اليومي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {boosterPumps.length === 0 && boosterInjectors.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-2.5 text-xs font-bold text-slate-600">لا تتوفر معدات حقن أو بوستر معرفة حالياً.</td>
                      </tr>
                    ) : (
                      <>
                        {boosterPumps.map(p => {
                          const mins = getBoosterPumpDailyTotalActiveMinutes(p.id);
                          const starts = getBoosterPumpDailyStartsCount(p.id);
                          const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                          return (
                            <tr key={p.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                              <td className="py-1.5 px-2.5 text-right font-black text-sky-950 border-l border-slate-300">{p.name}</td>
                              <td className="py-1.5 px-2.5 text-sky-800 font-extrabold border-l border-slate-300">طلمبة بوستر</td>
                              <td className="py-1.5 px-2.5 font-mono font-bold border-l border-slate-300">{p.amperage ? `${p.amperage} A` : '—'}</td>
                              <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-800 border-l border-slate-300">{starts}</td>
                              <td className="py-1.5 px-2.5 font-extrabold text-emerald-800 border-l border-slate-300">{formatMinutesToArabic(mins)}</td>
                              <td className="py-1.5 px-2.5 font-mono font-extrabold text-indigo-800">{rate}%</td>
                            </tr>
                          );
                        })}
                        {boosterInjectors.map(inj => {
                          const mins = getInjectorDailyTotalActiveMinutes(inj.id);
                          const starts = getInjectorDailyStartsCount(inj.id);
                          const rate = Math.min(100, Math.round((mins / (24 * 60)) * 100));
                          return (
                            <tr key={inj.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                              <td className="py-1.5 px-2.5 text-right font-black text-purple-950 border-l border-slate-300">{inj.name}</td>
                              <td className="py-1.5 px-2.5 text-rose-800 font-extrabold border-l border-slate-300">جهاز حقن كلور</td>
                              <td className="py-1.5 px-2.5 font-mono text-purple-800 font-extrabold border-l border-slate-300">{inj.dose ? `${inj.dose} كجم/س` : '—'}</td>
                              <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-800 border-l border-slate-300">{starts}</td>
                              <td className="py-1.5 px-2.5 font-extrabold text-emerald-800 border-l border-slate-300">{formatMinutesToArabic(mins)}</td>
                              <td className="py-1.5 px-2.5 font-mono font-extrabold text-indigo-800">{rate}%</td>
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
            <div>
              <h4 className="text-xs font-extrabold text-amber-900 mb-1.5">٢. سجل القراءات والجرعات الساعي لبوستر الكلور وأجهزة الحقن (٢٤ ساعة)</h4>
              {boosterDailySheet ? (
                <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none max-h-[280px] overflow-y-auto print:max-h-none">
                  <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-sky-100 print:bg-transparent z-10">
                      <tr className="text-sky-950 border-b-2 border-sky-800 font-black">
                        <th className="py-1.5 px-2 border-l border-slate-300">الساعة</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">استهلاك بوستر (ل/ث)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">الجهد (فولت)</th>
                        <th className="py-1.5 px-2 border-l border-slate-300">أمبير فازة 1</th>
                        {boosterPumps.map(p => (
                          <th key={p.id} className="py-1.5 px-2 border-l border-slate-300">{p.name}</th>
                        ))}
                        {boosterInjectors.map(inj => (
                          <th key={inj.id} className="py-1.5 px-2 border-l border-slate-300 text-rose-800">{inj.name}</th>
                        ))}
                        <th className="py-1.5 px-2">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300 font-semibold text-slate-900">
                      {boosterDailySheet.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-sky-50/40 print:bg-white">
                          <td className="py-1 px-2 font-black bg-slate-100/80 print:bg-transparent text-sky-950 border-l border-slate-300">{row.hourLabel}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 font-extrabold border-l border-slate-300">{getBoosterRowTotalFlow(row)}</td>
                          <td className="py-1 px-2 font-mono text-amber-900 font-bold border-l border-slate-300">{row.voltage || '—'}</td>
                          <td className="py-1 px-2 font-mono text-amber-800 border-l border-slate-300">{row.ampPhase1 || '—'}</td>
                          {boosterPumps.map(p => {
                            const disp = getBoosterPumpDisplayValues(row, p);
                            return (
                              <td key={p.id} className={`py-1 px-2 font-mono border-l border-slate-300 ${disp.wasRunning ? 'text-emerald-800 bg-emerald-50/80 font-extrabold print:bg-transparent' : 'text-slate-600'}`}>
                                {disp.wasRunning ? `${disp.flow} ل/ث` : 'متوقفة'}
                              </td>
                            );
                          })}
                          {boosterInjectors.map(inj => {
                            const disp = getInjectorDisplayValues(row, inj);
                            return (
                              <td key={inj.id} className={`py-1 px-2 font-mono border-l border-slate-300 ${disp.wasRunning ? 'text-rose-800 bg-red-50/80 font-extrabold print:bg-transparent' : 'text-slate-600'}`}>
                                {disp.wasRunning ? `${disp.dose} كجم/س` : 'متوقف'}
                              </td>
                            );
                          })}
                          <td className="py-1 px-2 text-right truncate max-w-[120px] text-slate-800" title={row.notes}>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-slate-600 font-bold text-xs">لا تتوفر قراءات مسجلة لبوستر الكلور لمنظومة اليوم الحالي.</p>
              )}
            </div>
          </div>


          {/* 3.5. TREATMENT UNITS STATUS & METRICS SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-sky-900 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-3 border-b-2 border-sky-800 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-sky-950 flex items-center gap-1.5">
                <Droplet className="w-4 h-4 print:hidden" />
                خامساً: بيان تشغيل وكفاءة وحدات المعالجة والترشيح (الفلاتر والمروبات)
              </h3>
              <span className="text-[11px] font-bold text-slate-700">متابعة العكارة، الفقد، معدلات الترشيح وجرعات الشبة</span>
            </div>

            {/* Treatment Units KPI Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3 print-grid-cols-4 print:gap-1.5 print:mb-2 tabular-nums">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-sky-900 print:border-t-[3px] print:border-t-sky-700 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">إجمالي الوحدات</p>
                <p className="text-sm font-black text-sky-900">{treatmentUnits.length}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-emerald-900 print:border-t-[3px] print:border-t-emerald-700 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">في الخدمة (نشط)</p>
                <p className="text-sm font-black text-emerald-800">{treatmentUnits.filter(u => u.status === 'active').length}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-amber-800 print:border-t-[3px] print:border-t-amber-600 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">المرشحات (رملية/زلطية)</p>
                <p className="text-sm font-black text-amber-800">{treatmentUnits.filter(u => u.type === 'sand_filter' || u.type === 'gravel_filter').length}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-rose-800 print:border-t-[3px] print:border-t-rose-600 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">المروبات (مستطيلة)</p>
                <p className="text-sm font-black text-rose-800">{treatmentUnits.filter(u => u.type === 'clarifier' || u.type === 'clarifier_rect').length}</p>
              </div>
            </div>

            {/* Treatment Units Status Table */}
            <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none mb-4">
              <table className="w-full text-[11.5px] text-center border-collapse tabular-nums">
                <thead>
                  <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black font-sans">
                    <th className="py-1.5 px-2.5 text-right border-l border-slate-300">اسم الوحدة</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-300">النوع</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-300">الحالة التشغيلية</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-300">عكارة الدخول (NTU)</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-300">عكارة الخروج (NTU)</th>
                    <th className="py-1.5 px-2.5">المعاملات التشغيلية المخصصة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {treatmentUnits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-2.5 text-xs font-bold text-slate-600">لا تتوفر وحدات معالجة معرّفة حالياً في المحطة.</td>
                    </tr>
                  ) : (
                    treatmentUnits.map(unit => {
                      const isFilter = unit.type === 'sand_filter' || unit.type === 'gravel_filter';
                      return (
                        <tr key={unit.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950 font-semibold font-sans">
                          <td className="py-1.5 px-2.5 text-right font-black text-sky-950 border-l border-slate-300">
                            <div className="flex items-center gap-1.5">
                              <span>{unit.name}</span>
                              {unit.status === 'backwashing' && (
                                <span className="text-[10px] bg-sky-100 text-sky-900 border border-sky-300 px-1.5 py-0.5 rounded-md font-bold print:border-sky-800 print:bg-transparent">
                                  يغسل الآن
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 text-center text-slate-800 border-l border-slate-300">
                            {unit.type === 'sand_filter' && 'مرشح رملي'}
                            {unit.type === 'gravel_filter' && 'مرشح زلطي'}
                            {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && 'مروب مستطيل'}
                          </td>
                          <td className="py-1.5 px-2.5 text-center border-l border-slate-300">
                            <div className="flex flex-col items-center gap-1">
                              <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold border ${
                                unit.status === 'active' ? 'bg-emerald-50 text-emerald-800 border-emerald-200 print:border-0 print:bg-transparent' :
                                unit.status === 'backwashing' ? 'bg-sky-50 text-sky-800 border-sky-200 print:border-0 print:bg-transparent' :
                                unit.status === 'maintenance' ? 'bg-amber-50 text-amber-800 border-amber-200 print:border-0 print:bg-transparent' :
                                'bg-red-50 text-rose-800 border-red-200 print:border-0 print:bg-transparent'
                              }`}>
                                {unit.status === 'active' && 'في الخدمة (نشط)'}
                                {unit.status === 'backwashing' && 'تحت الغسيل العكسي'}
                                {unit.status === 'maintenance' && 'أعمال صيانة'}
                                {unit.status === 'out_of_service' && 'خارج الخدمة'}
                              </span>

                              {unit.status === 'backwashing' && (unit.backwashStartTime || unit.backwashEndTime || unit.backwashNotes) && (
                                <div className="text-[10px] text-slate-700 font-bold flex flex-col gap-0.5 max-w-[160px] leading-tight">
                                  {(unit.backwashStartTime || unit.backwashEndTime) && (
                                    <span className="font-mono">{unit.backwashStartTime ?? '—'} إلى {unit.backwashEndTime ?? '—'}</span>
                                  )}
                                  {unit.backwashNotes && (
                                    <span className="text-sky-800 font-extrabold">{unit.backwashNotes}</span>
                                  )}
                                </div>
                              )}

                              {unit.status === 'maintenance' && unit.maintenanceNotes && (
                                <div className="text-[10px] text-amber-800 font-extrabold max-w-[160px] leading-tight" title={unit.maintenanceNotes}>
                                  {unit.maintenanceNotes}
                                </div>
                              )}

                              {unit.status === 'out_of_service' && unit.stopNotes && (
                                <div className="text-[10px] text-rose-800 font-extrabold max-w-[160px] leading-tight" title={unit.stopNotes}>
                                  {unit.stopNotes}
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
                                <td className="py-1.5 px-2.5 font-mono text-center text-amber-900 font-extrabold border-l border-slate-300">
                                  {displayTurbIn} {unit.turbidityIn === null || unit.turbidityIn === undefined ? <span className="text-[9.5px] text-sky-800 font-bold block font-sans">تلقائي</span> : null}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono text-center text-emerald-800 font-black border-l border-slate-300">
                                  {displayTurbOut} {unit.turbidityOut === null || unit.turbidityOut === undefined ? <span className="text-[9.5px] text-sky-800 font-bold block font-sans">تلقائي</span> : null}
                                </td>
                                <td className="py-1.5 px-2.5 text-center">
                                  {isFilter ? (
                                    <div className="flex justify-center gap-2.5 font-mono text-[10.5px]">
                                      <span>فقد الشحنة: <strong className="text-amber-800">{unit.lossOfHead ?? getDynamicLossOfHead(unit)}</strong> م</span>
                                      <span className="text-slate-400">|</span>
                                      <span>معدل الترشيح: <strong className="text-sky-800">{unit.filtrationRate ?? '—'}</strong> م/س</span>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-0.5 items-center justify-center font-mono text-[10.5px]">
                                      <div className="flex justify-center gap-2.5">
                                        <span>جرعة الشبة: <strong className="text-rose-800">{displayAlum}</strong> PPM</span>
                                        <span className="text-slate-400">|</span>
                                        <span>تطهير ونزح: <strong className="text-sky-800">{unit.sludgeBlowdown ? 'نشط' : 'مغلق'}</strong></span>
                                      </div>
                                      {(unit.purgeStartTime || unit.purgeEndTime) && (
                                        <div className="text-[10px] text-amber-800 font-bold">
                                          النزح: {unit.purgeStartTime ?? '—'} إلى {unit.purgeEndTime ?? '—'} (غلق المحابس)
                                        </div>
                                      )}
                                      {(unit.purgeSludgeVolume !== undefined && unit.purgeSludgeVolume !== null) ? (
                                        <div className="text-emerald-800 font-black mt-0.5">
                                          كمية نزح الروبة: <strong>{unit.purgeSludgeVolume}</strong> م³
                                        </div>
                                      ) : (unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null) ? (
                                        <div className="text-emerald-800 font-black mt-0.5">
                                          كمية نزح الرواسب (محسوبة): <strong>{unit.calculatedSludgeWet}</strong> م³/يوم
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
            <div className="bg-slate-50 border border-slate-300 rounded-xl p-3 print:rounded-none print:border-2 print:border-sky-900 print:bg-transparent">
              <h4 className="text-xs font-black text-sky-950 mb-2.5 flex items-center gap-1.5">
                <Waves className="w-4 h-4 text-sky-700 print:hidden" />
                ٢. بيان وتوقيتات المرشح الجاري غسيله وسجل الغسيل العكسي للمرشحات
              </h4>

              {(() => {
                const filters = treatmentUnits.filter(u => u.type === 'sand_filter' || u.type === 'gravel_filter');
                const currentlyWashing = filters.find(u => u.status === 'backwashing');

                return (
                  <div className="space-y-2.5">
                    {/* Active Backwash Banner */}
                    {currentlyWashing ? (
                      <div className="bg-sky-50 border border-sky-300 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-sky-950 print:rounded-none print:bg-transparent print:border-2 print:border-sky-900">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-sky-600 print:hidden"></span>
                          <span>المرشح الجاري غسيله الآن: <strong className="text-sky-900 text-sm font-black underline">{currentlyWashing.name}</strong></span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
                          <span>توقيت البدء: <strong className="text-emerald-800">{currentlyWashing.backwashStartTime || 'الآن'}</strong></span>
                          <span>التوقيت المتوقع للانتهاء: <strong className="text-amber-800">{currentlyWashing.backwashEndTime || '—'}</strong></span>
                          {currentlyWashing.backwashBlowerName && <span>البلاور: <strong className="text-sky-900">{currentlyWashing.backwashBlowerName}</strong></span>}
                          {currentlyWashing.backwashWashPumpName && <span>طلمبة الغسيل: <strong className="text-sky-900">{currentlyWashing.backwashWashPumpName}</strong></span>}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-white border border-slate-300 rounded-lg p-2 text-center text-xs text-slate-700 print:rounded-none print:border-slate-500 font-bold">
                        لا يوجد مرشح تحت الغسيل العكسي حالياً (جميع المرشحات في وضع الخدمة أو الانتظار بالتناوب).
                      </div>
                    )}

                    {/* Filter Backwash History Table */}
                    <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 bg-white print:border-none">
                      <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                        <thead>
                          <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                            <th className="py-1.5 px-2.5 text-right border-l border-slate-300">اسم المرشح</th>
                            <th className="py-1.5 px-2.5 border-l border-slate-300">الحالة الحالية</th>
                            <th className="py-1.5 px-2.5 border-l border-slate-300">توقيت آخر غسلة</th>
                            <th className="py-1.5 px-2.5 border-l border-slate-300">عدد مرات الغسيل اليومية</th>
                            <th className="py-1.5 px-2.5 border-l border-slate-300">المعدات المخصصة للغسيل</th>
                            <th className="py-1.5 px-2.5">حجم مياه الغسيل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300">
                          {filters.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-2 font-bold text-slate-600">لا تتوفر مرشحات معرّفة.</td>
                            </tr>
                          ) : (
                            filters.map(filter => (
                              <tr key={filter.id} className="hover:bg-sky-50/40 print:bg-white text-slate-950">
                                <td className="py-1.5 px-2.5 text-right font-black text-xs text-sky-950 border-l border-slate-300">{filter.name}</td>
                                <td className="py-1.5 px-2.5 border-l border-slate-300">
                                  <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold border ${
                                    filter.status === 'backwashing'
                                      ? 'bg-sky-50 text-sky-800 border-sky-200 print:border-0 print:bg-transparent'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 print:border-0 print:bg-transparent'
                                  }`}>
                                    {filter.status === 'backwashing' ? 'جاري الغسيل الآن' : 'في الخدمة (نشط)'}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2.5 font-mono font-bold text-sky-900 border-l border-slate-300">
                                  {formatLastBackwashDateTime(filter.lastBackwashTime, filter.lastMaintenance, filter.backwashEndTime)}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono font-black text-amber-800 text-xs border-l border-slate-300">
                                  {filter.backwashCount || 0} مرات
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-800 font-bold border-l border-slate-300">
                                  {filter.backwashBlowerName || 'بلاور رقم 1'} + {filter.backwashWashPumpName || 'طلمبة غسيل رقم 1'}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono font-extrabold text-emerald-800">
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


          {/* 3.8. ALUM HOUSE SECTION */}
          <div className="mb-6 border-t-2 border-slate-300 pt-4 print:border-teal-900 print:mb-2.5 print:pt-2">
            <div className="flex items-center justify-between mb-3 border-b-2 border-teal-700 pb-1.5 print:mb-1.5 print:pb-1">
              <h3 className="text-[13px] font-black text-teal-900 flex items-center gap-1.5">
                <FlaskConical className="w-4 h-4 print:hidden" />
                سادساً: بيان منظومة عنبر الشبة والمحلول (Alum House)
              </h3>
              <span className="text-[11px] font-bold text-slate-700">طلمبات الحقن والرفع وأرصدة الشبة الخام والمحاليل</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3 print-grid-cols-4 print:gap-1.5 print:mb-2 tabular-nums">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-teal-900 print:border-t-[3px] print:border-t-teal-700 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">طلمبات حقن الشبة العاملة</p>
                <p className="text-sm font-black text-teal-800">
                  {alumDosingPumps.filter(p => p.status === 'running').length} / {alumDosingPumps.length}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-sky-900 print:border-t-[3px] print:border-t-sky-700 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">طلمبات رفع الشبة العاملة</p>
                <p className="text-sm font-black text-sky-900">
                  {alumLiftingPumps.filter(p => p.status === 'running').length} / {alumLiftingPumps.length}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-amber-800 print:border-t-[3px] print:border-t-amber-600 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">رصيد الشبة الخام</p>
                <p className="text-sm font-black text-amber-800">
                  {alumRawTanks.reduce((acc, t) => acc + (t.currentVolumeM3 || 0), 0).toFixed(1)} م³
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center print:rounded-none print:border-2 print:border-emerald-900 print:border-t-[3px] print:border-t-emerald-700 print:bg-transparent">
                <p className="text-[10.5px] font-extrabold text-slate-700 mb-0.5">محلول الشبة الجاهز</p>
                <p className="text-sm font-black text-emerald-800">
                  {alumSolutionTanks.reduce((acc, t) => acc + (t.currentLiters || 0), 0).toLocaleString('ar-EG')} لتر
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 print-grid-cols-2">
              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-1.5 px-2 text-right border-l border-slate-300">طلمبة الحقن / الرفع</th>
                      <th className="py-1.5 px-2 border-l border-slate-300">النوع</th>
                      <th className="py-1.5 px-2 border-l border-slate-300">الحالة</th>
                      <th className="py-1.5 px-2">المعدل / الضغط</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {alumDosingPumps.length === 0 && alumLiftingPumps.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-2 font-bold text-slate-600">لا تتوفر طلمبات شبة معرفة.</td>
                      </tr>
                    ) : (
                      <>
                        {alumDosingPumps.map(p => (
                          <tr key={p.id}>
                            <td className="py-1.5 px-2 text-right font-extrabold text-teal-950 border-l border-slate-300">{p.name}</td>
                            <td className="py-1.5 px-2 font-semibold text-slate-800 border-l border-slate-300">حقن شبة</td>
                            <td className={`py-1.5 px-2 font-extrabold border-l border-slate-300 ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تحقن' : 'متوقفة'}</td>
                            <td className="py-1.5 px-2 font-mono font-bold text-sky-900">{p.doseLh ?? 0} ل/س · {p.pressureBar ?? 0} بار</td>
                          </tr>
                        ))}
                        {alumLiftingPumps.map(p => (
                          <tr key={p.id}>
                            <td className="py-1.5 px-2 text-right font-extrabold text-sky-950 border-l border-slate-300">{p.name}</td>
                            <td className="py-1.5 px-2 font-semibold text-slate-800 border-l border-slate-300">رفع شبة</td>
                            <td className={`py-1.5 px-2 font-extrabold border-l border-slate-300 ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                            <td className="py-1.5 px-2 font-mono font-bold text-sky-900">{p.flowM3h ?? 0} م³/س · {p.pressureBar ?? 0} بار</td>
                          </tr>
                        ))}
                      </>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70 print:border-none">
                <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-sky-100/80 print:bg-transparent text-sky-950 border-b-2 border-sky-800 font-black">
                      <th className="py-1.5 px-2 text-right border-l border-slate-300">الخزان</th>
                      <th className="py-1.5 px-2 border-l border-slate-300">النوع</th>
                      <th className="py-1.5 px-2 border-l border-slate-300">الرصيد الحالي / السعة</th>
                      <th className="py-1.5 px-2">التركيز</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {alumRawTanks.length === 0 && alumSolutionTanks.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-2 font-bold text-slate-600">لا تتوفر خزانات شبة معرفة.</td>
                      </tr>
                    ) : (
                      <>
                        {alumRawTanks.map(t => (
                          <tr key={t.id}>
                            <td className="py-1.5 px-2 text-right font-extrabold text-amber-950 border-l border-slate-300">{t.name}</td>
                            <td className="py-1.5 px-2 font-semibold text-slate-800 border-l border-slate-300">شبة خام</td>
                            <td className="py-1.5 px-2 font-mono font-extrabold text-amber-900 border-l border-slate-300">{(t.currentVolumeM3 || 0).toFixed(1)} / {t.capacityM3 || 25} م³</td>
                            <td className="py-1.5 px-2 font-mono font-bold text-indigo-800">{t.concentrationPercent ?? 48}%</td>
                          </tr>
                        ))}
                        {alumSolutionTanks.map(t => (
                          <tr key={t.id}>
                            <td className="py-1.5 px-2 text-right font-extrabold text-emerald-950 border-l border-slate-300">{t.name}</td>
                            <td className="py-1.5 px-2 font-semibold text-slate-800 border-l border-slate-300">محلول ({t.mixerStatus === 'running' ? 'خلاط يعمل' : 'خلاط متوقف'})</td>
                            <td className="py-1.5 px-2 font-mono font-extrabold text-emerald-800 border-l border-slate-300">{(t.currentLiters || 0).toLocaleString('ar-EG')} / {(t.capacityLiters || 10000).toLocaleString('ar-EG')} لتر</td>
                            <td className="py-1.5 px-2 font-mono font-bold text-indigo-800">{t.concentrationPercent ?? 10}%</td>
                          </tr>
                        ))}
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 4. CONSOLIDATED GENERAL NOTES */}
          <div className="mb-6 border-t border-slate-200 pt-4 print:border-amber-700 print:mb-2 print:pt-2">
            <h3 className="text-xs font-black text-amber-800 mb-2.5 flex items-center gap-1.5 pb-1.5 border-b-2 border-slate-200 print:border-amber-600 print:mb-1.5 print:pb-1 font-sans">
              سابعاً: الملاحظات والوقائع الفنية المجمعة لجميع المنظومات (٢٤ ساعة)
            </h3>
            {getUnifiedNotesByHour().length === 0 ? (
              <p className="text-slate-500 text-xs py-1.5 text-center font-sans">لم يتم تدوين أي ملاحظات فنية في أي قسم خلال هذا اليوم.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 print-grid-cols-3">
                {getUnifiedNotesByHour().map((item, idx) => (
                  <div key={idx} className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 print:rounded-none print:bg-transparent print:border-sky-800 print:p-1.5 avoid-break">
                    <span className="text-[10px] font-black text-sky-800 bg-sky-100 border border-sky-200 print:rounded-none print:bg-transparent print:border-sky-700 px-2 py-0.5 rounded-md inline-block mb-1 font-mono tabular-nums">
                      الساعة: {item.hour}
                    </span>
                    <div className="space-y-1 text-xs text-slate-800 font-medium leading-relaxed font-sans">
                      {item.rawNote && (
                        <p><span className="font-extrabold text-sky-800">مأخذ عكر:</span> {item.rawNote}</p>
                      )}
                      {item.filteredNote && (
                        <p><span className="font-extrabold text-emerald-700">طلمبات مرشحة:</span> {item.filteredNote}</p>
                      )}
                      {item.washNote && (
                        <p><span className="font-extrabold text-cyan-700">غسيل:</span> {item.washNote}</p>
                      )}
                      {item.boosterNote && (
                        <p><span className="font-extrabold text-amber-700">بوستر وكلور:</span> {item.boosterNote}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>


          {/* 5. PRINTABLE OFFICIAL SIGNATURES BLOCK */}
          <PrintReportSignatures preparedBy={operator} />
          </PrintReportLayout>
        </div>
      )}
    </div>
  );
}
