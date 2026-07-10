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
  GripVertical
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  query,
  orderBy
} from 'firebase/firestore';
import { db } from '../firebase';
import { TreatmentUnit } from '../types';

interface TreatmentUnitsTabProps {
  stationName: string;
  setErrorMessage: (msg: string) => void;
  selectedStationId: string;
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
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
      await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), { status });
      const unit = units.find(u => u.id === id);
      const unitName = unit ? unit.name : id;
      let statusLabel: string = status;
      if (status === 'active') statusLabel = 'نشط / يعمل';
      else if (status === 'backwashing') statusLabel = 'غسيل عكسي';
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

        await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', id), {
          [field]: value,
          calculatedSludgeDry: parseFloat(drySolids.toFixed(2)),
          calculatedSludgeWet: parseFloat(wetSludgeVolume.toFixed(2))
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI: Sand Filters */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e2d3b]/20 border border-brand-cyan/20 rounded-2xl p-4 flex items-center gap-3.5 shadow-lg shadow-brand-cyan/5 hover:border-brand-cyan/40 transition-all duration-300">
          <div className="bg-brand-cyan/15 text-brand-cyan p-2.5 rounded-xl shrink-0">
            <Sparkles className="w-5.5 h-5.5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المرشحات الرملية</span>
            <strong className="text-2xl font-[900] text-brand-cyan block font-sans leading-none tracking-tight">
              {totalSand} <span className="text-xs font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Gravel Filters */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#36210f]/20 border border-brand-amber/20 rounded-2xl p-4 flex items-center gap-3.5 shadow-lg shadow-brand-amber/5 hover:border-brand-amber/40 transition-all duration-300">
          <div className="bg-brand-amber/15 text-brand-amber p-2.5 rounded-xl shrink-0">
            <Layers className="w-5.5 h-5.5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المرشحات الزلطية</span>
            <strong className="text-2xl font-[900] text-brand-amber block font-sans leading-none tracking-tight">
              {totalGravel} <span className="text-xs font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Clarifiers */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#3a151b]/20 border border-brand-red/20 rounded-2xl p-4 flex items-center gap-3.5 shadow-lg shadow-brand-red/5 hover:border-brand-red/40 transition-all duration-300">
          <div className="bg-brand-red/15 text-brand-red p-2.5 rounded-xl shrink-0">
            <Beaker className="w-5.5 h-5.5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">المروبات (المروقات)</span>
            <strong className="text-2xl font-[900] text-brand-red block font-sans leading-none tracking-tight">
              {totalClarifiers} <span className="text-xs font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>

        {/* KPI: Active count */}
        <div className="bg-gradient-to-br from-panel-alt/60 to-[#0e3b26]/20 border border-brand-green/20 rounded-2xl p-4 flex items-center gap-3.5 shadow-lg shadow-brand-green/5 hover:border-brand-green/40 transition-all duration-300">
          <div className="bg-brand-green/15 text-brand-green p-2.5 rounded-xl shrink-0">
            <Activity className="w-5.5 h-5.5" />
          </div>
          <div>
            <span className="text-text-dim text-[10px] font-black tracking-wide block mb-1">إجمالي الوحدات النشطة</span>
            <strong className="text-2xl font-[900] text-brand-green block font-sans leading-none tracking-tight">
              {activeUnits} <span className="text-xs font-bold text-text-dim">وحدات</span>
            </strong>
          </div>
        </div>
      </div>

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

                {/* Parameters Editing Area */}
                <div className="space-y-2 bg-panel-alt/30 border border-border-custom/20 rounded-xl p-3 mb-4">
                  {/* Turbidity In */}
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-dim font-bold">عكارة الدخول:</span>
                    <div className="flex items-center gap-1">
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
                        value={unit.turbidityIn ?? ''}
                        onChange={(e) => handleUpdateField(unit.id, 'turbidityIn', e.target.value === '' ? null : parseFloat(e.target.value))}
                        className="w-16 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                      />
                      <span className="text-text-dim text-[9px] font-black">NTU</span>
                    </div>
                  </div>

                  {/* Turbidity Out */}
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-dim font-bold">عكارة الخروج:</span>
                    <div className="flex items-center gap-1">
                      <input 
                        type="number" 
                        step="any"
                        placeholder="-"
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
                        <span className="text-text-dim font-bold">فقد الضغط:</span>
                        <div className="flex items-center gap-1">
                          <input 
                            type="number" 
                            step="any"
                            placeholder="-"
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
                    </>
                  )}

                  {/* Clarifier specific fields: alumDose & sludgeBlowdown */}
                  {(unit.type === 'clarifier' || unit.type === 'clarifier_rect') && (
                    <>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-text-dim font-bold">جرعة الشبة:</span>
                        <div className="flex items-center gap-1">
                          <input 
                            type="number" 
                            step="any"
                            placeholder="-"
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
                          onClick={() => handleUpdateField(unit.id, 'sludgeBlowdown', !unit.sludgeBlowdown)}
                          className={`px-3 py-1 text-[10px] font-extrabold rounded-lg transition-all border cursor-pointer ${
                            unit.sludgeBlowdown 
                              ? 'bg-brand-red/10 text-brand-red border-brand-red/30' 
                              : 'bg-panel-alt text-text-dim border-border-custom'
                          }`}
                        >
                          {unit.sludgeBlowdown ? 'جاري الكسح' : 'مغلق'}
                        </button>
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
                              <div className="flex justify-between text-text-main font-black bg-brand-cyan/5 rounded p-1 border border-brand-cyan/10">
                                <span className="text-brand-cyan">حجم الروبة الرطبة:</span>
                                <span className="font-mono text-brand-green">
                                  {unit.calculatedSludgeWet ?? '0'} م³/يوم
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* State specific inputs for washing times / maintenance / stop notes */}
                  {unit.status === 'backwashing' && (
                    <div className="border-t border-border-custom/25 pt-2.5 mt-2.5 space-y-2">
                      <div className="text-[10px] font-black text-brand-cyan mb-1.5 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        تفاصيل الغسيل العكسي:
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-text-dim font-bold">وقت بدء الغسيل:</span>
                        <input 
                          type="text" 
                          placeholder="مثال: 10:30 ص"
                          value={unit.backwashStartTime ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashStartTime', e.target.value)}
                          className="w-24 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                        />
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-text-dim font-bold">وقت انتهاء الغسيل:</span>
                        <input 
                          type="text" 
                          placeholder="مثال: 11:00 ص"
                          value={unit.backwashEndTime ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashEndTime', e.target.value)}
                          className="w-24 bg-panel-alt border border-border-custom text-text-main font-black text-center rounded px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
                        />
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="text-text-dim font-bold">ملاحظات الغسيل:</span>
                        <input 
                          type="text" 
                          placeholder="ملاحظات حول جودة الغسيل..."
                          value={unit.backwashNotes ?? ''}
                          onChange={(e) => handleUpdateField(unit.id, 'backwashNotes', e.target.value)}
                          className="w-full bg-panel-alt border border-border-custom text-text-main font-medium rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-brand-blue"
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
