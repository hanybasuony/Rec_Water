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
  Eye,
  Droplet,
  Flame,
  ShieldAlert,
  Scale,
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
  limit 
} from 'firebase/firestore';
import { db } from '../firebase';
import { Pump, PumpEvent, DailySheet, DailySheetRow, ChlorineInjector, ChlorineCylinder, UserPermissions } from '../types';
import { EditableCell } from './EditableCell';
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
    <div className={`flex items-center gap-[1.5px] bg-slate-900 border border-slate-700 rounded-md shadow-inner w-fit font-mono tabular-nums ${compact ? 'px-1.5 py-1 text-xs' : 'p-1.5 text-sm'}`} style={{ direction: 'ltr' }}>
      {intPart.padStart(5, '0').split('').map((char, idx) => (
        <span key={idx} className={`bg-slate-800 text-emerald-300 text-center font-extrabold rounded-sm border-r border-slate-700 ${compact ? 'w-[12px] text-[10px]' : 'w-[14px] text-[12px]'}`}>{char}</span>
      ))}
      <span className="text-slate-400 font-bold self-end pb-0.5 px-0.5">.</span>
      <span className={`bg-slate-800 text-rose-400 text-center font-extrabold rounded-sm ${compact ? 'w-[12px] text-[10px]' : 'w-[14px] text-[12px]'}`}>{decPart}</span>
      <span className={`text-slate-300 font-sans self-center pl-1 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[10px]'}`}>س</span>
    </div>
  );
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface BoosterChlorinePumpsTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function BoosterChlorinePumpsTab({ operator, stationName, setErrorMessage, selectedStationId, permissions, logoUrl, isEmbedded }: BoosterChlorinePumpsTabProps) {
  const canTogglePumps = permissions?.actions.togglePumps ?? true;
  const canAddDelete = permissions?.actions.addDeleteEquipment ?? true;
  const canEditSpecs = permissions?.actions.editEquipmentSpecs ?? true;
  const canEditSheets = permissions?.actions.editHourlySheets ?? true;
  const canExport = permissions?.actions.exportAndPrint ?? true;
  const canDeleteLogs = permissions?.actions.deleteLogs ?? true;
  const [boosterPumps, setBoosterPumps] = useState<Pump[]>([]);
  const [boosterInjectors, setBoosterInjectors] = useState<ChlorineInjector[]>([]);
  const [boosterEvents, setBoosterEvents] = useState<PumpEvent[]>([]);
  const [boosterDailySheet, setBoosterDailySheet] = useState<DailySheet | null>(null);
  const [selectedBoosterDate, setSelectedBoosterDate] = useState<string>(getTodayStr());
  
  const [boosterFilterPumpId, setBoosterFilterPumpId] = useState<string>('all');
  const [boosterSearchQuery, setBoosterSearchQuery] = useState<string>('');
  
  const [boosterStopPumpModal, setBoosterStopPumpModal] = useState<Pump | null>(null);
  const [boosterStopNote, setBoosterStopNote] = useState<string>('');
  const [boosterStopInjectorModal, setBoosterStopInjectorModal] = useState<ChlorineInjector | null>(null);
  const [boosterStopInjectorNote, setBoosterStopInjectorNote] = useState<string>('');
  const [boosterDeletePumpModal, setBoosterDeletePumpModal] = useState<{ id: string; name: string } | null>(null);
  const [boosterDeleteInjectorModal, setBoosterDeleteInjectorModal] = useState<{ id: string; name: string } | null>(null);
  const [boosterDeleteEventModal, setBoosterDeleteEventModal] = useState<string | null>(null);
  
  const [showAddBoosterPumpModal, setShowAddBoosterPumpModal] = useState<boolean>(false);
  const [newBoosterPumpName, setNewBoosterPumpName] = useState<string>('');
  const [newBoosterPumpDischarge, setNewBoosterPumpDischarge] = useState<string>('');
  const [newBoosterPumpPressure, setNewBoosterPumpPressure] = useState<string>('');
  const [newBoosterPumpAmperage, setNewBoosterPumpAmperage] = useState<string>('');

  const [showAddBoosterInjectorModal, setShowAddBoosterInjectorModal] = useState<boolean>(false);
  const [newBoosterInjectorName, setNewBoosterInjectorName] = useState<string>('');
  const [newBoosterInjectorDose, setNewBoosterInjectorDose] = useState<string>('');

  // Chlorine Cylinders State
  const [chlorineCylinders, setChlorineCylinders] = useState<ChlorineCylinder[]>([]);
  const [showAddCylinderModal, setShowAddCylinderModal] = useState<boolean>(false);
  const [newCylinderCode, setNewCylinderCode] = useState<string>('');
  const [newCylinderCapacity, setNewCylinderCapacity] = useState<string>('1000');
  const [newCylinderGasWeight, setNewCylinderGasWeight] = useState<string>('850');
  const [newCylinderStatus, setNewCylinderStatus] = useState<ChlorineCylinder['status']>('in_service');
  const [newCylinderPosition, setNewCylinderPosition] = useState<string>('قاعدة 1');
  const [deleteCylinderModal, setDeleteCylinderModal] = useState<{ id: string; code: string } | null>(null);

  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [tick, setTick] = useState<number>(0);

  // Live timer tick for active pumps
  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time listener for Booster Pumps
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'boosterPumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => {
        const orderA = (a as any).order ?? 0;
        const orderB = (b as any).order ?? 0;
        return orderA - orderB;
      });
      setBoosterPumps(list);

      if (snapshot.empty) {
        const seeds = ['طلمبة بوستر كلور 1', 'طلمبة بوستر كلور 2', 'طلمبة بوستر كلور 3'];
        seeds.forEach((name, idx) => {
          const pId = uid();
          setDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pId), {
            id: pId,
            name,
            status: 'stopped',
            currentStart: null,
            totalSeconds: 0,
            order: Date.now() + idx * 1000
          }).catch(err => {
            console.error("Error seeding default booster chlorine pumps:", err);
            setErrorMessage(`فشل إعداد طلمبات بوستر الكلور التلقائية: ${err.message || err}`);
          });
        });
      }
    }, (error) => {
      console.error("Booster pumps listener error:", error);
      setErrorMessage(`خطأ في جلب بيانات طلمبات بوستر الكلور: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Real-time listener for Chlorine Injectors
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'boosterInjectors'), (snapshot) => {
      const list: ChlorineInjector[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as ChlorineInjector);
      });
      list.sort((a, b) => {
        const orderA = (a as any).order ?? 0;
        const orderB = (b as any).order ?? 0;
        return orderA - orderB;
      });
      setBoosterInjectors(list);

      if (snapshot.empty) {
        const seeds = ['جهاز حقن كلور 1', 'جهاز حقن كلور 2'];
        seeds.forEach((name, idx) => {
          const injectorId = uid();
          setDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', injectorId), {
            id: injectorId,
            name,
            status: 'stopped',
            currentStart: null,
            totalSeconds: 0,
            dose: null,
            order: Date.now() + idx * 1000
          }).catch(err => {
            console.error("Error seeding default booster injectors:", err);
            setErrorMessage(`فشل إعداد أجهزة حقن الكلور التلقائية: ${err.message || err}`);
          });
        });
      }
    }, (error) => {
      console.error("Booster injectors listener error:", error);
      setErrorMessage(`خطأ في جلب بيانات أجهزة حقن الكلور: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Real-time listener for Chlorine Cylinders (قسم اسطوانات الكلور)
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'chlorineCylinders'), async (snapshot) => {
      if (snapshot.empty) {
        const defaults: ChlorineCylinder[] = [
          { id: 'cyl_1', code: 'اسطوانة كلور رقم (1)', capacityKg: 1000, currentGasWeightKg: 850, emptyWeightKg: 650, status: 'in_service', leakCheckStatus: 'safe', position: 'قاعدة 1 (الخدمة)', order: 1 },
          { id: 'cyl_2', code: 'اسطوانة كلور رقم (2)', capacityKg: 1000, currentGasWeightKg: 1000, emptyWeightKg: 650, status: 'full', leakCheckStatus: 'safe', position: 'قاعدة 2 (ممتلئة)', order: 2 },
          { id: 'cyl_3', code: 'برميل كلور احتياطي (3)', capacityKg: 800, currentGasWeightKg: 800, emptyWeightKg: 500, status: 'standby', leakCheckStatus: 'safe', position: 'قاعدة 3 (احتياطي)', order: 3 }
        ];
        for (const c of defaults) {
          await setDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', c.id), c);
        }
      } else {
        const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as ChlorineCylinder));
        list.sort((a, b) => (a.order || 0) - (b.order || 0));
        setChlorineCylinders(list);
      }
    }, (err) => {
      setErrorMessage(`خطأ في جلب بيانات اسطوانات الكلور: ${err.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Chlorine Cylinder Handlers
  const handleConfirmAddCylinder = async () => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    if (!newCylinderCode.trim()) {
      setErrorMessage('يرجى إدخال اسم أو كود اسطوانة الكلور');
      return;
    }
    const cId = uid();
    const cap = parseFloat(newCylinderCapacity) || 1000;
    const gas = parseFloat(newCylinderGasWeight) || 0;

    const newObj: ChlorineCylinder = {
      id: cId,
      code: newCylinderCode.trim(),
      capacityKg: cap,
      currentGasWeightKg: gas,
      status: newCylinderStatus,
      leakCheckStatus: 'safe',
      position: newCylinderPosition.trim() || 'قاعدة',
      order: chlorineCylinders.length + 1
    };

    await setDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cId), newObj);
    
    // Log event
    const evtId = uid();
    await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', evtId), {
      id: evtId,
      pumpId: cId,
      pumpName: newObj.code,
      type: 'add',
      timestamp: Date.now(),
      operator,
      note: `إضافة اسطوانة/برميل كلور جديد (${newObj.code}) بسعة ${cap} كجم`
    });

    setShowAddCylinderModal(false);
    setNewCylinderCode('');
    setNewCylinderCapacity('1000');
    setNewCylinderGasWeight('850');
  };

  const confirmDeleteCylinder = async () => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    if (!deleteCylinderModal) return;
    await deleteDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', deleteCylinderModal.id));
    setDeleteCylinderModal(null);
  };

  // Real-time listener for Booster Events
  useEffect(() => {
    const q = query(collection(db, 'stations', selectedStationId, 'boosterEvents'), orderBy('timestamp', 'desc'), limit(200));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setBoosterEvents(list);
    }, (error) => {
      console.error("Booster events listener error:", error);
      setErrorMessage(`خطأ في جلب سجل أحداث طلمبات بوستر الكلور: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Real-time listener for the Booster 24-hour Daily Sheet
  useEffect(() => {
    const docRef = doc(db, 'stations', selectedStationId, 'booster_daily_sheets', selectedBoosterDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setBoosterDailySheet(docSnap.data() as DailySheet);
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
        setBoosterDailySheet({
          dateStr: selectedBoosterDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      console.error("Booster daily sheet listener error:", error);
      setErrorMessage(`خطأ في جلب مخطط تشغيل طلمبات بوستر الكلور اليومي: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedBoosterDate, selectedStationId, setErrorMessage]);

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

  const getBoosterPumpLiveSeconds = (pump: Pump) => {
    let total = pump.totalSeconds || 0;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const getBoosterInjectorLiveSeconds = (inj: ChlorineInjector) => {
    let total = inj.totalSeconds || 0;
    if (inj.status === 'running' && inj.currentStart) {
      total += (Date.now() - inj.currentStart) / 1000;
    }
    return total;
  };

  const handleToggleBoosterPump = async (pumpId: string) => {
    if (!canTogglePumps) {
      setErrorMessage('ليس لديك صلاحية لتشغيل أو إيقاف طلمبات بوستر الكلور');
      return;
    }
    const pump = boosterPumps.find(p => p.id === pumpId);
    if (!pump) return;
    try {
      setErrorMessage('');
      if (pump.status === 'stopped') {
        await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pumpId), {
          status: 'running',
          currentStart: Date.now()
        });
        const eventId = uid();
        await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
          id: eventId,
          pumpId: pump.id,
          pumpName: pump.name,
          type: 'start',
          timestamp: Date.now(),
          operator,
          note: ''
        });
        (window as any).logUserActivity?.('update', 'معدات حقن بوستر وكلور', `بدء تشغيل طلمبة بوستر كلور: ${pump.name}`);
      } else {
        setBoosterStopPumpModal(pump);
        setBoosterStopNote('');
      }
    } catch (e: any) {
      console.error("Error toggling booster pump status:", e);
      setErrorMessage(`حدث خطأ أثناء تغيير حالة طلمبة بوستر الكلور: ${e.message || e}`);
    }
  };

  const handleToggleBoosterInjector = async (injectorId: string) => {
    if (!canTogglePumps) {
      setErrorMessage('ليس لديك صلاحية لتشغيل أو إيقاف أجهزة حقن الكلور');
      return;
    }
    const inj = boosterInjectors.find(i => i.id === injectorId);
    if (!inj) return;
    try {
      setErrorMessage('');
      if (inj.status === 'stopped') {
        await updateDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', injectorId), {
          status: 'running',
          currentStart: Date.now()
        });
        const eventId = uid();
        await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
          id: eventId,
          pumpId: inj.id,
          pumpName: inj.name,
          type: 'start',
          timestamp: Date.now(),
          operator,
          note: '',
          isInjector: true
        });
        (window as any).logUserActivity?.('update', 'معدات حقن بوستر وكلور', `بدء تشغيل جهاز حقن الكلور: ${inj.name}`);
      } else {
        setBoosterStopInjectorModal(inj);
        setBoosterStopInjectorNote('');
      }
    } catch (e: any) {
      console.error("Error toggling booster injector status:", e);
      setErrorMessage(`حدث خطأ أثناء تغيير حالة جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const confirmStopBoosterInjector = async () => {
    if (!canTogglePumps || !boosterStopInjectorModal) return;
    try {
      setErrorMessage('');
      const elapsed = boosterStopInjectorModal.currentStart ? (Date.now() - boosterStopInjectorModal.currentStart) / 1000 : 0;
      await updateDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', boosterStopInjectorModal.id), {
        status: 'stopped',
        totalSeconds: boosterStopInjectorModal.totalSeconds + elapsed,
        currentStart: null
      });
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: boosterStopInjectorModal.id,
        pumpName: boosterStopInjectorModal.name,
        type: 'stop',
        timestamp: Date.now(),
        operator,
        note: boosterStopInjectorNote.trim(),
        isInjector: true
      });
      (window as any).logUserActivity?.('update', 'معدات حقن بوستر وكلور', `إيقاف تشغيل جهاز حقن الكلور: ${boosterStopInjectorModal.name}${boosterStopInjectorNote.trim() ? ` بملحوظة: ${boosterStopInjectorNote.trim()}` : ''}`);
      setBoosterStopInjectorModal(null);
    } catch (e: any) {
      console.error("Error stopping booster injector:", e);
      setErrorMessage(`حدث خطأ أثناء إيقاف جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const getBoosterInjectorDisplayValues = (row: DailySheetRow, inj: ChlorineInjector) => {
    const injData = row.injectorsData?.[inj.id] || { dose: '' };
    const activeMins = getBoosterPumpActiveMinutesInInterval(inj.id, row.hourLabel);
    const wasRunning = activeMins > 0;
    let displayDose = injData.dose;
    if (wasRunning) {
      if (displayDose === '') {
        displayDose = inj.dose !== null && inj.dose !== undefined ? inj.dose.toString() : '';
      }
    } else {
      if (displayDose === '') displayDose = '0';
    }
    return { dose: displayDose, activeMins, wasRunning };
  };

  const handleBoosterInjectorCellChange = async (rowIndex: number, injectorId: string, value: string) => {
    if (!canEditSheets || !boosterDailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...boosterDailySheet.rows];
      const r = updatedRows[rowIndex];
      const hourLabel = r.hourLabel;
      const currentInjectorsData = r.injectorsData || {};
      const newInjectorsData = {
        ...currentInjectorsData,
        [injectorId]: { dose: value }
      };
      updatedRows[rowIndex] = { ...r, injectorsData: newInjectorsData };
      setBoosterDailySheet({ ...boosterDailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'booster_daily_sheets', selectedBoosterDate), {
        dateStr: selectedBoosterDate,
        rows: updatedRows
      });

      const targetInj = boosterInjectors.find(i => i.id === injectorId);
      const injName = targetInj ? targetInj.name : injectorId;
      (window as any).logUserActivity?.('edit', 'مخطط بوستر وكلور اليومي', `تعديل قراءة جرعة جهاز ${injName} في الساعة ${hourLabel} إلى: ${value || 'فارغ'} (تاريخ: ${selectedBoosterDate})`);
    } catch (e: any) {
      console.error("Error saving booster daily sheet injector cell:", e);
      setErrorMessage(`حدث خطأ أثناء حفظ تعديل بيانات جهاز الحقن: ${e.message || e}`);
    }
  };

  const handleAddBoosterInjector = () => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    setNewBoosterInjectorName(`جهاز حقن كلور ${boosterInjectors.length + 1}`);
    setNewBoosterInjectorDose('');
    setShowAddBoosterInjectorModal(true);
  };

  const confirmAddBoosterInjector = async () => {
    if (!canAddDelete) return;
    if (!newBoosterInjectorName.trim()) {
      setErrorMessage('الرجاء إدخال اسم جهاز حقن الكلور');
      return;
    }
    try {
      setErrorMessage('');
      const injectorId = uid();
      const doseNum = newBoosterInjectorDose.trim() !== '' ? parseFloat(newBoosterInjectorDose) : null;

      await setDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', injectorId), {
        id: injectorId,
        name: newBoosterInjectorName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        order: Date.now(),
        dose: doseNum
      });

      const eventId = uid();
      const detailsStr = doseNum !== null ? ` (جرعة: ${doseNum} كجم/ساعة)` : '';
      const noteStr = `تم إضافة جهاز حقن كلور جديد: ${newBoosterInjectorName.trim()}${detailsStr}`;

      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: injectorId,
        pumpName: newBoosterInjectorName.trim(),
        type: 'add',
        timestamp: Date.now(),
        operator,
        note: noteStr,
        isInjector: true
      });

      (window as any).logUserActivity?.('create', 'معدات حقن بوستر وكلور', `تم إضافة جهاز حقن كلور جديد باسم: ${newBoosterInjectorName.trim()}`);

      setShowAddBoosterInjectorModal(false);
      setNewBoosterInjectorName('');
      setNewBoosterInjectorDose('');
    } catch (e: any) {
      console.error("Error adding booster injector:", e);
      setErrorMessage(`حدث خطأ أثناء إضافة جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const handleDeleteBoosterInjector = (id: string, name: string) => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    setBoosterDeleteInjectorModal({ id, name });
  };

  const confirmDeleteBoosterInjector = async () => {
    if (!canAddDelete || !boosterDeleteInjectorModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', boosterDeleteInjectorModal.id));
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: boosterDeleteInjectorModal.id,
        pumpName: boosterDeleteInjectorModal.name,
        type: 'delete',
        timestamp: Date.now(),
        operator,
        note: `تم إزالة جهاز حقن الكلور`,
        isInjector: true
      });
      (window as any).logUserActivity?.('delete', 'معدات حقن بوستر وكلور', `تم حذف جهاز حقن الكلور: ${boosterDeleteInjectorModal.name}`);
      setBoosterDeleteInjectorModal(null);
    } catch (e: any) {
      console.error("Error deleting booster injector:", e);
      setErrorMessage(`حدث خطأ أثناء حذف جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const handleRenameBoosterInjector = async (id: string, newName: string) => {
    if (!canEditSpecs || !newName.trim()) return;
    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', id), { name: newName });
      (window as any).logUserActivity?.('edit', 'معدات حقن بوستر وكلور', `تم تعديل اسم جهاز حقن الكلور إلى: ${newName}`);
    } catch (e: any) {
      console.error("Error renaming booster injector:", e);
      setErrorMessage(`حدث خطأ أثناء إعادة تسمية جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const handleUpdateBoosterInjectorDose = async (id: string, value: string) => {
    if (!canEditSpecs) return;
    try {
      setErrorMessage('');
      const doseNum = value.trim() !== '' ? parseFloat(value) : null;
      await updateDoc(doc(db, 'stations', selectedStationId, 'boosterInjectors', id), { dose: doseNum });
      const inj = boosterInjectors.find(i => i.id === id);
      (window as any).logUserActivity?.('edit', 'معدات حقن بوستر وكلور', `تعديل جرعة جهاز حقن الكلور (${inj ? inj.name : id}) إلى: ${value} كجم/ساعة`);
    } catch (e: any) {
      console.error("Error updating booster injector dose:", e);
      setErrorMessage(`حدث خطأ أثناء تحديث جرعة جهاز حقن الكلور: ${e.message || e}`);
    }
  };

  const confirmStopBoosterPump = async () => {
    if (!canTogglePumps || !boosterStopPumpModal) return;
    try {
      setErrorMessage('');
      const elapsed = boosterStopPumpModal.currentStart ? (Date.now() - boosterStopPumpModal.currentStart) / 1000 : 0;
      await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', boosterStopPumpModal.id), {
        status: 'stopped',
        totalSeconds: boosterStopPumpModal.totalSeconds + elapsed,
        currentStart: null
      });
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: boosterStopPumpModal.id,
        pumpName: boosterStopPumpModal.name,
        type: 'stop',
        timestamp: Date.now(),
        operator,
        note: boosterStopNote.trim()
      });
      (window as any).logUserActivity?.('update', 'معدات حقن بوستر وكلور', `إيقاف تشغيل طلمبة بوستر كلور: ${boosterStopPumpModal.name}${boosterStopNote.trim() ? ` بملحوظة: ${boosterStopNote.trim()}` : ''}`);
      setBoosterStopPumpModal(null);
    } catch (e: any) {
      console.error("Error stopping booster pump:", e);
      setErrorMessage(`حدث خطأ أثناء إيقاف طلمبة بوستر الكلور: ${e.message || e}`);
    }
  };

  const handleAddBoosterPump = () => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    setNewBoosterPumpName(`طلمبة بوستر كلور ${boosterPumps.length + 1}`);
    setNewBoosterPumpDischarge('');
    setNewBoosterPumpPressure('');
    setNewBoosterPumpAmperage('');
    setShowAddBoosterPumpModal(true);
  };

  const confirmAddBoosterPump = async () => {
    if (!canAddDelete) return;
    if (!newBoosterPumpName.trim()) {
      setErrorMessage('الرجاء إدخال اسم الطلمبة');
      return;
    }
    try {
      setErrorMessage('');
      const pumpId = uid();
      const dischargeNum = newBoosterPumpDischarge.trim() !== '' ? parseFloat(newBoosterPumpDischarge) : null;
      const pressureNum = newBoosterPumpPressure.trim() !== '' ? parseFloat(newBoosterPumpPressure) : null;
      const amperageNum = newBoosterPumpAmperage.trim() !== '' ? parseFloat(newBoosterPumpAmperage) : null;

      await setDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pumpId), {
        id: pumpId,
        name: newBoosterPumpName.trim(),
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
      const noteStr = `تم إضافة طلمبة جديدة: ${newBoosterPumpName.trim()}${detailsStr}`;

      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: pumpId,
        pumpName: newBoosterPumpName.trim(),
        type: 'add',
        timestamp: Date.now(),
        operator,
        note: noteStr
      });

      (window as any).logUserActivity?.('create', 'معدات حقن بوستر وكلور', `تم إضافة طلمبة بوستر كلور جديدة باسم: ${newBoosterPumpName.trim()}`);

      setShowAddBoosterPumpModal(false);
      setNewBoosterPumpName('');
      setNewBoosterPumpDischarge('');
      setNewBoosterPumpPressure('');
      setNewBoosterPumpAmperage('');
    } catch (e: any) {
      console.error("Error adding booster pump:", e);
      setErrorMessage(`حدث خطأ أثناء إضافة الطلمبة: ${e.message || e}`);
    }
  };

  const handleDeleteBoosterPump = (pumpId: string, name: string) => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات');
      return;
    }
    setBoosterDeletePumpModal({ id: pumpId, name });
  };

  const confirmDeleteBoosterPump = async () => {
    if (!canAddDelete || !boosterDeletePumpModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', boosterDeletePumpModal.id));
      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', eventId), {
        id: eventId,
        pumpId: boosterDeletePumpModal.id,
        pumpName: boosterDeletePumpModal.name,
        type: 'delete',
        timestamp: Date.now(),
        operator,
        note: `تم إزالة الطلمبة`
      });
      (window as any).logUserActivity?.('delete', 'معدات حقن بوستر وكلور', `تم حذف طلمبة بوستر كلور: ${boosterDeletePumpModal.name}`);
      setBoosterDeletePumpModal(null);
    } catch (e: any) {
      console.error("Error deleting booster pump:", e);
      setErrorMessage(`حدث خطأ أثناء حذف الطلمبة: ${e.message || e}`);
    }
  };

  const handleRenameBoosterPump = async (pumpId: string, newName: string) => {
    if (!canEditSpecs || !newName.trim()) return;
    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pumpId), { name: newName });
      (window as any).logUserActivity?.('edit', 'معدات حقن بوستر وكلور', `تم تعديل اسم طلمبة بوستر كلور إلى: ${newName}`);
    } catch (e: any) {
      console.error("Error renaming booster pump:", e);
      setErrorMessage(`حدث خطأ أثناء إعادة تسمية الطلمبة: ${e.message || e}`);
    }
  };

  const handleDeleteBoosterEvent = (eventId: string) => {
    if (!canDeleteLogs) {
      setErrorMessage('ليس لديك صلاحية لحذف سجلات التشغيل');
      return;
    }
    setBoosterDeleteEventModal(eventId);
  };

  const confirmDeleteBoosterEvent = async () => {
    if (!canDeleteLogs || !boosterDeleteEventModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'boosterEvents', boosterDeleteEventModal));
      (window as any).logUserActivity?.('delete', 'سجل الأحداث', `تم حذف حدث من سجل أحداث بوستر وكلور`);
      setBoosterDeleteEventModal(null);
    } catch (e: any) {
      console.error("Error deleting booster event:", e);
      setErrorMessage(`حدث خطأ أثناء حذف الحدث: ${e.message || e}`);
    }
  };

  const getBoosterHourTimeRange = (hourLabel: string, dateStr: string) => {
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
          const range8Am = getBoosterHourTimeRange("8:00 ص", selectedBoosterDate);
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
    const range = getBoosterHourTimeRange(hourLabel, selectedBoosterDate);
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

  const handleBoosterCellChange = async (rowIndex: number, field: keyof DailySheetRow, value: string) => {
    if (!canEditSheets || !boosterDailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...boosterDailySheet.rows];
      const hourLabel = updatedRows[rowIndex].hourLabel;
      updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field]: value };
      setBoosterDailySheet({ ...boosterDailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'booster_daily_sheets', selectedBoosterDate), {
        dateStr: selectedBoosterDate,
        rows: updatedRows
      });

      const fieldNames: Record<string, string> = {
        voltage: 'الفولت',
        notes: 'الملاحظات'
      };
      const fieldName = fieldNames[field as string] || (field as string);
      (window as any).logUserActivity?.('edit', 'مخطط بوستر وكلور اليومي', `تعديل ${fieldName} للساعة ${hourLabel} إلى: ${value || 'فارغ'} (تاريخ: ${selectedBoosterDate})`);
    } catch (e: any) {
      console.error("Error saving booster daily sheet cell:", e);
      setErrorMessage(`حدث خطأ أثناء حفظ التعديل: ${e.message || e}`);
    }
  };

  const handleBoosterPumpCellChange = async (rowIndex: number, pumpId: string, field: 'flow' | 'amps', value: string) => {
    if (!canEditSheets || !boosterDailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...boosterDailySheet.rows];
      const r = updatedRows[rowIndex];
      const hourLabel = r.hourLabel;
      const currentPumpsData = r.pumpsData || {};
      const currentPumpData = currentPumpsData[pumpId] || { flow: '', amps: '' };
      const newPumpsData = {
        ...currentPumpsData,
        [pumpId]: { ...currentPumpData, [field]: value }
      };
      updatedRows[rowIndex] = { ...r, pumpsData: newPumpsData };
      setBoosterDailySheet({ ...boosterDailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'booster_daily_sheets', selectedBoosterDate), {
        dateStr: selectedBoosterDate,
        rows: updatedRows
      });

      const targetPump = boosterPumps.find(p => p.id === pumpId);
      const pumpName = targetPump ? targetPump.name : pumpId;
      const fieldName = field === 'flow' ? 'التصرف' : 'الأمبير';
      (window as any).logUserActivity?.('edit', 'مخطط بوستر وكلور اليومي', `تعديل قراءة ${fieldName} لطلمبة ${pumpName} في الساعة ${hourLabel} إلى: ${value || 'فارغ'} (تاريخ: ${selectedBoosterDate})`);
    } catch (e: any) {
      console.error("Error saving booster daily sheet pump cell:", e);
      setErrorMessage(`حدث خطأ أثناء حفظ تعديل بيانات الطلمبة: ${e.message || e}`);
    }
  };

  const getBoosterEventDetails = (e: PumpEvent) => {
    const noun = (e as any).isInjector ? 'جهاز حقن' : 'طلمبة بوستر';
    if (e.type === 'add') {
      return { startTime: formatDateTime(e.timestamp), stopTime: '—', duration: `إضافة ${noun} جديد` };
    }
    if (e.type === 'delete') {
      return { startTime: '—', stopTime: formatDateTime(e.timestamp), duration: `إزالة ${noun}` };
    }
    if (e.type === 'stop') {
      const matchingStart = boosterEvents.find(startEvent =>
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
      const matchingStop = [...boosterEvents].reverse().find(stopEvent =>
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
        const pump = boosterPumps.find(p => p.id === e.pumpId) || boosterInjectors.find(i => i.id === e.pumpId);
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

  const handleExportBoosterCsv = () => {
    if (!canExport) {
      setErrorMessage('ليس لديك صلاحية لتصدير البيانات');
      return;
    }
    const rows: string[][] = [];
    if (stationName) rows.push(['المحطة / الرافع:', stationName]);
    if (operator) rows.push(['مدير المحطة الحالي:', operator]);
    rows.push([]);
    rows.push(['اسم الطلمبة', 'الحدث', 'ساعة التشغيل', 'ساعة التوقف', 'اجمالي ساعات التشغيل', 'مدير المحطة', 'الملاحظات']);
    const sortedEvents = [...boosterEvents].sort((a, b) => b.timestamp - a.timestamp);
    sortedEvents.forEach(e => {
      const details = getBoosterEventDetails(e);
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
    link.download = `سجل_أحداث_بوستر_الكلور_${stationName || 'المحطة'}_${selectedBoosterDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBoosterDailySheetCsv = () => {
    if (!canExport) {
      setErrorMessage('ليس لديك صلاحية لتصدير البيانات');
      return;
    }
    if (!boosterDailySheet) return;
    const rows: string[][] = [];
    rows.push(['بيان مخطط تشغيل طلمبات بوستر الكلور اليومي']);
    rows.push(['التاريخ:', selectedBoosterDate]);
    if (stationName) rows.push(['اسم المحطة:', stationName]);
    if (operator) rows.push(['مدير المحطة:', operator]);
    rows.push([]);
    const headerRow: string[] = ['الساعة', 'التصرف الكلي (ل/ث)', 'فولت (V)', 'اللوحة - امبير وجه 1', 'اللوحة - امبير وجه 2', 'اللوحة - امبير وجه 3'];
    boosterPumps.forEach(p => {
      headerRow.push(`${p.name} - تصرف (ل/ث)`);
      headerRow.push(`${p.name} - أمبير (A)`);
    });
    boosterInjectors.forEach(inj => {
      headerRow.push(`${inj.name} - جرعة (كجم/ساعة)`);
    });
    headerRow.push('ملاحظات التشغيل');
    rows.push(headerRow);
    boosterDailySheet.rows.forEach(r => {
      const rowData = [
        r.hourLabel,
        getBoosterRowTotalFlow(r) || '0',
        r.voltage || '',
        getBoosterRowTotalAmps(r) || '0',
        getBoosterRowTotalAmps(r) || '0',
        getBoosterRowTotalAmps(r) || '0'
      ];
      boosterPumps.forEach(p => {
        const pDisp = getBoosterPumpDisplayValues(r, p);
        rowData.push(pDisp.flow || '');
        rowData.push(pDisp.amps || '');
      });
      boosterInjectors.forEach(inj => {
        const iDisp = getBoosterInjectorDisplayValues(r, inj);
        rowData.push(iDisp.dose || '');
      });
      rowData.push(r.notes || '');
      rows.push(rowData);
    });
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `مخطط_تشغيل_بوستر_الكلور_${stationName || 'المحطة'}_${selectedBoosterDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBoosterPDF = () => {
    if (!canExport) {
      setErrorMessage('ليس لديك صلاحية لتصدير البيانات');
      return;
    }
    const original = document.getElementById('boosterHourlySection');
    if (!original) return;
    setIsExportingPdf(true);
    document.body.classList.add('exporting-pdf-mode');
    setTimeout(() => {
      const opt = {
        margin: [0.2, 0.3, 0.2, 0.3] as [number, number, number, number],
        filename: `تقرير_بوستر_الكلور_${stationName || 'المحطة'}_${selectedBoosterDate}.pdf`,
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
        setErrorMessage('⚠️ عذراً، فشل تصدير تقرير طلمبات البوستر ومنظومة الكلور كملف PDF تلقائياً.');
      });
    }, 200);
  };

  const filteredBoosterEvents = boosterEvents.filter(e => {
    const matchPump = boosterFilterPumpId === 'all' || e.pumpId === boosterFilterPumpId;
    const searchLower = boosterSearchQuery.toLowerCase();
    const matchSearch = !searchLower ||
      (e.note || '').toLowerCase().includes(searchLower) ||
      (e.operator || '').toLowerCase().includes(searchLower) ||
      (e.pumpName || '').toLowerCase().includes(searchLower);
    return matchPump && matchSearch;
  });

  return (
    <div className="space-y-3" dir="rtl">
      {/* Booster Chlorine Pumps Action Buttons */}
      {(canAddDelete || canExport) && (
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-2xs flex flex-wrap items-center gap-2 no-print" id="boosterActionRow">
          {canAddDelete && (
            <>
              <button
                onClick={handleAddBoosterPump}
                className="bg-sky-700 hover:bg-sky-800 text-white active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة طلمبة بوستر كلور
              </button>
              <button
                onClick={handleAddBoosterInjector}
                className="bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة جهاز حقن كلور
              </button>
              <button
                onClick={() => setShowAddCylinderModal(true)}
                className="bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5 text-amber-600" />
                إضافة اسطوانة كلور
              </button>
            </>
          )}
          {canExport && (
            <>
              <button
                type="button"
                onClick={() =>
                  triggerInstitutionalPrint({
                    isEmbedded,
                    setErrorMessage,
                    sectionTitle: 'طلمبات البوستر وعنبر الكلور',
                    details: `طباعة التقرير المؤسسي لطلمبات البوستر وعنبر الكلور بتاريخ ${selectedBoosterDate}`,
                  })
                }
                className="bg-slate-900 hover:bg-slate-800 text-white active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة التقرير المؤسسي
              </button>
              <button
                onClick={handleExportBoosterDailySheetCsv}
                className="bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer shadow-xs"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير المخطط (CSV)
              </button>
              <button
                onClick={handleExportBoosterCsv}
                className="bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 active:scale-95 transition-all flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-amber-600" />
                تصدير السجل (CSV)
              </button>
            </>
          )}
        </div>
      )}

      {/* Equipment Section 1: Booster Pumps */}
      <section className="bg-gradient-to-b from-emerald-50/40 via-white to-white border border-emerald-200/80 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2 mb-3">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <span className="p-1.5 bg-emerald-600 text-white rounded-lg shadow-2xs">
              <Droplet className="w-3.5 h-3.5" />
            </span>
            طلمبات بوستر الكلور
          </h2>
          <span className="text-[11px] font-bold text-emerald-900 bg-emerald-100/80 border border-emerald-200 px-2 py-0.5 rounded-md tabular-nums">
            إجمالي الطلمبات: {boosterPumps.length}
          </span>
        </div>

        <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3" id="boosterPumpCardsGrid">
          {boosterPumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const liveSecs = getBoosterPumpLiveSeconds(pump);
            const pumpEvents = boosterEvents.filter(e => e.pumpId === pump.id);
            const lastEvent = pumpEvents[0];

            return (
              <div
                key={pump.id}
                id={`booster-pump-card-${pump.id}`}
                className={`border border-t-[3px] rounded-xl p-3 relative flex flex-col justify-between transition-all ${
                  isRunning
                    ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-emerald-600 shadow-xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-emerald-600' : 'bg-slate-400'}`}></span>
                      <input
                        type="text"
                        readOnly={!canEditSpecs}
                        value={pump.name}
                        title={canEditSpecs ? "انقر لتعديل الاسم" : "عرض فقط"}
                        onChange={(e) => handleRenameBoosterPump(pump.id, e.target.value)}
                        className="pump-name bg-transparent font-bold text-slate-900 text-xs border-none outline-none focus:border-b focus:border-sky-600 w-24 truncate"
                      />
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${isRunning ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-slate-200/80 text-slate-700 border-slate-300/70'}`}>
                      {isRunning ? 'تعمل' : 'متوقفة'}
                    </span>
                  </div>

                  <div className={`mb-2 bg-white p-1.5 rounded-lg border flex items-center justify-between gap-1.5 ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                    <span className="text-[10px] text-slate-500 font-bold">التشغيل:</span>
                    {renderOdometer(liveSecs, true)}
                  </div>

                  <div className="grid grid-cols-3 gap-1 text-[11px] text-center mb-1">
                    <div className={`p-1 bg-white border rounded-lg flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-bold block">التصرف</span>
                      <div className="flex items-center justify-center gap-0.5 mt-0.5">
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { discharge: val });
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[8px]">ل/ث</span>
                      </div>
                    </div>

                    <div className={`p-1 bg-white border rounded-lg flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-bold block">الضغط</span>
                      <div className="flex items-center justify-center gap-0.5 mt-0.5">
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { pressure: val });
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[8px]">بار</span>
                      </div>
                    </div>

                    <div className={`p-1 bg-white border rounded-lg flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                      <span className="text-[9px] text-slate-500 font-bold block">الأمبير</span>
                      <div className="flex items-center justify-center gap-0.5 mt-0.5">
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
                            await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { amperage: val });
                          }}
                          className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold tabular-nums outline-none border-b border-slate-300 focus:border-sky-600"
                        />
                        <span className="text-slate-500 text-[8px]">أ</span>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => {
                    const element = document.getElementById('boosterHourlySection');
                    if (element) element.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="w-full mt-2 bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-slate-700 hover:text-sky-700 text-[10px] font-bold py-1 rounded-lg flex items-center justify-center gap-1 transition-colors cursor-pointer no-print"
                  title="عرض وتعديل قراءات هذه الطلمبة في مخطط التشغيل الـ 24 ساعة"
                >
                  <Eye className="w-3 h-3" />
                  عرض في المخطط
                </button>

                <div className="flex justify-between items-center gap-1.5 mt-2 border-t border-slate-200/70 pt-2">
                  <div className="text-[9px] text-slate-500 flex items-center gap-1 max-w-[100px] truncate leading-tight">
                    <Clock className="w-3 h-3 text-sky-700 shrink-0" />
                    <span className="truncate">
                      {lastEvent
                        ? `${lastEvent.type === 'start' ? 'بدأ:' : 'إيقاف:'} ${formatDateTime(lastEvent.timestamp)}`
                        : 'لا أحداث'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canTogglePumps && (
                      <button
                        onClick={() => handleToggleBoosterPump(pump.id)}
                        className={`px-2.5 py-1 text-[10px] font-bold rounded-md flex items-center gap-1 transition-colors cursor-pointer text-white ${
                          isRunning
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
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
                        title="حذف الطلمبة"
                        onClick={() => handleDeleteBoosterPump(pump.id, pump.name)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {boosterPumps.length === 0 && (
            <div className="col-span-full bg-white border border-dashed border-slate-300 rounded-xl py-8 text-center text-slate-500 text-xs">
              لا توجد طلمبات بوستر كلور مضافة بعد. اضغط على "إضافة طلمبة بوستر كلور" للبدء.
            </div>
          )}
        </main>
      </section>

      {/* Chlorine Dosing Devices Section */}
      <section className="bg-gradient-to-b from-sky-50/40 via-white to-white border border-sky-200/80 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="flex items-center justify-between border-b border-sky-200/70 pb-2 mb-3">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <span className="p-1.5 bg-sky-700 text-white rounded-lg shadow-2xs">
              <Activity className="w-3.5 h-3.5" />
            </span>
            أجهزة حقن الكلور
          </h2>
          <span className="text-[11px] font-bold text-sky-900 bg-sky-100/80 border border-sky-200 px-2 py-0.5 rounded-md tabular-nums">
            إجمالي الأجهزة: {boosterInjectors.length}
          </span>
        </div>

        <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3" id="boosterInjectorCardsGrid">
          {boosterInjectors.map((inj) => {
            const isRunning = inj.status === 'running';
            const liveSecs = getBoosterInjectorLiveSeconds(inj);
            const injEvents = boosterEvents.filter(e => e.pumpId === inj.id);
            const lastEvent = injEvents[0];

            return (
              <div
                key={inj.id}
                id={`booster-injector-card-${inj.id}`}
                className={`border border-t-[3px] rounded-xl p-3 relative flex flex-col justify-between transition-all ${
                  isRunning
                    ? 'bg-gradient-to-b from-sky-50/90 via-white to-white border-sky-300 border-t-sky-600 shadow-xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 hover:border-slate-300 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-sky-600' : 'bg-slate-400'}`}></span>
                      <input
                        type="text"
                        readOnly={!canEditSpecs}
                        value={inj.name}
                        title={canEditSpecs ? "انقر لتعديل الاسم" : "عرض فقط"}
                        onChange={(e) => handleRenameBoosterInjector(inj.id, e.target.value)}
                        className="injector-name bg-transparent font-bold text-slate-900 text-xs border-none outline-none focus:border-b focus:border-sky-600 w-24 truncate"
                      />
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${isRunning ? 'bg-sky-700 text-white border-sky-800' : 'bg-slate-200/80 text-slate-700 border-slate-300/70'}`}>
                      {isRunning ? 'يعمل' : 'متوقف'}
                    </span>
                  </div>

                  <div className={`mb-2 bg-white p-1.5 rounded-lg border flex items-center justify-between gap-1.5 ${isRunning ? 'border-sky-200/80' : 'border-slate-200'}`}>
                    <span className="text-[10px] text-slate-500 font-bold">التشغيل:</span>
                    {renderOdometer(liveSecs, true)}
                  </div>

                  <div className={`bg-white border rounded-lg p-1.5 text-xs flex justify-between items-center mb-1 ${isRunning ? 'border-sky-200/80' : 'border-slate-200'}`}>
                    <span className="text-slate-600 text-[10px] font-bold">جرعة الحقن:</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="any"
                        readOnly={!canEditSpecs}
                        value={inj.dose ?? ''}
                        placeholder="-"
                        title={canEditSpecs ? "انقر لتعديل الجرعة" : "عرض فقط"}
                        onChange={(e) => handleUpdateBoosterInjectorDose(inj.id, e.target.value)}
                        className="w-14 bg-slate-50 border border-slate-300 text-slate-900 text-center rounded px-1 py-0.5 text-xs font-bold tabular-nums outline-none focus:border-sky-600 focus:bg-white"
                      />
                      <span className="text-slate-500 text-[9px] font-bold">كجم/س</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => {
                    const element = document.getElementById('boosterHourlySection');
                    if (element) element.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="w-full mt-2 bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-slate-700 hover:text-sky-700 text-[10px] font-bold py-1 rounded-lg flex items-center justify-center gap-1 transition-colors cursor-pointer no-print"
                  title="عرض وتعديل جرعة هذا الجهاز في مخطط التشغيل الـ 24 ساعة"
                >
                  <Eye className="w-3 h-3" />
                  عرض في المخطط
                </button>

                <div className="flex justify-between items-center gap-1.5 mt-2 border-t border-slate-200/70 pt-2">
                  <div className="text-[9px] text-slate-500 flex items-center gap-1 max-w-[100px] truncate leading-tight">
                    <Clock className="w-3 h-3 text-sky-700 shrink-0" />
                    <span className="truncate">
                      {lastEvent
                        ? `${lastEvent.type === 'start' ? 'بدأ:' : 'إيقاف:'} ${formatDateTime(lastEvent.timestamp)}`
                        : 'لا أحداث'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canTogglePumps && (
                      <button
                        onClick={() => handleToggleBoosterInjector(inj.id)}
                        className={`px-2.5 py-1 text-[10px] font-bold rounded-md flex items-center gap-1 transition-colors cursor-pointer text-white ${
                          isRunning
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-sky-700 hover:bg-sky-800'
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
                        title="حذف جهاز الحقن"
                        onClick={() => handleDeleteBoosterInjector(inj.id, inj.name)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {boosterInjectors.length === 0 && (
            <div className="col-span-full bg-white border border-dashed border-slate-300 rounded-xl py-8 text-center text-slate-500 text-xs">
              لا توجد أجهزة حقن كلور مضافة بعد. اضغط على "إضافة جهاز حقن كلور" للبدء.
            </div>
          )}
        </main>
      </section>

      {/* Chlorine Cylinders & Drums Section (قسم اسطوانات وبراميل الكلور) */}
      <section className="bg-gradient-to-b from-amber-50/35 via-white to-white border border-amber-200/80 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="border-b border-amber-200/70 pb-2 mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <span className="p-1.5 bg-amber-600 text-white rounded-lg shadow-2xs">
              <Flame className="w-3.5 h-3.5" />
            </span>
            قسم اسطوانات وبراميل الكلور (عنبر الكلور)
          </h2>
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md font-bold text-[11px]">
              إجمالي الغاز المتاح:{' '}
              <strong className="text-amber-900 font-mono tabular-nums font-extrabold">
                {chlorineCylinders.reduce((s, c) => s + (c.currentGasWeightKg || 0), 0)} كجم
              </strong>
            </span>
            <span className="bg-emerald-600 text-white px-2 py-0.5 rounded-md border border-emerald-700 font-bold text-[11px] tabular-nums">
              في الخدمة: {chlorineCylinders.filter(c => c.status === 'in_service').length}
            </span>
          </div>
        </div>

        <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3" id="chlorineCylindersGrid">
          {chlorineCylinders.map((cyl) => {
            const cap = cyl.capacityKg || 1000;
            const gas = cyl.currentGasWeightKg || 0;
            const pct = Math.min(100, Math.max(0, (gas / cap) * 100));
            const isSafe = cyl.leakCheckStatus !== 'leak';

            const cardTheme = !isSafe
              ? 'bg-gradient-to-b from-rose-50/95 via-white to-white border-rose-400 border-t-rose-600 shadow-xs'
              : cyl.status === 'in_service'
              ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-emerald-600 shadow-xs'
              : cyl.status === 'full'
              ? 'bg-gradient-to-b from-sky-50/90 via-white to-white border-sky-300 border-t-sky-600 shadow-xs'
              : cyl.status === 'empty'
              ? 'bg-gradient-to-b from-amber-50/85 via-white to-white border-amber-300 border-t-amber-500 shadow-2xs'
              : cyl.status === 'maintenance'
              ? 'bg-gradient-to-b from-rose-50/80 via-white to-white border-rose-300 border-t-rose-500 shadow-2xs'
              : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 shadow-2xs';

            return (
              <div
                key={cyl.id}
                className={`border border-t-[3px] rounded-xl p-3 space-y-2.5 relative flex flex-col justify-between transition-all ${cardTheme}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${!isSafe ? 'bg-rose-600' : cyl.status === 'in_service' ? 'bg-emerald-600' : cyl.status === 'full' ? 'bg-sky-600' : 'bg-slate-400'}`} />
                      <input
                        type="text"
                        readOnly={!canEditSpecs}
                        className="bg-transparent font-bold text-slate-900 text-xs outline-none focus:border-b focus:border-amber-600 w-32 truncate"
                        value={cyl.code}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { code: e.target.value });
                        }}
                      />
                    </div>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${
                      !isSafe ? 'bg-rose-600 text-white border-rose-700' :
                      cyl.status === 'in_service' ? 'bg-emerald-600 text-white border-emerald-700' :
                      cyl.status === 'full' ? 'bg-sky-700 text-white border-sky-800' :
                      'bg-white text-slate-700 border-slate-200'
                    }`}>
                      {cyl.position || 'قاعدة'}
                    </span>
                  </div>

                  {/* Level Gauge */}
                  <div className="space-y-1 bg-white p-2 rounded-lg border border-slate-200/90 my-1.5">
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="text-slate-600 font-bold">غاز الكلور المتبقي:</span>
                      <span className="font-mono text-amber-800 font-bold tabular-nums">{gas} / {cap} كجم ({pct.toFixed(0)}%)</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 rounded-full ${
                          pct > 50 ? 'bg-emerald-600' : pct > 20 ? 'bg-amber-500' : 'bg-red-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Editable Gas Weight & Status */}
                  <div className="grid grid-cols-2 gap-2 text-xs my-1.5">
                    <div>
                      <label className="text-[10px] text-slate-500 block font-bold mb-0.5">وزن الغاز (كجم):</label>
                      <input
                        type="number"
                        readOnly={!canEditSpecs}
                        className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-center font-mono font-bold text-amber-800 tabular-nums outline-none focus:border-amber-600"
                        value={cyl.currentGasWeightKg ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { currentGasWeightKg: val });
                        }}
                      />
                    </div>

                    <div>
                      <label className="text-[10px] text-slate-500 block font-bold mb-0.5">الحالة التشغيلية:</label>
                      <select
                        disabled={!canEditSpecs}
                        className="w-full bg-white border border-slate-300 rounded px-1 py-1 text-[11px] font-bold text-slate-900 outline-none focus:border-sky-600 disabled:opacity-70 disabled:cursor-not-allowed"
                        value={cyl.status}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { status: e.target.value as any });
                        }}
                      >
                        <option value="in_service">في الخدمة</option>
                        <option value="full">ممتلئة</option>
                        <option value="standby">احتياطي</option>
                        <option value="empty">فارغة</option>
                        <option value="maintenance">صيانة</option>
                      </select>
                    </div>
                  </div>

                  {/* Leak Check Status Toggle */}
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="text-[10px] text-slate-600 font-bold">فحص التسريب:</span>
                    <button
                      disabled={!canTogglePumps}
                      onClick={async () => {
                        if (!canTogglePumps) return;
                        const nextStatus = isSafe ? 'leak' : 'safe';
                        await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { leakCheckStatus: nextStatus });
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 border ${canTogglePumps ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'} ${
                        isSafe ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-600 text-white border-red-700'
                      }`}
                    >
                      <ShieldAlert className={`w-3 h-3 ${isSafe ? 'text-emerald-600' : 'text-white'}`} />
                      {isSafe ? 'سليمة - لا يوجد تسريب' : 'تحذير: يوجد تسريب!'}
                    </button>
                  </div>
                </div>

                {/* Card Footer Delete */}
                {canAddDelete && (
                  <div className="flex justify-end pt-1.5 border-t border-slate-200/70">
                    <button
                      onClick={() => setDeleteCylinderModal({ id: cyl.id, code: cyl.code })}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                      title="حذف الاسطوانة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {chlorineCylinders.length === 0 && (
            <div className="col-span-full bg-white border border-dashed border-slate-300 rounded-xl py-8 text-center text-slate-500 text-xs">
              لا توجد اسطوانات كلور مضافة. اضغط على "إضافة اسطوانة كلور" للبدء.
            </div>
          )}
        </main>
      </section>

      {/* Booster 24-hour Daily Sheet */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs" id="boosterHourlySection">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-200 pb-2.5 mb-3 no-print">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sky-700" />
              مخطط وبيان تشغيل طلمبات بوستر الكلور اليومي (٢٤ ساعة)
            </h2>
            <p className="text-slate-500 text-[11px] mt-0.5">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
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
                      sectionTitle: 'طلمبات البوستر وعنبر الكلور',
                      details: `طباعة التقرير المؤسسي لطلمبات البوستر وعنبر الكلور بتاريخ ${selectedBoosterDate}`,
                    })
                  }
                  className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3 py-1 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة التقرير المؤسسي
                </button>
                <button
                  type="button"
                  onClick={handleExportBoosterPDF}
                  disabled={isExportingPdf}
                  className={`bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold px-3 py-1 rounded-lg cursor-pointer ${isExportingPdf ? 'opacity-50 cursor-wait' : ''}`}
                >
                  {isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}
                </button>
              </>
            )}
            <span className="text-xs font-bold text-slate-600">تاريخ البيان:</span>
            <input
              type="date"
              value={selectedBoosterDate}
              onChange={(e) => setSelectedBoosterDate(e.target.value || getTodayStr())}
              className="bg-white border border-slate-300 text-slate-900 px-2.5 py-1 rounded-lg text-xs font-bold outline-none focus:border-sky-600"
            />
          </div>
        </div>

        <PrintReportLayout
          docCode="WOLS-CHL-01"
          title="التقرير المؤسسي لتشغيل طلمبات البوستر ومنظومة الكلور والسلامة"
          subtitle="حالة طلمبات البوستر وأجهزة الحقن وجرد وسلامة اسطوانات وبراميل الكلور"
          stationName={stationName}
          reportDate={selectedBoosterDate}
          preparedBy={operator}
          logoUrl={logoUrl}
        >
          {/* Printable Chlorine & Booster Inventory */}
          <div className="hidden print:block mb-1.5">
            {(() => {
              const totalGasKg = chlorineCylinders.reduce((s, c) => s + (c.currentGasWeightKg || 0), 0);
              const cylStatusLabel = (s: ChlorineCylinder['status']) =>
                s === 'in_service' ? 'في الخدمة' : s === 'full' ? 'ممتلئة' : s === 'standby' ? 'احتياطي' : s === 'empty' ? 'فارغة' : 'صيانة';
              return (
                <div className="space-y-1.5 mb-1.5">
                  <div className="border-2 border-sky-950 border-t-[3px] border-t-amber-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums bg-white">
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">طلمبات البوستر</span>
                      <span className="text-[13px] font-black text-emerald-800">
                        {boosterPumps.filter(p => p.status === 'running').length} / {boosterPumps.length} عاملة
                      </span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">أجهزة حقن الكلور</span>
                      <span className="text-[13px] font-black text-blue-900">
                        {boosterInjectors.filter(i => i.status === 'running').length} / {boosterInjectors.length} تعمل
                      </span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">اسطوانات وبراميل الكلور</span>
                      <span className="text-[13px] font-black text-amber-800">
                        {chlorineCylinders.filter(c => c.status === 'in_service').length} بالخدمة / {chlorineCylinders.length} إجمالي
                      </span>
                    </div>
                    <div className="p-1.5">
                      <span className="text-[10px] text-sky-950 font-black block">إجمالي رصيد غاز الكلور</span>
                      <span className="text-[13px] font-black text-purple-800">{totalGasKg.toLocaleString()} كجم</span>
                    </div>
                  </div>

                  {/* Booster Pumps & Injectors Tables */}
                  <div className="grid grid-cols-2 print-grid-cols-2 gap-2 text-right">
                    <div>
                      <h4 className="text-[11.5px] font-black text-amber-950 border-b-2 border-amber-700 pb-0.5 mb-1">أولاً: بيان طلمبات بوستر الكلور</h4>
                      <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                        <thead className="font-black">
                          <tr>
                            <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                            <th className="p-1.5 border border-slate-400">الحالة</th>
                            <th className="p-1.5 border border-slate-400">تصرف/ضغط/أمبير</th>
                            <th className="p-1.5 border border-slate-400">العداد (س)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {boosterPumps.map(p => (
                            <tr key={p.id}>
                              <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                              <td className={`p-1.5 border border-slate-400 font-black ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-bold text-sky-900">{p.discharge ?? '—'} / {p.pressure ?? '—'} / {p.amperage ?? '—'}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(getBoosterPumpLiveSeconds(p) / 3600).toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <h4 className="text-[11.5px] font-black text-blue-950 border-b-2 border-blue-700 pb-0.5 mb-1">ثانياً: بيان أجهزة حقن الكلور</h4>
                      <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                        <thead className="font-black">
                          <tr>
                            <th className="p-1.5 border border-slate-400 text-right">الجهاز</th>
                            <th className="p-1.5 border border-slate-400">الحالة</th>
                            <th className="p-1.5 border border-slate-400">الجرعة (كجم/س)</th>
                            <th className="p-1.5 border border-slate-400">العداد (س)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {boosterInjectors.map(inj => (
                            <tr key={inj.id}>
                              <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{inj.name}</td>
                              <td className={`p-1.5 border border-slate-400 font-black ${inj.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{inj.status === 'running' ? 'يعمل' : 'متوقف'}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-blue-900">{inj.dose ?? '—'}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(getBoosterInjectorLiveSeconds(inj) / 3600).toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Chlorine Cylinders Safety & Inventory Table */}
                  <div className="text-right">
                    <h4 className="text-[11.5px] font-black text-amber-950 border-b-2 border-amber-700 pb-0.5 mb-1">ثالثاً: جرد وسلامة اسطوانات وبراميل الكلور</h4>
                    <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                      <thead className="font-black">
                        <tr>
                          <th className="p-1.5 border border-slate-400 text-right">الكود / الاسم</th>
                          <th className="p-1.5 border border-slate-400">الموضع</th>
                          <th className="p-1.5 border border-slate-400">السعة (كجم)</th>
                          <th className="p-1.5 border border-slate-400">الغاز المتبقي (كجم)</th>
                          <th className="p-1.5 border border-slate-400">النسبة</th>
                          <th className="p-1.5 border border-slate-400">الحالة التشغيلية</th>
                          <th className="p-1.5 border border-slate-400">فحص التسريب</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chlorineCylinders.map(c => {
                          const cap = c.capacityKg || 1000;
                          const gas = c.currentGasWeightKg || 0;
                          const pct = Math.min(100, Math.max(0, (gas / cap) * 100));
                          const stColor = c.status === 'in_service' ? 'text-emerald-800' : c.status === 'full' ? 'text-sky-800' : c.status === 'maintenance' ? 'text-amber-800' : 'text-slate-700';
                          return (
                            <tr key={c.id}>
                              <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{c.code}</td>
                              <td className="p-1.5 border border-slate-400 font-semibold text-slate-900">{c.position || '—'}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{cap}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-950">{gas}</td>
                              <td className={`p-1.5 border border-slate-400 font-mono font-extrabold ${pct < 20 ? 'text-rose-800' : 'text-emerald-800'}`}>{pct.toFixed(0)}%</td>
                              <td className={`p-1.5 border border-slate-400 font-black ${stColor}`}>{cylStatusLabel(c.status)}</td>
                              <td className={`p-1.5 border border-slate-400 font-black ${c.leakCheckStatus === 'leak' ? 'text-rose-800' : 'text-emerald-800'}`}>{c.leakCheckStatus === 'leak' ? 'تحذير: يوجد تسريب' : 'سليمة'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <h4 className="text-[11.5px] font-black text-amber-950 border-b-2 border-amber-700 pb-0.5 pt-0.5 text-right">
                    رابعاً: سجل القراءات والجرعات الساعي للبوستر وأجهزة الحقن (٢٤ ساعة)
                  </h4>
                </div>
              );
            })()}
          </div>

          <div className="overflow-x-auto rounded-lg border-2 border-sky-900/75 shadow-xs print:hidden no-pdf" dir="rtl">
            <table className="w-full text-xs text-center border-collapse tabular-nums">
              <thead className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 font-sans select-none print:bg-transparent">
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[75px] sticky right-0 bg-sky-100 print:bg-transparent z-20">
                    الساعة
                  </th>
                  <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[100px]">
                    التصرف الكلي (ل/ث)
                  </th>
                  <th colSpan={4} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs">
                    اللوحة الكهربية
                  </th>
                  {boosterPumps.map((pump) => (
                    <th key={pump.id} colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[130px]">
                      <div className="flex items-center gap-1 font-black justify-center text-sky-950">
                        <span>{pump.name}</span>
                      </div>
                      <div className="flex flex-wrap justify-center items-center gap-x-1 text-[10.5px] text-sky-800 font-bold mt-0.5">
                        {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                        {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                        {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                      </div>
                    </th>
                  ))}
                  {boosterInjectors.map((inj) => (
                    <th key={inj.id} colSpan={1} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[110px] bg-blue-100/70 text-blue-950 print:bg-transparent">
                      <div className="flex items-center gap-1 font-black justify-center text-blue-950">
                        <span>{inj.name}</span>
                      </div>
                      <div className="text-[10.5px] text-blue-800 font-bold mt-0.5">
                        {inj.dose !== undefined && inj.dose !== null && <span>(المقرر: {inj.dose} كجم/س)</span>}
                      </div>
                    </th>
                  ))}
                  {boosterPumps.length === 0 && (
                    <th colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-bold text-xs min-w-[130px] italic text-red-700">
                      لا توجد طلمبات بوستر مضافة بعد
                    </th>
                  )}
                  <th rowSpan={3} className="p-1.5 text-center align-middle font-black text-xs min-w-[180px]">
                    ملاحظات التشغيل الفنية
                  </th>
                </tr>
                <tr className="border-b border-slate-400/80">
                  <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[60px]">فولت (V)</th>
                  <th colSpan={3} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px]">الأمبير</th>
                  {boosterPumps.map((pump) => (
                    <Fragment key={pump.id}>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">تصرف (ل/ث)</th>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">أمبير (A)</th>
                    </Fragment>
                  ))}
                  {boosterInjectors.map((inj) => (
                    <th key={inj.id} rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[90px] bg-blue-100/70 text-blue-950 print:bg-transparent">جرعة (كجم/س)</th>
                  ))}
                  {boosterPumps.length === 0 && (
                    <>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                      <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                    </>
                  )}
                </tr>
                <tr>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه (1)</th>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه (2)</th>
                  <th className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه (3)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300 bg-white">
                {boosterDailySheet?.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="hover:bg-sky-50/40 transition-colors h-8">
                    <td className="p-1 border-l border-slate-300 text-center font-extrabold text-sky-950 bg-slate-100/80 print:bg-transparent text-[11.5px] select-none sticky right-0 z-10">
                      {row.hourLabel}
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-sky-50/50 print:bg-transparent text-sky-900 font-black text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">
                        {getBoosterRowTotalFlow(row)}
                      </div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 print:text-slate-900">
                      <EditableCell readOnly={!canEditSheets} value={row.voltage} onChange={(val) => handleBoosterCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                    </td>
                    <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 print:bg-transparent text-amber-800 font-extrabold text-[11.5px]">
                      <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                    </td>
                    {boosterPumps.map((pump) => {
                      const { flow, amps, activeMins, wasRunning } = getBoosterPumpDisplayValues(row, pump);
                      const cellBg = wasRunning ? 'bg-sky-50/70 border-b-2 border-b-sky-400 print:bg-transparent print:border-b-0' : '';
                      const cellTitle = wasRunning
                        ? `الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                        : `الطلمبة كانت متوقفة خلال هذه الساعة`;
                      return (
                        <Fragment key={pump.id}>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg} ${wasRunning ? 'print:text-sky-900 font-bold' : 'print:text-slate-600'}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={flow} onChange={(val) => handleBoosterPumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                            {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                          </td>
                          <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg} ${wasRunning ? 'print:text-amber-800 font-bold' : 'print:text-slate-600'}`} title={cellTitle}>
                            <EditableCell readOnly={!canEditSheets} value={amps} onChange={(val) => handleBoosterPumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                          </td>
                        </Fragment>
                      );
                    })}
                    {boosterPumps.length === 0 && (
                      <>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                        <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                      </>
                    )}
                    {boosterInjectors.map((inj) => {
                      const { dose, activeMins, wasRunning } = getBoosterInjectorDisplayValues(row, inj);
                      const cellBg = wasRunning ? 'bg-blue-50/70 border-b-2 border-b-blue-500 print:bg-transparent print:border-b-0' : '';
                      const cellTitle = wasRunning
                        ? `جهاز الحقن مسجل تشغيله لمدة ${activeMins} دقيقة خلال هذه الساعة`
                        : `جهاز الحقن كان متوقفاً خلال هذه الساعة`;
                      return (
                        <td key={inj.id} className={`p-0 border-l border-slate-300 h-8 relative ${cellBg} ${wasRunning ? 'print:text-blue-900 font-bold' : 'print:text-slate-600'}`} title={cellTitle}>
                          <EditableCell readOnly={!canEditSheets} value={dose} onChange={(val) => handleBoosterInjectorCellChange(rowIndex, inj.id, val)} placeholder="-" />
                          {wasRunning && <span className="print:hidden print-dot-hide absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-blue-600" title={`تشغيل: ${activeMins} دقيقة`} />}
                        </td>
                      );
                    })}
                    <td className="p-0 h-8 print:text-slate-900">
                      <EditableCell readOnly={!canEditSheets} value={row.notes} onChange={(val) => handleBoosterCellChange(rowIndex, 'notes', val)} placeholder="ملاحظات..." />
                    </td>
                  </tr>
                ))}
                {(!boosterDailySheet || boosterDailySheet.rows.length === 0) && (
                  <tr>
                    <td colSpan={7 + (boosterPumps.length > 0 ? boosterPumps.length * 2 : 2) + boosterInjectors.length} className="py-6 text-center text-slate-600 font-bold text-xs">
                      جاري تحميل مخطط التشغيل اليومي...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Print & PDF Auto-Split Hourly Tables (Max 5 booster pumps per block; injects continuation table when pumps+injectors exceed printable width, preserving Fixed + Electrical Panel columns on every block) */}
          <div className="hidden print:block space-y-2" dir="rtl">
            {(() => {
              const PUMP_CHUNK_SIZE = 5;
              const INJECTOR_CHUNK_SIZE = 7;
              const pumpChunks: Pump[][] = boosterPumps.length === 0
                ? [[]]
                : Array.from({ length: Math.ceil(boosterPumps.length / PUMP_CHUNK_SIZE) }, (_, i) =>
                    boosterPumps.slice(i * PUMP_CHUNK_SIZE, (i + 1) * PUMP_CHUNK_SIZE)
                  );

              const lastPumpCols = (pumpChunks[pumpChunks.length - 1].length || 1) * 2;
              const fitInjectorsOnLastPumpChunk =
                boosterInjectors.length === 0 || (lastPumpCols + boosterInjectors.length) <= 10;

              const injectorChunks: ChlorineInjector[][] = fitInjectorsOnLastPumpChunk
                ? []
                : Array.from({ length: Math.ceil(boosterInjectors.length / INJECTOR_CHUNK_SIZE) }, (_, i) =>
                    boosterInjectors.slice(i * INJECTOR_CHUNK_SIZE, (i + 1) * INJECTOR_CHUNK_SIZE)
                  );

              const totalBlocks = pumpChunks.length + injectorChunks.length;

              return (
                <>
                  {pumpChunks.map((pumpChunk, chunkIdx) => {
                    const isLastPumpChunk = chunkIdx === pumpChunks.length - 1;
                    const includeInjectorsHere = isLastPumpChunk && fitInjectorsOnLastPumpChunk && boosterInjectors.length > 0;
                    const includeNotesHere = isLastPumpChunk && fitInjectorsOnLastPumpChunk;

                    return (
                      <div key={`booster-print-chunk-${chunkIdx}`}>
                        {totalBlocks > 1 && (
                          <div className="flex items-center justify-between border-b-2 border-amber-800 pb-0.5 mb-1 text-[10px] font-black text-amber-950">
                            <span>
                              تابع سجل البوستر والكلور — الجزء ({chunkIdx + 1} من {totalBlocks}):{' '}
                              {pumpChunk.length > 0 ? pumpChunk.map((p) => p.name).join('، ') : 'طلمبات البوستر'}
                              {includeInjectorsHere ? ` وأجهزة الحقن (${boosterInjectors.map((inj) => inj.name).join('، ')})` : ''}
                              {includeNotesHere ? ' وملاحظات التشغيل' : ''}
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
                                  <div className="flex flex-wrap justify-center items-center gap-x-1 text-[9px] text-sky-800 font-extrabold">
                                    {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                                    {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                                    {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                                  </div>
                                </th>
                              ))}
                              {pumpChunk.length === 0 && (
                                <th colSpan={2} className="text-center align-middle font-bold italic text-red-700">
                                  لا توجد طلمبات بوستر مضافة بعد
                                </th>
                              )}
                              {includeInjectorsHere && boosterInjectors.map((inj) => (
                                <th key={inj.id} colSpan={1} className="text-center align-middle font-black text-blue-950">
                                  <div className="font-black text-blue-950">{inj.name}</div>
                                  {inj.dose !== undefined && inj.dose !== null && (
                                    <div className="text-[9px] text-blue-800 font-extrabold">(المقرر: {inj.dose} كجم/س)</div>
                                  )}
                                </th>
                              ))}
                              {includeNotesHere && (
                                <th rowSpan={3} className="text-center align-middle font-black text-sky-950">ملاحظات التشغيل الفنية</th>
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
                              {includeInjectorsHere && boosterInjectors.map((inj) => (
                                <th key={inj.id} rowSpan={2} className="text-center align-middle font-extrabold text-blue-950">جرعة (كجم/س)</th>
                              ))}
                            </tr>
                            <tr>
                              <th className="text-center align-middle font-extrabold">وجه ١</th>
                              <th className="text-center align-middle font-extrabold">وجه ٢</th>
                              <th className="text-center align-middle font-extrabold">وجه ٣</th>
                            </tr>
                          </thead>
                          <tbody>
                            {boosterDailySheet?.rows.map((row, rowIndex) => (
                              <tr key={rowIndex}>
                                <td className="font-black text-sky-950 whitespace-nowrap">{row.hourLabel}</td>
                                <td className="font-mono font-black text-sky-900">{getBoosterRowTotalFlow(row)}</td>
                                <td className="font-mono font-bold text-slate-900">{row.voltage || '-'}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                {pumpChunk.map((pump) => {
                                  const { flow, amps, wasRunning } = getBoosterPumpDisplayValues(row, pump);
                                  return (
                                    <Fragment key={pump.id}>
                                      <td className={`font-mono ${wasRunning ? 'font-black text-sky-900' : 'font-semibold text-slate-600'}`}>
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
                                {includeInjectorsHere && boosterInjectors.map((inj) => {
                                  const { dose, wasRunning } = getBoosterInjectorDisplayValues(row, inj);
                                  return (
                                    <td key={inj.id} className={`font-mono ${wasRunning ? 'font-black text-blue-900' : 'font-semibold text-slate-600'}`}>
                                      {dose || '-'}
                                    </td>
                                  );
                                })}
                                {includeNotesHere && (
                                  <td className="text-right font-semibold text-slate-900 whitespace-normal break-words min-w-[110px]">
                                    {row.notes || '-'}
                                  </td>
                                )}
                              </tr>
                            ))}
                            {(!boosterDailySheet || boosterDailySheet.rows.length === 0) && (
                              <tr>
                                <td
                                  colSpan={6 + (pumpChunk.length > 0 ? pumpChunk.length * 2 : 2) + (includeInjectorsHere ? boosterInjectors.length : 0) + (includeNotesHere ? 1 : 0)}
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
                  })}

                  {injectorChunks.map((injChunk, injIdx) => {
                    const blockNum = pumpChunks.length + injIdx + 1;
                    const isLastInjChunk = injIdx === injectorChunks.length - 1;
                    return (
                      <div key={`booster-inj-print-chunk-${injIdx}`}>
                        <div className="flex items-center justify-between border-b-2 border-blue-800 pb-0.5 mb-1.5 text-[10.5px] font-black text-blue-950">
                          <span>
                            تابع سجل البوستر والكلور — الجزء ({blockNum} من {totalBlocks}): أجهزة حقن الكلور ({injChunk.map((i) => i.name).join('، ')})
                            {isLastInjChunk ? ' وملاحظات التشغيل' : ''}
                          </span>
                          <span className="text-[9.5px] font-bold text-slate-700">
                            الأعمدة الثابتة واللوحة الكهربية متكررة لسهولة المطابقة
                          </span>
                        </div>
                        <table className="w-full text-[10px] text-center border-collapse tabular-nums">
                          <thead>
                            <tr>
                              <th rowSpan={3} className="text-center align-middle font-black text-sky-950">الساعة</th>
                              <th rowSpan={3} className="text-center align-middle font-black text-sky-950">التصرف الكلي (ل/ث)</th>
                              <th colSpan={4} className="text-center align-middle font-black text-sky-950">اللوحة الكهربية</th>
                              {injChunk.map((inj) => (
                                <th key={inj.id} colSpan={1} className="text-center align-middle font-black text-blue-950">
                                  <div className="font-black text-blue-950">{inj.name}</div>
                                  {inj.dose !== undefined && inj.dose !== null && (
                                    <div className="text-[9px] text-blue-800 font-extrabold">(المقرر: {inj.dose} كجم/س)</div>
                                  )}
                                </th>
                              ))}
                              {isLastInjChunk && (
                                <th rowSpan={3} className="text-center align-middle font-black text-sky-950">ملاحظات التشغيل الفنية</th>
                              )}
                            </tr>
                            <tr>
                              <th rowSpan={2} className="text-center align-middle font-extrabold">فولت (V)</th>
                              <th colSpan={3} className="text-center align-middle font-extrabold">الأمبير</th>
                              {injChunk.map((inj) => (
                                <th key={inj.id} rowSpan={2} className="text-center align-middle font-extrabold text-blue-950">جرعة (كجم/س)</th>
                              ))}
                            </tr>
                            <tr>
                              <th className="text-center align-middle font-extrabold">وجه ١</th>
                              <th className="text-center align-middle font-extrabold">وجه ٢</th>
                              <th className="text-center align-middle font-extrabold">وجه ٣</th>
                            </tr>
                          </thead>
                          <tbody>
                            {boosterDailySheet?.rows.map((row, rowIndex) => (
                              <tr key={rowIndex}>
                                <td className="font-black text-sky-950 whitespace-nowrap">{row.hourLabel}</td>
                                <td className="font-mono font-black text-sky-900">{getBoosterRowTotalFlow(row)}</td>
                                <td className="font-mono font-bold text-slate-900">{row.voltage || '-'}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                <td className="font-mono font-bold text-amber-800">{getBoosterRowTotalAmps(row)}</td>
                                {injChunk.map((inj) => {
                                  const { dose, wasRunning } = getBoosterInjectorDisplayValues(row, inj);
                                  return (
                                    <td key={inj.id} className={`font-mono ${wasRunning ? 'font-black text-blue-900' : 'font-semibold text-slate-600'}`}>
                                      {dose || '-'}
                                    </td>
                                  );
                                })}
                                {isLastInjChunk && (
                                  <td className="text-right font-semibold text-slate-900 whitespace-normal break-words min-w-[110px]">
                                    {row.notes || '-'}
                                  </td>
                                )}
                              </tr>
                            ))}
                            {(!boosterDailySheet || boosterDailySheet.rows.length === 0) && (
                              <tr>
                                <td
                                  colSpan={6 + injChunk.length + (isLastInjChunk ? 1 : 0)}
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
                  })}
                </>
              );
            })()}
          </div>

          {/* Printable Booster/Chlorine Day Events & Signatures */}
          <div className="hidden print:block mt-2 text-right">
            <h3 className="text-[12px] font-black text-amber-950 border-b-2 border-amber-700 pb-0.5 mb-1">
              خامساً: سجل أحداث البوستر ومنظومة الكلور بتاريخ {selectedBoosterDate}
            </h3>
            {(() => {
              const dayEvs = boosterEvents.filter(e => {
                const d = new Date(e.timestamp);
                const str = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                return str === selectedBoosterDate;
              });
              return (
                <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                  <thead className="font-black">
                    <tr>
                      <th className="p-1.5 border border-slate-400 text-right">المعدة / الجهاز</th>
                      <th className="p-1.5 border border-slate-400">الحدث</th>
                      <th className="p-1.5 border border-slate-400">التشغيل</th>
                      <th className="p-1.5 border border-slate-400">الإيقاف</th>
                      <th className="p-1.5 border border-slate-400">المدة</th>
                      <th className="p-1.5 border border-slate-400 text-right">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayEvs.slice(0, 30).map(ev => {
                      const d = getBoosterEventDetails(ev);
                      return (
                        <tr key={ev.id}>
                          <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{ev.pumpName}</td>
                          <td className={`p-1.5 border border-slate-400 font-extrabold ${ev.type === 'start' || ev.type === 'add' ? 'text-emerald-800' : 'text-rose-800'}`}>{ev.type === 'start' ? 'تشغيل' : ev.type === 'stop' ? 'إيقاف' : ev.type === 'add' ? 'إضافة' : 'إزالة'}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.startTime}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.stopTime}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{d.duration}</td>
                          <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-800">{ev.note || '—'}</td>
                        </tr>
                      );
                    })}
                    {dayEvs.length === 0 && (
                      <tr><td colSpan={6} className="p-2 font-bold text-slate-700">لا توجد أحداث تشغيل مسجلة في هذا التاريخ</td></tr>
                    )}
                  </tbody>
                </table>
              );
            })()}
            <PrintReportSignatures preparedBy={operator} />
          </div>
        </PrintReportLayout>
      </section>

      {/* Events Log List */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print" id="boosterEventsSection">
        <div className="border-b border-slate-200 pb-2 mb-3">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-sky-700" />
            سجل أحداث وتشغيل بوستر الكلور
          </h2>
        </div>

        <div className="flex flex-wrap gap-2.5 items-center mb-3">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-sky-700" />
            <select
              value={boosterFilterPumpId}
              onChange={(e) => setBoosterFilterPumpId(e.target.value)}
              className="bg-white border border-slate-300 text-slate-900 px-2.5 py-1 rounded-lg text-xs font-bold outline-none cursor-pointer focus:border-sky-600"
            >
              <option value="all">كل المعدات والأجهزة</option>
              <optgroup label="طلمبات البوستر">
                {boosterPumps.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </optgroup>
              <optgroup label="أجهزة حقن الكلور">
                {boosterInjectors.map(inj => (
                  <option key={inj.id} value={inj.id}>{inj.name}</option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder="البحث في الملاحظات أو المديرين..."
              value={boosterSearchQuery}
              onChange={(e) => setBoosterSearchQuery(e.target.value)}
              className="bg-white border border-slate-300 text-slate-900 pl-8 pr-3 py-1 rounded-lg text-xs outline-none w-full focus:border-sky-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-xs text-right border-collapse tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-bold text-right">المعدة / الجهاز</th>
                <th className="py-2 px-3 font-bold text-center">الحدث</th>
                <th className="py-2 px-3 font-bold text-right">ساعة التشغيل</th>
                <th className="py-2 px-3 font-bold text-right">ساعة التوقف</th>
                <th className="py-2 px-3 font-bold text-right">إجمالي ساعات التشغيل</th>
                <th className="py-2 px-3 font-bold text-right">مدير المحطة</th>
                <th className="py-2 px-3 font-bold text-right">الملاحظات الفنية</th>
                {canDeleteLogs && <th className="py-2 px-3 w-12 text-center font-bold">حذف</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBoosterEvents.map((e) => {
                const details = getBoosterEventDetails(e);
                return (
                  <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-3 font-bold text-slate-900">{e.pumpName}</td>
                    <td className="py-2 px-3 text-center">
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded border ${
                        e.type === 'start'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : e.type === 'stop'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-sky-50 text-sky-700 border-sky-200'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-800 font-semibold" style={{ direction: 'ltr' }}>{details.startTime}</td>
                    <td className="py-2 px-3 text-slate-800 font-semibold" style={{ direction: 'ltr' }}>{details.stopTime}</td>
                    <td className="py-2 px-3 text-sky-700 font-bold font-mono">{details.duration}</td>
                    <td className="py-2 px-3 text-slate-800 font-medium">{e.operator || '—'}</td>
                    <td className="py-2 px-3 text-slate-600">{e.note || '—'}</td>
                    {canDeleteLogs && (
                      <td className="py-2 px-3 text-center">
                        <button
                          onClick={() => handleDeleteBoosterEvent(e.id)}
                          className="text-slate-400 hover:text-red-600 font-bold text-xs transition-colors cursor-pointer"
                          title="حذف الحدث من السجل"
                        >
                          ✕
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredBoosterEvents.length === 0 && (
                <tr>
                  <td colSpan={canDeleteLogs ? 8 : 7} className="py-6 text-center text-slate-500 italic">
                    لا توجد أحداث مطابقة للبحث أو الفلترة.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modals specific to Chlorine Booster Tab */}
      {boosterStopPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">إيقاف تشغيل طلمبة بوستر الكلور</h3>
            <p className="text-slate-600 text-xs mb-3">أنت على وشك تسجيل إيقاف "{boosterStopPumpModal.name}"</p>
            <textarea
              placeholder="ملاحظات فنية (اختياري)..."
              value={boosterStopNote}
              onChange={(e) => setBoosterStopNote(e.target.value)}
              className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none min-h-[76px] focus:border-sky-600"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setBoosterStopPumpModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmStopBoosterPump}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeletePumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف طلمبة الكلور</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف طلمبة بوستر الكلور "{boosterDeletePumpModal.name}"؟ سيتم الاحتفاظ بسجل العمليات.</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setBoosterDeletePumpModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterPump}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeleteEventModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف حدث من السجل</h3>
            <p className="text-slate-600 text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟ لا يمكن التراجع عن هذا الإجراء.</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setBoosterDeleteEventModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterEvent}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddBoosterPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3">إضافة طلمبة بوستر كلور جديدة</h3>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">اسم طلمبة البوستر:</label>
                <input
                  type="text"
                  placeholder="مثال: بوستر كلور 4"
                  value={newBoosterPumpName}
                  onChange={(e) => setNewBoosterPumpName(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-bold">تصرف طلمبة الكلور (لتر/ثانية):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpDischarge}
                  onChange={(e) => setNewBoosterPumpDischarge(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none text-left focus:border-sky-600 tabular-nums"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-bold">ضغط دفع الكلور (بار):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpPressure}
                  onChange={(e) => setNewBoosterPumpPressure(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none text-left focus:border-sky-600 tabular-nums"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-bold">أمبير طلمبة الكلور (أمبير):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpAmperage}
                  onChange={(e) => setNewBoosterPumpAmperage(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none text-left focus:border-sky-600 tabular-nums"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowAddBoosterPumpModal(false)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmAddBoosterPump}
                className="bg-sky-700 hover:bg-sky-800 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterStopInjectorModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">إيقاف تشغيل جهاز حقن الكلور</h3>
            <p className="text-slate-600 text-xs mb-3">أنت على وشك تسجيل إيقاف "{boosterStopInjectorModal.name}"</p>
            <textarea
              placeholder="ملاحظات فنية (اختياري)..."
              value={boosterStopInjectorNote}
              onChange={(e) => setBoosterStopInjectorNote(e.target.value)}
              className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none min-h-[76px] focus:border-sky-600"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setBoosterStopInjectorModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmStopBoosterInjector}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeleteInjectorModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف جهاز حقن الكلور</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف جهاز حقن الكلور "{boosterDeleteInjectorModal.name}"؟ سيتم الاحتفاظ بسجل العمليات.</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setBoosterDeleteInjectorModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterInjector}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddBoosterInjectorModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3">إضافة جهاز حقن كلور جديد</h3>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">اسم جهاز حقن الكلور:</label>
                <input
                  type="text"
                  placeholder="مثال: جهاز حقن كلور 3"
                  value={newBoosterInjectorName}
                  onChange={(e) => setNewBoosterInjectorName(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-bold">معدل الجرعة الافتراضية (كجم/ساعة):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="مثال: 0.85 (اختياري)..."
                  value={newBoosterInjectorDose}
                  onChange={(e) => setNewBoosterInjectorDose(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none text-left focus:border-sky-600 tabular-nums"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowAddBoosterInjectorModal(false)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmAddBoosterInjector}
                className="bg-sky-700 hover:bg-sky-800 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Chlorine Cylinder Modal */}
      {showAddCylinderModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-amber-800 mb-3 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-amber-600" />
              إضافة اسطوانة / برميل كلور جديد
            </h3>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">رقم / كود اسطوانة الكلور:</label>
                <input
                  type="text"
                  placeholder="مثال: اسطوانة كلور رقم (4)"
                  value={newCylinderCode}
                  onChange={(e) => setNewCylinderCode(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-amber-600 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1 font-bold">السعة الكلية (كجم):</label>
                  <input
                    type="number"
                    value={newCylinderCapacity}
                    onChange={(e) => setNewCylinderCapacity(e.target.value)}
                    className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-amber-600 font-mono font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 mb-1 font-bold">غاز الكلور المتبقي (كجم):</label>
                  <input
                    type="number"
                    value={newCylinderGasWeight}
                    onChange={(e) => setNewCylinderGasWeight(e.target.value)}
                    className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-amber-600 font-mono font-bold tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">الموقف / رقم القاعدة:</label>
                <input
                  type="text"
                  placeholder="مثال: قاعدة 4 - حارة A"
                  value={newCylinderPosition}
                  onChange={(e) => setNewCylinderPosition(e.target.value)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">الحالة التشغيلية:</label>
                <select
                  value={newCylinderStatus}
                  onChange={(e) => setNewCylinderStatus(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none font-bold focus:border-amber-600"
                >
                  <option value="in_service">في الخدمة</option>
                  <option value="full">ممتلئة</option>
                  <option value="standby">احتياطي</option>
                  <option value="empty">فارغة</option>
                  <option value="maintenance">صيانة</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowAddCylinderModal(false)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={handleConfirmAddCylinder}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3.5 py-1.5 rounded-lg text-xs cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Cylinder Modal */}
      {deleteCylinderModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-red-700 mb-1.5">تأكيد حذف اسطوانة الكلور</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deleteCylinderModal.code}"؟</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteCylinderModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteCylinder}
                className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
