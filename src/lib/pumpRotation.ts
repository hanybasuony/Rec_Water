import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Pump } from '../types';
import { isExcludedFromPumpRotation } from './stationUtils';

const uid = () => Math.random().toString(36).substring(2, 9);

export function getTodayShiftDateStr(now: Date = new Date()): { shiftDateStr: string; isPast8AM: boolean } {
  const hours = now.getHours();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;
  
  const isPast8AM = hours >= 8;
  return { shiftDateStr: todayStr, isPast8AM };
}

/**
 * Automates 24-hour pump rotation starting daily at 08:00 AM.
 * Rotates raw water pumps (طلمبات العكرة) and filtered water pumps (طلمبات المرشحة) sequentially.
 */
export async function processDailyPumpRotation(selectedStationId: string) {
  if (!selectedStationId) return;

  try {
    const now = new Date();
    const { shiftDateStr, isPast8AM } = getTodayShiftDateStr(now);

    // Only process if current time is at or after 08:00 AM
    if (!isPast8AM) return;

    const stationRef = doc(db, 'stations', selectedStationId);
    const stationSnap = await getDoc(stationRef);
    if (!stationSnap.exists()) return;

    const stationData = stationSnap.data();
    const stName = stationData?.stationName || stationData?.name || '';
    if (isExcludedFromPumpRotation(stName)) return;

    const lastRawRotationDate = stationData?.lastRawRotationDate || '';
    const lastFilteredRotationDate = stationData?.lastFilteredRotationDate || '';

    const updatesToStation: Record<string, any> = {};

    // 1. ROTATION FOR RAW WATER PUMPS (طلمبات العكرة)
    if (lastRawRotationDate !== shiftDateStr) {
      await rotatePumpsForType(selectedStationId, 'raw', now);
      updatesToStation.lastRawRotationDate = shiftDateStr;
      updatesToStation.lastRawRotationTimestamp = now.getTime();
    }

    // 2. ROTATION FOR FILTERED WATER PUMPS (طلمبات المرشحة)
    if (lastFilteredRotationDate !== shiftDateStr) {
      await rotatePumpsForType(selectedStationId, 'filtered', now);
      updatesToStation.lastFilteredRotationDate = shiftDateStr;
      updatesToStation.lastFilteredRotationTimestamp = now.getTime();
    }

    if (Object.keys(updatesToStation).length > 0) {
      await updateDoc(stationRef, updatesToStation);
    }
  } catch (err) {
    console.error("Error in processDailyPumpRotation:", err);
  }
}

/**
 * Executes a rotation step for specified pump type ('raw' | 'filtered').
 */
export async function rotatePumpsForType(
  selectedStationId: string, 
  pumpType: 'raw' | 'filtered', 
  now: Date = new Date()
): Promise<{ success: boolean; message: string; nextPumpName?: string }> {
  const collectionName = pumpType === 'raw' ? 'pumps' : 'filteredPumps';
  const eventsCollection = pumpType === 'raw' ? 'events' : 'filteredEvents';
  const labelAr = pumpType === 'raw' ? 'العكرة' : 'المرشحة';

  const pumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, collectionName));
  if (pumpsSnap.empty) {
    return { success: false, message: `لا توجد طلمبات ${labelAr} مضافة بالمحطة` };
  }

  const allPumps = pumpsSnap.docs.map(d => ({ id: d.id, ...d.data() })) as Pump[];
  const validPumps = allPumps;

  if (validPumps.length === 0) {
    return { success: false, message: `جميع طلمبات ${labelAr} في الصيانة/خارج الخدمة` };
  }

  if (validPumps.length === 1) {
    return { success: false, message: `توجد طلمبة واحدة فقط متاحة لطلمبات ${labelAr}` };
  }

  // Find currently running pump(s)
  const currentlyRunning = validPumps.filter(p => p.status === 'running');
  
  let nextPumpToRun: Pump | null = null;
  if (currentlyRunning.length > 0) {
    const currentRunningId = currentlyRunning[0].id;
    const currentIndex = validPumps.findIndex(p => p.id === currentRunningId);
    const nextIndex = (currentIndex + 1) % validPumps.length;
    nextPumpToRun = validPumps[nextIndex];

    // Stop currently running pumps
    for (const p of currentlyRunning) {
      const runSec = p.currentStart ? (now.getTime() - p.currentStart) / 1000 : 0;
      await updateDoc(doc(db, 'stations', selectedStationId, collectionName, p.id), {
        status: 'stopped',
        totalSeconds: (p.totalSeconds || 0) + runSec,
        currentStart: null
      });

      const evtId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, eventsCollection, evtId), {
        id: evtId,
        pumpId: p.id,
        pumpName: p.name,
        type: 'stop',
        timestamp: now.getTime(),
        operator: 'تعديل وردية آلي (08:00 ص)',
        note: `إيقاف آلي بالتناوب اليومي لطلمبة ${labelAr} (دور كل 24 ساعة)`
      });
    }
  } else {
    nextPumpToRun = validPumps[0];
  }

  if (nextPumpToRun) {
    await updateDoc(doc(db, 'stations', selectedStationId, collectionName, nextPumpToRun.id), {
      status: 'running',
      currentStart: now.getTime()
    });

    const evtId = uid();
    await setDoc(doc(db, 'stations', selectedStationId, eventsCollection, evtId), {
      id: evtId,
      pumpId: nextPumpToRun.id,
      pumpName: nextPumpToRun.name,
      type: 'start',
      timestamp: now.getTime(),
      operator: 'تعديل وردية آلي (08:00 ص)',
      note: `تشغيل آلي بالتناوب اليومي لطلمبة ${labelAr} (دور كل 24 ساعة تبدأ 8:00 صباحاً)`
    });

    // Update station doc rotation date
    const stationRef = doc(db, 'stations', selectedStationId);
    const { shiftDateStr } = getTodayShiftDateStr(now);
    const fieldToUpdate = pumpType === 'raw' ? 'lastRawRotationDate' : 'lastFilteredRotationDate';
    const tsField = pumpType === 'raw' ? 'lastRawRotationTimestamp' : 'lastFilteredRotationTimestamp';
    await updateDoc(stationRef, {
      [fieldToUpdate]: shiftDateStr,
      [tsField]: now.getTime()
    });

    return {
      success: true,
      message: `تم التبديل بنجاح إلى ${nextPumpToRun.name}`,
      nextPumpName: nextPumpToRun.name
    };
  }

  return { success: false, message: 'لم يتم التمكن من اختيار الطلمبة التالية' };
}
