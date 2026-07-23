import { useState, useEffect, Fragment } from 'react';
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
  Scale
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
import { Pump, PumpEvent, DailySheet, DailySheetRow, ChlorineInjector, ChlorineCylinder } from '../types';
import { EditableCell } from './EditableCell';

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
}

export function BoosterChlorinePumpsTab({ operator, stationName, setErrorMessage, selectedStationId }: BoosterChlorinePumpsTabProps) {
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
    let total = pump.totalSeconds;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const getBoosterInjectorLiveSeconds = (inj: ChlorineInjector) => {
    let total = inj.totalSeconds;
    if (inj.status === 'running' && inj.currentStart) {
      total += (Date.now() - inj.currentStart) / 1000;
    }
    return total;
  };

  const handleToggleBoosterPump = async (pumpId: string) => {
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
    if (!boosterStopInjectorModal) return;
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
    if (!boosterDailySheet) return;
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
    setNewBoosterInjectorName(`جهاز حقن كلور ${boosterInjectors.length + 1}`);
    setNewBoosterInjectorDose('');
    setShowAddBoosterInjectorModal(true);
  };

  const confirmAddBoosterInjector = async () => {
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
    setBoosterDeleteInjectorModal({ id, name });
  };

  const confirmDeleteBoosterInjector = async () => {
    if (!boosterDeleteInjectorModal) return;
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
    if (!newName.trim()) return;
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
    if (!boosterStopPumpModal) return;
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
    setNewBoosterPumpName(`طلمبة بوستر كلور ${boosterPumps.length + 1}`);
    setNewBoosterPumpDischarge('');
    setNewBoosterPumpPressure('');
    setNewBoosterPumpAmperage('');
    setShowAddBoosterPumpModal(true);
  };

  const confirmAddBoosterPump = async () => {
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
    setBoosterDeletePumpModal({ id: pumpId, name });
  };

  const confirmDeleteBoosterPump = async () => {
    if (!boosterDeletePumpModal) return;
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
    if (!newName.trim()) return;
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
    setBoosterDeleteEventModal(eventId);
  };

  const confirmDeleteBoosterEvent = async () => {
    if (!boosterDeleteEventModal) return;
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
    if (!boosterDailySheet) return;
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
    if (!boosterDailySheet) return;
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

  const filteredBoosterEvents = boosterEvents.filter(e => {
    const matchPump = boosterFilterPumpId === 'all' || e.pumpId === boosterFilterPumpId;
    const searchLower = boosterSearchQuery.toLowerCase();
    const matchSearch = !searchLower ||
      e.note.toLowerCase().includes(searchLower) ||
      e.operator.toLowerCase().includes(searchLower) ||
      e.pumpName.toLowerCase().includes(searchLower);
    return matchPump && matchSearch;
  });

  return (
    <>
      {/* Booster Chlorine Pumps Action Buttons */}
      <div className="flex flex-wrap gap-3 mb-6 no-print" id="boosterActionRow">
        <button
          onClick={handleAddBoosterPump}
          className="btn bg-brand-cyan text-[#0d2530] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          إضافة طلمبة بوستر كلور جديدة
        </button>
        <button
          onClick={handleAddBoosterInjector}
          className="btn bg-brand-cyan/20 border border-brand-cyan/50 text-brand-cyan hover:bg-brand-cyan/30 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          إضافة جهاز حقن كلور جديد
        </button>
        <button
          onClick={() => setShowAddCylinderModal(true)}
          className="btn bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Flame className="w-4 h-4 text-amber-400" />
          إضافة اسطوانة كلور جديدة
        </button>
        <button
          onClick={handleExportBoosterDailySheetCsv}
          className="btn bg-brand-green text-[#072412] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Download className="w-4 h-4" />
          تصدير مخطط التشغيل اليومي (CSV)
        </button>
        <button
          onClick={handleExportBoosterCsv}
          className="btn bg-panel-alt border border-border-custom text-text-main hover:brightness-110 active:scale-95 transition-all flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-md cursor-pointer"
        >
          <Download className="w-4 h-4 text-brand-amber" />
          تصدير سجل أحداث التشغيل (CSV)
        </button>
      </div>

      {/* Equipment Sections */}
      <div className="border-b border-border-custom/50 pb-2 mb-4">
        <h2 className="text-base font-extrabold text-brand-cyan flex items-center gap-2">
          <Droplet className="w-5 h-5" />
          طلمبات بوستر الكلور
        </h2>
      </div>

      {/* Equipment Cards Grid */}
      <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-10 no-print" id="boosterPumpCardsGrid">
        {boosterPumps.map((pump) => {
          const isRunning = pump.status === 'running';
          const liveSecs = getBoosterPumpLiveSeconds(pump);
          const pumpEvents = boosterEvents.filter(e => e.pumpId === pump.id);
          const lastEvent = pumpEvents[0];

          return (
            <div
              key={pump.id}
              id={`booster-pump-card-${pump.id}`}
              className="card bg-gradient-to-b from-panel to-panel-alt border border-border-custom rounded-xl p-3.5 relative shadow-lg overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full transition-all duration-500 shrink-0 ${isRunning ? 'bg-brand-green shadow-[0_0_8px_1px_rgba(82,193,122,0.6)]' : 'bg-gray-500'}`}></span>
                    <input
                      type="text"
                      value={pump.name}
                      title="انقر لتعديل الاسم"
                      onChange={(e) => handleRenameBoosterPump(pump.id, e.target.value)}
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { discharge: val });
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { pressure: val });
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
                          await updateDoc(doc(db, 'stations', selectedStationId, 'boosterPumps', pump.id), { amperage: val });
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
                  const element = document.getElementById('boosterHourlySection');
                  if (element) element.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full mt-2.5 bg-panel-alt hover:bg-panel-alt/80 border border-border-custom/40 hover:border-brand-blue/30 text-text-dim hover:text-brand-blue text-[10px] font-bold py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all duration-200 cursor-pointer no-print"
                title="عرض وتعديل قراءات هذه الطلمبة في مخطط التشغيل الـ 24 ساعة"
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
                    onClick={() => handleToggleBoosterPump(pump.id)}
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
                    title="حذف الطلمبة"
                    onClick={() => handleDeleteBoosterPump(pump.id, pump.name)}
                    className="p-1 text-text-dim hover:text-brand-red rounded-md hover:bg-brand-red/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {boosterPumps.length === 0 && (
          <div className="col-span-full bg-panel/30 border border-dashed border-border-custom rounded-xl py-12 text-center text-text-dim text-sm">
            لا توجد طلمبات بوستر كلور مضافة بعد. اضغط على "إضافة طلمبة بوستر كلور جديدة" للبدء.
          </div>
        )}
      </main>

      {/* Chlorine Dosing Devices Section */}
      <div className="border-b border-border-custom/50 pb-2 mb-4 mt-8">
        <h2 className="text-base font-extrabold text-brand-cyan flex items-center gap-2">
          <Activity className="w-5 h-5" />
          أجهزة حقن الكلور
        </h2>
      </div>

      <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-10 no-print" id="boosterInjectorCardsGrid">
        {boosterInjectors.map((inj) => {
          const isRunning = inj.status === 'running';
          const liveSecs = getBoosterInjectorLiveSeconds(inj);
          const injEvents = boosterEvents.filter(e => e.pumpId === inj.id);
          const lastEvent = injEvents[0];

          return (
            <div
              key={inj.id}
              id={`booster-injector-card-${inj.id}`}
              className="card bg-gradient-to-b from-panel to-panel-alt border border-border-custom rounded-xl p-3.5 relative shadow-lg overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full transition-all duration-500 shrink-0 ${isRunning ? 'bg-brand-cyan shadow-[0_0_8px_1px_rgba(6,182,212,0.6)]' : 'bg-gray-500'}`}></span>
                    <input
                      type="text"
                      value={inj.name}
                      title="انقر لتعديل الاسم"
                      onChange={(e) => handleRenameBoosterInjector(inj.id, e.target.value)}
                      className="injector-name bg-transparent font-black text-text-main text-sm border-none outline-none focus:border-b focus:border-dashed focus:border-brand-blue/60 w-24"
                    />
                  </div>
                  <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${isRunning ? 'bg-brand-cyan/15 text-brand-cyan' : 'bg-text-dim/10 text-text-dim'}`}>
                    {isRunning ? 'يعمل' : 'متوقف'}
                  </span>
                </div>

                <div className="mb-3 bg-panel-alt/50 p-2 rounded-lg border border-border-custom/30">
                  <div className="text-[9px] text-text-dim font-bold tracking-wider mb-1">عداد التشغيل:</div>
                  {renderOdometer(liveSecs, true)}
                </div>

                <div className="bg-panel/30 border border-border-custom/20 rounded-lg p-2 text-xs flex justify-between items-center mb-1">
                  <span className="text-text-dim text-[10px] font-bold">جرعة الحقن:</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="any"
                      value={inj.dose ?? ''}
                      placeholder="-"
                      title="انقر لتعديل الجرعة"
                      onChange={(e) => handleUpdateBoosterInjectorDose(inj.id, e.target.value)}
                      className="w-16 bg-panel-alt border border-border-custom text-text-main text-center rounded px-1.5 py-0.5 text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                    />
                    <span className="text-text-dim text-[9px] font-black">كجم/ساعة</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  const element = document.getElementById('boosterHourlySection');
                  if (element) element.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full mt-2.5 bg-panel-alt hover:bg-panel-alt/80 border border-border-custom/40 hover:border-brand-blue/30 text-text-dim hover:text-brand-blue text-[10px] font-bold py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all duration-200 cursor-pointer no-print"
                title="عرض وتعديل جرعة هذا الجهاز في مخطط التشغيل الـ 24 ساعة"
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
                    onClick={() => handleToggleBoosterInjector(inj.id)}
                    className={`btn px-2.5 py-1 text-[10px] font-black rounded-md flex items-center gap-1 transition-all cursor-pointer ${
                      isRunning
                        ? 'bg-brand-red text-[#380a0a]'
                        : 'bg-brand-cyan text-[#082a30]'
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
                    title="حذف جهاز الحقن"
                    onClick={() => handleDeleteBoosterInjector(inj.id, inj.name)}
                    className="p-1 text-text-dim hover:text-brand-red rounded-md hover:bg-brand-red/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {boosterInjectors.length === 0 && (
          <div className="col-span-full bg-panel/30 border border-dashed border-border-custom rounded-xl py-12 text-center text-text-dim text-sm">
            لا توجد أجهزة حقن كلور مضافة بعد. اضغط على "إضافة جهاز حقن كلور جديد" للبدء.
          </div>
        )}
      </main>

      {/* Chlorine Cylinders & Drums Section (قسم اسطوانات وبراميل الكلور) */}
      <div className="border-b border-border-custom/50 pb-2 mb-4 mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-amber-400 flex items-center gap-2">
          <Flame className="w-5 h-5 text-amber-400" />
          قسم اسطوانات وبراميل الكلور (عنبر الكلور)
        </h2>
        <div className="flex items-center gap-2 text-xs text-text-dim">
          <span>إجمالي الغاز المتاح: <strong className="text-amber-300 font-mono">{chlorineCylinders.reduce((s, c) => s + (c.currentGasWeightKg || 0), 0)} كجم</strong></span>
          <span className="bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-bold">
            في الخدمة: {chlorineCylinders.filter(c => c.status === 'in_service').length}
          </span>
        </div>
      </div>

      <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 mb-10 no-print" id="chlorineCylindersGrid">
        {chlorineCylinders.map((cyl) => {
          const cap = cyl.capacityKg || 1000;
          const gas = cyl.currentGasWeightKg || 0;
          const pct = Math.min(100, Math.max(0, (gas / cap) * 100));
          const isSafe = cyl.leakCheckStatus !== 'leak';

          return (
            <div
              key={cyl.id}
              className={`card bg-panel border rounded-xl p-4 space-y-3 relative shadow-lg overflow-hidden flex flex-col justify-between ${
                cyl.status === 'in_service' 
                  ? 'border-emerald-500/40 bg-emerald-950/10' 
                  : cyl.status === 'full' 
                  ? 'border-blue-500/40 bg-blue-950/10' 
                  : 'border-border-custom'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${cyl.status === 'in_service' ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'}`} />
                    <input
                      type="text"
                      className="bg-transparent font-black text-white text-sm outline-none focus:border-b focus:border-amber-400 w-36"
                      value={cyl.code}
                      onChange={async (e) => {
                        await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { code: e.target.value });
                      }}
                    />
                  </div>
                  <span className="text-[10px] bg-panel-alt px-2 py-0.5 rounded text-text-dim border border-border-custom font-bold">
                    {cyl.position || 'قاعدة'}
                  </span>
                </div>

                {/* Level Gauge */}
                <div className="space-y-1 bg-panel-alt/50 p-2.5 rounded-lg border border-border-custom/40 my-2">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-text-dim font-bold">غاز الكلور المتبقي:</span>
                    <span className="font-mono text-amber-300 font-black">{gas} / {cap} كجم ({pct.toFixed(0)}%)</span>
                  </div>
                  <div className="w-full bg-panel rounded-full h-2 overflow-hidden border border-border-custom/40">
                    <div 
                      className={`h-full transition-all duration-300 rounded-full ${
                        pct > 50 ? 'bg-emerald-400' : pct > 20 ? 'bg-amber-400' : 'bg-rose-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Editable Gas Weight & Status */}
                <div className="grid grid-cols-2 gap-2 text-xs my-2">
                  <div>
                    <label className="text-[10px] text-text-dim block font-bold mb-0.5">وزن الغاز (كجم):</label>
                    <input
                      type="number"
                      className="w-full bg-panel border border-border-custom rounded px-2 py-1 text-center font-mono font-black text-amber-300 outline-none focus:border-amber-400"
                      value={cyl.currentGasWeightKg ?? ''}
                      onChange={async (e) => {
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { currentGasWeightKg: val });
                      }}
                    />
                  </div>

                  <div>
                    <label className="text-[10px] text-text-dim block font-bold mb-0.5">الحالة التشغيلية:</label>
                    <select
                      className="w-full bg-panel border border-border-custom rounded px-1 py-1 text-[11px] font-bold text-white outline-none"
                      value={cyl.status}
                      onChange={async (e) => {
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
                  <span className="text-[10px] text-text-dim font-bold">فحص التسريب:</span>
                  <button
                    onClick={async () => {
                      const nextStatus = isSafe ? 'leak' : 'safe';
                      await updateDoc(doc(db, 'stations', selectedStationId, 'chlorineCylinders', cyl.id), { leakCheckStatus: nextStatus });
                    }}
                    className={`px-2 py-1 rounded text-[10px] font-black flex items-center gap-1 cursor-pointer ${
                      isSafe ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-bounce'
                    }`}
                  >
                    <ShieldAlert className={`w-3 h-3 ${isSafe ? 'text-emerald-400' : 'text-rose-400'}`} />
                    {isSafe ? 'سليمة - لا يوجد تسريب' : 'تحذير: يوجد تسريب!'}
                  </button>
                </div>
              </div>

              {/* Card Footer Delete */}
              <div className="flex justify-end pt-2 border-t border-border-custom/30 mt-2">
                <button
                  onClick={() => setDeleteCylinderModal({ id: cyl.id, code: cyl.code })}
                  className="p-1 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded transition-colors cursor-pointer"
                  title="حذف الاسطوانة"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
        {chlorineCylinders.length === 0 && (
          <div className="col-span-full bg-panel/30 border border-dashed border-border-custom rounded-xl py-8 text-center text-text-dim text-xs">
            لا توجد اسطوانات كلور مضافة. اضغط على "إضافة اسطوانة كلور جديدة" للبدء.
          </div>
        )}
      </main>

      {/* Booster 24-hour Daily Sheet */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 mb-8" id="boosterHourlySection">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-border-custom/50 pb-4 mb-5 no-print">
          <div>
            <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
              <Calendar className="w-5 h-5 text-brand-cyan" />
              مخطط وبيان تشغيل طلمبات بوستر الكلور اليومي (٢٤ ساعة)
            </h2>
            <p className="text-text-dim text-xs mt-0.5">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-text-dim">تاريخ البيان:</span>
            <input
              type="date"
              value={selectedBoosterDate}
              onChange={(e) => setSelectedBoosterDate(e.target.value || getTodayStr())}
              className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-blue"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-custom" dir="rtl">
          <table className="w-full text-xs text-center border-collapse">
            <thead className="bg-[#e2f1f6] text-[#0d2e3a] border-b-2 border-black font-sans select-none">
              <tr className="border-b border-black">
                <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[80px] sticky right-0 bg-[#e2f1f6] z-20">
                  الساعة
                </th>
                <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[120px]">
                  التصرف الكلي (ل/ث)
                </th>
                <th colSpan={4} className="p-2 border-l border-black text-center align-middle font-black text-xs">
                  اللوحة الكهربية
                </th>
                {boosterPumps.map((pump) => (
                  <th key={pump.id} colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px]">
                    <div className="flex items-center gap-1 font-black justify-center">
                      <span>{pump.name}</span>
                    </div>
                    <div className="flex flex-wrap justify-center items-center gap-x-1.5 text-[9.5px] text-[#133c4a] font-extrabold mt-0.5">
                      {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} لتر/ث)</span>}
                      {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                      {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                    </div>
                  </th>
                ))}
                {boosterInjectors.map((inj) => (
                  <th key={inj.id} colSpan={1} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[120px] bg-[#dbeafe] text-[#1e3a8a]">
                    <div className="flex items-center gap-1 font-black justify-center">
                      <span>{inj.name}</span>
                    </div>
                    <div className="text-[9.5px] text-[#2563eb] font-extrabold mt-0.5">
                      {inj.dose !== undefined && inj.dose !== null && <span>(المقرر: {inj.dose} كجم/س)</span>}
                    </div>
                  </th>
                ))}
                {boosterPumps.length === 0 && (
                  <th colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px] italic text-[#7f1d1d]">
                    لا توجد طلمبات بوستر مضافة بعد
                  </th>
                )}
                <th rowSpan={3} className="p-2 text-center align-middle font-black text-xs min-w-[220px]">
                  ملاحظات التشغيل الفنية
                </th>
              </tr>
              <tr className="border-b border-black">
                <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[70px]">فولت (V)</th>
                <th colSpan={3} className="p-1 border-l border-black text-center align-middle font-black text-[10px]">الامبيـــــر</th>
                {boosterPumps.map((pump) => (
                  <Fragment key={pump.id}>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">تصرف (ل/ث)</th>
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">أمبير (A)</th>
                  </Fragment>
                ))}
                {boosterInjectors.map((inj) => (
                  <th key={inj.id} rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[100px] bg-[#dbeafe] text-[#1e3a8a]">جرعة (كجم/س)</th>
                ))}
                {boosterPumps.length === 0 && (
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
              {boosterDailySheet?.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="hover:bg-white/[0.02] transition-colors h-9">
                  <td className="p-1.5 border-l border-border-custom text-center font-bold text-brand-cyan bg-panel-alt/90 text-[11px] select-none sticky right-0 z-10">
                    {row.hourLabel}
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/25 text-brand-cyan font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">
                      {getBoosterRowTotalFlow(row)}
                    </div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9">
                    <EditableCell value={row.voltage} onChange={(val) => handleBoosterCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                  </td>
                  <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                    <div className="w-full h-full flex items-center justify-center">{getBoosterRowTotalAmps(row)}</div>
                  </td>
                  {boosterPumps.map((pump) => {
                    const { flow, amps, activeMins, wasRunning } = getBoosterPumpDisplayValues(row, pump);
                    const cellBg = wasRunning ? 'bg-[#15bfeb]/[0.08] border-b-2 border-b-brand-cyan/30' : '';
                    const cellTitle = wasRunning
                      ? `⏱️ الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                      : `⏱️ الطلمبة كانت متوقفة خلال هذه الساعة`;
                    return (
                      <Fragment key={pump.id}>
                        <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                          <EditableCell value={flow} onChange={(val) => handleBoosterPumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                          {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-cyan animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                        </td>
                        <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                          <EditableCell value={amps} onChange={(val) => handleBoosterPumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                        </td>
                      </Fragment>
                    );
                  })}
                  {boosterInjectors.map((inj) => {
                    const { dose, activeMins, wasRunning } = getBoosterInjectorDisplayValues(row, inj);
                    const cellBg = wasRunning ? 'bg-[#2563eb]/[0.08] border-b-2 border-b-[#2563eb]/30' : '';
                    const cellTitle = wasRunning
                      ? `⏱️ جهاز الحقن مسجل تشغيله لمدة ${activeMins} دقيقة خلال هذه الساعة`
                      : `⏱️ جهاز الحقن كان متوقفاً خلال هذه الساعة`;
                    return (
                      <td key={inj.id} className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                        <EditableCell value={dose} onChange={(val) => handleBoosterInjectorCellChange(rowIndex, inj.id, val)} placeholder="-" />
                        {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#2563eb] animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                      </td>
                    );
                  })}
                  <td className="p-0 h-9">
                    <EditableCell value={row.notes} onChange={(val) => handleBoosterCellChange(rowIndex, 'notes', val)} placeholder="ملاحظات..." />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Events Log List */}
      <section className="bg-panel/40 border border-border-custom rounded-xl p-5 no-print" id="boosterEventsSection">
        <div className="border-b border-border-custom/50 pb-4 mb-5">
          <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
            <Activity className="w-5 h-5 text-brand-cyan" />
            سجل أحداث وتشغيل بوستر الكلور
          </h2>
        </div>

        <div className="flex flex-wrap gap-4 items-center mb-4">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-brand-cyan" />
            <select
              value={boosterFilterPumpId}
              onChange={(e) => setBoosterFilterPumpId(e.target.value)}
              className="bg-panel border border-border-custom text-text-main p-1.5 rounded-md text-xs font-bold outline-none cursor-pointer"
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

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-dim absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="البحث في الملاحظات أو المديرين..."
              value={boosterSearchQuery}
              onChange={(e) => setBoosterSearchQuery(e.target.value)}
              className="bg-panel border border-border-custom text-text-main pl-9 pr-4 py-2 rounded-md text-xs outline-none w-full focus:ring-1 focus:ring-brand-blue"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-custom/80 bg-panel">
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-panel-alt/50 border-b border-border-custom">
                <th className="py-3 px-4 font-bold text-text-dim text-right">المعدة / الجهاز</th>
                <th className="py-3 px-4 font-bold text-text-dim text-center">الحدث</th>
                <th className="py-3 px-4 font-bold text-text-dim text-right">ساعة التشغيل</th>
                <th className="py-3 px-4 font-bold text-text-dim text-right">ساعة التوقف</th>
                <th className="py-3 px-4 font-bold text-text-dim text-right">إجمالي ساعات التشغيل</th>
                <th className="py-3 px-4 font-bold text-text-dim text-right">مدير المحطة</th>
                <th className="py-3 px-4 font-bold text-text-dim text-right">الملاحظات الفنية</th>
                <th className="py-3 px-4 border-b border-border-custom w-12 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              {filteredBoosterEvents.map((e) => {
                const details = getBoosterEventDetails(e);
                return (
                  <tr key={e.id} className="border-b border-border-custom/40 last:border-none hover:bg-white/[0.01] transition-colors">
                    <td className="py-3 px-4 font-bold text-text-main">{e.pumpName}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`inline-block text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                        e.type === 'start' 
                          ? 'bg-brand-green/10 text-brand-green' 
                          : e.type === 'stop' 
                            ? 'bg-brand-red/10 text-brand-red' 
                            : 'bg-brand-blue/10 text-brand-blue'
                      }`}>
                        {e.type === 'start' ? 'تشغيل' : e.type === 'stop' ? 'إيقاف' : e.type === 'add' ? 'إضافة' : 'إزالة'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-text-main font-semibold" style={{ direction: 'ltr' }}>{details.startTime}</td>
                    <td className="py-3 px-4 text-text-main font-semibold" style={{ direction: 'ltr' }}>{details.stopTime}</td>
                    <td className="py-3 px-4 text-brand-cyan font-bold font-mono">{details.duration}</td>
                    <td className="py-3 px-4 text-text-main font-medium">{e.operator || '—'}</td>
                    <td className="py-3 px-4 text-text-dim">{e.note || '—'}</td>
                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleDeleteBoosterEvent(e.id)}
                        className="text-text-dim hover:text-brand-red font-bold text-sm transition-colors cursor-pointer"
                        title="حذف الحدث من السجل"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredBoosterEvents.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-text-dim italic">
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
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إيقاف تشغيل طلمبة بوستر الكلور</h3>
            <p className="text-text-dim text-xs mb-3">أنت على وشك تسجيل إيقاف "{boosterStopPumpModal.name}"</p>
            <textarea
              placeholder="ملاحظات فنية (اختياري)..."
              value={boosterStopNote}
              onChange={(e) => setBoosterStopNote(e.target.value)}
              className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none min-h-[80px] focus:ring-1 focus:ring-brand-blue"
            />
            <div className="flex justify-end gap-2.5 mt-4">
              <button
                onClick={() => setBoosterStopPumpModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmStopBoosterPump}
                className="btn bg-brand-red text-[#380a0a] px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeletePumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف طلمبة الكلور</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف طلمبة بوستر الكلور "{boosterDeletePumpModal.name}"؟ سيتم الاحتفاظ بسجل العمليات.</p>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setBoosterDeletePumpModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterPump}
                className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeleteEventModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف حدث من السجل</h3>
            <p className="text-text-dim text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟ لا يمكن التراجع عن هذا الإجراء.</p>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setBoosterDeleteEventModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterEvent}
                className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddBoosterPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إضافة طلمبة بوستر كلور جديدة</h3>
            <div className="space-y-4 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم طلمبة البوستر:</label>
                <input
                  type="text"
                  placeholder="مثال: بوستر كلور 4"
                  value={newBoosterPumpName}
                  onChange={(e) => setNewBoosterPumpName(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue"
                />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">تصرف طلمبة الكلور (لتر/ثانية):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpDischarge}
                  onChange={(e) => setNewBoosterPumpDischarge(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left focus:ring-1 focus:ring-brand-blue"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">ضغط دفع الكلور (بار):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpPressure}
                  onChange={(e) => setNewBoosterPumpPressure(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left focus:ring-1 focus:ring-brand-blue"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">أمبير طلمبة الكلور (أمبير):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="اختياري..."
                  value={newBoosterPumpAmperage}
                  onChange={(e) => setNewBoosterPumpAmperage(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left focus:ring-1 focus:ring-brand-blue"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setShowAddBoosterPumpModal(false)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmAddBoosterPump}
                className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterStopInjectorModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إيقاف تشغيل جهاز حقن الكلور</h3>
            <p className="text-text-dim text-xs mb-3">أنت على وشك تسجيل إيقاف "{boosterStopInjectorModal.name}"</p>
            <textarea
              placeholder="ملاحظات فنية (اختياري)..."
              value={boosterStopInjectorNote}
              onChange={(e) => setBoosterStopInjectorNote(e.target.value)}
              className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none min-h-[80px] focus:ring-1 focus:ring-brand-blue"
            />
            <div className="flex justify-end gap-2.5 mt-4">
              <button
                onClick={() => setBoosterStopInjectorModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmStopBoosterInjector}
                className="btn bg-brand-red text-[#380a0a] px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}

      {boosterDeleteInjectorModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف جهاز حقن الكلور</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف جهاز حقن الكلور "{boosterDeleteInjectorModal.name}"؟ سيتم الاحتفاظ بسجل العمليات.</p>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setBoosterDeleteInjectorModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteBoosterInjector}
                className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddBoosterInjectorModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إضافة جهاز حقن كلور جديد</h3>
            <div className="space-y-4 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم جهاز حقن الكلور:</label>
                <input
                  type="text"
                  placeholder="مثال: جهاز حقن كلور 3"
                  value={newBoosterInjectorName}
                  onChange={(e) => setNewBoosterInjectorName(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-brand-blue"
                />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">معدل الجرعة الافتراضية (كجم/ساعة):</label>
                <input
                  type="number"
                  step="any"
                  placeholder="مثال: 0.85 (اختياري)..."
                  value={newBoosterInjectorDose}
                  onChange={(e) => setNewBoosterInjectorDose(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left focus:ring-1 focus:ring-brand-blue"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setShowAddBoosterInjectorModal(false)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmAddBoosterInjector}
                className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Add Chlorine Cylinder Modal */}
      {showAddCylinderModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-amber-400 mb-3 flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-400" />
              إضافة اسطوانة / برميل كلور جديد
            </h3>
            <div className="space-y-3 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">رقم / كود اسطوانة الكلور:</label>
                <input
                  type="text"
                  placeholder="مثال: اسطوانة كلور رقم (4)"
                  value={newCylinderCode}
                  onChange={(e) => setNewCylinderCode(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-amber-400 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-text-dim mb-1 font-bold">السعة الكلية (كجم):</label>
                  <input
                    type="number"
                    value={newCylinderCapacity}
                    onChange={(e) => setNewCylinderCapacity(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-amber-400 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-text-dim mb-1 font-bold">غاز الكلور المتبقي (كجم):</label>
                  <input
                    type="number"
                    value={newCylinderGasWeight}
                    onChange={(e) => setNewCylinderGasWeight(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-amber-400 font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-text-dim mb-1 font-bold">الموقف / رقم القاعدة:</label>
                <input
                  type="text"
                  placeholder="مثال: قاعدة 4 - حارة A"
                  value={newCylinderPosition}
                  onChange={(e) => setNewCylinderPosition(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:ring-1 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-text-dim mb-1 font-bold">الحالة التشغيلية:</label>
                <select
                  value={newCylinderStatus}
                  onChange={(e) => setNewCylinderStatus(e.target.value as any)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none font-bold"
                >
                  <option value="in_service">في الخدمة</option>
                  <option value="full">ممتلئة</option>
                  <option value="standby">احتياطي</option>
                  <option value="empty">فارغة</option>
                  <option value="maintenance">صيانة</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setShowAddCylinderModal(false)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={handleConfirmAddCylinder}
                className="btn bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2 rounded-md text-xs cursor-pointer"
              >
                تأكيد الإضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Cylinder Modal */}
      {deleteCylinderModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-rose-400 mb-2">تأكيد حذف اسطوانة الكلور</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deleteCylinderModal.code}"؟</p>
            <div className="flex justify-end gap-2.5">
              <button
                onClick={() => setDeleteCylinderModal(null)}
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteCylinder}
                className="btn bg-rose-500 text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
