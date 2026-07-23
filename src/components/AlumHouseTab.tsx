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
  Filter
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
  AlumEvent 
} from '../types';

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function renderOdometer(seconds: number) {
  const hours = seconds / 3600;
  const [intPart, decPart] = hours.toFixed(1).split('.');
  return (
    <div className="flex items-center gap-[1.5px] bg-[#0c0f12] border border-[#040608] rounded-lg p-1.5 shadow-inner w-fit font-mono text-base" style={{ direction: 'ltr' }}>
      {intPart.padStart(5, '0').split('').map((char, idx) => (
        <span key={idx} className="bg-[#181c20] text-[#d7f5e2] text-center font-extrabold rounded-sm border-r border-black/30 w-[16px] text-[14px]">{char}</span>
      ))}
      <span className="text-gray-500 font-bold self-end pb-0.5 px-0.5">.</span>
      <span className="bg-[#181c20] text-brand-red text-center font-extrabold rounded-sm w-[16px] text-[14px]">{decPart}</span>
      <span className="text-text-dim font-sans self-center pl-1.5 pr-0.5 select-none text-[11px]">ساعة</span>
    </div>
  );
}

interface AlumHouseTabProps {
  operator: string;
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
}

export function AlumHouseTab({ operator, stationName, setErrorMessage, selectedStationId }: AlumHouseTabProps) {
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
    if (!stopPumpModal) return;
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
    if (!deleteModal) return;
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
    <div className="space-y-8 animate-fadeIn text-right" dir="rtl">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#0c262a] via-[#0f3034] to-[#091b1e] border border-teal-500/30 rounded-2xl p-5 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-wrap items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-teal-500/20 border border-teal-500/40 rounded-xl text-teal-400 shadow-lg">
              <FlaskConical className="w-7 h-7 animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                عنبر الشبة
                <span className="text-xs bg-teal-500/20 text-teal-300 border border-teal-500/40 px-2.5 py-0.5 rounded-full font-bold">
                  محطة {stationName}
                </span>
              </h1>
              <p className="text-xs text-text-dim mt-1 font-medium">
                إدارة وحقن الشبة: طلمبات الحقن، طلمبات الرفع، خزانات الشبة الخام وخزانات محلول التحضير
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              setShowAddModal(true);
              setAddCategory('dosing');
            }}
            className="flex items-center gap-2 bg-teal-500 hover:bg-teal-400 text-slate-950 font-black px-4 py-2.5 rounded-xl transition-all shadow-lg shadow-teal-500/20 cursor-pointer text-xs sm:text-sm"
          >
            <Plus className="w-4 h-4" />
            إضافة وحدة / خزان جديد
          </button>
        </div>

        {/* Quick KPI Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-teal-500/20">
          <div className="bg-panel/80 p-3 rounded-xl border border-teal-500/20 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-text-dim font-bold">طلمبات الحقن بالخدمة</div>
              <div className="text-lg font-black text-teal-400 font-mono mt-0.5">
                {activeDosingCount} / {dosingPumps.length}
              </div>
            </div>
            <Droplet className="w-5 h-5 text-teal-400/80" />
          </div>

          <div className="bg-panel/80 p-3 rounded-xl border border-blue-500/20 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-text-dim font-bold">طلمبات الرفع بالخدمة</div>
              <div className="text-lg font-black text-blue-400 font-mono mt-0.5">
                {activeLiftingCount} / {liftingPumps.length}
              </div>
            </div>
            <Activity className="w-5 h-5 text-blue-400/80" />
          </div>

          <div className="bg-panel/80 p-3 rounded-xl border border-amber-500/20 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-text-dim font-bold">إجمالي الشبة الخام المتاحة</div>
              <div className="text-lg font-black text-amber-400 font-mono mt-0.5">
                {totalRawVolume.toFixed(1)} م³
              </div>
            </div>
            <Beaker className="w-5 h-5 text-amber-400/80" />
          </div>

          <div className="bg-panel/80 p-3 rounded-xl border border-emerald-500/20 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-text-dim font-bold">محلول الشبة الجاهز</div>
              <div className="text-lg font-black text-emerald-400 font-mono mt-0.5">
                {totalSolutionLiters.toLocaleString('ar-EG')} لتر
              </div>
            </div>
            <FlaskConical className="w-5 h-5 text-emerald-400/80" />
          </div>
        </div>
      </div>

      {/* SECTION 1: طلمبات حقن الشبة */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-border-custom/80 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-teal-400 animate-pulse" />
            <h2 className="text-base font-black text-white flex items-center gap-2">
              الجزء الأول: طلمبات حقن الشبة (Alum Dosing / Injection Pumps)
            </h2>
          </div>
          <button
            onClick={() => {
              setShowAddModal(true);
              setAddCategory('dosing');
            }}
            className="text-xs bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 border border-teal-500/30 px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة طلمبة حقن
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
          {dosingPumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const elapsed = isRunning && pump.currentStart ? (Date.now() - pump.currentStart) / 1000 : 0;
            const totalSec = (pump.totalSeconds || 0) + elapsed;

            return (
              <div
                key={pump.id}
                className={`bg-panel border rounded-2xl p-4 space-y-3.5 transition-all shadow-xl relative overflow-hidden ${
                  isRunning ? 'border-teal-500/50 bg-teal-950/20' : 'border-border-custom/60'
                }`}
              >
                {/* Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Droplet className={`w-4 h-4 ${isRunning ? 'text-teal-400 animate-bounce' : 'text-text-dim'}`} />
                    <span className="font-black text-sm text-white">{pump.name}</span>
                  </div>

                  <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                    isRunning 
                      ? 'bg-teal-500/20 text-teal-300 border-teal-500/40 animate-pulse' 
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                  }`}>
                    {isRunning ? 'عملية الحقن مستمرة' : 'متوقفة'}
                  </span>
                </div>

                {/* Parameters inputs */}
                <div className="grid grid-cols-3 gap-2 bg-panel-alt/60 p-2.5 rounded-xl border border-border-custom/40 text-center">
                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">معدل الحقن</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        className="w-14 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-teal-300 font-black focus:border-teal-500 outline-none"
                        value={pump.doseLh ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { doseLh: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">لتر/س</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">نسبة الشوط</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        className="w-12 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-white font-black focus:border-teal-500 outline-none"
                        value={pump.strokePercent ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { strokePercent: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">%</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">الضغط</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        step="0.1"
                        className="w-12 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-amber-300 font-black focus:border-teal-500 outline-none"
                        value={pump.pressureBar ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumDosingPumps', pump.id), { pressureBar: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">بار</span>
                    </div>
                  </div>
                </div>

                {/* Odometer */}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-text-dim font-bold">عدّاد ساعات التشغيل:</span>
                  {renderOdometer(totalSec)}
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-2 border-t border-border-custom/40">
                  <button
                    onClick={() => handleToggleDosingPump(pump)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-black text-xs transition-all cursor-pointer shadow-md ${
                      isRunning 
                        ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/20' 
                        : 'bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-teal-500/20'
                    }`}
                  >
                    {isRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    {isRunning ? 'إيقاف الحقن' : 'تشغيل الحقن'}
                  </button>

                  <button
                    onClick={() => setDeleteModal({ id: pump.id, name: pump.name, collectionName: 'alumDosingPumps' })}
                    className="p-2 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-all cursor-pointer"
                    title="حذف الطلمبة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: طلمبات رفع الشبة */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-border-custom/80 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-blue-400 animate-pulse" />
            <h2 className="text-base font-black text-white flex items-center gap-2">
              الجزء الثاني: طلمبات رفع الشبة (Alum Lifting / Transfer Pumps)
            </h2>
          </div>
          <button
            onClick={() => {
              setShowAddModal(true);
              setAddCategory('lifting');
            }}
            className="text-xs bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة طلمبة رفع
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
          {liftingPumps.map((pump) => {
            const isRunning = pump.status === 'running';
            const elapsed = isRunning && pump.currentStart ? (Date.now() - pump.currentStart) / 1000 : 0;
            const totalSec = (pump.totalSeconds || 0) + elapsed;

            return (
              <div
                key={pump.id}
                className={`bg-panel border rounded-2xl p-4 space-y-3.5 transition-all shadow-xl relative overflow-hidden ${
                  isRunning ? 'border-blue-500/50 bg-blue-950/20' : 'border-border-custom/60'
                }`}
              >
                {/* Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className={`w-4 h-4 ${isRunning ? 'text-blue-400 animate-spin' : 'text-text-dim'}`} />
                    <span className="font-black text-sm text-white">{pump.name}</span>
                  </div>

                  <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                    isRunning 
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500/40 animate-pulse' 
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                  }`}>
                    {isRunning ? 'تعمل الآن' : 'متوقفة'}
                  </span>
                </div>

                {/* Parameters inputs */}
                <div className="grid grid-cols-3 gap-2 bg-panel-alt/60 p-2.5 rounded-xl border border-border-custom/40 text-center">
                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">التصرف</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        className="w-14 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-blue-300 font-black focus:border-blue-500 outline-none"
                        value={pump.flowM3h ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { flowM3h: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">م³/س</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">الضغط</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        step="0.1"
                        className="w-12 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-white font-black focus:border-blue-500 outline-none"
                        value={pump.pressureBar ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { pressureBar: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">بار</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-text-dim font-bold block">الأمبير</span>
                    <div className="flex items-center justify-center gap-1 mt-1">
                      <input
                        type="number"
                        className="w-12 bg-panel border border-border-custom/60 rounded px-1 text-center font-mono text-xs text-amber-300 font-black focus:border-blue-500 outline-none"
                        value={pump.amperage ?? ''}
                        onChange={async (e) => {
                          const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                          await updateDoc(doc(db, 'stations', selectedStationId, 'alumLiftingPumps', pump.id), { amperage: val });
                        }}
                      />
                      <span className="text-[9px] text-text-dim">أمبير</span>
                    </div>
                  </div>
                </div>

                {/* Odometer */}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-text-dim font-bold">عدّاد ساعات التشغيل:</span>
                  {renderOdometer(totalSec)}
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-2 border-t border-border-custom/40">
                  <button
                    onClick={() => handleToggleLiftingPump(pump)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-black text-xs transition-all cursor-pointer shadow-md ${
                      isRunning 
                        ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/20' 
                        : 'bg-blue-500 hover:bg-blue-400 text-slate-950 shadow-blue-500/20'
                    }`}
                  >
                    {isRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    {isRunning ? 'إيقاف الطلمبة' : 'تشغيل الطلمبة'}
                  </button>

                  <button
                    onClick={() => setDeleteModal({ id: pump.id, name: pump.name, collectionName: 'alumLiftingPumps' })}
                    className="p-2 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-all cursor-pointer"
                    title="حذف الطلمبة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: خزانات الشبة الخام */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-border-custom/80 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-amber-400 animate-pulse" />
            <h2 className="text-base font-black text-white flex items-center gap-2">
              الجزء الثالث: خزانات الشبة الخام (Raw Alum Tanks)
            </h2>
          </div>
          <button
            onClick={() => {
              setShowAddModal(true);
              setAddCategory('raw_tank');
            }}
            className="text-xs bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة خزان شبة خام
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {rawTanks.map((tank) => {
            const cap = tank.capacityM3 || 25;
            const cur = tank.currentVolumeM3 || 0;
            const pct = Math.min(100, Math.max(0, (cur / cap) * 100));

            return (
              <div
                key={tank.id}
                className="bg-panel border border-border-custom/60 rounded-2xl p-4 space-y-3.5 transition-all shadow-xl relative overflow-hidden"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Beaker className="w-4 h-4 text-amber-400" />
                    <span className="font-black text-sm text-white">{tank.name}</span>
                  </div>

                  <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    تركيز الشبة الخام: {tank.concentrationPercent ?? 48}%
                  </span>
                </div>

                {/* Progress Level Gauge */}
                <div className="space-y-1.5 bg-panel-alt/60 p-3 rounded-xl border border-border-custom/40">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-dim font-bold">مستوى الشبة المتاحة:</span>
                    <span className="font-mono text-amber-300 font-black">
                      {cur.toFixed(1)} / {cap} م³ ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="w-full bg-panel rounded-full h-2.5 overflow-hidden border border-border-custom/40">
                    <div 
                      className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-500 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Editable Volume & Concentration */}
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="bg-panel-alt/40 p-2 rounded-xl border border-border-custom/30">
                    <span className="text-[10px] text-text-dim block font-bold">تعديل الشبة المتاحة (م³):</span>
                    <input
                      type="number"
                      step="0.5"
                      className="w-full bg-panel border border-border-custom/60 rounded mt-1 px-2 py-1 text-center font-mono font-black text-amber-300 outline-none focus:border-amber-500"
                      value={tank.currentVolumeM3 ?? ''}
                      onChange={async (e) => {
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', tank.id), { currentVolumeM3: val });
                      }}
                    />
                  </div>

                  <div className="bg-panel-alt/40 p-2 rounded-xl border border-border-custom/30">
                    <span className="text-[10px] text-text-dim block font-bold">تعديل التركيز (%):</span>
                    <input
                      type="number"
                      step="0.1"
                      className="w-full bg-panel border border-border-custom/60 rounded mt-1 px-2 py-1 text-center font-mono font-black text-white outline-none focus:border-amber-500"
                      value={tank.concentrationPercent ?? ''}
                      onChange={async (e) => {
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
                    placeholder="ملاحظات أو حالة الخزان..."
                    className="w-full bg-panel border border-border-custom/40 rounded-xl px-3 py-1.5 text-xs text-text-main placeholder:text-text-dim/50 outline-none focus:border-amber-500"
                    value={tank.notes || ''}
                    onChange={async (e) => {
                      await updateDoc(doc(db, 'stations', selectedStationId, 'alumRawTanks', tank.id), { notes: e.target.value });
                    }}
                  />
                </div>

                {/* Footer delete */}
                <div className="flex justify-end pt-1 border-t border-border-custom/30">
                  <button
                    onClick={() => setDeleteModal({ id: tank.id, name: tank.name, collectionName: 'alumRawTanks' })}
                    className="p-1.5 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-all cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 4: خزانات محلول الشبة */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-border-custom/80 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />
            <h2 className="text-base font-black text-white flex items-center gap-2">
              الجزء الرابع: خزانات محلول الشبة (Alum Solution Tanks)
            </h2>
          </div>
          <button
            onClick={() => {
              setShowAddModal(true);
              setAddCategory('solution_tank');
            }}
            className="text-xs bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة خزان محلول
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {solutionTanks.map((tank) => {
            const cap = tank.capacityLiters || 5000;
            const cur = tank.currentLiters || 0;
            const pct = Math.min(100, Math.max(0, (cur / cap) * 100));
            const isMixerOn = tank.mixerStatus === 'running';

            return (
              <div
                key={tank.id}
                className={`bg-panel border rounded-2xl p-4 space-y-3.5 transition-all shadow-xl relative overflow-hidden ${
                  isMixerOn ? 'border-emerald-500/50 bg-emerald-950/20' : 'border-border-custom/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FlaskConical className={`w-4 h-4 ${isMixerOn ? 'text-emerald-400 animate-pulse' : 'text-text-dim'}`} />
                    <span className="font-black text-sm text-white">{tank.name}</span>
                  </div>

                  <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                    tank.status === 'dosing' 
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' 
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  }`}>
                    {tank.status === 'dosing' ? 'جاهز وفي خدمة الحقن' : tank.status === 'preparing' ? 'جاري التحضير' : 'جاهز للخدمة'}
                  </span>
                </div>

                {/* Progress Level Gauge */}
                <div className="space-y-1.5 bg-panel-alt/60 p-3 rounded-xl border border-border-custom/40">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-dim font-bold">مستوى المحلول الحالي:</span>
                    <span className="font-mono text-emerald-300 font-black">
                      {cur.toLocaleString('ar-EG')} / {cap.toLocaleString('ar-EG')} لتر ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="w-full bg-panel rounded-full h-2.5 overflow-hidden border border-border-custom/40">
                    <div 
                      className="h-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-500 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Mixer Control & Concentration */}
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="bg-panel-alt/40 p-2.5 rounded-xl border border-border-custom/30 flex flex-col items-center justify-between">
                    <span className="text-[10px] text-text-dim block font-bold mb-1">خلاط التقليب:</span>
                    <button
                      onClick={() => handleToggleMixer(tank)}
                      className={`w-full py-1.5 px-2 rounded-lg font-black text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        isMixerOn 
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-md shadow-emerald-500/20' 
                          : 'bg-panel border border-border-custom text-text-dim hover:text-white'
                      }`}
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${isMixerOn ? 'animate-spin' : ''}`} />
                      {isMixerOn ? 'الخلاط يعمل' : 'تشغيل الخلاط'}
                    </button>
                  </div>

                  <div className="bg-panel-alt/40 p-2.5 rounded-xl border border-border-custom/30">
                    <span className="text-[10px] text-text-dim block font-bold">تركيز المحلول (%):</span>
                    <input
                      type="number"
                      step="0.1"
                      className="w-full bg-panel border border-border-custom/60 rounded mt-1.5 px-2 py-1 text-center font-mono font-black text-emerald-300 outline-none focus:border-emerald-500"
                      value={tank.concentrationPercent ?? ''}
                      onChange={async (e) => {
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        await updateDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', tank.id), { concentrationPercent: val });
                      }}
                    />
                  </div>
                </div>

                {/* Volume Input */}
                <div className="bg-panel-alt/30 p-2 rounded-xl border border-border-custom/30 flex items-center justify-between text-xs">
                  <span className="text-text-dim font-bold">حجم المحلول بالكيلو / لتر:</span>
                  <input
                    type="number"
                    step="100"
                    className="w-24 bg-panel border border-border-custom/60 rounded px-2 py-1 text-center font-mono font-black text-white outline-none focus:border-emerald-500"
                    value={tank.currentLiters ?? ''}
                    onChange={async (e) => {
                      const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                      await updateDoc(doc(db, 'stations', selectedStationId, 'alumSolutionTanks', tank.id), { currentLiters: val });
                    }}
                  />
                </div>

                {/* Footer delete */}
                <div className="flex justify-end pt-1 border-t border-border-custom/30">
                  <button
                    onClick={() => setDeleteModal({ id: tank.id, name: tank.name, collectionName: 'alumSolutionTanks' })}
                    className="p-1.5 text-text-dim hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-all cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 5: سجل أحداث عنبر الشبة */}
      <section className="bg-panel/40 border border-border-custom/80 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border-custom/60 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-teal-400" />
            <h2 className="text-base font-black text-white">سجل تشغيل وأحداث عنبر الشبة</h2>
          </div>
          <span className="text-xs text-text-dim font-bold">
            عدد الأحداث المسجلة: {events.length}
          </span>
        </div>

        {events.length === 0 ? (
          <div className="text-center py-8 text-text-dim text-xs">
            لا توجد أحداث مسجلة بعد في عنبر الشبة.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-panel border-b border-border-custom text-text-dim font-bold">
                  <th className="p-2.5">الوقت والتاريخ</th>
                  <th className="p-2.5">الوحدة / الخزان</th>
                  <th className="p-2.5">نوع العملية</th>
                  <th className="p-2.5">المُشغّل</th>
                  <th className="p-2.5">تفاصيل البيان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-custom/30">
                {events.slice(0, 15).map((evt) => (
                  <tr key={evt.id} className="hover:bg-panel-alt/40 transition-colors">
                    <td className="p-2.5 font-mono text-text-dim whitespace-nowrap">
                      {new Date(evt.timestamp).toLocaleString('ar-EG')}
                    </td>
                    <td className="p-2.5 font-black text-white whitespace-nowrap">
                      {evt.unitName}
                    </td>
                    <td className="p-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        evt.type === 'start' ? 'bg-teal-500/20 text-teal-300' :
                        evt.type === 'stop' ? 'bg-rose-500/20 text-rose-300' :
                        evt.type === 'mix_start' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-blue-500/20 text-blue-300'
                      }`}>
                        {evt.type === 'start' ? 'تشغيل' : evt.type === 'stop' ? 'إيقاف' : evt.type === 'mix_start' ? 'بدء الخلاط' : evt.type === 'mix_stop' ? 'إيقاف الخلاط' : 'تحديث'}
                      </span>
                    </td>
                    <td className="p-2.5 text-text-main font-bold whitespace-nowrap">
                      {evt.operator}
                    </td>
                    <td className="p-2.5 text-text-dim">
                      {evt.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-panel border border-border-custom rounded-2xl p-6 w-full max-w-md space-y-4 shadow-2xl animate-scaleUp">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Plus className="w-5 h-5 text-teal-400" />
              إضافة عنصر جديد في عنبر الشبة
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-text-dim font-bold block mb-1">قسم العنبر:</label>
                <select
                  className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white font-bold outline-none"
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
                <label className="text-text-dim font-bold block mb-1">اسم/رقم الوحدة:</label>
                <input
                  type="text"
                  placeholder="مثال: طلمبة حقن شبة 3"
                  className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white font-bold outline-none focus:border-teal-500"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>

              {addCategory === 'dosing' && (
                <>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">معدل الحقن الابتدائي (لتر/ساعة):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">نسبة الشوط (%):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'lifting' && (
                <>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">التصرف (م³/ساعة):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">الضغط (بار):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'raw_tank' && (
                <>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">السعة الكلية (م³):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">حجم الشبة الحالي (م³):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}

              {addCategory === 'solution_tank' && (
                <>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">السعة الكلية (لتر):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal1}
                      onChange={(e) => setNewVal1(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-text-dim font-bold block mb-1">حجم المحلول الحالي (لتر):</label>
                    <input
                      type="number"
                      className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-white outline-none"
                      value={newVal2}
                      onChange={(e) => setNewVal2(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex gap-2 pt-3">
              <button
                onClick={handleAddItem}
                className="flex-1 bg-teal-500 hover:bg-teal-400 text-slate-950 font-black py-2.5 rounded-xl cursor-pointer text-xs"
              >
                إضافة الوحدة
              </button>
              <button
                onClick={() => setShowAddModal(false)}
                className="bg-panel-alt hover:bg-panel-alt/80 text-text-dim font-bold px-4 py-2.5 rounded-xl cursor-pointer text-xs"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stop Pump Modal */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-panel border border-border-custom rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-2xl">
            <h3 className="text-base font-black text-rose-400">إيقاف {stopPumpModal.name}</h3>
            <p className="text-xs text-text-dim">هل تريد تسجيل إيقاف التشغيل الآن؟</p>

            <input
              type="text"
              placeholder="سبب أو ملاحظة الإيقاف (اختياري)..."
              className="w-full bg-panel-alt border border-border-custom rounded-xl p-2.5 text-xs text-white outline-none focus:border-rose-500"
              value={stopNote}
              onChange={(e) => setStopNote(e.target.value)}
            />

            <div className="flex gap-2">
              <button
                onClick={confirmStopPump}
                className="flex-1 bg-rose-500 hover:bg-rose-600 text-white font-black py-2 rounded-xl text-xs cursor-pointer"
              >
                تأكيد الإيقاف
              </button>
              <button
                onClick={() => setStopPumpModal(null)}
                className="bg-panel-alt hover:bg-panel-alt/80 text-text-dim px-4 py-2 rounded-xl text-xs cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-panel border border-border-custom rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-2xl">
            <h3 className="text-base font-black text-rose-400">تأكيد الحذف</h3>
            <p className="text-xs text-text-dim">هل أنت متأكد من حذف ({deleteModal.name})؟</p>

            <div className="flex gap-2">
              <button
                onClick={confirmDeleteItem}
                className="flex-1 bg-rose-500 hover:bg-rose-600 text-white font-black py-2 rounded-xl text-xs cursor-pointer"
              >
                تأكيد الحذف
              </button>
              <button
                onClick={() => setDeleteModal(null)}
                className="bg-panel-alt hover:bg-panel-alt/80 text-text-dim px-4 py-2 rounded-xl text-xs cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
