import { useState, useEffect } from 'react';
import { 
  Play, 
  Square, 
  Plus, 
  Trash2, 
  Clock, 
  Activity, 
  FlaskConical, 
  Droplet, 
  RotateCw, 
  Gauge, 
  AlertTriangle,
  Beaker,
  CheckCircle2,
  RefreshCw,
  Search,
  Filter,
  Printer
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc
} from 'firebase/firestore';
import { db } from '../firebase';
import { 
  AlumDosingPump, 
  AlumLiftingPump, 
  AlumRawTank, 
  AlumSolutionTank, 
  AlumEvent,
  UserPermissions
} from '../types';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function renderOdometer(seconds: number) {
  const hours = seconds / 3600;
  const [intPart, decPart] = hours.toFixed(1).split('.');
  return (
    <div className="flex items-center gap-[1.5px] bg-slate-900 border border-slate-700 rounded-md px-1.5 py-1 shadow-inner w-fit font-mono tabular-nums text-xs" style={{ direction: 'ltr' }}>
      {intPart.padStart(5, '0').split('').map((char, idx) => (
        <span key={idx} className="bg-slate-800 text-emerald-300 text-center font-extrabold rounded-sm border-r border-slate-700 w-[13px] text-[11px]">{char}</span>
      ))}
      <span className="text-slate-400 font-bold self-end pb-0.5 px-0.5">.</span>
      <span className="bg-slate-800 text-rose-400 text-center font-extrabold rounded-sm w-[13px] text-[11px]">{decPart}</span>
      <span className="text-slate-300 font-sans self-center pl-1 pr-0.5 select-none text-[10px]">س</span>
    </div>
  );
}

interface AlumHouseTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function AlumHouseTab({ operator, stationName, setErrorMessage, selectedStationId, permissions, logoUrl, isEmbedded }: AlumHouseTabProps) {
  const canTogglePumps = permissions?.actions.togglePumps ?? true;
  const canAddDelete = permissions?.actions.addDeleteEquipment ?? true;
  const canEditSpecs = permissions?.actions.editEquipmentSpecs ?? true;
  const canExport = permissions?.actions.exportAndPrint ?? true;
  const [dosingPumps, setDosingPumps] = useState<AlumDosingPump[]>([]);
  const [liftingPumps, setLiftingPumps] = useState<AlumLiftingPump[]>([]);
  const [rawTanks, setRawTanks] = useState<AlumRawTank[]>([]);
  const [solutionTanks, setSolutionTanks] = useState<AlumSolutionTank[]>([]);
  const [events, setEvents] = useState<AlumEvent[]>([]);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Modals
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [addCategory, setAddCategory] = useState<'dosing' | 'lifting' | 'raw_tank' | 'solution_tank'>('dosing');
  const [newName, setNewName] = useState<string>('');
  const [newVal1, setNewVal1] = useState<string>(''); // dose or capacity
  const [newVal2, setNewVal2] = useState<string>(''); // pressure or volume
  const [newVal3, setNewVal3] = useState<string>(''); // concentration or amps

  const [stopPumpModal, setStopPumpModal] = useState<{ id: string; name: string; category: 'dosing' | 'lifting' } | null>(null);
  const [stopNote, setStopNote] = useState<string>('');

  const [deleteModal, setDeleteModal] = useState<{ id: string; name: string; collectionName: string } | null>(null);

  const [tick, setTick] = useState<number>(0);

  // Timer tick for active running times
  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 1. Listen for Dosing Pumps
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stations', selectedStationId, 'alumDosingPumps'), async (snapshot) => {
      if (snapshot.empty) {
        // Auto-seed default dosing pumps
        const defaults: AlumDosingPump[] = [
          { id: 'adp_1', name: 'طلمبة حقن شبة (1)', status: 'running', currentStart: Date.now() - 3600000, totalSeconds: 14400, doseLh: 45, strokePercent: 80, pressureBar: 3.5, order: 1 },
          { id: 'adp_2', name: 'طلمبة حقن شبة (2)', status: 'stopped', currentStart: null, totalSeconds: 10800, doseLh: 0, strokePercent: 0, pressureBar: 0, order: 2 }
        ];
        for (const p of defaults) {
          await setDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', p.id), p);
        }
      } else {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AlumDosingPump));
        items.sort((a, b) => (a.order || 0) - (b.order || 0));
        setDosingPumps(items);
      }
    }, (err) => setErrorMessage(`خطأ في جلب طلمبات حقن الشبة: ${err.message}`));
    return () => unsub();
  }, [selectedStationId]);

  // 2. Listen for Lifting Pumps
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stations', selectedStationId, 'alumLiftingPumps'), async (snapshot) => {
      if (snapshot.empty) {
        // Auto-seed default lifting pumps
        const defaults: AlumLiftingPump[] = [
          { id: 'alp_1', name: 'طلمبة رفع شبة (1)', status: 'running', currentStart: Date.now() - 7200000, totalSeconds: 28800, flowM3h: 12.5, pressureBar: 2.2, amperage: 18.5, order: 1 },
          { id: 'alp_2', name: 'طلمبة رفع شبة (2)', status: 'stopped', currentStart: null, totalSeconds: 18000, flowM3h: 0, pressureBar: 0, amperage: 0, order: 2 }
        ];
        for (const p of defaults) {
          await setDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', p.id), p);
        }
      } else {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AlumLiftingPump));
        items.sort((a, b) => (a.order || 0) - (b.order || 0));
        setLiftingPumps(items);
      }
    }, (err) => setErrorMessage(`خطأ في جلب طلمبات رفع الشبة: ${err.message}`));
    return () => unsub();
  }, [selectedStationId]);

  // 3. Listen for Raw Alum Tanks
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stations', selectedStationId, 'alumRawTanks'), async (snapshot) => {
      if (snapshot.empty) {
        const defaults: AlumRawTank[] = [
          { id: 'art_1', name: 'خزان شبة خام أفقية (1)', capacityM3: 30, currentVolumeM3: 22.5, concentrationPercent: 48, status: 'active', notes: 'الحالة جيدة - مستوى كافٍ', order: 1 },
          { id: 'art_2', name: 'خزان شبة خام أفقية (2)', capacityM3: 30, currentVolumeM3: 28.0, concentrationPercent: 48, status: 'active', notes: 'ممتلئ - احتياطي ممتاز', order: 2 }
        ];
        for (const t of defaults) {
          await setDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', t.id), t);
        }
      } else {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AlumRawTank));
        items.sort((a, b) => (a.order || 0) - (b.order || 0));
        setRawTanks(items);
      }
    }, (err) => setErrorMessage(`خطأ في جلب خزانات الشبة الخام: ${err.message}`));
    return () => unsub();
  }, [selectedStationId]);

  // 4. Listen for Alum Solution Tanks
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stations', selectedStationId, 'alumSolutionTanks'), async (snapshot) => {
      if (snapshot.empty) {
        const defaults: AlumSolutionTank[] = [
          { id: 'ast_1', name: 'خزان محلول الشبة (1)', capacityLiters: 5000, currentLiters: 4200, concentrationPercent: 8, mixerStatus: 'running', status: 'dosing', notes: 'جاهز وفي الخدمة للحقن المستمر', order: 1 },
          { id: 'ast_2', name: 'خزان محلول الشبة (2)', capacityLiters: 5000, currentLiters: 1800, concentrationPercent: 8, mixerStatus: 'stopped', status: 'ready', notes: 'جاهز للاستخدام عند التغيير', order: 2 }
        ];
        for (const t of defaults) {
          await setDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', t.id), t);
        }
      } else {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AlumSolutionTank));
        items.sort((a, b) => (a.order || 0) - (b.order || 0));
        setSolutionTanks(items);
      }
    }, (err) => setErrorMessage(`خطأ في جلب خزانات محلول الشبة: ${err.message}`));
    return () => unsub();
  }, [selectedStationId]);

  // 5. Listen for Alum Events
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'stations', selectedStationId, 'alumEvents'), (snapshot) => {
      const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AlumEvent));
      items.sort((a, b) => b.timestamp - a.timestamp);
      setEvents(items);
    }, (err) => setErrorMessage(`خطأ في جلب سجل الأحداث: ${err.message}`));
    return () => unsub();
  }, [selectedStationId]);

  // Log Alum Event
  const logAlumEvent = async (unitId: string, unitName: string, category: 'dosing' | 'lifting' | 'raw_tank' | 'solution_tank', type: AlumEvent['type'], note: string) => {
    const evtId = uid();
    await setDoc(doc(db, 'stations', selectedStationId, 'alumEvents', evtId), {
      id: evtId,
      unitId,
      unitName,
      unitCategory: category,
      type,
      timestamp: Date.now(),
      operator,
      note
    });
  };

  // Start / Stop Dosing Pump
  const handleToggleDosingPump = async (pump: AlumDosingPump) => {
    if (!canTogglePumps) {
      setErrorMessage('ليس لديك صلاحية لتشغيل أو إيقاف طلمبات الشبة');
      return;
    }
    const nowMs = Date.now();
    if (pump.status === 'running') {
      setStopPumpModal({ id: pump.id, name: pump.name, category: 'dosing' });
      setStopNote('');
    } else {
      await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), {
        status: 'running',
        currentStart: nowMs
      });
      await logAlumEvent(pump.id, pump.name, 'dosing', 'start', `تشغيل طلمبة حقن الشبة (${pump.name})`);
      (window as any).logUserActivity?.('start', 'عنبر الشبة', `تشغيل طلمبة حقن الشبة (${pump.name})`);
    }
  };

  // Start / Stop Lifting Pump
  const handleToggleLiftingPump = async (pump: AlumLiftingPump) => {
    if (!canTogglePumps) {
      setErrorMessage('ليس لديك صلاحية لتشغيل أو إيقاف طلمبات الشبة');
      return;
    }
    const nowMs = Date.now();
    if (pump.status === 'running') {
      setStopPumpModal({ id: pump.id, name: pump.name, category: 'lifting' });
      setStopNote('');
    } else {
      await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), {
        status: 'running',
        currentStart: nowMs
      });
      await logAlumEvent(pump.id, pump.name, 'lifting', 'start', `تشغيل طلمبة رفع الشبة (${pump.name})`);
      (window as any).logUserActivity?.('start', 'عنبر الشبة', `تشغيل طلمبة رفع الشبة (${pump.name})`);
    }
  };

  // Confirm Stop Pump
  const confirmStopPump = async () => {
    if (!canTogglePumps || !stopPumpModal) return;
    const nowMs = Date.now();
    const collectionName = stopPumpModal.category === 'dosing' ? 'alumDosingPumps' : 'alumLiftingPumps';
    const pumpsList = stopPumpModal.category === 'dosing' ? dosingPumps : liftingPumps;
    const target = pumpsList.find(p => p.id === stopPumpModal.id);

    if (target && target.status === 'running') {
      const runSec = target.currentStart ? (nowMs - target.currentStart) / 1000 : 0;
      await updateDoc(doc(db, 'stations', selectedStationId, collectionName, target.id), {
        status: 'stopped',
        totalSeconds: (target.totalSeconds || 0) + runSec,
        currentStart: null
      });

      const fullNote = `إيقاف ${stopPumpModal.category === 'dosing' ? 'طلمبة حقن' : 'طلمبة رفع'} الشبة (${target.name})` + (stopNote ? ` - ملاحظة: ${stopNote}` : '');
      await logAlumEvent(target.id, target.name, stopPumpModal.category, 'stop', fullNote);
      (window as any).logUserActivity?.('stop', 'عنبر الشبة', fullNote);
    }

    setStopPumpModal(null);
    setStopNote('');
  };

  // Toggle Solution Tank Mixer
  const handleToggleMixer = async (tank: AlumSolutionTank) => {
    if (!canTogglePumps) {
      setErrorMessage('ليس لديك صلاحية لتشغيل أو إيقاف خلاطات الشبة');
      return;
    }
    const newStatus = tank.mixerStatus === 'running' ? 'stopped' : 'running';
    await updateDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', tank.id), {
      mixerStatus: newStatus
    });

    const note = `${newStatus === 'running' ? 'تشغيل' : 'إيقاف'} خلاط تقليب الشبة لخزان (${tank.name})`;
    await logAlumEvent(tank.id, tank.name, 'solution_tank', newStatus === 'running' ? 'mix_start' : 'mix_stop', note);
    (window as any).logUserActivity?.('update', 'عنبر الشبة', note);
  };

  // Handle Add Item
  const handleAddItem = async () => {
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف المعدات والخزانات');
      return;
    }
    if (!newName.trim()) {
      setErrorMessage('يرجى كتابة اسم أو رقم الوحدة');
      return;
    }

    const id = uid();
    if (addCategory === 'dosing') {
      const newObj: AlumDosingPump = {
        id,
        name: newName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        doseLh: newVal1 ? parseFloat(newVal1) : 0,
        strokePercent: newVal2 ? parseFloat(newVal2) : 0,
        pressureBar: newVal3 ? parseFloat(newVal3) : 0,
        order: dosingPumps.length + 1
      };
      await setDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', id), newObj);
      await logAlumEvent(id, newObj.name, 'dosing', 'add', `إضافة طلمبة حقن شبة جديدة (${newObj.name})`);
    } else if (addCategory === 'lifting') {
      const newObj: AlumLiftingPump = {
        id,
        name: newName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        flowM3h: newVal1 ? parseFloat(newVal1) : 0,
        pressureBar: newVal2 ? parseFloat(newVal2) : 0,
        amperage: newVal3 ? parseFloat(newVal3) : 0,
        order: liftingPumps.length + 1
      };
      await setDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', id), newObj);
      await logAlumEvent(id, newObj.name, 'lifting', 'add', `إضافة طلمبة رفع شبة جديدة (${newObj.name})`);
    } else if (addCategory === 'raw_tank') {
      const newObj: AlumRawTank = {
        id,
        name: newName.trim(),
        capacityM3: newVal1 ? parseFloat(newVal1) : 25,
        currentVolumeM3: newVal2 ? parseFloat(newVal2) : 20,
        concentrationPercent: newVal3 ? parseFloat(newVal3) : 48,
        status: 'active',
        notes: '',
        order: rawTanks.length + 1
      };
      await setDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', id), newObj);
      await logAlumEvent(id, newObj.name, 'raw_tank', 'add', `إضافة خزان شبة خام جديد (${newObj.name})`);
    } else if (addCategory === 'solution_tank') {
      const newObj: AlumSolutionTank = {
        id,
        name: newName.trim(),
        capacityLiters: newVal1 ? parseFloat(newVal1) : 5000,
        currentLiters: newVal2 ? parseFloat(newVal2) : 4000,
        concentrationPercent: newVal3 ? parseFloat(newVal3) : 8,
        mixerStatus: 'stopped',
        status: 'ready',
        notes: '',
        order: solutionTanks.length + 1
      };
      await setDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', id), newObj);
      await logAlumEvent(id, newObj.name, 'solution_tank', 'add', `إضافة خزان محلول شبة جديد (${newObj.name})`);
    }

    setShowAddModal(false);
    setNewName('');
    setNewVal1('');
    setNewVal2('');
    setNewVal3('');
  };

  // Delete Item
  const confirmDeleteItem = async () => {
    if (!canAddDelete || !deleteModal) return;
    await deleteDoc(doc(db, 'stations', selectedStationId, deleteModal.collectionName, deleteModal.id));
    await logAlumEvent(deleteModal.id, deleteModal.name, 'dosing', 'delete', `حذف وحدت/خزان (${deleteModal.name}) من عنبر الشبة`);
    setDeleteModal(null);
  };

  // Summary counts
  const activeDosingCount = dosingPumps.filter(p => p.status === 'running').length;
  const activeLiftingCount = liftingPumps.filter(p => p.status === 'running').length;
  const totalRawVolume = rawTanks.reduce((sum, t) => sum + (t.currentVolumeM3 || 0), 0);
  const totalSolutionLiters = solutionTanks.reduce((sum, t) => sum + (t.currentLiters || 0), 0);

  return (
    <div className="space-y-3 text-right" dir="rtl">
      {/* Header Banner */}
      <div className="bg-gradient-to-b from-teal-50/50 via-white to-white border border-teal-200 border-t-[3px] border-t-teal-600 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-teal-600 text-white rounded-lg shadow-2xs">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex flex-wrap items-center gap-2">
                عنبر الشبة
                <span className="text-[11px] bg-teal-100/80 text-teal-900 border border-teal-200 px-2 py-0.5 rounded font-bold">
                  محطة {stationName}
                </span>
              </h1>
              <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
                إدارة وحقن الشبة: طلمبات الحقن، طلمبات الرفع، خزانات الشبة الخام وخزانات محلول التحضير
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                type="button"
                onClick={() =>
                  triggerInstitutionalPrint({
                    isEmbedded,
                    setErrorMessage,
                    sectionTitle: 'عنبر الشبة',
                    details: `طباعة التقرير المؤسسي لعنبر الشبة لمحطة ${stationName}`,
                  })
                }
                className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold px-3 py-1.5 rounded-lg transition-colors shadow-xs cursor-pointer text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة التقرير المؤسسي
              </button>
            )}
            {canAddDelete && (
              <button
                onClick={() => {
                  setShowAddModal(true);
                  setAddCategory('dosing');
                }}
                className="flex items-center gap-1.5 bg-teal-700 hover:bg-teal-800 text-white font-bold px-3 py-1.5 rounded-lg transition-colors shadow-xs cursor-pointer text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة وحدة / خزان جديد
              </button>
            )}
          </div>
        </div>

        {/* Quick KPI Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3 pt-3 border-t border-teal-200/70">
          <div className="bg-gradient-to-b from-teal-50/85 via-white to-white p-2.5 rounded-lg border border-teal-200 border-t-2 border-t-teal-600 flex items-center justify-between shadow-2xs">
            <div>
              <div className="text-[10px] text-slate-600 font-bold">طلمبات الحقن بالخدمة</div>
              <div className="text-base font-extrabold text-teal-800 font-mono tabular-nums mt-0.5">
                {activeDosingCount} / {dosingPumps.length}
              </div>
            </div>
            <div className="p-1.5 bg-teal-600 text-white rounded-md shrink-0">
              <Droplet className="w-4 h-4" />
            </div>
          </div>

          <div className="bg-gradient-to-b from-sky-50/85 via-white to-white p-2.5 rounded-lg border border-sky-200 border-t-2 border-t-sky-600 flex items-center justify-between shadow-2xs">
            <div>
              <div className="text-[10px] text-slate-600 font-bold">طلمبات الرفع بالخدمة</div>
              <div className="text-base font-extrabold text-sky-800 font-mono tabular-nums mt-0.5">
                {activeLiftingCount} / {liftingPumps.length}
              </div>
            </div>
            <div className="p-1.5 bg-sky-600 text-white rounded-md shrink-0">
              <Activity className="w-4 h-4" />
            </div>
          </div>

          <div className="bg-gradient-to-b from-amber-50/85 via-white to-white p-2.5 rounded-lg border border-amber-200 border-t-2 border-t-amber-500 flex items-center justify-between shadow-2xs">
            <div>
              <div className="text-[10px] text-slate-600 font-bold">إجمالي الشبة الخام المتاحة</div>
              <div className="text-base font-extrabold text-amber-800 font-mono tabular-nums mt-0.5">
                {totalRawVolume.toFixed(1)} م³
              </div>
            </div>
            <div className="p-1.5 bg-amber-500 text-white rounded-md shrink-0">
              <Beaker className="w-4 h-4" />
            </div>
          </div>

          <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white p-2.5 rounded-lg border border-emerald-200 border-t-2 border-t-emerald-600 flex items-center justify-between shadow-2xs">
            <div>
              <div className="text-[10px] text-slate-600 font-bold">محلول الشبة الجاهز</div>
              <div className="text-base font-extrabold text-emerald-800 font-mono tabular-nums mt-0.5">
                {totalSolutionLiters.toLocaleString('ar-EG')} لتر
              </div>
            </div>
            <div className="p-1.5 bg-emerald-600 text-white rounded-md shrink-0">
              <FlaskConical className="w-4 h-4" />
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: طلمبات حقن الشبة */}
      <section className="bg-gradient-to-b from-teal-50/35 via-white to-white border border-teal-200/80 rounded-xl p-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center justify-between border-b border-teal-200/70 pb-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-teal-600 text-white rounded-lg shadow-2xs">
              <Droplet className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-extrabold text-slate-900">
              طلمبات حقن الشبة (Alum Dosing Pumps)
            </h2>
          </div>
          {canAddDelete && (
            <button
              onClick={() => {
                setShowAddModal(true);
                setAddCategory('dosing');
              }}
              className="text-xs bg-white hover:bg-teal-50 text-teal-800 border border-teal-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة طلمبة حقن
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {dosingPumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const elapsed = isRunning && pump.currentStart ? (Date.now() - pump.currentStart) / 1000 : 0;
            const totalSec = (pump.totalSeconds || 0) + elapsed;

            return (
              <div
                key={pump.id}
                className={`border border-t-[3px] rounded-xl p-3 space-y-2.5 transition-all ${
                  isRunning
                    ? 'bg-gradient-to-b from-teal-50/90 via-white to-white border-teal-300 border-t-teal-600 shadow-xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Droplet className={`w-4 h-4 shrink-0 ${isRunning ? 'text-teal-700' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 truncate">{pump.name}</span>
                  </div>

                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                    isRunning
                      ? 'bg-teal-700 text-white border-teal-800'
                      : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
                  }`}>
                    {isRunning ? 'عملية الحقن مستمرة' : 'متوقفة'}
                  </span>
                </div>

                <div className={`grid grid-cols-3 gap-1.5 bg-white p-2 rounded-lg border text-center ${isRunning ? 'border-teal-200/80' : 'border-slate-200'}`}>
                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">معدل الحقن</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        readOnly={!canEditSpecs}
                        className="w-12 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-teal-800 font-bold tabular-nums focus:border-teal-600 focus:bg-white outline-none"
                        value={pump.doseLh ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { doseLh: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">ل/س</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">نسبة الشوط</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        readOnly={!canEditSpecs}
                        className="w-11 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-slate-900 font-bold tabular-nums focus:border-teal-600 focus:bg-white outline-none"
                        value={pump.strokePercent ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { strokePercent: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">%</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">الضغط</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        step="0.1"
                        readOnly={!canEditSpecs}
                        className="w-11 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-amber-800 font-bold tabular-nums focus:border-teal-600 focus:bg-white outline-none"
                        value={pump.pressureBar ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { pressureBar: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">بار</span>
                    </div>
                  </div>
                </div>

                <div className={`flex items-center justify-between bg-white px-2 py-1.5 rounded-lg border ${isRunning ? 'border-teal-200/80' : 'border-slate-200'}`}>
                  <span className="text-[10px] text-slate-500 font-bold">عدّاد التشغيل:</span>
                  {renderOdometer(totalSec)}
                </div>

                {(canTogglePumps || canAddDelete) && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/70">
                    {canTogglePumps && (
                      <button
                        onClick={() => handleToggleDosingPump(pump)}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg font-bold text-xs transition-colors cursor-pointer text-white ${
                          isRunning
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-teal-700 hover:bg-teal-800'
                        }`}
                      >
                        {isRunning ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                        {isRunning ? 'إيقاف الحقن' : 'تشغيل الحقن'}
                      </button>
                    )}

                    {canAddDelete && (
                      <button
                        onClick={() => setDeleteModal({ id: pump.id, name: pump.name, collectionName: 'alumDosingPumps' })}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        title="حذف الطلمبة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: طلمبات رفع الشبة */}
      <section className="bg-gradient-to-b from-sky-50/35 via-white to-white border border-sky-200/80 rounded-xl p-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center justify-between border-b border-sky-200/70 pb-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-sky-600 text-white rounded-lg shadow-2xs">
              <Activity className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-extrabold text-slate-900">
              طلمبات رفع الشبة (Alum Lifting Pumps)
            </h2>
          </div>
          {canAddDelete && (
            <button
              onClick={() => {
                setShowAddModal(true);
                setAddCategory('lifting');
              }}
              className="text-xs bg-white hover:bg-sky-50 text-sky-800 border border-sky-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة طلمبة رفع
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {liftingPumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const elapsed = isRunning && pump.currentStart ? (Date.now() - pump.currentStart) / 1000 : 0;
            const totalSec = (pump.totalSeconds || 0) + elapsed;

            return (
              <div
                key={pump.id}
                className={`border border-t-[3px] rounded-xl p-3 space-y-2.5 transition-all ${
                  isRunning
                    ? 'bg-gradient-to-b from-sky-50/90 via-white to-white border-sky-300 border-t-sky-600 shadow-xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Activity className={`w-4 h-4 shrink-0 ${isRunning ? 'text-sky-700' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 truncate">{pump.name}</span>
                  </div>

                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                    isRunning
                      ? 'bg-sky-700 text-white border-sky-800'
                      : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
                  }`}>
                    {isRunning ? 'تعمل الآن' : 'متوقفة'}
                  </span>
                </div>

                <div className={`grid grid-cols-3 gap-1.5 bg-white p-2 rounded-lg border text-center ${isRunning ? 'border-sky-200/80' : 'border-slate-200'}`}>
                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">التصرف</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        readOnly={!canEditSpecs}
                        className="w-12 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-sky-800 font-bold tabular-nums focus:border-sky-600 focus:bg-white outline-none"
                        value={pump.flowM3h ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { flowM3h: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">م³/س</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">الضغط</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        step="0.1"
                        readOnly={!canEditSpecs}
                        className="w-11 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-slate-900 font-bold tabular-nums focus:border-sky-600 focus:bg-white outline-none"
                        value={pump.pressureBar ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { pressureBar: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">بار</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[9px] text-slate-500 font-bold block">الأمبير</span>
                    <div className="flex items-center justify-center gap-0.5 mt-0.5">
                      <input
                        type="number"
                        readOnly={!canEditSpecs}
                        className="w-11 bg-slate-50 border border-slate-300 rounded px-1 text-center font-mono text-xs text-amber-800 font-bold tabular-nums focus:border-sky-600 focus:bg-white outline-none"
                        value={pump.amperage ?? ''}
                        onChange={async (e) => {
                          if (!canEditSpecs) return;
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { amperage: val });
                        }}
                      />
                      <span className="text-[9px] text-slate-500">أ</span>
                    </div>
                  </div>
                </div>

                <div className={`flex items-center justify-between bg-white px-2 py-1.5 rounded-lg border ${isRunning ? 'border-sky-200/80' : 'border-slate-200'}`}>
                  <span className="text-[10px] text-slate-500 font-bold">عدّاد التشغيل:</span>
                  {renderOdometer(totalSec)}
                </div>

                {(canTogglePumps || canAddDelete) && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/70">
                    {canTogglePumps && (
                      <button
                        onClick={() => handleToggleLiftingPump(pump)}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg font-bold text-xs transition-colors cursor-pointer text-white ${
                          isRunning
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-sky-700 hover:bg-sky-800'
                        }`}
                      >
                        {isRunning ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                        {isRunning ? 'إيقاف الطلمبة' : 'تشغيل الطلمبة'}
                      </button>
                    )}

                    {canAddDelete && (
                      <button
                        onClick={() => setDeleteModal({ id: pump.id, name: pump.name, collectionName: 'alumLiftingPumps' })}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        title="حذف الطلمبة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: خزانات الشبة الخام */}
      <section className="bg-gradient-to-b from-amber-50/35 via-white to-white border border-amber-200/80 rounded-xl p-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center justify-between border-b border-amber-200/70 pb-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-amber-500 text-white rounded-lg shadow-2xs">
              <Beaker className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-extrabold text-slate-900">
              خزانات الشبة الخام (Raw Alum Tanks)
            </h2>
          </div>
          {canAddDelete && (
            <button
              onClick={() => {
                setShowAddModal(true);
                setAddCategory('raw_tank');
              }}
              className="text-xs bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة خزان شبة خام
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {rawTanks.map((tank) => {
            const cap = tank.capacityM3 || 25;
            const cur = tank.currentVolumeM3 || 0;
            const pct = Math.min(100, Math.max(0, (cur / cap) * 100));

            return (
              <div
                key={tank.id}
                className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-300 border-t-[3px] border-t-amber-500 rounded-xl p-3 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Beaker className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="font-bold text-xs text-slate-900 truncate">{tank.name}</span>
                  </div>

                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500 text-white border border-amber-600 shrink-0 tabular-nums">
                    تركيز: {tank.concentrationPercent ?? 48}%
                  </span>
                </div>

                {/* Progress Level Gauge */}
                <div className="space-y-1 bg-white p-2 rounded-lg border border-amber-200/80">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-600 font-bold">مستوى الشبة المتاحة:</span>
                    <span className="font-mono text-amber-800 font-bold tabular-nums">
                      {cur.toFixed(1)} / {cap} م³ ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-300 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Editable Volume & Concentration */}
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="bg-white p-1.5 rounded-lg border border-amber-200/80">
                    <span className="text-[10px] text-slate-500 block font-bold">الشبة المتاحة (م³):</span>
                    <input
                      type="number"
                      step="0.5"
                      readOnly={!canEditSpecs}
                      className="w-full bg-slate-50 border border-slate-300 rounded mt-1 px-2 py-1 text-center font-mono font-bold text-amber-800 tabular-nums outline-none focus:border-amber-600 focus:bg-white"
                      value={tank.currentVolumeM3 ?? ''}
                      onChange={async (e) => {
                        if (!canEditSpecs) return;
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', tank.id), { currentVolumeM3: val });
                      }}
                    />
                  </div>

                  <div className="bg-white p-1.5 rounded-lg border border-amber-200/80">
                    <span className="text-[10px] text-slate-500 block font-bold">التركيز (%):</span>
                    <input
                      type="number"
                      step="0.1"
                      readOnly={!canEditSpecs}
                      className="w-full bg-slate-50 border border-slate-300 rounded mt-1 px-2 py-1 text-center font-mono font-bold text-slate-900 tabular-nums outline-none focus:border-amber-600 focus:bg-white"
                      value={tank.concentrationPercent ?? ''}
                      onChange={async (e) => {
                        if (!canEditSpecs) return;
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', tank.id), { concentrationPercent: val });
                      }}
                    />
                  </div>
                </div>

                {/* Notes input */}
                <div>
                  <input
                    type="text"
                    readOnly={!canEditSpecs}
                    placeholder="ملاحظات أو حالة الخزان..."
                    className="w-full bg-white border border-amber-200/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-amber-600"
                    value={tank.notes || ''}
                    onChange={async (e) => {
                      if (!canEditSpecs) return;
                      await updateDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', tank.id), { notes: e.target.value });
                    }}
                  />
                </div>

                {canAddDelete && (
                  <div className="flex justify-end pt-1 border-t border-amber-200/60">
                    <button
                      onClick={() => setDeleteModal({ id: tank.id, name: tank.name, collectionName: 'alumRawTanks' })}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 4: خزانات محلول الشبة */}
      <section className="bg-gradient-to-b from-emerald-50/35 via-white to-white border border-emerald-200/80 rounded-xl p-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-emerald-600 text-white rounded-lg shadow-2xs">
              <FlaskConical className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-extrabold text-slate-900">
              خزانات محلول الشبة (Alum Solution Tanks)
            </h2>
          </div>
          {canAddDelete && (
            <button
              onClick={() => {
                setShowAddModal(true);
                setAddCategory('solution_tank');
              }}
              className="text-xs bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة خزان محلول
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {solutionTanks.map((tank) => {
            const cap = tank.capacityLiters || 5000;
            const cur = tank.currentLiters || 0;
            const pct = Math.min(100, Math.max(0, (cur / cap) * 100));
            const isMixerOn = tank.mixerStatus === 'running';

            return (
              <div
                key={tank.id}
                className={`border border-t-[3px] rounded-xl p-3 space-y-2.5 transition-all ${
                  isMixerOn
                    ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-emerald-600 shadow-xs'
                    : tank.status === 'dosing'
                    ? 'bg-gradient-to-b from-teal-50/85 via-white to-white border-teal-300 border-t-teal-600 shadow-2xs'
                    : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-slate-400 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <FlaskConical className={`w-4 h-4 shrink-0 ${isMixerOn ? 'text-emerald-700' : tank.status === 'dosing' ? 'text-teal-700' : 'text-slate-400'}`} />
                    <span className="font-bold text-xs text-slate-900 truncate">{tank.name}</span>
                  </div>

                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                    tank.status === 'dosing'
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-amber-500 text-white border-amber-600'
                  }`}>
                    {tank.status === 'dosing' ? 'جاهز وفي خدمة الحقن' : tank.status === 'preparing' ? 'جاري التحضير' : 'جاهز للخدمة'}
                  </span>
                </div>

                {/* Progress Level Gauge */}
                <div className="space-y-1 bg-white p-2 rounded-lg border border-slate-200/90">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="text-slate-600 font-bold">مستوى المحلول الحالي:</span>
                    <span className="font-mono text-emerald-800 font-bold tabular-nums">
                      {cur.toLocaleString('ar-EG')} / {cap.toLocaleString('ar-EG')} لتر ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Mixer Control & Concentration */}
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="bg-white p-2 rounded-lg border border-slate-200/90 flex flex-col items-center justify-between">
                    <span className="text-[10px] text-slate-500 block font-bold mb-1">خلاط التقليب:</span>
                    <button
                      disabled={!canTogglePumps}
                      onClick={() => handleToggleMixer(tank)}
                      title={!canTogglePumps ? 'ليس لديك صلاحية لتشغيل أو إيقاف الخلاط' : undefined}
                      className={`w-full py-1 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition-colors ${canTogglePumps ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'} ${
                        isMixerOn
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-50 border border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <RotateCw className="w-3 h-3" />
                      {isMixerOn ? 'الخلاط يعمل' : 'تشغيل الخلاط'}
                    </button>
                  </div>

                  <div className="bg-white p-2 rounded-lg border border-slate-200/90">
                    <span className="text-[10px] text-slate-500 block font-bold">تركيز المحلول (%):</span>
                    <input
                      type="number"
                      step="0.1"
                      readOnly={!canEditSpecs}
                      className="w-full bg-slate-50 border border-slate-300 rounded mt-1 px-2 py-1 text-center font-mono font-bold text-emerald-800 tabular-nums outline-none focus:border-emerald-600 focus:bg-white"
                      value={tank.concentrationPercent ?? ''}
                      onChange={async (e) => {
                        if (!canEditSpecs) return;
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', tank.id), { concentrationPercent: val });
                      }}
                    />
                  </div>
                </div>

                {/* Volume Input */}
                <div className="bg-white p-2 rounded-lg border border-slate-200/90 flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-bold text-[11px]">حجم المحلول (لتر):</span>
                  <input
                    type="number"
                    step="100"
                    readOnly={!canEditSpecs}
                    className="w-24 bg-slate-50 border border-slate-300 rounded px-2 py-1 text-center font-mono font-bold text-slate-900 tabular-nums outline-none focus:border-emerald-600 focus:bg-white"
                    value={tank.currentLiters ?? ''}
                    onChange={async (e) => {
                      if (!canEditSpecs) return;
                      const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                      await updateDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', tank.id), { currentLiters: val });
                    }}
                  />
                </div>

                {canAddDelete && (
                  <div className="flex justify-end pt-1 border-t border-slate-200/70">
                    <button
                      onClick={() => setDeleteModal({ id: tank.id, name: tank.name, collectionName: 'alumSolutionTanks' })}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 5: سجل أحداث عنبر الشبة */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-extrabold text-slate-900">سجل تشغيل وأحداث عنبر الشبة</h2>
          </div>
          <span className="text-[11px] text-slate-500 font-bold tabular-nums">
            عدد الأحداث المسجلة: {events.length}
          </span>
        </div>

        {events.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-xs">
            لا توجد أحداث مسجلة بعد في عنبر الشبة.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70">
            <table className="w-full text-xs text-right border-collapse tabular-nums">
              <thead>
                <tr className="bg-sky-100/80 border-b-2 border-sky-800 text-sky-950 font-black">
                  <th className="py-2.5 px-3 border-l border-slate-300">الوقت والتاريخ</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">الوحدة / الخزان</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">نوع العملية</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">المُشغّل</th>
                  <th className="py-2.5 px-3">تفاصيل البيان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {events.slice(0, 15).map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-3 font-mono font-semibold text-slate-700 border-l border-slate-200 whitespace-nowrap">
                      {new Date(evt.timestamp).toLocaleString('ar-EG')}
                    </td>
                    <td className="py-2 px-3 font-extrabold text-slate-950 border-l border-slate-200 whitespace-nowrap">
                      {evt.unitName}
                    </td>
                    <td className="py-2 px-3 border-l border-slate-200 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        evt.type === 'start' ? 'bg-teal-50 text-teal-800 border-teal-200' :
                        evt.type === 'stop' ? 'bg-red-50 text-red-700 border-red-200' :
                        evt.type === 'mix_start' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-sky-50 text-sky-800 border-sky-200'
                      }`}>
                        {evt.type === 'start' ? 'تشغيل' : evt.type === 'stop' ? 'إيقاف' : evt.type === 'mix_start' ? 'بدء الخلاط' : evt.type === 'mix_stop' ? 'إيقاف الخلاط' : 'تحديث'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-900 font-bold border-l border-slate-200 whitespace-nowrap">
                      {evt.operator}
                    </td>
                    <td className="py-2 px-3 text-slate-700 font-medium">
                      {evt.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Printable Alum House Institutional Report */}
      <div id="printableAlumReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0 text-right" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-ALM-01"
          title="التقرير المؤسسي لتشغيل وأرصدة عنبر الشبة"
          subtitle="بيان طلمبات الحقن والرفع وأرصدة خزانات الشبة الخام ومحاليل التحضير"
          stationName={stationName}
          preparedBy={operator}
          logoUrl={logoUrl}
        >
          <div className="border-2 border-sky-950 border-t-[3px] border-t-teal-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums mb-4 bg-white">
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">طلمبات حقن الشبة بالخدمة</span>
              <span className="text-sm font-black text-teal-800">{activeDosingCount} / {dosingPumps.length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">طلمبات رفع الشبة بالخدمة</span>
              <span className="text-sm font-black text-sky-900">{activeLiftingCount} / {liftingPumps.length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">إجمالي رصيد الشبة الخام</span>
              <span className="text-sm font-black text-amber-800">{totalRawVolume.toFixed(1)} م³</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">محلول الشبة الجاهز</span>
              <span className="text-sm font-black text-emerald-800">{totalSolutionLiters.toLocaleString('ar-EG')} لتر</span>
            </div>
          </div>

          <div className="space-y-3 text-[10.5px]">
            <div className="grid grid-cols-2 print-grid-cols-2 gap-3">
              <div>
                <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">أولاً: طلمبات حقن الشبة</h3>
                <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                  <thead className="font-black text-sky-950">
                    <tr className="border-b-2 border-sky-950">
                      <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                      <th className="p-1.5 border border-slate-400">الحالة</th>
                      <th className="p-1.5 border border-slate-400">الحقن (ل/س)</th>
                      <th className="p-1.5 border border-slate-400">الشوط %</th>
                      <th className="p-1.5 border border-slate-400">الضغط (بار)</th>
                      <th className="p-1.5 border border-slate-400">العداد (س)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dosingPumps.map(p => {
                      const sec = (p.totalSeconds || 0) + (p.status === 'running' && p.currentStart ? (Date.now() - p.currentStart) / 1000 : 0);
                      return (
                        <tr key={p.id}>
                          <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                          <td className={`p-1.5 border border-slate-400 font-extrabold ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تحقن' : 'متوقفة'}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-teal-800">{p.doseLh ?? 0}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{p.strokePercent ?? 0}%</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-sky-900">{p.pressureBar ?? 0}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(sec / 3600).toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">ثانياً: طلمبات رفع الشبة</h3>
                <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                  <thead className="font-black text-sky-950">
                    <tr className="border-b-2 border-sky-950">
                      <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                      <th className="p-1.5 border border-slate-400">الحالة</th>
                      <th className="p-1.5 border border-slate-400">التصرف (م³/س)</th>
                      <th className="p-1.5 border border-slate-400">الضغط (بار)</th>
                      <th className="p-1.5 border border-slate-400">الأمبير</th>
                      <th className="p-1.5 border border-slate-400">العداد (س)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liftingPumps.map(p => {
                      const sec = (p.totalSeconds || 0) + (p.status === 'running' && p.currentStart ? (Date.now() - p.currentStart) / 1000 : 0);
                      return (
                        <tr key={p.id}>
                          <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                          <td className={`p-1.5 border border-slate-400 font-extrabold ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{p.flowM3h ?? 0}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{p.pressureBar ?? 0}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-amber-800">{p.amperage ?? 0}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(sec / 3600).toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-2 print-grid-cols-2 gap-3">
              <div>
                <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">ثالثاً: خزانات الشبة الخام</h3>
                <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                  <thead className="font-black text-sky-950">
                    <tr className="border-b-2 border-sky-950">
                      <th className="p-1.5 border border-slate-400 text-right">الخزان</th>
                      <th className="p-1.5 border border-slate-400">السعة (م³)</th>
                      <th className="p-1.5 border border-slate-400">المتاح (م³)</th>
                      <th className="p-1.5 border border-slate-400">الامتلاء</th>
                      <th className="p-1.5 border border-slate-400">التركيز</th>
                      <th className="p-1.5 border border-slate-400 text-right">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rawTanks.map(t => {
                      const cap = t.capacityM3 || 25;
                      const cur = t.currentVolumeM3 || 0;
                      const pct = Math.min(100, Math.max(0, (cur / cap) * 100));
                      return (
                        <tr key={t.id}>
                          <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{t.name}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-semibold text-slate-800">{cap}</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-amber-800">{cur.toFixed(1)}</td>
                          <td className={`p-1.5 border border-slate-400 font-mono font-extrabold ${pct < 25 ? 'text-rose-800' : 'text-emerald-800'}`}>{pct.toFixed(0)}%</td>
                          <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{t.concentrationPercent ?? 48}%</td>
                          <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-700">{t.notes || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">رابعاً: خزانات محلول الشبة</h3>
                <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                  <thead className="font-black text-sky-950">
                    <tr className="border-b-2 border-sky-950">
                      <th className="p-1.5 border border-slate-400 text-right">الخزان</th>
                      <th className="p-1.5 border border-slate-400">الحالي / السعة (لتر)</th>
                      <th className="p-1.5 border border-slate-400">التركيز</th>
                      <th className="p-1.5 border border-slate-400">الخلاط</th>
                      <th className="p-1.5 border border-slate-400">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solutionTanks.map(t => (
                      <tr key={t.id}>
                        <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{t.name}</td>
                        <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-teal-800">{(t.currentLiters || 0).toLocaleString()} / {(t.capacityLiters || 5000).toLocaleString()}</td>
                        <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{t.concentrationPercent ?? 8}%</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${t.mixerStatus === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{t.mixerStatus === 'running' ? 'يعمل' : 'متوقف'}</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${t.status === 'dosing' ? 'text-emerald-800' : t.status === 'preparing' ? 'text-amber-800' : 'text-sky-800'}`}>{t.status === 'dosing' ? 'في خدمة الحقن' : t.status === 'preparing' ? 'تحضير' : 'جاهز'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">خامساً: أحدث أحداث عنبر الشبة</h3>
              <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                <thead className="font-black text-sky-950">
                  <tr className="border-b-2 border-sky-950">
                    <th className="p-1.5 border border-slate-400">التوقيت</th>
                    <th className="p-1.5 border border-slate-400 text-right">الوحدة / الخزان</th>
                    <th className="p-1.5 border border-slate-400">العملية</th>
                    <th className="p-1.5 border border-slate-400">المسؤول</th>
                    <th className="p-1.5 border border-slate-400 text-right">التفاصيل</th>
                  </tr>
                </thead>
                <tbody>
                  {events.slice(0, 25).map(evt => (
                    <tr key={evt.id}>
                      <td className="p-1.5 border border-slate-400 font-mono font-semibold text-slate-800">{new Date(evt.timestamp).toLocaleString('ar-EG')}</td>
                      <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{evt.unitName}</td>
                      <td className={`p-1.5 border border-slate-400 font-extrabold ${evt.type === 'start' || evt.type === 'mix_start' ? 'text-emerald-800' : evt.type === 'stop' || evt.type === 'mix_stop' ? 'text-rose-800' : 'text-sky-900'}`}>{evt.type === 'start' ? 'تشغيل' : evt.type === 'stop' ? 'إيقاف' : evt.type === 'mix_start' ? 'بدء الخلاط' : evt.type === 'mix_stop' ? 'إيقاف الخلاط' : 'تحديث'}</td>
                      <td className="p-1.5 border border-slate-400 font-bold text-indigo-900">{evt.operator}</td>
                      <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-700">{evt.note}</td>
                    </tr>
                  ))}
                  {events.length === 0 && (
                    <tr><td colSpan={5} className="p-2 border border-slate-400 text-slate-600 font-semibold">لا توجد أحداث مسجلة</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <PrintReportSignatures preparedBy={operator} />
        </PrintReportLayout>
      </div>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-md space-y-3.5 shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-teal-700" />
              إضافة عنصر جديد في عنبر الشبة
            </h3>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-600 font-bold block mb-1">قسم العنبر:</label>
                <select
                  className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 font-bold outline-none focus:border-teal-600"
                  value={addCategory}
                  onChange={(e) => setAddCategory(e.target.value as any)}
                >
                  <option value="dosing">طلمبة حقن شبة</option>
                  <option value="lifting">طلمبة رفع شبة</option>
                  <option value="raw_tank">خزان شبة خام</option>
                  <option value="solution_tank">خزان محلول شبة</option>
                </select>
              </div>

              <div>
                <label className="text-slate-600 font-bold block mb-1">اسم/رقم الوحدة:</label>
                <input
                  type="text"
                  placeholder="مثال: طلمبة حقن شبة 3"
                  className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 font-bold outline-none focus:border-teal-600"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>

              {addCategory === 'dosing' && (
                <>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">معدل الحقن الابتدائي (لتر/ساعة):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">نسبة الشوط (%):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'lifting' && (
                <>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">التصرف (م³/ساعة):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">الضغط (بار):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'raw_tank' && (
                <>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">السعة الكلية (م³):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">حجم الشبة الحالي (م³):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'solution_tank' && (
                <>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">السعة الكلية (لتر):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 font-bold block mb-1">حجم المحلول الحالي (لتر):</label>
                    <input
                      type="number"
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900 outline-none focus:border-teal-600"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowAddModal(false)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold px-3.5 py-1.5 rounded-lg cursor-pointer text-xs"
              >
                إلغاء
              </button>
              <button
                onClick={handleAddItem}
                className="bg-teal-700 hover:bg-teal-800 text-white font-bold px-4 py-1.5 rounded-lg cursor-pointer text-xs"
              >
                إضافة الوحدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stop Pump Modal */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm space-y-3 shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-red-700">إيقاف {stopPumpModal.name}</h3>
            <p className="text-xs text-slate-600">هل تريد تسجيل إيقاف التشغيل الآن؟</p>

            <input
              type="text"
              placeholder="سبب أو ملاحظة الإيقاف (اختياري)..."
              className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-900 outline-none focus:border-red-500"
              value={stopNote}
              onChange={(e) => setStopNote(e.target.value)}
            />

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setStopPumpModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmStopPump}
                className="bg-red-600 hover:bg-red-700 text-white font-bold px-3.5 py-1.5 rounded-lg text-xs cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm space-y-3 shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-red-700">تأكيد الحذف</h3>
            <p className="text-xs text-slate-600">هل أنت متأكد من حذف ({deleteModal.name})؟</p>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteModal(null)}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmDeleteItem}
                className="bg-red-600 hover:bg-red-700 text-white font-bold px-3.5 py-1.5 rounded-lg text-xs cursor-pointer"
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
