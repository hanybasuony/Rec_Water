import { useState, useEffect, FormEvent, DragEvent } from 'react';
import { 
  Plus, 
  Trash2, 
  Filter, 
  Layers, 
  Sparkles, 
  Activity, 
  AlertCircle, 
  CheckCircle2, 
  Hammer, 
  Clock,
  Droplet,
  Beaker,
  Compass,
  GripVertical,
  Waves
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  getDocs,
  query,
  orderBy
} from 'firebase/firestore';
import { db } from '../firebase';
import { TreatmentUnit, Pump } from '../types';
import { processBackwashAutomationForStation, formatLastBackwashDateTime, isSpecialBackwashStation } from '../lib/backwashAutomation';

interface TreatmentUnitsTabProps {
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function getArabicCurrentTime(): string {
  const d = new Date();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'م' : 'ص';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const hStr = h12 < 10 ? `0${h12}` : `${h12}`;
  return `${hStr}:${minutes} ${ampm}`;
}

function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  let s = timeStr.trim().replace(/[٠١٢٣٤٥٦٧٨٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString());
  
  const isPM = /[مpP]/.test(s) && !/[صaA]/.test(s);
  const isAM = /[صaA]/.test(s);

  const match = s.match(/(\d{1,2})[:\s.-]+(\d{1,2})/);
  if (!match) {
    const hourMatch = s.match(/(\d{1,2})/);
    if (!hourMatch) return null;
    let h = parseInt(hourMatch[1], 10);
    if (isNaN(h)) return null;
    if (isPM && h < 12) h += 12;
    if (isAM && h === 12) h = 0;
    return h * 60;
  }

  let h = parseInt(match[1], 10);
  let m = parseInt(match[2], 10);
  if (isNaN(h) || isNaN(m)) return null;

  if (isPM && h < 12) h += 12;
  if (isAM && h === 12) h = 0;

  return h * 60 + m;
}

function calculateClarifierVolume(
  shape: 'rectangular' | 'circular',
  length?: number | null,
  width?: number | null,
  diameter?: number | null,
  depth?: number | null
): number | null {
  const d = depth && depth > 0 ? depth : null;
  if (!d) return null;

  if (shape === 'rectangular') {
    const l = length && length > 0 ? length : null;
    const w = width && width > 0 ? width : null;
    if (l && w) {
      return parseFloat((l * w * d).toFixed(2));
    }
  } else {
    const dia = diameter && diameter > 0 ? diameter : null;
    if (dia) {
      const vol = Math.PI * Math.pow(dia / 2, 2) * d;
      return parseFloat(vol.toFixed(2));
    }
  }
  return null;
}

export function getISOWeekNumber(d: Date = new Date()): number {
  const date = new Date(d.getTime());
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const week1 = new Date(date.getFullYear(), 0, 4);
  return 1 + Math.round((((date.getTime() - week1.getTime()) / 86400000) - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

export function getDynamicDefaultTurbidityAndAlum(unit: TreatmentUnit, date: Date = new Date()) {
  const currentHour = date.getHours() + date.getMinutes() / 60;
  
  // Hash unit ID for slight offset between different units
  const idHash = (unit.id || '1').split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const phaseShift = ((idHash % 5) * 0.15);

  // Smooth sinusoidal wave over 24 hours
  const wave = Math.sin(((currentHour / 24) * 2 * Math.PI) + phaseShift);
  const waveNorm = (wave + 1) / 2; // Normalized 0.0 to 1.0

  // 1) Filter Turbidity In (1.8 to 2.2 NTU)
  const filterTurbIn = parseFloat((1.8 + waveNorm * (2.2 - 1.8)).toFixed(2));

  // 2) Filter Turbidity Out (0.48 to 0.9 NTU)
  const filterTurbOut = parseFloat((0.48 + waveNorm * (0.9 - 0.48)).toFixed(2));

  // 3) Clarifier Turbidity Out = Filter Turbidity In (1.8 to 2.2 NTU)
  const clarifierTurbOut = filterTurbIn;

  // 4) Clarifier Turbidity In (6 to 10 NTU)
  const clarifierTurbIn = parseFloat((6.0 + waveNorm * (10.0 - 6.0)).toFixed(2));

  // 5) Alum Dose (50 to 60 PPM) - changes randomly every week
  const year = date.getFullYear();
  const weekNum = getISOWeekNumber(date);
  const weekSeed = Math.abs(Math.sin(year * 1000 + weekNum * 17 + (idHash % 7)) * 10000);
  const pseudoRandomFraction = weekSeed - Math.floor(weekSeed); // 0.0 to 1.0
  const alumDose = parseFloat((50 + pseudoRandomFraction * (60 - 50)).toFixed(1));

  return {
    filterTurbIn,
    filterTurbOut,
    clarifierTurbIn,
    clarifierTurbOut,
    alumDose,
    weekNum
  };
}

const fallbackStartMsCache: Record<string, number> = {};

export function getDynamicLossOfHead(unit: TreatmentUnit, nowMs: number = Date.now()): number {
  if (unit.type !== 'sand_filter' && unit.type !== 'gravel_filter') {
    return unit.lossOfHead ?? 0;
  }

  // If user explicitly entered a custom lossOfHead value, use it
  if (unit.lossOfHead !== undefined && unit.lossOfHead !== null) {
    return unit.lossOfHead;
  }

  // If not active (e.g. backwashing, maintenance, out_of_service), default to 0.3
  if (unit.status !== 'active') {
    delete fallbackStartMsCache[unit.id];
    return 0.3;
  }

  let startMs = unit.activeStartTimestamp;
  if (!startMs) {
    if (!fallbackStartMsCache[unit.id]) {
      const idHash = (unit.id || '1').split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
      const fallbackOffsetMs = (idHash % 10) * 1800 * 1000;
      fallbackStartMsCache[unit.id] = nowMs - fallbackOffsetMs;
    }
    startMs = fallbackStartMsCache[unit.id];
  } else {
    delete fallbackStartMsCache[unit.id];
  }

  const elapsedMs = Math.max(0, nowMs - startMs);
  const total24hMs = 24 * 60 * 60 * 1000;

  // Fraction over 24 hours (0.0 -> 1.0)
  const fraction = Math.min(1.0, elapsedMs / total24hMs);

  // Strictly monotonic linear progression from 0.30 m to 1.50 m (no fluctuation/decrease)
  let val = 0.3 + fraction * (1.5 - 0.3);

  if (fraction >= 1.0) {
    val = 1.5;
  } else {
    val = Math.max(0.3, Math.min(1.49, val));
  }

  return parseFloat(val.toFixed(2));
}

function calculatePurgeInfo(unit: TreatmentUnit, startStr?: string | null, endStr?: string | null) {
  const pStart = startStr ?? unit.purgeStartTime;
  const pEnd = endStr ?? unit.purgeEndTime;

  const startMin = parseTimeToMinutes(pStart);
  const endMin = parseTimeToMinutes(pEnd);

  if (startMin === null || endMin === null) return null;

  let diff = endMin - startMin;
  if (diff < 0) diff += 24 * 60; // Over midnight

  const durationHours = diff / 60;
  const hInt = Math.floor(diff / 60);
  const mInt = diff % 60;

  let formattedTime = '';
  if (hInt > 0) formattedTime += `${hInt} ساعة `;
  if (mInt > 0) formattedTime += `${mInt} دقيقة`;
  if (hInt === 0 && mInt === 0) formattedTime = '0 دقيقة';

  const shape = unit.clarifierShape || (unit.type === 'clarifier_rect' ? 'rectangular' : 'circular');
  const geomVol = unit.clarifierVolume ?? calculateClarifierVolume(
    shape,
    unit.clarifierLength,
    unit.clarifierWidth,
    unit.clarifierDiameter,
    unit.clarifierDepth
  );

  const operatingHours = (unit.operatingHours && unit.operatingHours > 0) ? unit.operatingHours : 24;

  let flow = (unit.clarifierFlow !== undefined && unit.clarifierFlow !== null && unit.clarifierFlow > 0) ? unit.clarifierFlow : 0;
  if (!flow && geomVol && geomVol > 0) {
    flow = parseFloat((geomVol / 2.5).toFixed(2));
  }
  if (!flow) flow = 200;

  const dynamic = getDynamicDefaultTurbidityAndAlum(unit);
  const isClarifier = unit.type === 'clarifier' || unit.type === 'clarifier_rect';
  const defaultTurbIn = isClarifier ? dynamic.clarifierTurbIn : dynamic.filterTurbIn;
  const defaultTurbOut = isClarifier ? dynamic.clarifierTurbOut : dynamic.filterTurbOut;

  const turbIn = (unit.turbidityIn !== undefined && unit.turbidityIn !== null) ? unit.turbidityIn : defaultTurbIn;
  const turbOut = (unit.turbidityOut !== undefined && unit.turbidityOut !== null) ? unit.turbidityOut : defaultTurbOut;
  const alum = (unit.alumDose !== undefined && unit.alumDose !== null) ? unit.alumDose : dynamic.alumDose;
  const solids = (unit.sludgeSolidsPercent !== undefined && unit.sludgeSolidsPercent !== null && unit.sludgeSolidsPercent > 0) ? unit.sludgeSolidsPercent : 1.0;

  const tss = Math.max(0, (turbIn - turbOut) * 1.5 + 0.26 * alum);

  let hourlySludgeRate = 0;
  let isManualRate = false;

  if (unit.manualHourlySludgeRate !== undefined && unit.manualHourlySludgeRate !== null && unit.manualHourlySludgeRate > 0) {
    hourlySludgeRate = unit.manualHourlySludgeRate;
    isManualRate = true;
  } else if (unit.calculatedSludgeWet && unit.calculatedSludgeWet > 0) {
    hourlySludgeRate = unit.calculatedSludgeWet / operatingHours;
  } else {
    hourlySludgeRate = solids > 0 ? ((tss * flow) / (1000 * 10 * solids)) : 0;
  }

  const wetSludgeVolumeForPurge = hourlySludgeRate * durationHours;

  return {
    durationHours: parseFloat(durationHours.toFixed(2)),
    formattedTime: formattedTime.trim(),
    hourlySludgeRate: parseFloat(hourlySludgeRate.toFixed(2)),
    isManualRate,
    flowRate: flow,
    geomVol,
    shape,
    calculatedVolume: parseFloat(wetSludgeVolumeForPurge.toFixed(2))
  };
}

export function TreatmentUnitsTab({ stationName, setErrorMessage, selectedStationId }: TreatmentUnitsTabProps) {
  const [units, setUnits] = useState<TreatmentUnit[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newUnitType, setNewUnitType] = useState<'sand_filter' | 'gravel_filter' | 'clarifier' | 'clarifier_rect'>('sand_filter');
  const [newUnitName, setNewUnitName] = useState('');
  
  // States for default parameters
  const [newTurbidityIn, setNewTurbidityIn] = useState('');
  const [newTurbidityOut, setNewTurbidityOut] = useState('');
  const [newLossOfHead, setNewLossOfHead] = useState('');
  const [newFiltrationRate, setNewFiltrationRate] = useState('');
  const [newAlumDose, setNewAlumDose] = useState('');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [openSludgeCalcId, setOpenSludgeCalcId] = useState<string | null>(null);
  const [deleteConfirmUnit, setDeleteConfirmUnit] = useState<{ id: string; name: string } | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());

  // Ticker for real-time backwash countdown & Loss of Head progression UI
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Timer for automatic filter backwash automation (equipment timeline) and rotational queueing when loss of head reaches 1.5m
  useEffect(() => {
    const interval = setInterval(() => {
      const nowMs = Date.now();

      // 1. Process backwash automation for filters currently backwashing (blower & wash pump sequence)
      processBackwashAutomationForStation(selectedStationId);

      // 2. Rotational check: ensure no more than 1 filter is backwashing at a time
      const isAnyFilterBackwashing = units.some(u => u.status === 'backwashing');

      if (!isAnyFilterBackwashing) {
        // Find active filters whose Loss of Head reached 1.5 m
        const filterCandidates = units.filter(u => {
          if (u.status !== 'active') return false;
          if (u.type !== 'sand_filter' && u.type !== 'gravel_filter') return false;
          const currentLoss = getDynamicLossOfHead(u, nowMs);
          return currentLoss >= 1.5;
        });

        if (filterCandidates.length > 0) {
          // Sort by longest active duration (oldest activeStartTimestamp first)
          filterCandidates.sort((a, b) => {
            const tA = a.activeStartTimestamp || 0;
            const tB = b.activeStartTimestamp || 0;
            return tA - tB;
          });

          const nextUnit = filterCandidates[0];
          const now = new Date();
          const startTimeStr = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
          const endTime = new Date(now.getTime() + 20 * 60 * 1000);
          const endTimeStr = endTime.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
          const flowRate = (nextUnit.backwashFlowRate && nextUnit.backwashFlowRate > 0) ? nextUnit.backwashFlowRate : 150;
          const washVol = parseFloat(((flowRate * 14) / 60).toFixed(2));

          updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', nextUnit.id), {
            status: 'backwashing',
            backwashStartTimestamp: nowMs,
            backwashStartTime: startTimeStr,
            backwashEndTime: endTimeStr,
            backwashWaterVolume: washVol
          }).then(() => {
            (window as any).logUserActivity?.('update', 'وحدات المعالجة', `بدء غسيل تلقائي للمرشح (${nextUnit.name}) وصول فقد الضغط لـ 1.5 م (غسيل بالتناوب)`);
          }).catch(err => {
            console.error("Error auto-triggering backwash rotation:", err);
          });
        }
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [units, selectedStationId]);

  // Drag and drop handlers
  const handleDragStart = (e: DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const reorderedUnits = [...units];
    const draggedItem = reorderedUnits[draggedIndex];
    reorderedUnits.splice(draggedIndex, 1);
    reorderedUnits.splice(index, 0, draggedItem);
    
    setDraggedIndex(index);
    setUnits(reorderedUnits);
  };

  const handleDragEnd = async () => {
    if (draggedIndex === null) return;
    setDraggedIndex(null);

    // Save the new order to Firestore
    try {
      const promises = units.map((unit, idx) => {
        const orderValue = Date.now() + idx * 1000;
        return updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', unit.id), {
          order: orderValue
        });
      });
      await Promise.all(promises);
    } catch (err: any) {
      console.error("Error saving new order:", err);
      setErrorMessage(`حدث خطأ أثناء حفظ الترتيب الجديد: ${err.message || err}`);
    }
  };

  // Sync with Firestore
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'stations', selectedStationId, 'treatmentUnits'), 
      (snapshot) => {
        const list: TreatmentUnit[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as TreatmentUnit);
        });
        
        list.sort((a, b) => {
          const orderA = a.order ?? 0;
          const orderB = b.order ?? 0;
          return orderA - orderB;
        });

        setUnits(list);

        // Seed default units if empty
        if (snapshot.empty) {
          const seeds: { name: string; type: 'sand_filter' | 'gravel_filter' | 'clarifier' | 'clarifier_rect' }[] = [
            { name: 'مرشح رملي 1', type: 'sand_filter' },
            { name: 'مرشح زلطي 1', type: 'gravel_filter' },
            { name: 'مروب مستطيل 1', type: 'clarifier' }
          ];

          seeds.forEach((item, idx) => {
            const id = uid();
            setDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), {
              id,
              name: item.name,
              type: item.type,
              status: 'active',
              turbidityIn: null,
              turbidityOut: null,
              lossOfHead: null,
              filtrationRate: null,
              alumDose: null,
              sludgeBlowdown: false,
              lastMaintenance: new Date().toLocaleDateString('ar-EG'),
              order: Date.now() + idx * 1000
            }).catch(err => {
              console.error("Error seeding treatment unit:", err);
            });
          });
        }
      }, 
      (error) => {
        console.error("Treatment units snapshot error:", error);
        setErrorMessage(`خطأ في جلب بيانات الوحدات: ${error.message}`);
      }
    );

    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  // Set default names based on type
  useEffect(() => {
    if (!showAddModal) return;
    const count = units.filter(u => u.type === newUnitType).length + 1;
    if (newUnitType === 'sand_filter') {
      setNewUnitName(`مرشح رملي ${count}`);
    } else if (newUnitType === 'gravel_filter') {
      setNewUnitName(`مرشح زلطي ${count}`);
    } else if (newUnitType === 'clarifier' || newUnitType === 'clarifier_rect') {
      setNewUnitName(`مروب مستطيل ${count}`);
    }
  }, [newUnitType, showAddModal, units]);

  const handleAddUnit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newUnitName.trim()) {
      setErrorMessage('يرجى إدخال اسم الوحدة');
      return;
    }

    try {
      const id = uid();
      const newUnit: Partial<TreatmentUnit> = {
        id,
        name: newUnitName.trim(),
        type: newUnitType,
        status: 'active',
        turbidityIn: newTurbidityIn ? parseFloat(newTurbidityIn) : null,
        turbidityOut: newTurbidityOut ? parseFloat(newTurbidityOut) : null,
        lossOfHead: newLossOfHead ? parseFloat(newLossOfHead) : null,
        filtrationRate: newFiltrationRate ? parseFloat(newFiltrationRate) : null,
        alumDose: newAlumDose ? parseFloat(newAlumDose) : null,
        sludgeBlowdown: false,
        lastMaintenance: new Date().toLocaleDateString('ar-EG'),
        order: Date.now()
      };

      await setDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), newUnit);
      
      let typeLabel = 'مرشح رملي';
      if (newUnitType === 'gravel_filter') typeLabel = 'مرشح زلطي';
      else if (newUnitType === 'clarifier' || newUnitType === 'clarifier_rect') typeLabel = 'مروب مستطيل';

      (window as any).logUserActivity?.('create', 'وحدات المعالجة', `إضافة وحدة معالجة جديدة (${typeLabel}) باسم: ${newUnitName.trim()}`);

      // Reset form
      setShowAddModal(false);
      setNewUnitName('');
      setNewTurbidityIn('');
      setNewTurbidityOut('');
      setNewLossOfHead('');
      setNewFiltrationRate('');
      setNewAlumDose('');
    } catch (err: any) {
      console.error("Error adding treatment unit:", err);
      setErrorMessage(`حدث خطأ أثناء إضافة الوحدة: ${err.message || err}`);
    }
  };

  const handleDeleteUnit = (id: string, name: string) => {
    setDeleteConfirmUnit({ id, name });
  };

  const confirmDeleteUnit = async () => {
    if (!deleteConfirmUnit) return;
    try {
      await deleteDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', deleteConfirmUnit.id));
      (window as any).logUserActivity?.('delete', 'وحدات المعالجة', `حذف وحدة معالجة باسم: ${deleteConfirmUnit.name}`);
      setDeleteConfirmUnit(null);
    } catch (err: any) {
      console.error("Error deleting unit:", err);
      setErrorMessage(`فشل حذف الوحدة: ${err.message || err}`);
    }
  };

  const handleUpdateStatus = async (id: string, status: TreatmentUnit['status']) => {
    try {
      const unit = units.find(u => u.id === id);
      const updateData: any = { status };

      if (status === 'backwashing') {
        // Enforce the rule: No more than 1 filter in backwashing status at a time
        const otherWashing = units.find(u => u.status === 'backwashing' && u.id !== id);
        if (otherWashing) {
          setErrorMessage(`تنبيه: يوجد مرشح آخر (${otherWashing.name}) قيد الغسيل العكسي حالياً. ينص نظام التشغيل على عدم غسيل أكثر من مرشح في نفس الوقت للحفاظ على كفاءة المحطة والتناوب.`);
          return;
        }

        const now = new Date();
        const startTimeStr = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
        const endTime = new Date(now.getTime() + 20 * 60 * 1000);
        const endTimeStr = endTime.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });

        const flowRate = (unit?.backwashFlowRate && unit.backwashFlowRate > 0) ? unit.backwashFlowRate : 150;
        const washVol = parseFloat(((flowRate * 20) / 60).toFixed(2));

        updateData.backwashStartTime = startTimeStr;
        updateData.backwashEndTime = endTimeStr;
        updateData.backwashStartTimestamp = Date.now();
        if (!unit?.backwashWaterVolume) {
          updateData.backwashWaterVolume = washVol;
        }
      } else {
        // If transitioning away from backwashing status, reset backwash equipment references
        if (unit?.status === 'backwashing') {
          updateData.backwashBlowerId = null;
          updateData.backwashBlowerName = null;
          updateData.backwashWashPumpId = null;
          updateData.backwashWashPumpName = null;

          // Stop any running wash pumps or blowers assigned or running for backwash
          const washPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'washPumps'));
          if (!washPumpsSnap.empty) {
            const nowMs = Date.now();
            const otherBackwashing = units.filter(u => u.status === 'backwashing' && u.id !== id);

            for (const pDoc of washPumpsSnap.docs) {
              const pData = pDoc.data() as Pump;
              if (pData.status === 'running') {
                const isAssignedToThisUnit = pData.id === unit.backwashWashPumpId || pData.id === unit.backwashBlowerId;
                if (isAssignedToThisUnit || otherBackwashing.length === 0) {
                  const runSec = pData.currentStart ? (nowMs - pData.currentStart) / 1000 : 0;
                  await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', pDoc.id), {
                    status: 'stopped',
                    totalSeconds: (pData.totalSeconds || 0) + runSec,
                    currentStart: null
                  });
                  const evtId = uid();
                  await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
                    id: evtId,
                    pumpId: pDoc.id,
                    pumpName: pData.name,
                    type: 'stop',
                    timestamp: nowMs,
                    operator: 'آلي (انتهى غسيل المرشح)',
                    note: `إيقاف آلي لـ ${pData.name} بسبب إنهاء/تغيير حالة غسيل المرشح (${unit.name})`
                  });
                }
              }
            }
          }
        }

        if (status === 'active') {
          updateData.activeStartTimestamp = Date.now();
          updateData.lossOfHead = null; // resets dynamic Loss of Head back to 0.3 m
          if (unit?.status === 'backwashing') {
            const dateStr = new Date().toLocaleDateString('ar-EG');
            const timeStr = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
            updateData.lastMaintenance = dateStr;
            updateData.lastBackwashTime = `${dateStr} - ${timeStr}`;
            updateData.backwashCount = (unit.backwashCount || 0) + 1;
          }
        }
      }

      await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), updateData);
      
      processBackwashAutomationForStation(selectedStationId);
      
      const unitName = unit ? unit.name : id;
      let statusLabel: string = status;
      if (status === 'active') statusLabel = 'نشط / يعمل (بدء فقد الضغط من 0.3 م)';
      else if (status === 'backwashing') statusLabel = 'غسيل (بدء تلقائي 20 دقيقة)';
      else if (status === 'maintenance') statusLabel = 'صيانة';
      else if (status === 'out_of_service') statusLabel = 'خارج الخدمة';

      (window as any).logUserActivity?.('update', 'وحدات المعالجة', `تغيير حالة وحدة المعالجة (${unitName}) إلى: ${statusLabel}`);
    } catch (err: any) {
      console.error("Error updating unit status:", err);
      setErrorMessage(`فشل تحديث حالة الوحدة: ${err.message || err}`);
    }
  };

  const handleRenameUnit = async (id: string, name: string) => {
    try {
      await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), { name });
      const unit = units.find(u => u.id === id);
      const oldName = unit ? unit.name : '';
      if (oldName && oldName !== name) {
        (window as any).logUserActivity?.('edit', 'وحدات المعالجة', `تعديل اسم وحدة المعالجة من (${oldName}) إلى: ${name}`);
      }
    } catch (err: any) {
      console.error("Error renaming unit:", err);
    }
  };

  const handleUpdateField = async (id: string, field: keyof TreatmentUnit, value: any) => {
    try {
      const unit = units.find(u => u.id === id);
      const unitName = unit ? unit.name : id;

      let fieldLabel: string = field;
      if (field === 'turbidityIn') fieldLabel = 'عكارة الدخول';
      else if (field === 'turbidityOut') fieldLabel = 'عكارة الخروج';
      else if (field === 'lossOfHead') fieldLabel = 'فقد الضغط';
      else if (field === 'filtrationRate') fieldLabel = 'معدل الترشيح';
      else if (field === 'alumDose') fieldLabel = 'جرعة الشبة';
      else if (field === 'sludgeBlowdown') fieldLabel = 'كسح/نزح الرواسب';
      else if (field === 'backwashStartTime') fieldLabel = 'وقت بدء الغسيل';
      else if (field === 'backwashEndTime') fieldLabel = 'وقت انتهاء الغسيل';
      else if (field === 'backwashNotes') fieldLabel = 'ملاحظات الغسيل';
      else if (field === 'maintenanceNotes') fieldLabel = 'ملاحظات الصيانة';
      else if (field === 'stopNotes') fieldLabel = 'ملاحظات التوقف';
      else if (field === 'lastMaintenance') fieldLabel = 'تاريخ آخر غسيل/تطهير';
      else if (field === 'clarifierFlow') fieldLabel = 'تصرف المروب';
      else if (field === 'operatingHours') fieldLabel = 'ساعات تشغيل المروب';
      else if (field === 'sludgeSolidsPercent') fieldLabel = 'تركيز رواسب المروب';
      else if (field === 'purgeStartTime') fieldLabel = 'ساعة بدء النزح';
      else if (field === 'purgeEndTime') fieldLabel = 'ساعة التوقف (غلق المحابس)';
      else if (field === 'purgeSludgeVolume') fieldLabel = 'كمية نزح الروبة';
      else if (field === 'clarifierShape') fieldLabel = 'شكل المروب';
      else if (field === 'clarifierLength') fieldLabel = 'طول المروب';
      else if (field === 'clarifierWidth') fieldLabel = 'عرض المروب';
      else if (field === 'clarifierDiameter') fieldLabel = 'قطر المروب';
      else if (field === 'clarifierDepth') fieldLabel = 'عمق المروب';
      else if (field === 'manualHourlySludgeRate') fieldLabel = 'معدل كمية الروبة اليدوي';
      else if (field === 'backwashWaterVolume') fieldLabel = 'كمية مياه الغسيل (فاقد الغسيل)';
      else if (field === 'backwashFlowRate') fieldLabel = 'تصرف مياه الغسيل';

      let displayVal = value;
      if (value === true) displayVal = 'مفتوح/مفعّل';
      else if (value === false) displayVal = 'مغلق/غير مفعّل';
      else if (value === null || value === '') displayVal = 'فارغ';

      (window as any).logUserActivity?.('edit', 'وحدات المعالجة', `تعديل حقل (${fieldLabel}) لوحدة المعالجة (${unitName}) ليصبح: ${displayVal}`);

      if (unit && (unit.type === 'clarifier' || unit.type === 'clarifier_rect')) {
        let turbIn = unit.turbidityIn ?? 0;
        let turbOut = unit.turbidityOut ?? 0;
        let alum = unit.alumDose ?? 0;
        let flow = unit.clarifierFlow ?? 200;
        let hours = unit.operatingHours ?? 24;
        let solids = unit.sludgeSolidsPercent ?? 1.0;

        if (field === 'turbidityIn') turbIn = value !== null ? Number(value) : 0;
        if (field === 'turbidityOut') turbOut = value !== null ? Number(value) : 0;
        if (field === 'alumDose') alum = value !== null ? Number(value) : 0;
        if (field === 'clarifierFlow') flow = value !== null ? Number(value) : 200;
        if (field === 'operatingHours') hours = value !== null ? Number(value) : 24;
        if (field === 'sludgeSolidsPercent') solids = value !== null ? Number(value) : 1.0;

        const tss = Math.max(0, (turbIn - turbOut) * 1.5 + 0.26 * alum);
        const drySolids = (tss * flow * hours) / 1000;
        const wetSludgeVolume = solids > 0 ? (drySolids / (10 * solids)) : 0;

        let shape = unit.clarifierShape || (unit.type === 'clarifier_rect' ? 'rectangular' : 'circular');
        let length = unit.clarifierLength ?? null;
        let width = unit.clarifierWidth ?? null;
        let diameter = unit.clarifierDiameter ?? null;
        let depth = unit.clarifierDepth ?? null;

        if (field === 'clarifierShape') shape = value;
        if (field === 'clarifierLength') length = value !== null ? Number(value) : null;
        if (field === 'clarifierWidth') width = value !== null ? Number(value) : null;
        if (field === 'clarifierDiameter') diameter = value !== null ? Number(value) : null;
        if (field === 'clarifierDepth') depth = value !== null ? Number(value) : null;

        const geomVol = calculateClarifierVolume(shape, length, width, diameter, depth);

        await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), {
          [field]: value,
          calculatedSludgeDry: parseFloat(drySolids.toFixed(2)),
          calculatedSludgeWet: parseFloat(wetSludgeVolume.toFixed(2)),
          clarifierVolume: geomVol
        });
        return;
      }

      await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), { [field]: value });
    } catch (err: any) {
      console.error(`Error updating field ${field}:`, err);
    }
  };

  // Status Badge Helper
  const getStatusBadge = (status: TreatmentUnit['status']) => {
    switch (status) {
      case 'active':
        return (
          <span className="flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand-green/10 text-brand-green border border-brand-green/20 shadow-[0_0_8px_rgba(82,193,122,0.1)]">
            <CheckCircle2 className="w-3 h-3" />
            نشط / يعمل
          </span>
        );
      case 'backwashing':
        return (
          <span className="flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand-cyan/10 text-brand-cyan border border-brand-cyan/20 shadow-[0_0_8px_rgba(38,198,218,0.1)] animate-pulse">
            <Droplet className="w-3 h-3" />
            غسيل عكسي
          </span>
        );
      case 'maintenance':
        return (
          <span className="flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand-amber/10 text-brand-amber border border-brand-amber/20">
            <Hammer className="w-3 h-3" />
            صيانة
          </span>
        );
      case 'out_of_service':
        return (
          <span className="flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand-red/10 text-brand-red border border-brand-red/20">
            <AlertCircle className="w-3 h-3" />
            خارج الخدمة
          </span>
        );
    }
  };

  // Counts for KPI section
  const totalGravel = units.filter(u => u.type === 'gravel_filter').length;
  const totalSand = units.filter(u => u.type === 'sand_filter').length;
  const totalClarifiers = units.filter(u => u.type === 'clarifier' || u.type === 'clarifier_rect').length;
  const activeUnits = units.filter(u => u.status === 'active').length;
  const backwashingUnitsList = units.filter(u => u.status === 'backwashing');
  const backwashingUnits = backwashingUnitsList.length;
  const stoppedUnitsList = units.filter(u => u.status === 'maintenance' || u.status === 'out_of_service');
  const stoppedUnits = stoppedUnitsList.length;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header and Add unit trigger */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border-custom/30 pb-4">
        <div>
          <h2 className="text-xl font-black text-text-main flex items-center gap-2">
            <Compass className="w-6 h-6 text-brand-cyan" />
            إدارة وحدات محطة المياه ({stationName || 'المحطة'})
          </h2>
          <p className="text-xs text-text-dim mt-1 font-medium">متابعة كفاءة المرشحات الرملية والزلطية وأحواض الترسيب (المروبات)</p>
        </div>
        <button 
          onClick={() => setShowAddModal(true)}
          className="btn bg-brand-cyan text-[#0d2530] hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 text-sm font-black px-4 py-2.5 rounded-xl shadow-lg shadow-brand-cyan/10 cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          إضافة وحدة معالجة جديدة
        </button>
      </div>

      {/* KPI Stats Panel */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {/* KPI: Sand Filters */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e2d3b]/20 border border-brand-cyan/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-cyan/5 hover:border-brand-cyan/40 transition-all duration-300">
          <div className="bg-brand-cyan/15 text-brand-cyan p-2 rounded-xl shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المرشحات الرملية</span>
            <strong className="text-xl font-[900] text-brand-cyan block font-sans leading-none tracking-tight">
              {totalSand} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Gravel Filters */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#36210f]/20 border border-brand-amber/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-amber/5 hover:border-brand-amber/40 transition-all duration-300">
          <div className="bg-brand-amber/15 text-brand-amber p-2 rounded-xl shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المرشحات الزلطية</span>
            <strong className="text-xl font-[900] text-brand-amber block font-sans leading-none tracking-tight">
              {totalGravel} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Clarifiers */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#3a151b]/20 border border-brand-red/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-red/5 hover:border-brand-red/40 transition-all duration-300">
          <div className="bg-brand-red/15 text-brand-red p-2 rounded-xl shrink-0">
            <Beaker className="w-5 h-5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المروبات (المروقات)</span>
            <strong className="text-xl font-[900] text-brand-red block font-sans leading-none tracking-tight">
              {totalClarifiers} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Active count */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e3b26]/20 border border-brand-green/20 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-green/5 hover:border-brand-green/40 transition-all duration-300">
          <div className="bg-brand-green/15 text-brand-green p-2 rounded-xl shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">وحدات نشطة (تشغيل)</span>
            <strong className="text-xl font-[900] text-brand-green block font-sans leading-none tracking-tight">
              {activeUnits} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Backwash count */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#083b40]/20 border border-brand-cyan/25 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-cyan/5 hover:border-brand-cyan/40 transition-all duration-300">
          <div className="bg-brand-cyan/15 text-brand-cyan p-2 rounded-xl shrink-0 animate-pulse">
            <Droplet className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">وحدات (قيد الغسيل)</span>
            <strong className="text-xl font-[900] text-brand-cyan block font-sans leading-none tracking-tight">
              {backwashingUnits} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
            {backwashingUnitsList.length > 0 ? (
              <span className="text-[11px] font-black text-brand-amber block mt-1 truncate" title={backwashingUnitsList.map(u => u.name).join('، ')}>
                🌊 المرشح: <strong className="text-white underline">{backwashingUnitsList.map(u => u.name).join('، ')}</strong>
              </span>
            ) : (
              <span className="text-[10px] text-text-dim/60 block mt-1">
                لا يوجد مرشح قيد الغسيل حالياً
              </span>
            )}
          </div>
        </div>

        {/* KPI: Stopped / Maintenance count */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#3b1a20]/20 border border-brand-red/25 rounded-2xl p-3.5 flex items-center gap-3 shadow-lg shadow-brand-red/5 hover:border-brand-red/40 transition-all duration-300">
          <div className="bg-brand-red/15 text-brand-red p-2 rounded-xl shrink-0">
            <AlertCircle className="w-5 h-5 text-brand-red" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">وحدات (توقف / صيانة)</span>
            <strong className="text-xl font-[900] text-brand-red block font-sans leading-none tracking-tight">
              {stoppedUnits} <span className="text-[10px] font-bold text-text-dim">وحدات</span>
            </strong>
            {stoppedUnitsList.length > 0 ? (
              <span className="text-[11px] font-black text-brand-red block mt-1 truncate" title={stoppedUnitsList.map(u => u.name).join('، ')}>
                🛠️ الوحدات: <strong className="text-white underline">{stoppedUnitsList.map(u => u.name).join('، ')}</strong>
              </span>
            ) : (
              <span className="text-[10px] text-text-dim/60 block mt-1">
                جميع الوحدات في الخدمة/الانتظار
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Active Backwash Highlight Banner & Equipment Timers */}
      {backwashingUnitsList.length > 0 && (
        <div className="space-y-4">
          {backwashingUnitsList.map(u => {
            const startTimestamp = u.backwashStartTimestamp || nowTick;
            const elapsedSec = Math.max(0, (nowTick - startTimestamp) / 1000);
            const elapsedMin = elapsedSec / 60;

            const totalSec = 20 * 60; // 20 minutes total
            const remainingSec = Math.max(0, totalSec - elapsedSec);
            const remMins = Math.floor(remainingSec / 60);
            const remSecs = Math.floor(remainingSec % 60);
            const overallProgress = Math.min(100, Math.max(0, (elapsedSec / totalSec) * 100));

            // Blower calculations (Scheduled for 0 to 10 mins = 600s total)
            const blowerTotalSec = 600;
            const blowerElapsedSec = Math.min(blowerTotalSec, elapsedSec);
            const blowerRemainingSec = Math.max(0, blowerTotalSec - elapsedSec);
            const blowerProgress = Math.min(100, Math.max(0, (blowerElapsedSec / blowerTotalSec) * 100));
            const blowerElMin = Math.floor(blowerElapsedSec / 60);
            const blowerElSec = Math.floor(blowerElapsedSec % 60);
            const blowerRemMin = Math.floor(blowerRemainingSec / 60);
            const blowerRemSec = Math.floor(blowerRemainingSec % 60);
            const isBlowerActive = elapsedSec < blowerTotalSec;

            // Wash Pump calculations (Scheduled for 6 to 20 mins = 840s total)
            const washPumpStartDelaySec = 360; // 6 mins
            const washPumpTotalSec = 840; // 14 mins
            let washPumpElapsedSec = 0;
            if (elapsedSec >= washPumpStartDelaySec) {
              washPumpElapsedSec = Math.min(washPumpTotalSec, elapsedSec - washPumpStartDelaySec);
            }
            let washPumpRemainingSec = washPumpTotalSec;
            if (elapsedSec >= washPumpStartDelaySec) {
              washPumpRemainingSec = Math.max(0, washPumpTotalSec - (elapsedSec - washPumpStartDelaySec));
            }
            const washPumpProgress = Math.min(100, Math.max(0, (washPumpElapsedSec / washPumpTotalSec) * 100));
            const pumpElMin = Math.floor(washPumpElapsedSec / 60);
            const pumpElSec = Math.floor(washPumpElapsedSec % 60);
            const pumpRemMin = Math.floor(washPumpRemainingSec / 60);
            const pumpRemSec = Math.floor(washPumpRemainingSec % 60);
            const isPumpWaiting = elapsedSec < washPumpStartDelaySec;
            const isPumpActive = elapsedSec >= washPumpStartDelaySec && elapsedSec < totalSec;

            // Phase Identification
            let currentPhaseNumber = 1;
            let currentPhaseText = '';
            let currentPhaseBadge = '';
            if (elapsedMin < 6) {
              currentPhaseNumber = 1;
              currentPhaseText = 'مرحلة 1: تشغيل البلاور فقط (تنظيف بالهواء) 💨';
              currentPhaseBadge = 'هواء فقط (0 - 6 دقيقة)';
            } else if (elapsedMin < 10) {
              currentPhaseNumber = 2;
              currentPhaseText = 'مرحلة 2: تشغيل البلاور + طلمبة الغسيل معاً 💨🌊';
              currentPhaseBadge = 'هواء + ماء (6 - 10 دقيقة)';
            } else if (elapsedMin < 20) {
              currentPhaseNumber = 3;
              currentPhaseText = 'مرحلة 3: إيقاف البلاور واستمرار طلمبة الغسيل 🌊';
              currentPhaseBadge = 'ماء فقط (10 - 20 دقيقة)';
            } else {
              currentPhaseNumber = 4;
              currentPhaseText = 'مرحلة 4: اكتمال الغسيل العكسي وإعادة المرشح إلى وضع الخدمة 🟢';
              currentPhaseBadge = 'مكتمل (20 دقيقة)';
            }

            return (
              <div 
                key={u.id}
                className="bg-gradient-to-br from-[#0c242f] via-panel-alt to-[#081b24] border-2 border-brand-cyan/60 rounded-2xl p-4 sm:p-5 shadow-2xl shadow-brand-cyan/15 space-y-4 relative overflow-hidden"
              >
                {/* Top Glowing Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-cyan/30 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="relative flex h-4 w-4 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-cyan opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-4 w-4 bg-brand-cyan"></span>
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wider font-extrabold text-brand-cyan/80 bg-brand-cyan/15 px-2 py-0.5 rounded border border-brand-cyan/30">
                          غسيل عكسي نشط الآن 🌊
                        </span>
                        {isSpecialBackwashStation(stationName) && (
                          <span className="text-[10px] font-black text-brand-amber bg-brand-amber/15 border border-brand-amber/30 px-2 py-0.5 rounded animate-pulse">
                            ⚡ خاص بمحطة ({stationName}): تم إيقاف طلمبتي العكرة والمرشحة تلقائياً أثناء الغسيل
                          </span>
                        )}
                        <span className="text-xs font-mono font-bold text-text-dim">
                          بدء: <strong className="text-white">{u.backwashStartTime || '—'}</strong>
                        </span>
                        {u.backwashEndTime && (
                          <span className="text-xs font-mono font-bold text-text-dim">
                            | متوقع: <strong className="text-brand-cyan">{u.backwashEndTime}</strong>
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-[900] text-white tracking-wide mt-0.5">
                        المرشح الواقع عليه الغسيل: <span className="text-brand-cyan underline">{u.name}</span>
                      </h3>
                    </div>
                  </div>

                  {/* Main Countdown Digital Timer */}
                  <div className="flex items-center gap-3 bg-black/60 px-4 py-2 rounded-xl border border-brand-cyan/40 shadow-inner">
                    <div className="text-right">
                      <span className="text-[9px] text-text-dim font-bold block">الوقت المتبقي للغسيل</span>
                      <span className="text-[10px] text-brand-green font-bold block">إجمالي 20 دقيقة</span>
                    </div>
                    <div className="font-mono text-2xl font-[900] text-brand-cyan flex items-center gap-0.5 tracking-wider">
                      <span>{remMins < 10 ? `0${remMins}` : remMins}</span>
                      <span className="animate-pulse text-white">:</span>
                      <span>{remSecs < 10 ? `0${remSecs}` : remSecs}</span>
                    </div>
                  </div>
                </div>

                {/* Overall Backwash Progress Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span className="text-brand-cyan flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 animate-spin text-brand-cyan" />
                      المرحلة الحالية: <strong className="text-white">{currentPhaseText}</strong>
                    </span>
                    <span className="text-brand-cyan/90 font-mono font-black">
                      {overallProgress.toFixed(0)}% مكتمل
                    </span>
                  </div>
                  <div className="w-full bg-black/50 h-2.5 rounded-full overflow-hidden border border-brand-cyan/30 p-0.5">
                    <div 
                      className="bg-gradient-to-r from-brand-blue via-brand-cyan to-brand-green h-full rounded-full transition-all duration-500 shadow-sm shadow-brand-cyan"
                      style={{ width: `${overallProgress}%` }}
                    />
                  </div>
                </div>

                {/* Phase Sequence Stepper Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className={`p-2.5 rounded-xl border transition-all ${
                    currentPhaseNumber === 1 
                      ? 'bg-brand-cyan/20 border-brand-cyan text-white shadow-md shadow-brand-cyan/10 ring-1 ring-brand-cyan/50' 
                      : currentPhaseNumber > 1
                      ? 'bg-panel/40 border-brand-green/40 text-brand-green/80'
                      : 'bg-panel/20 border-border-custom/20 text-text-dim opacity-60'
                  }`}>
                    <div className="flex justify-between items-center font-black mb-1">
                      <span>💨 مرحلة 1: بلاور فقط</span>
                      {currentPhaseNumber > 1 && <span className="text-[10px] bg-brand-green/20 text-brand-green px-1.5 py-0.2 rounded">تمت</span>}
                      {currentPhaseNumber === 1 && <span className="text-[10px] bg-brand-cyan/30 text-brand-cyan px-1.5 py-0.2 rounded animate-pulse">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-text-dim">00:00 - 06:00 (6 دقائق)</div>
                  </div>

                  <div className={`p-2.5 rounded-xl border transition-all ${
                    currentPhaseNumber === 2 
                      ? 'bg-brand-cyan/20 border-brand-cyan text-white shadow-md shadow-brand-cyan/10 ring-1 ring-brand-cyan/50' 
                      : currentPhaseNumber > 2
                      ? 'bg-panel/40 border-brand-green/40 text-brand-green/80'
                      : 'bg-panel/20 border-border-custom/20 text-text-dim opacity-60'
                  }`}>
                    <div className="flex justify-between items-center font-black mb-1">
                      <span>💨🌊 مرحلة 2: بلاور + طلمبة</span>
                      {currentPhaseNumber > 2 && <span className="text-[10px] bg-brand-green/20 text-brand-green px-1.5 py-0.2 rounded">تمت</span>}
                      {currentPhaseNumber === 2 && <span className="text-[10px] bg-brand-cyan/30 text-brand-cyan px-1.5 py-0.2 rounded animate-pulse">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-text-dim">06:00 - 10:00 (4 دقائق)</div>
                  </div>

                  <div className={`p-2.5 rounded-xl border transition-all ${
                    currentPhaseNumber === 3 
                      ? 'bg-brand-cyan/20 border-brand-cyan text-white shadow-md shadow-brand-cyan/10 ring-1 ring-brand-cyan/50' 
                      : currentPhaseNumber > 3
                      ? 'bg-panel/40 border-brand-green/40 text-brand-green/80'
                      : 'bg-panel/20 border-border-custom/20 text-text-dim opacity-60'
                  }`}>
                    <div className="flex justify-between items-center font-black mb-1">
                      <span>🌊 مرحلة 3: طلمبة غسيل فقط</span>
                      {currentPhaseNumber > 3 && <span className="text-[10px] bg-brand-green/20 text-brand-green px-1.5 py-0.2 rounded">تمت</span>}
                      {currentPhaseNumber === 3 && <span className="text-[10px] bg-brand-cyan/30 text-brand-cyan px-1.5 py-0.2 rounded animate-pulse">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-text-dim">10:00 - 20:00 (10 دقائق)</div>
                  </div>
                </div>

                {/* Equipment Specific Operating Times & Status (أزمنة تشغيل البلاور وطلمبة الغسيل) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                  {/* BLOWER TIMER BOX */}
                  <div className="bg-panel/90 border border-brand-amber/40 rounded-xl p-3 shadow-md space-y-2">
                    <div className="flex items-center justify-between border-b border-brand-amber/20 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base p-1 bg-brand-amber/15 rounded-lg text-brand-amber">💨</span>
                        <div>
                          <span className="text-[10px] text-text-dim font-bold block">معدات الهواء (البلاور):</span>
                          <strong className="text-xs font-black text-brand-amber">
                            {u.backwashBlowerName || 'بلاور رقم 1 / 2'}
                          </strong>
                        </div>
                      </div>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                        isBlowerActive 
                          ? 'bg-brand-amber/20 text-brand-amber border-brand-amber/40 animate-pulse' 
                          : 'bg-panel-alt text-text-dim border-border-custom/40'
                      }`}>
                        {isBlowerActive ? 'نشط (يعمل الآن 💨)' : 'متوقف (انتهت فترة عمله ⏹️)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المدة المطلوبة</span>
                        <strong className="text-white font-bold">10:00 د</strong>
                      </div>
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المنقضي</span>
                        <strong className="text-brand-amber font-bold">
                          {blowerElMin}:{blowerElSec < 10 ? `0${blowerElSec}` : blowerElSec}
                        </strong>
                      </div>
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المتبقي</span>
                        <strong className="text-white font-bold">
                          {blowerRemMin}:{blowerRemSec < 10 ? `0${blowerRemSec}` : blowerRemSec}
                        </strong>
                      </div>
                    </div>

                    {/* Blower Progress Bar */}
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[9px] font-mono text-text-dim">
                        <span>جدول البلاور: من دقيقة 0:00 إلى 10:00</span>
                        <span>{blowerProgress.toFixed(0)}%</span>
                      </div>
                      <div className="w-full bg-black/40 h-1.5 rounded-full overflow-hidden border border-brand-amber/20">
                        <div 
                          className="bg-brand-amber h-full rounded-full transition-all duration-300"
                          style={{ width: `${blowerProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* WASH PUMP TIMER BOX */}
                  <div className="bg-panel/90 border border-brand-blue/40 rounded-xl p-3 shadow-md space-y-2">
                    <div className="flex items-center justify-between border-b border-brand-blue/20 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base p-1 bg-brand-blue/15 rounded-lg text-brand-blue">🌊</span>
                        <div>
                          <span className="text-[10px] text-text-dim font-bold block">معدات المياه (طلمبة الغسيل):</span>
                          <strong className="text-xs font-black text-brand-blue">
                            {u.backwashWashPumpName || 'طلمبة غسيل رقم 1 / 2'}
                          </strong>
                        </div>
                      </div>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                        isPumpWaiting
                          ? 'bg-brand-amber/15 text-brand-amber border-brand-amber/30'
                          : isPumpActive 
                          ? 'bg-brand-blue/20 text-brand-blue border-brand-blue/40 animate-pulse' 
                          : 'bg-panel-alt text-text-dim border-border-custom/40'
                      }`}>
                        {isPumpWaiting 
                          ? 'في الانتظار ⏳ (تبدأ د6)' 
                          : isPumpActive 
                          ? 'نشطة (تعمل الآن 🌊)' 
                          : 'متوقفة (انتهى الغسيل ⏹️)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المدة المطلوبة</span>
                        <strong className="text-white font-bold">14:00 د</strong>
                      </div>
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المنقضي</span>
                        <strong className="text-brand-blue font-bold">
                          {pumpElMin}:{pumpElSec < 10 ? `0${pumpElSec}` : pumpElSec}
                        </strong>
                      </div>
                      <div className="bg-black/40 p-1.5 rounded-lg border border-border-custom/20">
                        <span className="text-[9px] text-text-dim font-sans block">المتبقي</span>
                        <strong className="text-white font-bold">
                          {pumpRemMin}:{pumpRemSec < 10 ? `0${pumpRemSec}` : pumpRemSec}
                        </strong>
                      </div>
                    </div>

                    {/* Wash Pump Progress Bar */}
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[9px] font-mono text-text-dim">
                        <span>جدول الطلمبة: من دقيقة 06:00 إلى 20:00</span>
                        <span>{washPumpProgress.toFixed(0)}%</span>
                      </div>
                      <div className="w-full bg-black/40 h-1.5 rounded-full overflow-hidden border border-brand-blue/20">
                        <div 
                          className="bg-brand-blue h-full rounded-full transition-all duration-300"
                          style={{ width: `${washPumpProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Grid for Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {units.map((unit, index) => {
          const isFilter = unit.type === 'sand_filter' || unit.type === 'gravel_filter';
          const isBeingDragged = draggedIndex === index;
          
          return (
            <div 
              key={unit.id}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              className={`card bg-gradient-to-b from-panel to-panel-alt border rounded-2xl p-4 shadow-xl transition-all duration-300 flex flex-col justify-between group overflow-hidden relative cursor-grab active:cursor-grabbing select-none ${
                isBeingDragged ? 'opacity-40 scale-[0.97] border-dashed border-brand-cyan/60' : ''
              } ${
                unit.type === 'sand_filter' ? 'border-brand-cyan/20 shadow-brand-cyan/5 hover:border-brand-cyan/40' : 
                unit.type === 'gravel_filter' ? 'border-brand-amber/20 shadow-brand-amber/5 hover:border-brand-amber/40' : 
                'border-brand-red/20 shadow-brand-red/5 hover:border-brand-red/40'
              }`}
            >
              {/* Background ambient badge */}
              <div className="absolute -top-12 -left-12 opacity-[0.03] transition-transform duration-700 group-hover:scale-125 pointer-events-none">
                {unit.type === 'sand_filter' && <Sparkles className="w-40 h-40 text-brand-cyan" />}
                {unit.type === 'gravel_filter' && <Layers className="w-40 h-40 text-brand-amber" />}
                {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && <Beaker className="w-40 h-40 text-brand-red" />}
              </div>

              <div>
                {/* Header of the Card */}
                <div className="flex justify-between items-start gap-2 mb-3.5 relative z-10">
                  <div className="flex items-center gap-1.5">
                    {/* Drag Handle Icon */}
                    <div className="text-text-dim/30 group-hover:text-brand-cyan/75 transition-colors cursor-grab p-0.5" title="اسحب لإعادة الترتيب">
                      <GripVertical className="w-4 h-4" />
                    </div>
                    <div className={`p-1.5 rounded-lg shrink-0 ${
                      unit.type === 'sand_filter' ? 'bg-brand-cyan/10 text-brand-cyan' : 
                      unit.type === 'gravel_filter' ? 'bg-brand-amber/10 text-brand-amber' : 
                      'bg-brand-red/10 text-brand-red'
                    }`}>
                      {unit.type === 'sand_filter' && <Sparkles className="w-4.5 h-4.5" />}
                      {unit.type === 'gravel_filter' && <Layers className="w-4.5 h-4.5" />}
                      {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && <Beaker className="w-4.5 h-4.5" />}
                    </div>
                    <div className="flex flex-col">
                      <input 
                        type="text" 
                        value={unit.name} 
                        onChange={(e) => handleRenameUnit(unit.id, e.target.value)}
                        className="bg-transparent border-none font-black text-text-main text-sm outline-none focus:ring-1 focus:ring-brand-blue/30 focus:bg-panel px-1 py-0.5 rounded-md w-32"
                      />
                      <span className="text-[9px] font-bold text-text-dim mr-1">
                        {unit.type === 'sand_filter' && 'مرشح رملي'}
                        {unit.type === 'gravel_filter' && 'مرشح زلطي'}
                        {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && 'مروب مستطيل'}
                      </span>
                    </div>
                  </div>

                  <button 
                    onClick={() => handleDeleteUnit(unit.id, unit.name)}
                    className="p-1.5 text-text-dim hover:text-brand-red hover:bg-brand-red/10 rounded-lg transition-colors cursor-pointer"
                    title="حذف الوحدة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Status Picker Button Group */}
                <div className="mb-4 bg-panel-alt/55 border border-border-custom/30 rounded-xl p-1 flex gap-1 justify-between items-center text-[10px] font-black">
                  <button 
                    onClick={() => handleUpdateStatus(unit.id, 'active')}
                    className={`flex-1 py-1 px-1.5 rounded-lg transition-all cursor-pointer ${
                      unit.status === 'active' 
                        ? 'bg-brand-green/10 text-brand-green border border-brand-green/20' 
                        : 'text-text-dim hover:text-text-main hover:bg-panel/40'
                    }`}
                  >
                    نشط
                  </button>
                  {isFilter && (
                    <button 
                      onClick={() => handleUpdateStatus(unit.id, 'backwashing')}
                      className={`flex-1 py-1 px-1.5 rounded-lg transition-all cursor-pointer ${
                        unit.status === 'backwashing' 
                          ? 'bg-brand-cyan/10 text-brand-cyan border border-brand-cyan/20 animate-pulse' 
                          : 'text-text-dim hover:text-text-main hover:bg-panel/40'
                      }`}
                    >
                      غسيل
                    </button>
                  )}
                  <button 
                    onClick={() => handleUpdateStatus(unit.id, 'maintenance')}
                    className={`flex-1 py-1 px-1.5 rounded-lg transition-all cursor-pointer ${
                      unit.status === 'maintenance' 
                        ? 'bg-brand-amber/10 text-brand-amber border border-brand-amber/20' 
                        : 'text-text-dim hover:text-text-main hover:bg-panel/40'
                    }`}
                  >
                    صيانة
                  </button>
                  <button 
                    onClick={() => handleUpdateStatus(unit.id, 'out_of_service')}
                    className={`flex-1 py-1 px-1.5 rounded-lg transition-all cursor-pointer ${
                      unit.status === 'out_of_service' 
                        ? 'bg-brand-red/10 text-brand-red border border-brand-red/20' 
                        : 'text-text-dim hover:text-text-main hover:bg-panel/40'
                    }`}
                  >
                    توقف
                  </button>
                </div>

                {/* Live Loss of Head Progress Bar for Active Filters */}
                {isFilter && unit.status === 'active' && (
                  <div className="bg-panel-alt/50 border border-brand-amber/30 rounded-xl p-3 mb-3 space-y-1.5 shadow-md">
                    <div className="flex justify-between items-center text-xs font-black">
                      <span className="text-text-dim flex items-center gap-1.5">
                        <Waves className="w-3.5 h-3.5 text-brand-cyan" />
                        تطور فقد الضغط التلقائي:
                      </span>
                      <span className={`font-mono font-black text-sm ${
                        getDynamicLossOfHead(unit, nowTick) >= 1.48 ? 'text-brand-red animate-pulse' :
                        getDynamicLossOfHead(unit, nowTick) >= 1.0 ? 'text-brand-amber' : 'text-brand-green'
                      }`}>
                        {getDynamicLossOfHead(unit, nowTick)} / 1.50 م
                      </span>
                    </div>
                    <div className="w-full bg-panel rounded-full h-2 overflow-hidden border border-border-custom/40">
                      <div 
                        className={`h-full transition-all duration-500 rounded-full ${
                          getDynamicLossOfHead(unit, nowTick) >= 1.48 ? 'bg-brand-red animate-pulse' :
                          getDynamicLossOfHead(unit, nowTick) >= 1.0 ? 'bg-brand-amber' : 'bg-brand-green'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, (getDynamicLossOfHead(unit, nowTick) / 1.5) * 100))}%` }}
                      />
                    </div>
                    <div className="flex justify-between items-center text-[10px] text-text-dim font-bold pt-0.5">
                      <span>بدء: 0.3 متر (نشط)</span>
                      <span>حد الغسيل: 1.5 متر (24س)</span>
                    </div>
                    {getDynamicLossOfHead(unit, nowTick) >= 1.5 && (
                      <div className="text-[10px] text-brand-amber font-black flex items-center gap-1 bg-brand-amber/10 p-1.5 rounded-lg border border-brand-amber/20 mt-1">
                        <Clock className="w-3.5 h-3.5 animate-spin text-brand-amber shrink-0" />
                        وصل فقد الضغط لـ 1.5 م (في انتظار دور الغسيل العكسي بالتناوب)
                      </div>
                    )}
                  </div>
                )}

                {/* Backwash Stats Box for Filters (توقيت آخر غسلة وعدد مرات الغسيل) */}
                {isFilter && (
                  <div className="grid grid-cols-2 gap-2 bg-brand-cyan/5 border border-brand-cyan/20 rounded-xl p-2.5 mb-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-brand-cyan shrink-0" />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-text-dim font-bold">توقيت آخر غسلة:</span>
                        <span className="font-mono font-black text-brand-cyan text-[11px]">
                          {formatLastBackwashDateTime(unit.lastBackwashTime, unit.lastMaintenance, unit.backwashEndTime)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 border-r border-border-custom/20 pr-2">
                      <Droplet className="w-4 h-4 text-brand-blue shrink-0" />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-text-dim font-bold">عدد مرات الغسيل:</span>
                        <span className="font-mono font-black text-brand-blue text-[11px]">
                          {unit.backwashCount || 0} مرات
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Parameters Editing Area */}
                {(() => {
                  const dynamic = getDynamicDefaultTurbidityAndAlum(unit);
                  const isClarifier = unit.type === 'clarifier' || unit.type === 'clarifier_rect';
                  const defaultTurbIn = isFilter ? dynamic.filterTurbIn : dynamic.clarifierTurbIn;
                  const defaultTurbOut = isFilter ? dynamic.filterTurbOut : dynamic.clarifierTurbOut;
                  const defaultAlum = dynamic.alumDose;

                  return (
                    <div className="space-y-2 bg-panel-alt/30 border border-border-custom/20 rounded-xl p-3 mb-4">
                      {/* Turbidity In */}
                      <div className="flex justify-between items-center text-xs">
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-text-dim font-bold">عكارة الدخول:</span>
                          {(unit.turbidityIn === undefined || unit.turbidityIn === null) && (
                            <span className="text-[9px] text-brand-cyan font-bold bg-brand-cyan/10 px-1.5 py-0.2 rounded border border-brand-cyan/20">
                              تلقائي 24س ({defaultTurbIn})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <input 
                            type="number" 
                            step="any"
                            placeholder={`${defaultTurbIn}`}
                            value={unit.turbidityIn ?? ''}
                            onChange={(e) => handleUpdateField(unit.id, 'turbidityIn', e.target.value === '' ? null : parseFloat(e.target.value))}
                            className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                          />
                          <span className="text-text-dim text-[9px] font-black">NTU</span>
                        </div>
                      </div>

                      {/* Turbidity Out */}
                      <div className="flex justify-between items-center text-xs">
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-text-dim font-bold">عكارة الخروج:</span>
                          {(unit.turbidityOut === undefined || unit.turbidityOut === null) && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                              isClarifier 
                                ? 'text-brand-amber bg-brand-amber/10 border-brand-amber/20' 
                                : 'text-brand-cyan bg-brand-cyan/10 border-brand-cyan/20'
                            }`}>
                              {isClarifier ? `= دخول المرشح (${defaultTurbOut})` : `تلقائي 24س (${defaultTurbOut})`}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <input 
                            type="number" 
                            step="any"
                            placeholder={`${defaultTurbOut}`}
                            value={unit.turbidityOut ?? ''}
                            onChange={(e) => handleUpdateField(unit.id, 'turbidityOut', e.target.value === '' ? null : parseFloat(e.target.value))}
                            className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                          />
                          <span className="text-text-dim text-[9px] font-black">NTU</span>
                        </div>
                      </div>

                      {/* Filter specific fields: lossOfHead & filtrationRate */}
                      {isFilter && (
                        <>
                          <div className="flex justify-between items-center text-xs">
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-text-dim font-bold">فقد الضغط:</span>
                              {(unit.lossOfHead === undefined || unit.lossOfHead === null) && (
                                <span className="text-[9px] text-brand-amber font-bold bg-brand-amber/10 px-1.5 py-0.2 rounded border border-brand-amber/20">
                                  تلقائي 0.3 ⬅️ 1.5م ({getDynamicLossOfHead(unit, nowTick)})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <input 
                                type="number" 
                                step="any"
                                placeholder={`${getDynamicLossOfHead(unit, nowTick)}`}
                                value={unit.lossOfHead ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'lossOfHead', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                              <span className="text-text-dim text-[9px] font-black">متر</span>
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-xs">
                            <span className="text-text-dim font-bold">معدل الترشيح:</span>
                            <div className="flex items-center gap-1">
                              <input 
                                type="number" 
                                step="any"
                                placeholder="-"
                                value={unit.filtrationRate ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'filtrationRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                              <span className="text-text-dim text-[9px] font-black">م/ساعة</span>
                            </div>
                          </div>

                          {/* Filter Backwash Water Volume & Loss Section */}
                          <div className="border-t border-border-custom/20 pt-2.5 mt-2 space-y-2 bg-brand-cyan/5 rounded-xl p-2.5 border border-brand-cyan/15 shadow-inner">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-black text-brand-cyan flex items-center gap-1 shrink-0">
                                <Waves className="w-3.5 h-3.5" />
                                مياه الغسيل وفاقد الغسيل العكسي
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-text-dim text-[9px] font-bold">تصرف الغسيل (م³/س):</span>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="150"
                                  value={unit.backwashFlowRate ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'backwashFlowRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-cyan"
                                />
                              </div>
                              <div className="flex flex-col gap-0.5">
                                <span className="text-text-dim text-[9px] font-bold">فاقد الغسيل (م³):</span>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="50"
                                  value={unit.backwashWaterVolume ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'backwashWaterVolume', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-full bg-panel border border-border-custom text-brand-green font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-cyan"
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                const flow = (unit.backwashFlowRate && unit.backwashFlowRate > 0) ? unit.backwashFlowRate : 150;
                                const calcVol = parseFloat(((flow * 20) / 60).toFixed(2));
                                handleUpdateField(unit.id, 'backwashWaterVolume', calcVol);
                              }}
                              className="w-full py-1 px-2 bg-brand-cyan/15 hover:bg-brand-cyan/25 border border-brand-cyan/30 text-brand-cyan text-[10px] font-black rounded-lg transition-all cursor-pointer text-center flex items-center justify-center gap-1"
                            >
                              <Sparkles className="w-3 h-3" />
                              حساب فاقد الغسيل تلقائياً لـ 20 دقيقة ({parseFloat((((unit.backwashFlowRate || 150) * 20) / 60).toFixed(1))} م³)
                            </button>
                          </div>
                        </>
                      )}

                      {/* Clarifier specific fields: alumDose & sludgeBlowdown */}
                      {isClarifier && (
                        <>
                          <div className="flex justify-between items-center text-xs">
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-text-dim font-bold">جرعة الشبة:</span>
                              {(unit.alumDose === undefined || unit.alumDose === null) && (
                                <span className="text-[9px] text-brand-amber font-bold bg-brand-amber/10 px-1.5 py-0.2 rounded border border-brand-amber/20">
                                  أسبوعي تلقائي ({defaultAlum})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <input 
                                type="number" 
                                step="any"
                                placeholder={`${defaultAlum}`}
                                value={unit.alumDose ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'alumDose', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                              <span className="text-text-dim text-[9px] font-black">PPM</span>
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-xs">
                            <span className="text-text-dim font-bold">كسح/نزح الرواسب:</span>
                            <button
                              type="button"
                              onClick={() => handleUpdateField(unit.id, 'sludgeBlowdown', !unit.sludgeBlowdown)}
                              className={`px-3 py-1 text-[10px] font-extrabold rounded-lg transition-all border cursor-pointer ${
                                unit.sludgeBlowdown 
                                  ? 'bg-brand-red/10 text-brand-red border-brand-red/30 animate-pulse' 
                                  : 'bg-panel-alt text-text-dim border-border-custom'
                              }`}
                            >
                              {unit.sludgeBlowdown ? 'جاري الكسح' : 'مغلق'}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* Clarifier Shape & Dimensions Section (شكل وأبعاد المروب وحسابه) */}
                {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && (
                  <>
                    <div className="border-t border-border-custom/20 pt-2.5 mt-2 space-y-2 bg-brand-blue/5 rounded-xl p-2.5 border border-brand-blue/15 shadow-inner">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-black text-brand-blue flex items-center gap-1 shrink-0">
                            <Compass className="w-3.5 h-3.5" />
                            شكل وأبعاد المروب
                          </span>
                          <div className="flex bg-panel border border-border-custom rounded-lg p-0.5 gap-0.5 text-[10px] font-bold">
                            <button
                              type="button"
                              onClick={() => handleUpdateField(unit.id, 'clarifierShape', 'rectangular')}
                              className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                                (unit.clarifierShape === 'rectangular' || (unit.type === 'clarifier_rect' && !unit.clarifierShape))
                                  ? 'bg-brand-blue text-white font-black shadow-sm'
                                  : 'text-text-dim hover:text-text-main'
                              }`}
                            >
                              مستطيل ▭
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateField(unit.id, 'clarifierShape', 'circular')}
                              className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                                (unit.clarifierShape === 'circular' || (unit.type === 'clarifier' && unit.clarifierShape !== 'rectangular'))
                                  ? 'bg-brand-blue text-white font-black shadow-sm'
                                  : 'text-text-dim hover:text-text-main'
                              }`}
                            >
                              دائري ◯
                            </button>
                          </div>
                        </div>

                        {/* Inputs based on shape */}
                        {(unit.clarifierShape === 'rectangular' || (unit.type === 'clarifier_rect' && !unit.clarifierShape)) ? (
                          <div className="grid grid-cols-3 gap-1.5 text-xs">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-dim text-[9px] font-bold">الطول (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="الطول"
                                value={unit.clarifierLength ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierLength', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-dim text-[9px] font-bold">العرض (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العرض"
                                value={unit.clarifierWidth ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierWidth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-dim text-[9px] font-bold">العمق (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العمق"
                                value={unit.clarifierDepth ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDepth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-dim text-[9px] font-bold">القطر (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="القطر"
                                value={unit.clarifierDiameter ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDiameter', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-text-dim text-[9px] font-bold">العمق (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العمق"
                                value={unit.clarifierDepth ?? ''}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDepth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                              />
                            </div>
                          </div>
                        )}

                        {/* Calculated Geometric Volume */}
                        {unit.clarifierVolume !== undefined && unit.clarifierVolume !== null && unit.clarifierVolume > 0 && (
                          <div className="flex justify-between items-center text-[10px] font-bold bg-brand-blue/10 border border-brand-blue/20 rounded-lg p-1.5 text-brand-blue">
                            <span>حجم المروب المحسوب من الأبعاد:</span>
                            <span className="font-mono font-black text-white bg-brand-blue/30 px-2 py-0.5 rounded-md">
                              {unit.clarifierVolume} م³
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Purging & Sludge Drainage Section (بند تطهير المروب ونزح الرواسب) */}
                      <div className="border-t border-border-custom/20 pt-2.5 mt-2 space-y-2 bg-brand-cyan/5 rounded-xl p-2.5 border border-brand-cyan/15 shadow-inner">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black text-brand-cyan flex items-center gap-1 shrink-0">
                            <Droplet className="w-3.5 h-3.5" />
                            بند التطهير ونزح الرواسب
                          </span>

                          {/* زر بدء/إيقاف النزح وبدء الحساب */}
                          <button
                            type="button"
                            onClick={async () => {
                              const isStarting = !unit.sludgeBlowdown;
                              const currentTime = getArabicCurrentTime();
                              if (isStarting) {
                                // بدء النزح
                                await handleUpdateField(unit.id, 'sludgeBlowdown', true);
                                await handleUpdateField(unit.id, 'purgeStartTime', currentTime);
                              } else {
                                // إيقاف النزح
                                await handleUpdateField(unit.id, 'sludgeBlowdown', false);
                                await handleUpdateField(unit.id, 'purgeEndTime', currentTime);
                                // حساب واعتماد كمية النزح من الوقت المدخل إن وجدت
                                const pInfo = calculatePurgeInfo(unit, unit.purgeStartTime, currentTime);
                                if (pInfo) {
                                  await handleUpdateField(unit.id, 'purgeSludgeVolume', pInfo.calculatedVolume);
                                } else if (unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null) {
                                  await handleUpdateField(unit.id, 'purgeSludgeVolume', unit.calculatedSludgeWet);
                                }
                              }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-black rounded-lg transition-all border cursor-pointer flex items-center gap-1 shadow-sm ${
                              unit.sludgeBlowdown 
                                ? 'bg-brand-red text-white border-brand-red animate-pulse' 
                                : 'bg-brand-cyan/20 text-brand-cyan border-brand-cyan/40 hover:bg-brand-cyan/30'
                            }`}
                          >
                            <Clock className="w-3 h-3" />
                            {unit.sludgeBlowdown ? '⏹️ إيقاف النزح (غلق المحابس)' : '▶️ بدء النزح (حساب الوقت)'}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          {/* ساعة بدء النزح */}
                          <div className="flex flex-col gap-1">
                            <div className="flex justify-between items-center">
                              <span className="text-text-dim text-[10px] font-bold">ساعة بدء النزح:</span>
                              <button
                                type="button"
                                onClick={() => handleUpdateField(unit.id, 'purgeStartTime', getArabicCurrentTime())}
                                className="text-[9px] font-bold text-brand-cyan hover:text-white bg-brand-cyan/10 hover:bg-brand-cyan/30 px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer"
                                title="تعيين الوقت الحالي لبدء النزح"
                              >
                                <Clock className="w-3 h-3" />
                                <span>الآن</span>
                              </button>
                            </div>
                            <input 
                              type="text" 
                              placeholder="مثال: 08:00 ص"
                              value={unit.purgeStartTime ?? ''}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeStartTime', e.target.value)}
                              className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-cyan"
                            />
                          </div>

                          {/* ساعة التوقف (غلق المحابس) */}
                          <div className="flex flex-col gap-1">
                            <div className="flex justify-between items-center">
                              <span className="text-text-dim text-[10px] font-bold">ساعة التوقف (غلق):</span>
                              <button
                                type="button"
                                onClick={() => handleUpdateField(unit.id, 'purgeEndTime', getArabicCurrentTime())}
                                className="text-[9px] font-bold text-brand-amber hover:text-white bg-brand-amber/10 hover:bg-brand-amber/30 px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer"
                                title="تعيين الوقت الحالي لإيقاف النزح وغلق المحابس"
                              >
                                <Clock className="w-3 h-3" />
                                <span>الآن</span>
                              </button>
                            </div>
                            <input 
                              type="text" 
                              placeholder="مثال: 09:30 ص"
                              value={unit.purgeEndTime ?? ''}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeEndTime', e.target.value)}
                              className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-cyan"
                            />
                          </div>
                        </div>

                        {/* نتيجة الحساب اليدوي/التلقائي لأوقات النزح */}
                        {(() => {
                          const purgeInfo = calculatePurgeInfo(unit);
                          if (!purgeInfo) return null;
                          return (
                            <div className="bg-brand-cyan/10 border border-brand-cyan/30 rounded-xl p-2.5 text-xs text-right space-y-1.5 mt-1 shadow-sm">
                              <div className="flex justify-between items-center text-[11px] font-bold text-brand-cyan">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" />
                                  مدة النزح المحسوبة:
                                </span>
                                <span className="font-mono text-white bg-brand-cyan/20 px-2 py-0.5 rounded-md border border-brand-cyan/30 font-black">
                                  {purgeInfo.formattedTime} ({purgeInfo.durationHours} ساعة)
                                </span>
                              </div>

                              {purgeInfo.geomVol !== null && purgeInfo.geomVol > 0 && (
                                <div className="flex justify-between items-center text-[10px] font-bold text-brand-blue">
                                  <span>📐 حجم المروب التصميمي:</span>
                                  <span className="font-mono text-white bg-brand-blue/20 px-2 py-0.5 rounded-md border border-brand-blue/30 font-black">
                                    {purgeInfo.geomVol} م³
                                  </span>
                                </div>
                              )}

                              <div className="flex justify-between items-center text-[10px] font-bold text-text-dim">
                                <span>🌊 تصرف المروب (Q):</span>
                                <span className="font-mono text-white bg-panel px-2 py-0.5 rounded-md border border-border-custom font-black">
                                  {purgeInfo.flowRate} م³/ساعة
                                </span>
                              </div>

                              <div className="flex justify-between items-center text-[11px] font-bold text-brand-amber">
                                <span className="flex items-center gap-1">
                                  <span>⏱️ معدل كمية الروبة:</span>
                                  {purgeInfo.isManualRate && (
                                    <span className="text-[9px] bg-brand-amber/30 text-white px-1.5 py-0.2 rounded font-black">
                                      يدوي ✏️
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono font-black text-white bg-brand-amber/20 px-2 py-0.5 rounded-md border border-brand-amber/30">
                                  {purgeInfo.hourlySludgeRate} م³/ساعة
                                </span>
                              </div>

                              {/* Manual Hourly Sludge Rate Input */}
                              <div className="flex flex-col gap-1 text-xs bg-panel/60 border border-border-custom/30 rounded-lg p-2 my-1">
                                <div className="flex justify-between items-center">
                                  <span className="text-text-dim text-[10px] font-bold">إدخال معدل كمية الروبة يدوي (م³/ساعة):</span>
                                  {unit.manualHourlySludgeRate ? (
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateField(unit.id, 'manualHourlySludgeRate', null)}
                                      className="text-[9px] text-brand-cyan hover:underline font-bold cursor-pointer"
                                      title="إعادة التعيين للمعدل المحسوب"
                                    >
                                      🔄 إلغاء اليدوي
                                    </button>
                                  ) : null}
                                </div>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="أدخل معدل الروبة بالمتر المكعب / ساعة"
                                  value={unit.manualHourlySludgeRate ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'manualHourlySludgeRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-full bg-panel border border-border-custom text-brand-amber font-black text-center rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-amber"
                                />
                              </div>

                              <div className="flex justify-between items-center text-[11px] font-bold text-brand-green">
                                <span>💧 إجمالي كمية النزح لـ ({purgeInfo.durationHours} ساعة):</span>
                                <span className="font-mono font-black text-white bg-brand-green/20 px-2 py-0.5 rounded-md border border-brand-green/30">
                                  {purgeInfo.calculatedVolume} م³
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', purgeInfo.calculatedVolume)}
                                className="w-full mt-1 py-1.5 px-3 bg-brand-cyan text-slate-900 hover:bg-brand-cyan/90 font-black text-[11px] rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                اعتماد {purgeInfo.calculatedVolume} م³ كإجمالي كمية النزح (بناءً على حجم المروب)
                              </button>
                            </div>
                          );
                        })()}

                        <div className="flex flex-col gap-1 text-xs pt-1.5 border-t border-border-custom/10">
                          <div className="flex justify-between items-center">
                            <span className="text-text-dim text-[10px] font-bold">كمية نزح الروبة (م³):</span>
                            {unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null && (
                              <button
                                type="button"
                                onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', unit.calculatedSludgeWet)}
                                className="text-[9px] font-bold text-brand-cyan hover:underline flex items-center gap-0.5 cursor-pointer"
                                title="تطبيق النتيجة المحسوبة من حاسبة نزح الرواسب"
                              >
                                ⚡ تطبيق الحاسبة ({unit.calculatedSludgeWet} م³)
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input 
                              type="number"
                              step="any"
                              placeholder={unit.calculatedSludgeWet ? `المحسوبة: ${unit.calculatedSludgeWet}` : "أدخل كمية النزح بالمتر المكعب"}
                              value={unit.purgeSludgeVolume ?? ''}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeSludgeVolume', e.target.value === '' ? null : parseFloat(e.target.value))}
                              className="w-full bg-panel border border-border-custom text-brand-green font-black text-center rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-cyan"
                            />
                            <span className="text-text-dim text-[10px] font-black shrink-0">م³</span>
                          </div>
                        </div>
                      </div>

                      {/* Sludge discharge calculator */}
                      <div className="border-t border-border-custom/10 pt-2 mt-2 space-y-2">
                        <button
                          type="button"
                          onClick={() => setOpenSludgeCalcId(openSludgeCalcId === unit.id ? null : unit.id)}
                          className="w-full flex items-center justify-between text-[11px] font-black text-brand-cyan/90 hover:text-brand-cyan bg-brand-cyan/5 hover:bg-brand-cyan/10 border border-brand-cyan/20 rounded-lg py-1.5 px-2.5 transition-all cursor-pointer"
                        >
                          <span className="flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                            🧮 حاسبة كمية نزح الرواسب
                          </span>
                          <span className="text-[10px] font-sans">{openSludgeCalcId === unit.id ? '▲ إخفاء' : '▼ حساب'}</span>
                        </button>

                        {openSludgeCalcId === unit.id && (
                          <div className="bg-panel-alt/50 border border-border-custom/20 rounded-xl p-2.5 space-y-2.5 text-right transition-all">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="flex flex-col gap-1">
                                <span className="text-text-dim text-[10px] font-bold">التصرف (م³/ساعة):</span>
                                <input 
                                  type="number"
                                  placeholder="200"
                                  value={unit.clarifierFlow ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'clarifierFlow', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <span className="text-text-dim text-[10px] font-bold">التشغيل (ساعة/يوم):</span>
                                <input 
                                  type="number"
                                  placeholder="24"
                                  max="24"
                                  value={unit.operatingHours ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'operatingHours', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-full bg-panel border border-border-custom text-text-main font-black text-center rounded py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                                />
                              </div>
                            </div>

                            <div className="flex justify-between items-center text-xs">
                              <span className="text-text-dim font-bold text-[10px]">تركيز الروبة (%):</span>
                              <div className="flex items-center gap-1">
                                <input 
                                  type="number"
                                  step="0.1"
                                  placeholder="1.0"
                                  value={unit.sludgeSolidsPercent ?? ''}
                                  onChange={(e) => handleUpdateField(unit.id, 'sludgeSolidsPercent', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className="w-16 bg-panel border border-border-custom text-text-main font-black text-center rounded py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                                />
                                <span className="text-text-dim text-[9px] font-black">%</span>
                              </div>
                            </div>

                            <div className="border-t border-border-custom/20 pt-2 mt-1 space-y-1 text-[11px] font-sans">
                              <div className="flex justify-between text-text-dim">
                                <span>تركيز الرواسب (TSS):</span>
                                <span className="font-mono font-bold text-brand-amber">
                                  {(Math.max(0, ((unit.turbidityIn ?? 0) - (unit.turbidityOut ?? 0)) * 1.5 + 0.26 * (unit.alumDose ?? 0))).toFixed(1)} ملجم/لتر
                                </span>
                              </div>
                              <div className="flex justify-between text-text-dim">
                                <span>المواد الصلبة الجافة:</span>
                                <span className="font-mono font-bold text-text-main">
                                  {unit.calculatedSludgeDry ?? '0'} كجم/يوم
                                </span>
                              </div>
                              <div className="flex justify-between text-text-main font-black bg-brand-cyan/5 rounded p-1 border border-brand-cyan/10 items-center">
                                <span className="text-brand-cyan">حجم الروبة الرطبة المحسوبة:</span>
                                <span className="font-mono text-brand-green">
                                  {unit.calculatedSludgeWet ?? '0'} م³/يوم
                                </span>
                              </div>
                              {unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', unit.calculatedSludgeWet)}
                                  className="w-full mt-1.5 py-1 px-2 bg-brand-cyan/10 hover:bg-brand-cyan/20 border border-brand-cyan/30 text-brand-cyan text-[10px] font-black rounded transition-all cursor-pointer text-center flex items-center justify-center gap-1"
                                >
                                  ⚡ اعتماد {unit.calculatedSludgeWet} م³ ككمية نزح الروبة لبند التطهير
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* State specific inputs for washing times / maintenance / stop notes */}
                  {unit.status === 'backwashing' && (
                    <div className="border-t border-border-custom/25 pt-2.5 mt-2.5 space-y-2.5 bg-brand-cyan/10 border border-brand-cyan/30 rounded-xl p-3 shadow-lg">
                      <div className="text-[11px] font-black text-brand-cyan flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Clock className="w-4 h-4 animate-spin text-brand-cyan" />
                          دورة الغسيل العكسي الآلية والتبادلية:
                        </span>
                        {(unit.backwashBlowerName || unit.backwashWashPumpName) && (
                          <span className="text-[9px] bg-brand-cyan/20 text-brand-cyan font-bold px-2 py-0.5 rounded border border-brand-cyan/30">
                            🔄 تشغيل تبادلي
                          </span>
                        )}
                      </div>

                      {/* Equipment Assignment Badges */}
                      <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                        <div className="bg-panel/90 border border-border-custom/30 p-1.5 rounded-lg flex items-center justify-between">
                          <span className="text-text-dim">💨 البلاور:</span>
                          <span className="text-brand-cyan font-black">{unit.backwashBlowerName || 'بلاور 1 / 2 (آلي)'}</span>
                        </div>
                        <div className="bg-panel/90 border border-border-custom/30 p-1.5 rounded-lg flex items-center justify-between">
                          <span className="text-text-dim">🌊 طلمبة الغسيل:</span>
                          <span className="text-brand-blue font-black">{unit.backwashWashPumpName || 'طلمبة غسيل 1 / 2 (آلي)'}</span>
                        </div>
                      </div>

                      {/* Phase Sequence Status & Countdown Timer */}
                      {unit.backwashStartTimestamp && (() => {
                        const elapsedSec = Math.max(0, (nowTick - unit.backwashStartTimestamp) / 1000);
                        const elapsedMin = elapsedSec / 60;
                        
                        let phaseText = '';
                        let phaseStep = 1;
                        if (elapsedMin < 6) {
                          phaseText = 'مرحلة 1: تشغيل البلاور فقط (تنظيف بالهواء 0-6د) 💨';
                          phaseStep = 1;
                        } else if (elapsedMin < 10) {
                          phaseText = 'مرحلة 2: تشغيل البلاور + طلمبة الغسيل معاً (6-10د) 💨🌊';
                          phaseStep = 2;
                        } else if (elapsedMin < 20) {
                          phaseText = 'مرحلة 3: إيقاف البلاور واستمرار طلمبة الغسيل (10-20د) 🌊';
                          phaseStep = 3;
                        } else {
                          phaseText = 'مرحلة 4: إيقاف طلمبة الغسيل وإعادة المرشح إلى وضع نشط 🟢';
                          phaseStep = 4;
                        }

                        const totalBackwashSec = 20 * 60; // 20 minutes = 1200 seconds
                        const remainingSec = Math.max(0, totalBackwashSec - elapsedSec);
                        const remMins = Math.floor(remainingSec / 60);
                        const remSecs = Math.floor(remainingSec % 60);
                        const progressPercent = Math.min(100, Math.max(0, ((totalBackwashSec - remainingSec) / totalBackwashSec) * 100));

                        return (
                          <div className="bg-gradient-to-br from-[#0c242f]/95 to-[#081b24]/95 p-3 rounded-xl border border-brand-cyan/40 space-y-2.5 shadow-xl relative overflow-hidden">
                            {/* Decorative ambient glow */}
                            <div className="absolute -top-10 -right-10 w-24 h-24 bg-brand-cyan/10 rounded-full blur-xl pointer-events-none" />

                            <div className="flex items-center justify-between text-xs font-black border-b border-brand-cyan/20 pb-2">
                              <span className="text-brand-cyan flex items-center gap-1.5">
                                <Clock className="w-4 h-4 animate-spin text-brand-cyan" />
                                تايمر تناقصي (المتبقي في الغسيل):
                              </span>
                              <span className="text-[10px] text-brand-cyan/80 font-mono font-bold bg-brand-cyan/15 px-2 py-0.5 rounded border border-brand-cyan/25">
                                {progressPercent.toFixed(0)}% مكتمل
                              </span>
                            </div>

                            {/* Digital Countdown Timer Display */}
                            <div className="flex items-center justify-between bg-panel/90 p-2.5 rounded-lg border border-brand-cyan/30">
                              <div className="flex flex-col">
                                <span className="text-[10px] text-text-dim font-bold">المرحلة الحالية:</span>
                                <span className="text-[11px] font-black text-brand-cyan flex items-center gap-1">
                                  <Sparkles className="w-3 h-3 animate-pulse text-brand-cyan" />
                                  {phaseText}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 font-mono text-xl font-[900] text-white bg-brand-cyan/20 px-3 py-1 rounded-lg border border-brand-cyan/40 shadow-inner tracking-widest animate-pulse">
                                <span>{remMins < 10 ? `0${remMins}` : remMins}</span>
                                <span className="text-brand-cyan animate-ping">:</span>
                                <span>{remSecs < 10 ? `0${remSecs}` : remSecs}</span>
                              </div>
                            </div>

                            {/* Live Progress Bar */}
                            <div className="space-y-1">
                              <div className="w-full bg-panel rounded-full h-2 overflow-hidden border border-brand-cyan/20">
                                <div 
                                  className="h-full bg-gradient-to-r from-brand-cyan via-brand-blue to-brand-green transition-all duration-1000 rounded-full"
                                  style={{ width: `${progressPercent}%` }}
                                />
                              </div>
                            </div>

                            {/* Phase progress timeline badges */}
                            <div className="grid grid-cols-3 gap-1 pt-0.5 text-[9px] text-center font-bold">
                              <div className={`p-1.5 rounded-lg border transition-all ${phaseStep === 1 ? 'bg-brand-cyan/20 border-brand-cyan text-brand-cyan font-black ring-1 ring-brand-cyan/50' : phaseStep > 1 ? 'bg-brand-cyan/10 border-brand-cyan/30 text-brand-cyan/70' : 'bg-panel-alt/40 border-border-custom/20 text-text-dim'}`}>
                                0-6د (بلاور) 💨
                              </div>
                              <div className={`p-1.5 rounded-lg border transition-all ${phaseStep === 2 ? 'bg-brand-blue/20 border-brand-blue text-brand-blue font-black ring-1 ring-brand-blue/50' : phaseStep > 2 ? 'bg-brand-blue/10 border-brand-blue/30 text-brand-blue/70' : 'bg-panel-alt/40 border-border-custom/20 text-text-dim'}`}>
                                6-10د (مشترك) 💨🌊
                              </div>
                              <div className={`p-1.5 rounded-lg border transition-all ${phaseStep === 3 ? 'bg-brand-green/20 border-brand-green text-brand-green font-black ring-1 ring-brand-green/50' : phaseStep > 3 ? 'bg-brand-green/10 border-brand-green/30 text-brand-green/70' : 'bg-panel-alt/40 border-border-custom/20 text-text-dim'}`}>
                                10-20د (طلمبة) 🌊
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="flex justify-between items-center text-xs">
                        <span className="text-text-dim font-bold">وقت بدء الغسيل (تلقائي):</span>
                        <input 
                          type="text" 
                          placeholder="00:00 ص"
                          value={unit.backwashStartTime ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashStartTime', e.target.value)}
                          className="w-24 bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                        />
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-text-dim font-bold">وقت الانتهاء (+20 دقيقة):</span>
                        <input 
                          type="text" 
                          placeholder="00:20 ص"
                          value={unit.backwashEndTime ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashEndTime', e.target.value)}
                          className="w-24 bg-panel border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                        />
                      </div>

                      <div className="flex justify-between items-center text-xs bg-panel/60 p-2 rounded-lg border border-border-custom/20">
                        <span className="text-text-dim font-bold text-[10px]">كمية مياه الغسيل (فاقد غسيل):</span>
                        <span className="font-mono font-black text-brand-green">
                          {unit.backwashWaterVolume ?? parseFloat((((unit.backwashFlowRate || 150) * 20) / 60).toFixed(1))} م³
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-text-dim font-bold">ملاحظات الغسيل:</span>
                        <input 
                          type="text" 
                          placeholder="ملاحظات حول جودة الغسيل..."
                          value={unit.backwashNotes ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashNotes', e.target.value)}
                          className="w-full bg-panel border border-border-custom text-text-main font-medium rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                        />
                      </div>
                    </div>
                  )}

                  {unit.status === 'maintenance' && (
                    <div className="border-t border-border-custom/25 pt-2.5 mt-2.5 space-y-2">
                      <div className="text-[10px] font-black text-brand-amber mb-1.5 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        تفاصيل أعمال الصيانة:
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-text-dim font-bold">ملاحظات الصيانة:</span>
                        <textarea 
                          rows={2}
                          placeholder="أدخل تفاصيل وملاحظات الصيانة الجارية..."
                          value={unit.maintenanceNotes ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'maintenanceNotes', e.target.value)}
                          className="w-full bg-panel-alt border border-border-custom text-text-main font-medium rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue resize-none"
                        />
                      </div>
                    </div>
                  )}

                  {unit.status === 'out_of_service' && (
                    <div className="border-t border-border-custom/25 pt-2.5 mt-2.5 space-y-2">
                      <div className="text-[10px] font-black text-brand-red mb-1.5 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        أسباب وتفاصيل التوقف:
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-text-dim font-bold">ملاحظات التوقف:</span>
                        <textarea 
                          rows={2}
                          placeholder="أدخل أسباب وملاحظات التوقف..."
                          value={unit.stopNotes ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'stopNotes', e.target.value)}
                          className="w-full bg-panel-alt border border-border-custom text-text-main font-medium rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue resize-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Maintenance Date */}
                <div className="flex justify-between items-center text-[11px] px-1">
                  <span className="text-text-dim flex items-center gap-1 font-bold">
                    <Clock className="w-3.5 h-3.5" />
                    تاريخ آخر {isFilter ? 'غسيل' : 'تطهير'}:
                  </span>
                  <input 
                    type="text" 
                    placeholder="اليوم/الشهر/السنة"
                    value={unit.lastMaintenance ?? ''}
                    onChange={(e) => handleUpdateField(unit.id, 'lastMaintenance', e.target.value)}
                    className="w-24 bg-transparent border-none text-text-main text-left text-[11px] font-black outline-none focus:border-b focus:border-border-custom/50"
                  />
                </div>

              {/* Card Footer status block */}
              <div className="mt-4 pt-3 border-t border-border-custom/20 flex justify-between items-center">
                <span className="text-[9px] text-text-dim font-black">الحالة الفنية للوحدة:</span>
                {getStatusBadge(unit.status)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Empty State */}
      {units.length === 0 && (
        <div className="text-center py-12 bg-panel-alt/25 border border-dashed border-border-custom/40 rounded-2xl">
          <AlertCircle className="w-12 h-12 text-text-dim mx-auto mb-3" />
          <h4 className="text-base font-extrabold text-text-main">لا توجد وحدات معالجة معرفة</h4>
          <p className="text-xs text-text-dim mt-1.5">اضغط على زر "إضافة وحدة معالجة جديدة" للبدء في تتبع المرشحات الرملية والزلطية والمروبات.</p>
        </div>
      )}

      {/* Add Unit Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-2xl p-6 w-full max-w-md shadow-2xl relative overflow-hidden">
            <h3 className="text-base font-extrabold text-text-main mb-1 flex items-center gap-2">
              <Compass className="w-5 h-5 text-brand-cyan" />
              إضافة وحدة معالجة جديدة
            </h3>
            <p className="text-xs text-text-dim mb-4">أدخل تفاصيل الوحدة والبارامترات التشغيلية المبدئية لمرشحات أو مروبات المحطة.</p>

            <form onSubmit={handleAddUnit} className="space-y-4">
              {/* Type Select */}
              <div>
                <label className="block text-xs font-black text-text-dim mb-1.5">نوع الوحدة:</label>
                <div className="grid grid-cols-3 gap-2 text-xs font-black">
                  <button
                    type="button"
                    onClick={() => setNewUnitType('sand_filter')}
                    className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                      newUnitType === 'sand_filter' 
                        ? 'bg-brand-cyan/10 text-brand-cyan border-brand-cyan/40 shadow-sm shadow-brand-cyan/10' 
                        : 'bg-panel-alt text-text-dim border-border-custom/50 hover:text-text-main'
                    }`}
                  >
                    مرشح رملي
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewUnitType('gravel_filter')}
                    className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                      newUnitType === 'gravel_filter' 
                        ? 'bg-brand-amber/10 text-brand-amber border-brand-amber/40 shadow-sm shadow-brand-amber/10' 
                        : 'bg-panel-alt text-text-dim border-border-custom/50 hover:text-text-main'
                    }`}
                  >
                    مرشح زلطي
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewUnitType('clarifier')}
                    className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                      newUnitType === 'clarifier' 
                        ? 'bg-brand-red/10 text-brand-red border-brand-red/40 shadow-sm shadow-brand-red/10' 
                        : 'bg-panel-alt text-text-dim border-border-custom/50 hover:text-text-main'
                    }`}
                  >
                    مروب مستطيل
                  </button>
                </div>
              </div>

              {/* Name input */}
              <div>
                <label className="block text-xs font-black text-text-dim mb-1.5">اسم وحدة المعالجة:</label>
                <input 
                  type="text" 
                  placeholder="مثال: مرشح رملي رقم 4"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2.5 rounded-xl text-sm outline-none focus:ring-1 focus:ring-brand-cyan/60 focus:border-brand-cyan/60 font-black"
                  required
                />
              </div>

              {/* Grid of initial fields */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-text-dim mb-1">عكارة الدخول المبدئية (NTU):</label>
                  <input 
                    type="number" 
                    step="any"
                    placeholder="-"
                    value={newTurbidityIn}
                    onChange={(e) => setNewTurbidityIn(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-2.5 py-2 rounded-xl text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-text-dim mb-1">عكارة الخروج المبدئية (NTU):</label>
                  <input 
                    type="number" 
                    step="any"
                    placeholder="-"
                    value={newTurbidityOut}
                    onChange={(e) => setNewTurbidityOut(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-2.5 py-2 rounded-xl text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                  />
                </div>

                {(newUnitType === 'sand_filter' || newUnitType === 'gravel_filter') && (
                  <>
                    <div>
                      <label className="block text-[10px] font-black text-text-dim mb-1">معدل الترشيح المبدئي (م/س):</label>
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
                        value={newFiltrationRate}
                        onChange={(e) => setNewFiltrationRate(e.target.value)}
                        className="w-full bg-panel-alt border border-border-custom text-text-main px-2.5 py-2 rounded-xl text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-text-dim mb-1">فقد الضغط المبدئي (متر):</label>
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
                        value={newLossOfHead}
                        onChange={(e) => setNewLossOfHead(e.target.value)}
                        className="w-full bg-panel-alt border border-border-custom text-text-main px-2.5 py-2 rounded-xl text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                      />
                    </div>
                  </>
                )}

                {(newUnitType === 'clarifier' || newUnitType === 'clarifier_rect') && (
                  <div className="col-span-2">
                    <label className="block text-[10px] font-black text-text-dim mb-1">جرعة الشبة المبدئية (PPM):</label>
                    <input 
                      type="number" 
                      step="any"
                      placeholder="-"
                      value={newAlumDose}
                      onChange={(e) => setNewAlumDose(e.target.value)}
                      className="w-full bg-panel-alt border border-border-custom text-text-main px-2.5 py-2 rounded-xl text-xs font-bold outline-none focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2.5 pt-4 border-t border-border-custom/20">
                <button 
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
                >
                  إلغاء
                </button>
                <button 
                  type="submit"
                  className="btn bg-brand-cyan text-[#0d2530] px-5 py-2 rounded-xl text-xs font-black shadow-lg shadow-brand-cyan/5 hover:brightness-105 active:scale-95 transition-all cursor-pointer"
                >
                  إضافة الوحدة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Unit Confirmation Modal */}
      {deleteConfirmUnit && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف وحدة المعالجة</h3>
            <p className="text-text-dim text-xs mb-5 leading-relaxed font-bold">
              هل أنت متأكد من رغبتك في حذف وحدة: <span className="text-brand-red font-bold">"{deleteConfirmUnit.name}"</span> نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex justify-end gap-2.5">
              <button 
                onClick={() => setDeleteConfirmUnit(null)} 
                className="bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-panel-alt/80 transition-colors"
              >
                إلغاء
              </button>
              <button 
                onClick={confirmDeleteUnit} 
                className="bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer hover:bg-brand-red/80 transition-colors"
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
