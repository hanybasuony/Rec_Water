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
  Waves,
  Wind,
  Printer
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
import { TreatmentUnit, Pump, UserPermissions } from '../types';
import { processBackwashAutomationForStation, formatLastBackwashDateTime, isSpecialBackwashStation } from '../lib/backwashAutomation';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

interface TreatmentUnitsTabProps {
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
  operator?: string;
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

export function TreatmentUnitsTab({ stationName, setErrorMessage, selectedStationId, permissions, logoUrl, isEmbedded, operator }: TreatmentUnitsTabProps) {
  const canManageUnits = permissions?.actions.manageTreatmentUnits ?? true;
  const canAddDelete = permissions?.actions.addDeleteEquipment ?? true;
  const canEditSpecs = permissions?.actions.editEquipmentSpecs ?? true;
  const canExport = permissions?.actions.exportAndPrint ?? true;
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
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف وحدات المعالجة');
      return;
    }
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
    if (!canAddDelete) {
      setErrorMessage('ليس لديك صلاحية لإضافة أو حذف وحدات المعالجة');
      return;
    }
    setDeleteConfirmUnit({ id, name });
  };

  const confirmDeleteUnit = async () => {
    if (!canAddDelete || !deleteConfirmUnit) return;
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
    if (!canManageUnits) {
      setErrorMessage('ليس لديك صلاحية للتحكم في حالة وحدات المعالجة أو الغسيل العكسي');
      return;
    }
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
    if (!canEditSpecs) return;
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
    if (!canManageUnits) {
      setErrorMessage('ليس لديك صلاحية لتعديل قياسات وعمليات وحدات المعالجة');
      return;
    }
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
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            نشط / يعمل
          </span>
        );
      case 'backwashing':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200">
            <Droplet className="w-3 h-3" />
            غسيل عكسي
          </span>
        );
      case 'maintenance':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
            <Hammer className="w-3 h-3" />
            صيانة
          </span>
        );
      case 'out_of_service':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200">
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
    <div className="space-y-3" dir="rtl">
      {/* Header and Add unit trigger */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 no-print">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Compass className="w-4 h-4 text-sky-700" />
            إدارة وحدات محطة المياه ({stationName || 'المحطة'})
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5 font-medium">متابعة كفاءة المرشحات الرملية والزلطية وأحواض الترسيب (المروبات)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                triggerInstitutionalPrint({
                  isEmbedded,
                  setErrorMessage,
                  sectionTitle: 'وحدات المعالجة',
                  details: `طباعة التقرير المؤسسي لوحدات المعالجة لمحطة ${stationName}`,
                })
              }
              className="bg-slate-900 hover:bg-slate-800 text-white active:scale-[0.99] transition-colors flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg shadow-2xs cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              طباعة التقرير المؤسسي
            </button>
          )}
          {canAddDelete && (
            <button 
              onClick={() => setShowAddModal(true)}
              className="bg-sky-700 hover:bg-sky-800 text-white active:scale-[0.99] transition-colors flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg shadow-2xs cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              إضافة وحدة معالجة جديدة
            </button>
          )}
        </div>
      </div>

      {/* KPI Stats Panel */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 no-print">
        {/* KPI: Sand Filters */}
        <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-2 border-t-sky-600 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors">
          <div className="bg-sky-600 text-white p-2 rounded-lg shrink-0 shadow-2xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">المرشحات الرملية</span>
            <strong className="text-lg font-extrabold text-sky-900 block leading-none tabular-nums">
              {totalSand} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Gravel Filters */}
        <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors">
          <div className="bg-amber-500 text-white p-2 rounded-lg shrink-0 shadow-2xs">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">المرشحات الزلطية</span>
            <strong className="text-lg font-extrabold text-amber-900 block leading-none tabular-nums">
              {totalGravel} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Clarifiers */}
        <div className="bg-gradient-to-b from-rose-50/85 via-white to-white border border-rose-200 border-t-2 border-t-rose-600 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors">
          <div className="bg-rose-600 text-white p-2 rounded-lg shrink-0 shadow-2xs">
            <Beaker className="w-4 h-4" />
          </div>
          <div>
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">المروبات (المروقات)</span>
            <strong className="text-lg font-extrabold text-rose-900 block leading-none tabular-nums">
              {totalClarifiers} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Active count */}
        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors">
          <div className="bg-emerald-600 text-white p-2 rounded-lg shrink-0 shadow-2xs">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">وحدات نشطة (تشغيل)</span>
            <strong className="text-lg font-extrabold text-emerald-800 block leading-none tabular-nums">
              {activeUnits} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Backwash count */}
        <div className={`border border-t-2 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors ${backwashingUnits > 0 ? 'bg-gradient-to-b from-sky-100/80 via-white to-white border-sky-300 border-t-sky-700' : 'bg-gradient-to-b from-sky-50/60 via-white to-white border-sky-200 border-t-sky-500'}`}>
          <div className="bg-sky-700 text-white p-2 rounded-lg shrink-0 shadow-2xs">
            <Droplet className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">وحدات (قيد الغسيل)</span>
            <strong className="text-lg font-extrabold text-sky-800 block leading-none tabular-nums">
              {backwashingUnits} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
            {backwashingUnitsList.length > 0 ? (
              <span className="text-[10px] font-bold text-sky-800 block mt-1 truncate" title={backwashingUnitsList.map(u => u.name).join('، ')}>
                المرشح: <strong className="text-slate-900 underline">{backwashingUnitsList.map(u => u.name).join('، ')}</strong>
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 block mt-0.5">
                لا يوجد غسيل حالياً
              </span>
            )}
          </div>
        </div>

        {/* KPI: Stopped / Maintenance count */}
        <div className={`border border-t-2 rounded-xl p-3 flex items-center gap-2.5 shadow-2xs transition-colors ${stoppedUnits > 0 ? 'bg-gradient-to-b from-rose-100/80 via-white to-white border-rose-300 border-t-red-600' : 'bg-gradient-to-b from-slate-100/70 via-white to-white border-slate-200 border-t-slate-400'}`}>
          <div className={`p-2 rounded-lg shrink-0 shadow-2xs ${stoppedUnits > 0 ? 'bg-red-600 text-white' : 'bg-slate-500 text-white'}`}>
            <AlertCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-slate-600 text-[10px] font-bold block mb-0.5">وحدات (توقف / صيانة)</span>
            <strong className={`text-lg font-extrabold block leading-none tabular-nums ${stoppedUnits > 0 ? 'text-red-700' : 'text-slate-800'}`}>
              {stoppedUnits} <span className="text-[10px] font-semibold text-slate-500">وحدات</span>
            </strong>
            {stoppedUnitsList.length > 0 ? (
              <span className="text-[10px] font-bold text-red-700 block mt-1 truncate" title={stoppedUnitsList.map(u => u.name).join('، ')}>
                الوحدات: <strong className="text-slate-900 underline">{stoppedUnitsList.map(u => u.name).join('، ')}</strong>
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 block mt-0.5">
                جميع الوحدات في الخدمة
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Active Backwash Highlight Banner & Equipment Timers */}
      {backwashingUnitsList.length > 0 && (
        <div className="space-y-3 no-print">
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
            if (elapsedMin < 6) {
              currentPhaseNumber = 1;
              currentPhaseText = 'مرحلة 1: تشغيل البلاور فقط (تنظيف بالهواء)';
            } else if (elapsedMin < 10) {
              currentPhaseNumber = 2;
              currentPhaseText = 'مرحلة 2: تشغيل البلاور + طلمبة الغسيل معاً';
            } else if (elapsedMin < 20) {
              currentPhaseNumber = 3;
              currentPhaseText = 'مرحلة 3: إيقاف البلاور واستمرار طلمبة الغسيل';
            } else {
              currentPhaseNumber = 4;
              currentPhaseText = 'مرحلة 4: اكتمال الغسيل العكسي وإعادة المرشح للخدمة';
            }

            return (
              <div 
                key={u.id}
                className="bg-gradient-to-b from-sky-100/70 via-sky-50/40 to-white border border-sky-300 border-t-[3px] border-t-sky-600 rounded-xl p-3.5 shadow-xs space-y-3"
              >
                {/* Top Header */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-sky-200 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="bg-sky-700 text-white p-2 rounded-lg shrink-0">
                      <Droplet className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold text-sky-800 bg-white px-2 py-0.5 rounded border border-sky-200">
                          غسيل عكسي نشط الآن
                        </span>
                        {isSpecialBackwashStation(stationName) && (
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                            خاص بمحطة ({stationName}): تم إيقاف طلمبتي العكرة والمرشحة تلقائياً أثناء الغسيل
                          </span>
                        )}
                        <span className="text-[11px] font-mono font-semibold text-slate-600 tabular-nums">
                          بدء: <strong className="text-slate-900">{u.backwashStartTime || '—'}</strong>
                        </span>
                        {u.backwashEndTime && (
                          <span className="text-[11px] font-mono font-semibold text-slate-600 tabular-nums">
                            · متوقع: <strong className="text-sky-800">{u.backwashEndTime}</strong>
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900 mt-1">
                        المرشح الواقع عليه الغسيل: <span className="text-sky-800 underline">{u.name}</span>
                      </h3>
                    </div>
                  </div>

                  {/* Main Countdown Digital Timer */}
                  <div className="flex items-center gap-3 bg-slate-900 px-3.5 py-2 rounded-lg border border-slate-700 shadow-inner">
                    <div className="text-right">
                      <span className="text-[9px] text-slate-400 font-bold block">الوقت المتبقي للغسيل</span>
                      <span className="text-[10px] text-emerald-400 font-bold block">إجمالي 20 دقيقة</span>
                    </div>
                    <div className="font-mono text-xl font-extrabold text-sky-300 flex items-center gap-0.5 tracking-wider tabular-nums">
                      <span>{remMins < 10 ? `0${remMins}` : remMins}</span>
                      <span className="text-slate-400">:</span>
                      <span>{remSecs < 10 ? `0${remSecs}` : remSecs}</span>
                    </div>
                  </div>
                </div>

                {/* Overall Backwash Progress Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-[11px] font-bold">
                    <span className="text-sky-800 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-sky-700" />
                      المرحلة الحالية: <strong className="text-slate-900">{currentPhaseText}</strong>
                    </span>
                    <span className="text-sky-800 font-mono font-extrabold tabular-nums">
                      {overallProgress.toFixed(0)}% مكتمل
                    </span>
                  </div>
                  <div className="w-full bg-white h-2 rounded-full overflow-hidden border border-sky-200">
                    <div 
                      className="bg-sky-600 h-full rounded-full transition-all duration-500"
                      style={{ width: `${overallProgress}%` }}
                    />
                  </div>
                </div>

                {/* Phase Sequence Stepper Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className={`p-2 rounded-lg border transition-colors ${
                    currentPhaseNumber === 1 
                      ? 'bg-white border-sky-500 text-slate-900 ring-1 ring-sky-200' 
                      : currentPhaseNumber > 1
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-white/60 border-slate-200 text-slate-400'
                  }`}>
                    <div className="flex justify-between items-center font-bold mb-0.5">
                      <span>مرحلة 1: بلاور فقط</span>
                      {currentPhaseNumber > 1 && <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">تمت</span>}
                      {currentPhaseNumber === 1 && <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 tabular-nums">00:00 - 06:00 (6 دقائق)</div>
                  </div>

                  <div className={`p-2 rounded-lg border transition-colors ${
                    currentPhaseNumber === 2 
                      ? 'bg-white border-sky-500 text-slate-900 ring-1 ring-sky-200' 
                      : currentPhaseNumber > 2
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-white/60 border-slate-200 text-slate-400'
                  }`}>
                    <div className="flex justify-between items-center font-bold mb-0.5">
                      <span>مرحلة 2: بلاور + طلمبة</span>
                      {currentPhaseNumber > 2 && <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">تمت</span>}
                      {currentPhaseNumber === 2 && <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 tabular-nums">06:00 - 10:00 (4 دقائق)</div>
                  </div>

                  <div className={`p-2 rounded-lg border transition-colors ${
                    currentPhaseNumber === 3 
                      ? 'bg-white border-sky-500 text-slate-900 ring-1 ring-sky-200' 
                      : currentPhaseNumber > 3
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : 'bg-white/60 border-slate-200 text-slate-400'
                  }`}>
                    <div className="flex justify-between items-center font-bold mb-0.5">
                      <span>مرحلة 3: طلمبة غسيل فقط</span>
                      {currentPhaseNumber > 3 && <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">تمت</span>}
                      {currentPhaseNumber === 3 && <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded">جاري</span>}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 tabular-nums">10:00 - 20:00 (10 دقائق)</div>
                  </div>
                </div>

                {/* Equipment Specific Operating Times & Status (أزمنة تشغيل البلاور وطلمبة الغسيل) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {/* BLOWER TIMER BOX */}
                  <div className="bg-white border border-amber-200 border-t-2 border-t-amber-500 rounded-lg p-2.5 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-amber-50 border border-amber-200 rounded-md text-amber-700">
                          <Wind className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 font-bold block">معدات الهواء (البلاور):</span>
                          <strong className="text-xs font-extrabold text-amber-800">
                            {u.backwashBlowerName || 'بلاور رقم 1 / 2'}
                          </strong>
                        </div>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                        isBlowerActive 
                          ? 'bg-amber-50 text-amber-800 border-amber-300' 
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        {isBlowerActive ? 'نشط (يعمل الآن)' : 'متوقف (انتهت فترة عمله)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-xs font-mono tabular-nums">
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المدة المطلوبة</span>
                        <strong className="text-slate-900 font-bold">10:00 د</strong>
                      </div>
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المنقضي</span>
                        <strong className="text-amber-700 font-bold">
                          {blowerElMin}:{blowerElSec < 10 ? `0${blowerElSec}` : blowerElSec}
                        </strong>
                      </div>
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المتبقي</span>
                        <strong className="text-slate-900 font-bold">
                          {blowerRemMin}:{blowerRemSec < 10 ? `0${blowerRemSec}` : blowerRemSec}
                        </strong>
                      </div>
                    </div>

                    {/* Blower Progress Bar */}
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[9px] font-mono text-slate-500 tabular-nums">
                        <span>جدول البلاور: من دقيقة 0:00 إلى 10:00</span>
                        <span>{blowerProgress.toFixed(0)}%</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden border border-slate-200">
                        <div 
                          className="bg-amber-500 h-full rounded-full transition-all duration-300"
                          style={{ width: `${blowerProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* WASH PUMP TIMER BOX */}
                  <div className="bg-white border border-sky-200 border-t-2 border-t-sky-600 rounded-lg p-2.5 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-sky-50 border border-sky-200 rounded-md text-sky-700">
                          <Waves className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 font-bold block">معدات المياه (طلمبة الغسيل):</span>
                          <strong className="text-xs font-extrabold text-sky-800">
                            {u.backwashWashPumpName || 'طلمبة غسيل رقم 1 / 2'}
                          </strong>
                        </div>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                        isPumpWaiting
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : isPumpActive 
                          ? 'bg-sky-50 text-sky-800 border-sky-300' 
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        {isPumpWaiting 
                          ? 'في الانتظار (تبدأ د6)' 
                          : isPumpActive 
                          ? 'نشطة (تعمل الآن)' 
                          : 'متوقفة (انتهى الغسيل)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-xs font-mono tabular-nums">
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المدة المطلوبة</span>
                        <strong className="text-slate-900 font-bold">14:00 د</strong>
                      </div>
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المنقضي</span>
                        <strong className="text-sky-700 font-bold">
                          {pumpElMin}:{pumpElSec < 10 ? `0${pumpElSec}` : pumpElSec}
                        </strong>
                      </div>
                      <div className="bg-slate-50 p-1.5 rounded-md border border-slate-200">
                        <span className="text-[9px] text-slate-500 font-sans block">المتبقي</span>
                        <strong className="text-slate-900 font-bold">
                          {pumpRemMin}:{pumpRemSec < 10 ? `0${pumpRemSec}` : pumpRemSec}
                        </strong>
                      </div>
                    </div>

                    {/* Wash Pump Progress Bar */}
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[9px] font-mono text-slate-500 tabular-nums">
                        <span>جدول الطلمبة: من دقيقة 06:00 إلى 20:00</span>
                        <span>{washPumpProgress.toFixed(0)}%</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden border border-slate-200">
                        <div 
                          className="bg-sky-600 h-full rounded-full transition-all duration-300"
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 no-print">
        {units.map((unit, index) => {
          const isFilter = unit.type === 'sand_filter' || unit.type === 'gravel_filter';
          const isBeingDragged = draggedIndex === index;
          
          return (
            <div 
              key={unit.id}
              draggable={canEditSpecs}
              onDragStart={(e) => canEditSpecs && handleDragStart(e, index)}
              onDragOver={(e) => canEditSpecs && handleDragOver(e, index)}
              onDragEnd={() => canEditSpecs && handleDragEnd()}
              className={`border border-t-[3px] rounded-xl p-3 transition-all flex flex-col justify-between group relative ${canEditSpecs ? 'cursor-grab active:cursor-grabbing' : ''} select-none ${
                isBeingDragged ? 'opacity-40 border-dashed border-sky-500' : ''
              } ${
                unit.status === 'backwashing' ? 'bg-gradient-to-b from-sky-50/95 via-white to-white border-sky-300 border-t-sky-600 shadow-xs' :
                unit.status === 'maintenance' ? 'bg-gradient-to-b from-amber-50/90 via-white to-white border-amber-300 border-t-amber-500 shadow-xs' :
                unit.status === 'out_of_service' ? 'bg-gradient-to-b from-rose-50/90 via-white to-white border-rose-300 border-t-rose-600 shadow-xs' :
                'bg-gradient-to-b from-emerald-50/80 via-white to-white border-emerald-300/90 border-t-emerald-600 shadow-2xs'
              }`}
            >
              <div>
                {/* Header of the Card */}
                <div className="flex justify-between items-start gap-2 mb-2.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {/* Drag Handle Icon */}
                    {canEditSpecs && (
                      <div className="text-slate-400 group-hover:text-sky-600 transition-colors cursor-grab p-0.5 shrink-0" title="اسحب لإعادة الترتيب">
                        <GripVertical className="w-4 h-4" />
                      </div>
                    )}
                    <div className={`p-1.5 rounded-lg shrink-0 shadow-2xs ${
                      unit.type === 'sand_filter' ? 'bg-sky-600 text-white' : 
                      unit.type === 'gravel_filter' ? 'bg-amber-500 text-white' : 
                      'bg-rose-600 text-white'
                    }`}>
                      {unit.type === 'sand_filter' && <Sparkles className="w-4 h-4" />}
                      {unit.type === 'gravel_filter' && <Layers className="w-4 h-4" />}
                      {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && <Beaker className="w-4 h-4" />}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <input 
                        type="text" 
                        readOnly={!canEditSpecs}
                        value={unit.name} 
                        title={canEditSpecs ? "انقر لتعديل الاسم" : "عرض فقط"}
                        onChange={(e) => handleRenameUnit(unit.id, e.target.value)}
                        className="bg-transparent border-none font-extrabold text-slate-900 text-xs outline-none focus:ring-1 focus:ring-sky-500 focus:bg-sky-50 px-1 py-0.5 rounded w-36"
                      />
                      <span className="text-[10px] font-semibold text-slate-500 mr-1">
                        {unit.type === 'sand_filter' && 'مرشح رملي'}
                        {unit.type === 'gravel_filter' && 'مرشح زلطي'}
                        {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && 'مروب مستطيل'}
                      </span>
                    </div>
                  </div>

                  {canAddDelete && (
                    <button 
                      onClick={() => handleDeleteUnit(unit.id, unit.name)}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer shrink-0"
                      title="حذف الوحدة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Status Picker Button Group */}
                <div className="mb-2.5 bg-slate-100 border border-slate-200 rounded-lg p-0.5 flex gap-0.5 justify-between items-center text-[10px] font-bold">
                  <button 
                    disabled={!canManageUnits}
                    onClick={() => handleUpdateStatus(unit.id, 'active')}
                    className={`flex-1 py-1 px-1.5 rounded-md transition-colors ${canManageUnits ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'} ${
                      unit.status === 'active' 
                        ? 'bg-emerald-600 text-white shadow-2xs' 
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    نشط
                  </button>
                  {isFilter && (
                    <button 
                      disabled={!canManageUnits}
                      onClick={() => handleUpdateStatus(unit.id, 'backwashing')}
                      className={`flex-1 py-1 px-1.5 rounded-md transition-colors ${canManageUnits ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'} ${
                        unit.status === 'backwashing' 
                          ? 'bg-sky-700 text-white shadow-2xs' 
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                      }`}
                    >
                      غسيل
                    </button>
                  )}
                  <button 
                    disabled={!canManageUnits}
                    onClick={() => handleUpdateStatus(unit.id, 'maintenance')}
                    className={`flex-1 py-1 px-1.5 rounded-md transition-colors ${canManageUnits ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'} ${
                      unit.status === 'maintenance' 
                        ? 'bg-amber-600 text-white shadow-2xs' 
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    صيانة
                  </button>
                  <button 
                    disabled={!canManageUnits}
                    onClick={() => handleUpdateStatus(unit.id, 'out_of_service')}
                    className={`flex-1 py-1 px-1.5 rounded-md transition-colors ${canManageUnits ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'} ${
                      unit.status === 'out_of_service' 
                        ? 'bg-red-600 text-white shadow-2xs' 
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    توقف
                  </button>
                </div>

                {/* Live Loss of Head Progress Bar for Active Filters */}
                {isFilter && unit.status === 'active' && (
                  <div className="bg-white border border-emerald-200/80 rounded-lg p-2.5 mb-2.5 space-y-1.5">
                    <div className="flex justify-between items-center text-[11px] font-bold">
                      <span className="text-slate-600 flex items-center gap-1.5">
                        <Waves className="w-3.5 h-3.5 text-sky-700" />
                        تطور فقد الضغط التلقائي:
                      </span>
                      <span className={`font-mono font-extrabold text-xs tabular-nums ${
                        getDynamicLossOfHead(unit, nowTick) >= 1.48 ? 'text-red-700' :
                        getDynamicLossOfHead(unit, nowTick) >= 1.0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}>
                        {getDynamicLossOfHead(unit, nowTick)} / 1.50 م
                      </span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                      <div 
                        className={`h-full transition-all duration-500 rounded-full ${
                          getDynamicLossOfHead(unit, nowTick) >= 1.48 ? 'bg-red-600' :
                          getDynamicLossOfHead(unit, nowTick) >= 1.0 ? 'bg-amber-500' : 'bg-emerald-600'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, (getDynamicLossOfHead(unit, nowTick) / 1.5) * 100))}%` }}
                      />
                    </div>
                    <div className="flex justify-between items-center text-[10px] text-slate-500 font-semibold">
                      <span>بدء: 0.3 متر (نشط)</span>
                      <span>حد الغسيل: 1.5 متر (24س)</span>
                    </div>
                    {getDynamicLossOfHead(unit, nowTick) >= 1.5 && (
                      <div className="text-[10px] text-amber-800 font-bold flex items-center gap-1 bg-amber-50 p-1.5 rounded-md border border-amber-200 mt-1">
                        <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        وصل فقد الضغط لـ 1.5 م (في انتظار دور الغسيل العكسي بالتناوب)
                      </div>
                    )}
                  </div>
                )}

                {/* Backwash Stats Box for Filters (توقيت آخر غسلة وعدد مرات الغسيل) */}
                {isFilter && (
                  <div className="grid grid-cols-2 gap-2 bg-sky-50/50 border border-sky-200 rounded-lg p-2 mb-2.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-[9px] text-slate-500 font-bold">توقيت آخر غسلة:</span>
                        <span className="font-mono font-bold text-sky-900 text-[10px] tabular-nums truncate">
                          {formatLastBackwashDateTime(unit.lastBackwashTime, unit.lastMaintenance, unit.backwashEndTime)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 border-r border-sky-200 pr-2">
                      <Droplet className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      <div className="flex flex-col">
                        <span className="text-[9px] text-slate-500 font-bold">عدد مرات الغسيل:</span>
                        <span className="font-mono font-bold text-blue-900 text-[10px] tabular-nums">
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
                    <div className="space-y-2 bg-white border border-slate-200/90 rounded-lg p-2.5 mb-2.5">
                      {/* Turbidity In */}
                      <div className="flex justify-between items-center text-[11px]">
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-slate-600 font-bold">عكارة الدخول:</span>
                          {(unit.turbidityIn === undefined || unit.turbidityIn === null) && (
                            <span className="text-[9px] text-sky-800 font-semibold bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 tabular-nums">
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
                            readOnly={!canManageUnits}
                            onChange={(e) => handleUpdateField(unit.id, 'turbidityIn', e.target.value === '' ? null : parseFloat(e.target.value))}
                            className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                          />
                          <span className="text-slate-500 text-[9px] font-bold">NTU</span>
                        </div>
                      </div>

                      {/* Turbidity Out */}
                      <div className="flex justify-between items-center text-[11px]">
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-slate-600 font-bold">عكارة الخروج:</span>
                          {(unit.turbidityOut === undefined || unit.turbidityOut === null) && (
                            <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border tabular-nums ${
                              isClarifier 
                                ? 'text-amber-800 bg-amber-50 border-amber-200' 
                                : 'text-sky-800 bg-sky-50 border-sky-200'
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
                            readOnly={!canManageUnits}
                            onChange={(e) => handleUpdateField(unit.id, 'turbidityOut', e.target.value === '' ? null : parseFloat(e.target.value))}
                            className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                          />
                          <span className="text-slate-500 text-[9px] font-bold">NTU</span>
                        </div>
                      </div>

                      {/* Filter specific fields: lossOfHead & filtrationRate */}
                      {isFilter && (
                        <>
                          <div className="flex justify-between items-center text-[11px]">
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-slate-600 font-bold">فقد الضغط:</span>
                              {(unit.lossOfHead === undefined || unit.lossOfHead === null) && (
                                <span className="text-[9px] text-amber-800 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 tabular-nums">
                                  تلقائي ({getDynamicLossOfHead(unit, nowTick)})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <input 
                                type="number" 
                                step="any"
                                placeholder={`${getDynamicLossOfHead(unit, nowTick)}`}
                                value={unit.lossOfHead ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'lossOfHead', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                              <span className="text-slate-500 text-[9px] font-bold">متر</span>
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-slate-600 font-bold">معدل الترشيح:</span>
                            <div className="flex items-center gap-1">
                              <input 
                                type="number" 
                                step="any"
                                placeholder="-"
                                value={unit.filtrationRate ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'filtrationRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                              <span className="text-slate-500 text-[9px] font-bold">م/ساعة</span>
                            </div>
                          </div>

                          {/* Filter Backwash Water Volume & Loss Section */}
                          <div className="border-t border-slate-200 pt-2 mt-1.5 space-y-2 bg-sky-50/50 rounded-lg p-2 border border-sky-200">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-bold text-sky-800 flex items-center gap-1 shrink-0">
                                <Waves className="w-3.5 h-3.5" />
                                مياه الغسيل وفاقد الغسيل العكسي
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-slate-500 text-[9px] font-bold">تصرف الغسيل (م³/س):</span>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="150"
                                  value={unit.backwashFlowRate ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'backwashFlowRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                              </div>
                              <div className="flex flex-col gap-0.5">
                                <span className="text-slate-500 text-[9px] font-bold">فاقد الغسيل (م³):</span>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="50"
                                  value={unit.backwashWaterVolume ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'backwashWaterVolume', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-full bg-white border border-slate-300 text-emerald-700 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={!canManageUnits}
                              onClick={() => {
                                const flow = (unit.backwashFlowRate && unit.backwashFlowRate > 0) ? unit.backwashFlowRate : 150;
                                const calcVol = parseFloat(((flow * 20) / 60).toFixed(2));
                                handleUpdateField(unit.id, 'backwashWaterVolume', calcVol);
                              }}
                              className={`w-full py-1 px-2 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[10px] font-bold rounded-md transition-colors text-center flex items-center justify-center gap-1 tabular-nums ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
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
                          <div className="flex justify-between items-center text-[11px]">
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-slate-600 font-bold">جرعة الشبة:</span>
                              {(unit.alumDose === undefined || unit.alumDose === null) && (
                                <span className="text-[9px] text-amber-800 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 tabular-nums">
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
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'alumDose', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                              <span className="text-slate-500 text-[9px] font-bold">PPM</span>
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-slate-600 font-bold">كسح/نزح الرواسب:</span>
                            <button
                              type="button"
                              disabled={!canManageUnits}
                              onClick={() => handleUpdateField(unit.id, 'sludgeBlowdown', !unit.sludgeBlowdown)}
                              className={`px-2.5 py-0.5 text-[10px] font-bold rounded-md transition-colors border ${!canManageUnits ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'} ${
                                unit.sludgeBlowdown 
                                  ? 'bg-red-50 text-red-700 border-red-300' 
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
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
                    <div className="pt-2 mt-1.5 space-y-2 bg-sky-50/40 rounded-lg p-2.5 border border-sky-200">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold text-sky-900 flex items-center gap-1 shrink-0">
                            <Compass className="w-3.5 h-3.5 text-sky-700" />
                            شكل وأبعاد المروب
                          </span>
                          <div className="flex bg-white border border-slate-200 rounded-md p-0.5 gap-0.5 text-[10px] font-bold">
                            <button
                              type="button"
                              disabled={!canManageUnits}
                              onClick={() => handleUpdateField(unit.id, 'clarifierShape', 'rectangular')}
                              className={`px-2 py-0.5 rounded transition-colors ${!canManageUnits ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'} ${
                                (unit.clarifierShape === 'rectangular' || (unit.type === 'clarifier_rect' && !unit.clarifierShape))
                                  ? 'bg-sky-700 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              مستطيل
                            </button>
                            <button
                              type="button"
                              disabled={!canManageUnits}
                              onClick={() => handleUpdateField(unit.id, 'clarifierShape', 'circular')}
                              className={`px-2 py-0.5 rounded transition-colors ${!canManageUnits ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'} ${
                                (unit.clarifierShape === 'circular' || (unit.type === 'clarifier' && unit.clarifierShape !== 'rectangular'))
                                  ? 'bg-sky-700 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              دائري
                            </button>
                          </div>
                        </div>

                        {/* Inputs based on shape */}
                        {(unit.clarifierShape === 'rectangular' || (unit.type === 'clarifier_rect' && !unit.clarifierShape)) ? (
                          <div className="grid grid-cols-3 gap-1.5 text-xs">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-slate-500 text-[9px] font-bold">الطول (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="الطول"
                                value={unit.clarifierLength ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierLength', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-slate-500 text-[9px] font-bold">العرض (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العرض"
                                value={unit.clarifierWidth ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierWidth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-slate-500 text-[9px] font-bold">العمق (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العمق"
                                value={unit.clarifierDepth ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDepth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-slate-500 text-[9px] font-bold">القطر (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="القطر"
                                value={unit.clarifierDiameter ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDiameter', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-slate-500 text-[9px] font-bold">العمق (متر):</span>
                              <input 
                                type="number"
                                step="any"
                                placeholder="العمق"
                                value={unit.clarifierDepth ?? ''}
                                readOnly={!canManageUnits}
                                onChange={(e) => handleUpdateField(unit.id, 'clarifierDepth', e.target.value === '' ? null : parseFloat(e.target.value))}
                                className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                              />
                            </div>
                          </div>
                        )}

                        {/* Calculated Geometric Volume */}
                        {unit.clarifierVolume !== undefined && unit.clarifierVolume !== null && unit.clarifierVolume > 0 && (
                          <div className="flex justify-between items-center text-[10px] font-bold bg-white border border-sky-200 rounded-md p-1.5 text-sky-900">
                            <span>حجم المروب المحسوب من الأبعاد:</span>
                            <span className="font-mono font-extrabold text-sky-900 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded tabular-nums">
                              {unit.clarifierVolume} م³
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Purging & Sludge Drainage Section (بند تطهير المروب ونزح الرواسب) */}
                      <div className="pt-2 mt-1.5 space-y-2 bg-sky-50/40 rounded-lg p-2.5 border border-sky-200">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-sky-900 flex items-center gap-1 shrink-0">
                            <Droplet className="w-3.5 h-3.5 text-sky-700" />
                            بند التطهير ونزح الرواسب
                          </span>

                          {/* زر بدء/إيقاف النزح وبدء الحساب */}
                          <button
                            type="button"
                            disabled={!canManageUnits}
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
                            className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-colors border flex items-center gap-1 ${!canManageUnits ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'} ${
                              unit.sludgeBlowdown 
                                ? 'bg-red-600 text-white border-red-700 hover:bg-red-700' 
                                : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                            }`}
                          >
                            <Clock className="w-3 h-3" />
                            {unit.sludgeBlowdown ? 'إيقاف النزح (غلق المحابس)' : 'بدء النزح (حساب الوقت)'}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          {/* ساعة بدء النزح */}
                          <div className="flex flex-col gap-1">
                            <div className="flex justify-between items-center">
                              <span className="text-slate-600 text-[10px] font-bold">ساعة بدء النزح:</span>
                              <button
                                type="button"
                                disabled={!canManageUnits}
                                onClick={() => handleUpdateField(unit.id, 'purgeStartTime', getArabicCurrentTime())}
                                className={`text-[9px] font-bold text-sky-800 hover:bg-sky-100 bg-white border border-sky-200 px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                                title="تعيين الوقت الحالي لبدء النزح"
                              >
                                <Clock className="w-2.5 h-2.5" />
                                <span>الآن</span>
                              </button>
                            </div>
                            <input 
                              type="text" 
                              placeholder="مثال: 08:00 ص"
                              value={unit.purgeStartTime ?? ''}
                              readOnly={!canManageUnits}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeStartTime', e.target.value)}
                              className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                            />
                          </div>

                          {/* ساعة التوقف (غلق المحابس) */}
                          <div className="flex flex-col gap-1">
                            <div className="flex justify-between items-center">
                              <span className="text-slate-600 text-[10px] font-bold">ساعة التوقف (غلق):</span>
                              <button
                                type="button"
                                disabled={!canManageUnits}
                                onClick={() => handleUpdateField(unit.id, 'purgeEndTime', getArabicCurrentTime())}
                                className={`text-[9px] font-bold text-amber-800 hover:bg-amber-100 bg-white border border-amber-200 px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                                title="تعيين الوقت الحالي لإيقاف النزح وغلق المحابس"
                              >
                                <Clock className="w-2.5 h-2.5" />
                                <span>الآن</span>
                              </button>
                            </div>
                            <input 
                              type="text" 
                              placeholder="مثال: 09:30 ص"
                              value={unit.purgeEndTime ?? ''}
                              readOnly={!canManageUnits}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeEndTime', e.target.value)}
                              className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                            />
                          </div>
                        </div>

                        {/* نتيجة الحساب اليدوي/التلقائي لأوقات النزح */}
                        {(() => {
                          const purgeInfo = calculatePurgeInfo(unit);
                          if (!purgeInfo) return null;
                          return (
                            <div className="bg-white border border-sky-200 rounded-lg p-2.5 text-xs text-right space-y-1.5 mt-1">
                              <div className="flex justify-between items-center text-[11px] font-bold text-slate-700">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 text-sky-700" />
                                  مدة النزح المحسوبة:
                                </span>
                                <span className="font-mono text-sky-900 bg-sky-50 px-2 py-0.5 rounded border border-sky-200 font-bold tabular-nums">
                                  {purgeInfo.formattedTime} ({purgeInfo.durationHours} ساعة)
                                </span>
                              </div>

                              {purgeInfo.geomVol !== null && purgeInfo.geomVol > 0 && (
                                <div className="flex justify-between items-center text-[10px] font-bold text-slate-600">
                                  <span>حجم المروب التصميمي:</span>
                                  <span className="font-mono text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 font-bold tabular-nums">
                                    {purgeInfo.geomVol} م³
                                  </span>
                                </div>
                              )}

                              <div className="flex justify-between items-center text-[10px] font-bold text-slate-600">
                                <span>تصرف المروب (Q):</span>
                                <span className="font-mono text-slate-900 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 font-bold tabular-nums">
                                  {purgeInfo.flowRate} م³/ساعة
                                </span>
                              </div>

                              <div className="flex justify-between items-center text-[11px] font-bold text-amber-800">
                                <span className="flex items-center gap-1">
                                  <span>معدل كمية الروبة:</span>
                                  {purgeInfo.isManualRate && (
                                    <span className="text-[9px] bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded border border-amber-200 font-bold">
                                      يدوي
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 tabular-nums">
                                  {purgeInfo.hourlySludgeRate} م³/ساعة
                                </span>
                              </div>

                              {/* Manual Hourly Sludge Rate Input */}
                              <div className="flex flex-col gap-1 text-xs bg-slate-50 border border-slate-200 rounded-md p-2 my-1">
                                <div className="flex justify-between items-center">
                                  <span className="text-slate-600 text-[10px] font-bold">إدخال معدل كمية الروبة يدوي (م³/ساعة):</span>
                                  {unit.manualHourlySludgeRate ? (
                                    <button
                                      type="button"
                                      disabled={!canManageUnits}
                                      onClick={() => handleUpdateField(unit.id, 'manualHourlySludgeRate', null)}
                                      className={`text-[9px] text-sky-700 hover:underline font-bold ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                                      title="إعادة التعيين للمعدل المحسوب"
                                    >
                                      إلغاء اليدوي
                                    </button>
                                  ) : null}
                                </div>
                                <input 
                                  type="number"
                                  step="any"
                                  placeholder="أدخل معدل الروبة بالمتر المكعب / ساعة"
                                  value={unit.manualHourlySludgeRate ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'manualHourlySludgeRate', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-full bg-white border border-slate-300 text-amber-800 font-bold text-center rounded px-2 py-1 text-xs outline-none focus:border-amber-500 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                              </div>

                              <div className="flex justify-between items-center text-[11px] font-bold text-emerald-800">
                                <span>إجمالي كمية النزح لـ ({purgeInfo.durationHours} ساعة):</span>
                                <span className="font-mono font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 tabular-nums">
                                  {purgeInfo.calculatedVolume} م³
                                </span>
                              </div>

                              <button
                                type="button"
                                disabled={!canManageUnits}
                                onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', purgeInfo.calculatedVolume)}
                                className={`w-full mt-1 py-1.5 px-3 bg-sky-700 hover:bg-sky-800 text-white font-bold text-[11px] rounded-md transition-colors flex items-center justify-center gap-1.5 tabular-nums ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                اعتماد {purgeInfo.calculatedVolume} م³ كإجمالي كمية النزح
                              </button>
                            </div>
                          );
                        })()}

                        <div className="flex flex-col gap-1 text-xs pt-1.5 border-t border-sky-200">
                          <div className="flex justify-between items-center">
                            <span className="text-slate-600 text-[10px] font-bold">كمية نزح الروبة (م³):</span>
                            {unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null && (
                              <button
                                type="button"
                                disabled={!canManageUnits}
                                onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', unit.calculatedSludgeWet)}
                                className={`text-[9px] font-bold text-sky-700 hover:underline flex items-center gap-0.5 tabular-nums ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                                title="تطبيق النتيجة المحسوبة من حاسبة نزح الرواسب"
                              >
                                تطبيق الحاسبة ({unit.calculatedSludgeWet} م³)
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input 
                              type="number"
                              step="any"
                              placeholder={unit.calculatedSludgeWet ? `المحسوبة: ${unit.calculatedSludgeWet}` : "أدخل كمية النزح بالمتر المكعب"}
                              value={unit.purgeSludgeVolume ?? ''}
                              readOnly={!canManageUnits}
                              onChange={(e) => handleUpdateField(unit.id, 'purgeSludgeVolume', e.target.value === '' ? null : parseFloat(e.target.value))}
                              className={`w-full bg-white border border-slate-300 text-emerald-700 font-bold text-center rounded px-2 py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                            />
                            <span className="text-slate-500 text-[10px] font-bold shrink-0">م³</span>
                          </div>
                        </div>
                      </div>

                      {/* Sludge discharge calculator */}
                      <div className="pt-2 mt-1.5 space-y-2">
                        <button
                          type="button"
                          onClick={() => setOpenSludgeCalcId(openSludgeCalcId === unit.id ? null : unit.id)}
                          className="w-full flex items-center justify-between text-[11px] font-bold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg py-1.5 px-2.5 transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                            حاسبة كمية نزح الرواسب
                          </span>
                          <span className="text-[10px]">{openSludgeCalcId === unit.id ? '▲ إخفاء' : '▼ حساب'}</span>
                        </button>

                        {openSludgeCalcId === unit.id && (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2 text-right">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="flex flex-col gap-1">
                                <span className="text-slate-600 text-[10px] font-bold">التصرف (م³/ساعة):</span>
                                <input 
                                  type="number"
                                  placeholder="200"
                                  value={unit.clarifierFlow ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'clarifierFlow', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <span className="text-slate-600 text-[10px] font-bold">التشغيل (ساعة/يوم):</span>
                                <input 
                                  type="number"
                                  placeholder="24"
                                  max="24"
                                  value={unit.operatingHours ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'operatingHours', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-full bg-white border border-slate-300 text-slate-900 font-bold text-center rounded py-1 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                              </div>
                            </div>

                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-600 font-bold text-[10px]">تركيز الروبة (%):</span>
                              <div className="flex items-center gap-1">
                                <input 
                                  type="number"
                                  step="0.1"
                                  placeholder="1.0"
                                  value={unit.sludgeSolidsPercent ?? ''}
                                  readOnly={!canManageUnits}
                                  onChange={(e) => handleUpdateField(unit.id, 'sludgeSolidsPercent', e.target.value === '' ? null : parseFloat(e.target.value))}
                                  className={`w-16 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                                />
                                <span className="text-slate-500 text-[9px] font-bold">%</span>
                              </div>
                            </div>

                            <div className="border-t border-slate-200 pt-2 mt-1 space-y-1 text-[11px]">
                              <div className="flex justify-between text-slate-600">
                                <span>تركيز الرواسب (TSS):</span>
                                <span className="font-mono font-bold text-amber-700 tabular-nums">
                                  {(Math.max(0, ((unit.turbidityIn ?? 0) - (unit.turbidityOut ?? 0)) * 1.5 + 0.26 * (unit.alumDose ?? 0))).toFixed(1)} ملجم/لتر
                                </span>
                              </div>
                              <div className="flex justify-between text-slate-600">
                                <span>المواد الصلبة الجافة:</span>
                                <span className="font-mono font-bold text-slate-900 tabular-nums">
                                  {unit.calculatedSludgeDry ?? '0'} كجم/يوم
                                </span>
                              </div>
                              <div className="flex justify-between text-slate-900 font-bold bg-emerald-50 rounded p-1.5 border border-emerald-200 items-center">
                                <span className="text-emerald-900">حجم الروبة الرطبة المحسوبة:</span>
                                <span className="font-mono text-emerald-700 tabular-nums">
                                  {unit.calculatedSludgeWet ?? '0'} م³/يوم
                                </span>
                              </div>
                              {unit.calculatedSludgeWet !== undefined && unit.calculatedSludgeWet !== null && (
                                <button
                                  type="button"
                                  disabled={!canManageUnits}
                                  onClick={() => handleUpdateField(unit.id, 'purgeSludgeVolume', unit.calculatedSludgeWet)}
                                  className={`w-full mt-1 py-1.5 px-2 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[10px] font-bold rounded transition-colors text-center flex items-center justify-center gap-1 tabular-nums ${!canManageUnits ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                                >
                                  اعتماد {unit.calculatedSludgeWet} م³ ككمية نزح الروبة لبند التطهير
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
                    <div className="pt-2.5 mt-2 space-y-2.5 bg-sky-50/70 border border-sky-200 rounded-lg p-2.5">
                      <div className="text-[11px] font-bold text-sky-900 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-sky-700" />
                          دورة الغسيل العكسي الآلية:
                        </span>
                        {(unit.backwashBlowerName || unit.backwashWashPumpName) && (
                          <span className="text-[9px] bg-white text-sky-800 font-bold px-2 py-0.5 rounded border border-sky-200">
                            تشغيل تبادلي
                          </span>
                        )}
                      </div>

                      {/* Equipment Assignment Badges */}
                      <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                        <div className="bg-white border border-slate-200 p-1.5 rounded-md flex items-center justify-between">
                          <span className="text-slate-500">البلاور:</span>
                          <span className="text-amber-800 font-bold">{unit.backwashBlowerName || 'بلاور 1 / 2'}</span>
                        </div>
                        <div className="bg-white border border-slate-200 p-1.5 rounded-md flex items-center justify-between">
                          <span className="text-slate-500">طلمبة الغسيل:</span>
                          <span className="text-sky-800 font-bold">{unit.backwashWashPumpName || 'طلمبة 1 / 2'}</span>
                        </div>
                      </div>

                      {/* Phase Sequence Status & Countdown Timer */}
                      {unit.backwashStartTimestamp && (() => {
                        const elapsedSec = Math.max(0, (nowTick - unit.backwashStartTimestamp) / 1000);
                        const elapsedMin = elapsedSec / 60;
                        
                        let phaseText = '';
                        let phaseStep = 1;
                        if (elapsedMin < 6) {
                          phaseText = 'مرحلة 1: تشغيل البلاور فقط (0-6د)';
                          phaseStep = 1;
                        } else if (elapsedMin < 10) {
                          phaseText = 'مرحلة 2: البلاور + طلمبة الغسيل (6-10د)';
                          phaseStep = 2;
                        } else if (elapsedMin < 20) {
                          phaseText = 'مرحلة 3: طلمبة الغسيل فقط (10-20د)';
                          phaseStep = 3;
                        } else {
                          phaseText = 'مرحلة 4: اكتمال الغسيل والعودة للخدمة';
                          phaseStep = 4;
                        }

                        const totalBackwashSec = 20 * 60; // 20 minutes = 1200 seconds
                        const remainingSec = Math.max(0, totalBackwashSec - elapsedSec);
                        const remMins = Math.floor(remainingSec / 60);
                        const remSecs = Math.floor(remainingSec % 60);
                        const progressPercent = Math.min(100, Math.max(0, ((totalBackwashSec - remainingSec) / totalBackwashSec) * 100));

                        return (
                          <div className="bg-white p-2.5 rounded-lg border border-sky-200 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-bold border-b border-slate-100 pb-1.5">
                              <span className="text-sky-800 flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-sky-700" />
                                المتبقي في الغسيل:
                              </span>
                              <span className="text-[10px] text-sky-800 font-mono font-bold bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 tabular-nums">
                                {progressPercent.toFixed(0)}%
                              </span>
                            </div>

                            {/* Digital Countdown Timer Display */}
                            <div className="flex items-center justify-between bg-slate-50 p-2 rounded-md border border-slate-200 gap-2">
                              <div className="flex flex-col min-w-0">
                                <span className="text-[9px] text-slate-500 font-bold">المرحلة الحالية:</span>
                                <span className="text-[10px] font-bold text-slate-900 truncate">
                                  {phaseText}
                                </span>
                              </div>
                              <div className="flex items-center gap-0.5 font-mono text-base font-extrabold text-sky-300 bg-slate-900 px-2.5 py-1 rounded-md border border-slate-700 tracking-wider tabular-nums shrink-0">
                                <span>{remMins < 10 ? `0${remMins}` : remMins}</span>
                                <span className="text-slate-400">:</span>
                                <span>{remSecs < 10 ? `0${remSecs}` : remSecs}</span>
                              </div>
                            </div>

                            {/* Live Progress Bar */}
                            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                              <div 
                                className="h-full bg-sky-600 transition-all duration-1000 rounded-full"
                                style={{ width: `${progressPercent}%` }}
                              />
                            </div>

                            {/* Phase progress timeline badges */}
                            <div className="grid grid-cols-3 gap-1 text-[9px] text-center font-bold tabular-nums">
                              <div className={`p-1 rounded border transition-colors ${phaseStep === 1 ? 'bg-sky-700 border-sky-700 text-white' : phaseStep > 1 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                0-6د (بلاور)
                              </div>
                              <div className={`p-1 rounded border transition-colors ${phaseStep === 2 ? 'bg-sky-700 border-sky-700 text-white' : phaseStep > 2 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                6-10د (مشترك)
                              </div>
                              <div className={`p-1 rounded border transition-colors ${phaseStep === 3 ? 'bg-sky-700 border-sky-700 text-white' : phaseStep > 3 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                10-20د (طلمبة)
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-600 font-bold">وقت بدء الغسيل (تلقائي):</span>
                        <input 
                          type="text" 
                          placeholder="00:00 ص"
                          value={unit.backwashStartTime ?? ''}
                          readOnly={!canManageUnits}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashStartTime', e.target.value)}
                          className={`w-24 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                        />
                      </div>
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-600 font-bold">وقت الانتهاء (+20 دقيقة):</span>
                        <input 
                          type="text" 
                          placeholder="00:20 ص"
                          value={unit.backwashEndTime ?? ''}
                          readOnly={!canManageUnits}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashEndTime', e.target.value)}
                          className={`w-24 bg-white border border-slate-300 text-slate-900 font-bold text-center rounded px-1.5 py-0.5 text-xs outline-none focus:border-sky-600 tabular-nums ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                        />
                      </div>

                      <div className="flex justify-between items-center text-[11px] bg-white p-2 rounded-md border border-slate-200">
                        <span className="text-slate-600 font-bold text-[10px]">كمية مياه الغسيل (فاقد غسيل):</span>
                        <span className="font-mono font-bold text-emerald-700 tabular-nums">
                          {unit.backwashWaterVolume ?? parseFloat((((unit.backwashFlowRate || 150) * 20) / 60).toFixed(1))} م³
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 text-[11px]">
                        <span className="text-slate-600 font-bold">ملاحظات الغسيل:</span>
                        <input 
                          type="text" 
                          placeholder="ملاحظات حول جودة الغسيل..."
                          value={unit.backwashNotes ?? ''}
                          readOnly={!canManageUnits}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashNotes', e.target.value)}
                          className={`w-full bg-white border border-slate-300 text-slate-900 font-medium rounded px-2 py-1 text-xs outline-none focus:border-sky-600 ${!canManageUnits ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                        />
                      </div>
                    </div>
                  )}

                  {unit.status === 'maintenance' && (
                    <div className="border-t border-slate-200 pt-2 mt-2 space-y-1.5">
                      <div className="text-[10px] font-bold text-amber-800 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        تفاصيل أعمال الصيانة:
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-slate-500 text-[10px] font-bold">ملاحظات الصيانة:</span>
                        <textarea 
                          rows={2}
                          placeholder="أدخل تفاصيل وملاحظات الصيانة الجارية..."
                          value={unit.maintenanceNotes ?? ''}
                          readOnly={!canManageUnits}
                          onChange={(e) => handleUpdateField(unit.id, 'maintenanceNotes', e.target.value)}
                          className={`w-full bg-slate-50 border border-slate-300 text-slate-900 font-medium rounded px-2 py-1 text-xs outline-none focus:border-sky-600 resize-none ${!canManageUnits ? 'text-slate-500 cursor-not-allowed' : ''}`}
                        />
                      </div>
                    </div>
                  )}

                  {unit.status === 'out_of_service' && (
                    <div className="border-t border-slate-200 pt-2 mt-2 space-y-1.5">
                      <div className="text-[10px] font-bold text-red-700 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        أسباب وتفاصيل التوقف:
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-slate-500 text-[10px] font-bold">ملاحظات التوقف:</span>
                        <textarea 
                          rows={2}
                          placeholder="أدخل أسباب وملاحظات التوقف..."
                          value={unit.stopNotes ?? ''}
                          readOnly={!canManageUnits}
                          onChange={(e) => handleUpdateField(unit.id, 'stopNotes', e.target.value)}
                          className={`w-full bg-slate-50 border border-slate-300 text-slate-900 font-medium rounded px-2 py-1 text-xs outline-none focus:border-sky-600 resize-none ${!canManageUnits ? 'text-slate-500 cursor-not-allowed' : ''}`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Maintenance Date */}
                <div className="flex justify-between items-center text-[11px] px-1 pt-2 border-t border-slate-100 mt-2">
                  <span className="text-slate-500 flex items-center gap-1 font-bold">
                    <Clock className="w-3.5 h-3.5" />
                    تاريخ آخر {isFilter ? 'غسيل' : 'تطهير'}:
                  </span>
                  <input 
                    type="text" 
                    placeholder="اليوم/الشهر/السنة"
                    value={unit.lastMaintenance ?? ''}
                    readOnly={!canManageUnits}
                    onChange={(e) => handleUpdateField(unit.id, 'lastMaintenance', e.target.value)}
                    className={`w-24 bg-transparent border-none text-slate-900 text-left text-[11px] font-bold outline-none focus:border-b focus:border-slate-300 tabular-nums ${!canManageUnits ? 'text-slate-500 cursor-not-allowed' : ''}`}
                  />
                </div>

              {/* Card Footer status block */}
              <div className="mt-2.5 pt-2.5 border-t border-slate-200 flex justify-between items-center">
                <span className="text-[10px] text-slate-500 font-bold">الحالة الفنية للوحدة:</span>
                {getStatusBadge(unit.status)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Empty State */}
      {units.length === 0 && (
        <div className="text-center py-10 bg-white border border-dashed border-slate-300 rounded-xl no-print">
          <AlertCircle className="w-10 h-10 text-slate-400 mx-auto mb-2.5" />
          <h4 className="text-sm font-extrabold text-slate-900">لا توجد وحدات معالجة معرفة</h4>
          <p className="text-xs text-slate-500 mt-1">اضغط على زر "إضافة وحدة معالجة جديدة" للبدء في تتبع المرشحات الرملية والزلطية والمروبات.</p>
        </div>
      )}

      {/* Printable Treatment Units Institutional Report */}
      <div id="printableTreatmentReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0 text-right" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-TRT-01"
          title="التقرير المؤسسي لكفاءة وحدات المعالجة (المرشحات والمروبات)"
          subtitle="معدلات الترشيح والعكارة وفقد الضغط وبيانات الروبة والتطهير للوحدات"
          stationName={stationName}
          preparedBy={operator}
          logoUrl={logoUrl}
        >
          <div className="border-2 border-sky-950 border-t-[3px] border-t-sky-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-6 print-grid-cols-6 text-center tabular-nums mb-4 bg-white">
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">رملية</span>
              <span className="text-sm font-black text-sky-900">{totalSand}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">زلطية</span>
              <span className="text-sm font-black text-indigo-800">{totalGravel}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">مروبات</span>
              <span className="text-sm font-black text-teal-800">{totalClarifiers}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">نشطة (تشغيل)</span>
              <span className="text-sm font-black text-emerald-800">{activeUnits}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">قيد الغسيل</span>
              <span className="text-sm font-black text-cyan-800">{backwashingUnits}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">توقف / صيانة</span>
              <span className="text-sm font-black text-amber-800">{stoppedUnits}</span>
            </div>
          </div>

          {(() => {
            const filters = units.filter(u => u.type === 'sand_filter' || u.type === 'gravel_filter');
            const clarifiers = units.filter(u => u.type === 'clarifier' || u.type === 'clarifier_rect');
            const statusAr = (s: TreatmentUnit['status']) =>
              s === 'active' ? 'نشط / يعمل' : s === 'backwashing' ? 'غسيل عكسي' : s === 'maintenance' ? 'صيانة' : 'خارج الخدمة';
            const statusClass = (s: TreatmentUnit['status']) =>
              s === 'active' ? 'text-emerald-800' : s === 'backwashing' ? 'text-sky-800' : s === 'maintenance' ? 'text-amber-800' : 'text-rose-800';
            return (
              <div className="space-y-4 text-[10.5px]">
                <div>
                  <h3 className="text-[13px] font-black text-sky-950 border-b-2 border-sky-800 pb-1 mb-1.5">أولاً: المرشحات الرملية والزلطية ({filters.length})</h3>
                  <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                    <thead className="font-black text-sky-950">
                      <tr className="border-b-2 border-sky-950">
                        <th className="p-1.5 border border-slate-400 text-right">المرشح</th>
                        <th className="p-1.5 border border-slate-400">النوع</th>
                        <th className="p-1.5 border border-slate-400">الحالة</th>
                        <th className="p-1.5 border border-slate-400">عكارة دخول (NTU)</th>
                        <th className="p-1.5 border border-slate-400">عكارة خروج (NTU)</th>
                        <th className="p-1.5 border border-slate-400">فقد الضغط (م)</th>
                        <th className="p-1.5 border border-slate-400">معدل الترشيح (م/س)</th>
                        <th className="p-1.5 border border-slate-400">مرات الغسيل</th>
                        <th className="p-1.5 border border-slate-400">آخر غسيل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filters.map(u => {
                        const dyn = getDynamicDefaultTurbidityAndAlum(u);
                        const turbIn = u.turbidityIn ?? dyn.filterTurbIn;
                        const turbOut = u.turbidityOut ?? dyn.filterTurbOut;
                        const loss = getDynamicLossOfHead(u, nowTick);
                        const lastWash = formatLastBackwashDateTime(u.lastBackwashTimestamp) || u.lastMaintenance || '—';
                        return (
                          <tr key={u.id}>
                            <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{u.name}</td>
                            <td className="p-1.5 border border-slate-400 font-bold text-sky-900">{u.type === 'sand_filter' ? 'مرشح رملي' : 'مرشح زلطي'}</td>
                            <td className={`p-1.5 border border-slate-400 font-extrabold ${statusClass(u.status)}`}>{statusAr(u.status)}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-amber-800">{turbIn}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-emerald-800">{turbOut}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{loss}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{u.filtrationRate ?? '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-cyan-900">{u.backwashCount ?? 0}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-semibold text-slate-800">{lastWash}</td>
                          </tr>
                        );
                      })}
                      {filters.length === 0 && (
                        <tr><td colSpan={9} className="p-2 border border-slate-400 text-slate-600 font-semibold">لا توجد مرشحات مضافة</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="text-[13px] font-black text-teal-950 border-b-2 border-teal-800 pb-1 mb-1.5">ثانياً: المروبات وأحواض الترسيب ({clarifiers.length})</h3>
                  <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                    <thead className="font-black text-sky-950">
                      <tr className="border-b-2 border-sky-950">
                        <th className="p-1.5 border border-slate-400 text-right">المروب</th>
                        <th className="p-1.5 border border-slate-400">الشكل / الحجم (م³)</th>
                        <th className="p-1.5 border border-slate-400">الحالة</th>
                        <th className="p-1.5 border border-slate-400">عكارة دخول/خروج (NTU)</th>
                        <th className="p-1.5 border border-slate-400">جرعة الشبة (PPM)</th>
                        <th className="p-1.5 border border-slate-400">سحب الروبة / التطهير</th>
                        <th className="p-1.5 border border-slate-400">بدء / انتهاء التطهير</th>
                        <th className="p-1.5 border border-slate-400">كمية الروبة (م³)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clarifiers.map(u => {
                        const dyn = getDynamicDefaultTurbidityAndAlum(u);
                        const turbIn = u.turbidityIn ?? dyn.clarifierTurbIn;
                        const turbOut = u.turbidityOut ?? dyn.clarifierTurbOut;
                        const alum = u.alumDose ?? dyn.alumDose;
                        const shape = u.clarifierShape || (u.type === 'clarifier_rect' ? 'rectangular' : 'circular');
                        const vol = u.clarifierVolume ?? calculateClarifierVolume(shape, u.clarifierLength, u.clarifierWidth, u.clarifierDiameter, u.clarifierDepth);
                        const purge = calculatePurgeInfo(u);
                        const blowLabel = u.sludgeBlowdownStatus === 'open' ? 'مفتوح' : u.sludgeBlowdownStatus === 'scheduled' ? 'مجدول' : 'مغلق';
                        return (
                          <tr key={u.id}>
                            <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{u.name}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-bold text-sky-900">{shape === 'rectangular' ? 'مستطيل' : 'دائري'} ({vol ?? '—'})</td>
                            <td className={`p-1.5 border border-slate-400 font-extrabold ${statusClass(u.status)}`}>{statusAr(u.status)}</td>
                            <td className="p-1.5 border border-slate-400 font-mono text-emerald-800 font-extrabold">{turbIn} / {turbOut}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-teal-800">{alum}</td>
                            <td className={`p-1.5 border border-slate-400 font-extrabold ${u.sludgeBlowdownStatus === 'open' ? 'text-emerald-800' : u.sludgeBlowdownStatus === 'scheduled' ? 'text-amber-800' : 'text-slate-700'}`}>{blowLabel}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-semibold text-slate-800">{u.purgeStartTime || '—'} ← {u.purgeEndTime || '—'}</td>
                            <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-indigo-800">{purge ? purge.calculatedVolume : (u.calculatedSludgeWet ?? '—')}</td>
                          </tr>
                        );
                      })}
                      {clarifiers.length === 0 && (
                        <tr><td colSpan={8} className="p-2 border border-slate-400 text-slate-600 font-semibold">لا توجد مروبات مضافة</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          <PrintReportSignatures preparedBy={operator} />
        </PrintReportLayout>
      </div>

      {/* Add Unit Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-md shadow-xl text-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 mb-1 flex items-center gap-2">
              <Compass className="w-4 h-4 text-sky-700" />
              إضافة وحدة معالجة جديدة
            </h3>
            <p className="text-xs text-slate-500 mb-4">أدخل تفاصيل الوحدة والبارامترات التشغيلية المبدئية لمرشحات أو مروبات المحطة.</p>

            <form onSubmit={handleAddUnit} className="space-y-3.5">
              {/* Type Select */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع الوحدة:</label>
                <div className="grid grid-cols-3 gap-2 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setNewUnitType('sand_filter')}
                    className={`py-2 px-1 rounded-lg border text-center transition-colors cursor-pointer ${
                      newUnitType === 'sand_filter' 
                        ? 'bg-sky-700 text-white border-sky-700' 
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                    }`}
                  >
                    مرشح رملي
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewUnitType('gravel_filter')}
                    className={`py-2 px-1 rounded-lg border text-center transition-colors cursor-pointer ${
                      newUnitType === 'gravel_filter' 
                        ? 'bg-amber-600 text-white border-amber-600' 
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                    }`}
                  >
                    مرشح زلطي
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewUnitType('clarifier')}
                    className={`py-2 px-1 rounded-lg border text-center transition-colors cursor-pointer ${
                      newUnitType === 'clarifier' 
                        ? 'bg-rose-700 text-white border-rose-700' 
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                    }`}
                  >
                    مروب مستطيل
                  </button>
                </div>
              </div>

              {/* Name input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم وحدة المعالجة:</label>
                <input 
                  type="text" 
                  placeholder="مثال: مرشح رملي رقم 4"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white font-bold"
                  required
                />
              </div>

              {/* Grid of initial fields */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">عكارة الدخول المبدئية (NTU):</label>
                  <input 
                    type="number" 
                    step="any"
                    placeholder="-"
                    value={newTurbidityIn}
                    onChange={(e) => setNewTurbidityIn(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600 focus:bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">عكارة الخروج المبدئية (NTU):</label>
                  <input 
                    type="number" 
                    step="any"
                    placeholder="-"
                    value={newTurbidityOut}
                    onChange={(e) => setNewTurbidityOut(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600 focus:bg-white tabular-nums"
                  />
                </div>

                {(newUnitType === 'sand_filter' || newUnitType === 'gravel_filter') && (
                  <>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">معدل الترشيح المبدئي (م/س):</label>
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
                        value={newFiltrationRate}
                        onChange={(e) => setNewFiltrationRate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600 focus:bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">فقد الضغط المبدئي (متر):</label>
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
                        value={newLossOfHead}
                        onChange={(e) => setNewLossOfHead(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600 focus:bg-white tabular-nums"
                      />
                    </div>
                  </>
                )}

                {(newUnitType === 'clarifier' || newUnitType === 'clarifier_rect') && (
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">جرعة الشبة المبدئية (PPM):</label>
                    <input 
                      type="number" 
                      step="any"
                      placeholder="-"
                      value={newAlumDose}
                      onChange={(e) => setNewAlumDose(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600 focus:bg-white tabular-nums"
                    />
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button 
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button 
                  type="submit"
                  className="bg-sky-700 hover:bg-sky-800 text-white px-5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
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
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-base font-extrabold text-slate-900 mb-1.5">حذف وحدة المعالجة</h3>
            <p className="text-slate-600 text-xs mb-4 leading-relaxed font-medium">
              هل أنت متأكد من رغبتك في حذف وحدة: <span className="text-red-700 font-bold">"{deleteConfirmUnit.name}"</span> نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex justify-end gap-2">
              <button 
                onClick={() => setDeleteConfirmUnit(null)} 
                className="bg-white border border-slate-300 text-slate-700 px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer hover:bg-slate-50 transition-colors"
              >
                إلغاء
              </button>
              <button 
                onClick={confirmDeleteUnit} 
                className="bg-red-600 hover:bg-red-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors"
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
