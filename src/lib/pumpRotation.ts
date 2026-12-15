import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Pump } from '../types';
import { isExcludedFromPumpRotation } from './stationUtils';

const uid = () => `rot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const inFlightRotationStations = new Set<string>();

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
  if (inFlightRotationStations.has(selectedStationId)) return;

  inFlightRotationStations.add(selectedStationId);
  try {
    const now = new Date();
    const { shiftDateStr, isPast8AM } = getTodayShiftDateStr(now);

    // Only process if current time is at or after 08:00 AM
    if (!isPast8AM) return;

    const stationPath = `stations/${selectedStationId}`;
    const stationRef = doc(db, 'stations', selectedStationId);
    let stationSnap;
    try {
      stationSnap = await getDoc(stationRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, stationPath);
    }
    if (!stationSnap.exists()) return;

    const stationData = stationSnap.data();
    const stName = stationData?.stationName || stationData?.name || '';
    if (isExcludedFromPumpRotation(stName)) return;

    const lastRawRotationDate = stationData?.lastRawRotationDate || '';
    const lastFilteredRotationDate = stationData?.lastFilteredRotationDate || '';

    const updatesToStation: Record<string, any> = {};

    // 1. ROTATION FOR RAW WATER PUMPS (طلمبات العكرة)
    if (lastRawRotationDate !== shiftDateStr) {
      await rotatePumpsForType(selectedStationId, 'raw', now, false);
      updatesToStation.lastRawRotationDate = shiftDateStr;
      updatesToStation.lastRawRotationTimestamp = now.getTime();
    }

    // 2. ROTATION FOR FILTERED WATER PUMPS (طلمبات المرشحة)
    if (lastFilteredRotationDate !== shiftDateStr) {
      await rotatePumpsForType(selectedStationId, 'filtered', now, false);
      updatesToStation.lastFilteredRotationDate = shiftDateStr;
      updatesToStation.lastFilteredRotationTimestamp = now.getTime();
    }

    if (Object.keys(updatesToStation).length > 0) {
      // Ensure required station fields exist for Firestore validation on legacy station docs
      if (typeof stationData?.id !== 'string' || !stationData.id) {
        updatesToStation.id = selectedStationId;
      }
      if (typeof stationData?.name !== 'string' || !stationData.name) {
        updatesToStation.name = stName || 'المحطة الرئيسية';
      }
      if (typeof stationData?.operator !== 'string') {
        updatesToStation.operator = '';
      }
      if (typeof stationData?.createdAt !== 'number') {
        updatesToStation.createdAt = now.getTime();
      }
      try {
        await updateDoc(stationRef, updatesToStation);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, stationPath);
      }
    }
  } catch (err) {
    console.error('Error in processDailyPumpRotation:', err);
  } finally {
    inFlightRotationStations.delete(selectedStationId);
  }
}

/**
 * Executes a rotation step for specified pump type ('raw' | 'filtered').
 */
export async function rotatePumpsForType(
  selectedStationId: string,
  pumpType: 'raw' | 'filtered',
  now: Date = new Date(),
  updateStationDoc: boolean = true
): Promise<{ success: boolean; message: string; nextPumpName?: string }> {
  const collectionName = pumpType === 'raw' ? 'pumps' : 'filteredPumps';
  const eventsCollection = pumpType === 'raw' ? 'events' : 'filteredEvents';
  const labelAr = pumpType === 'raw' ? 'العكرة' : 'المرشحة';
  const pumpsColPath = `stations/${selectedStationId}/${collectionName}`;

  let pumpsSnap;
  try {
    pumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, collectionName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, pumpsColPath);
  }
  if (pumpsSnap.empty) {
    return { success: false, message: `لا توجد طلمبات ${labelAr} مضافة بالمحطة` };
  }

  const allPumps = pumpsSnap.docs.map(d => ({ id: d.id, ...d.data() })) as Pump[];
  const validPumps = allPumps.filter(
    p => p.status !== 'maintenance' && p.status !== 'out_of_service'
  );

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
      const runSec = p.currentStart ? Math.max(0, (now.getTime() - p.currentStart) / 1000) : 0;
      const baseTotal = typeof p.totalSeconds === 'number' && p.totalSeconds >= 0 ? p.totalSeconds : 0;
      const pumpDocPath = `stations/${selectedStationId}/${collectionName}/${p.id}`;
      try {
        await updateDoc(doc(db, 'stations', selectedStationId, collectionName, p.id), {
          id: p.id,
          name: (p.name || 'طلمبة').slice(0, 120),
          status: 'stopped',
          totalSeconds: baseTotal + runSec,
          currentStart: null,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, pumpDocPath);
      }

      const evtId = uid();
      const evtDocPath = `stations/${selectedStationId}/${eventsCollection}/${evtId}`;
      try {
        await setDoc(doc(db, 'stations', selectedStationId, eventsCollection, evtId), {
          id: evtId,
          pumpId: p.id,
          pumpName: (p.name || 'طلمبة').slice(0, 120),
          type: 'stop',
          timestamp: now.getTime(),
          operator: 'تعديل وردية آلي (08:00 ص)',
          note: `إيقاف آلي بالتناوب اليومي لطلمبة ${labelAr} (دور كل 24 ساعة)`.slice(0, 500),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, evtDocPath);
      }
    }
  } else {
    nextPumpToRun = validPumps[0];
  }

  if (nextPumpToRun) {
    const nextPumpDocPath = `stations/${selectedStationId}/${collectionName}/${nextPumpToRun.id}`;
    const nextTotal =
      typeof nextPumpToRun.totalSeconds === 'number' && nextPumpToRun.totalSeconds >= 0
        ? nextPumpToRun.totalSeconds
        : 0;
    try {
      await updateDoc(doc(db, 'stations', selectedStationId, collectionName, nextPumpToRun.id), {
        id: nextPumpToRun.id,
        name: (nextPumpToRun.name || 'طلمبة').slice(0, 120),
        status: 'running',
        totalSeconds: nextTotal,
        currentStart: now.getTime(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, nextPumpDocPath);
    }

    const evtId = uid();
    const evtDocPath = `stations/${selectedStationId}/${eventsCollection}/${evtId}`;
    try {
      await setDoc(doc(db, 'stations', selectedStationId, eventsCollection, evtId), {
        id: evtId,
        pumpId: nextPumpToRun.id,
        pumpName: (nextPumpToRun.name || 'طلمبة').slice(0, 120),
        type: 'start',
        timestamp: now.getTime(),
        operator: 'تعديل وردية آلي (08:00 ص)',
        note: `تشغيل آلي بالتناوب اليومي لطلمبة ${labelAr} (دور كل 24 ساعة تبدأ 8:00 صباحاً)`.slice(0, 500),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, evtDocPath);
    }

    if (updateStationDoc) {
      const stationPath = `stations/${selectedStationId}`;
      const stationRef = doc(db, 'stations', selectedStationId);
      const { shiftDateStr } = getTodayShiftDateStr(now);
      const fieldToUpdate = pumpType === 'raw' ? 'lastRawRotationDate' : 'lastFilteredRotationDate';
      const tsField = pumpType === 'raw' ? 'lastRawRotationTimestamp' : 'lastFilteredRotationTimestamp';
      try {
        const stationSnap = await getDoc(stationRef);
        const stationData = stationSnap.exists() ? stationSnap.data() : {};
        const stationUpdate: Record<string, any> = {
          [fieldToUpdate]: shiftDateStr,
          [tsField]: now.getTime(),
        };
        if (typeof stationData?.id !== 'string' || !stationData.id) {
          stationUpdate.id = selectedStationId;
        }
        if (typeof stationData?.name !== 'string' || !stationData.name) {
          stationUpdate.name = stationData?.stationName || 'المحطة الرئيسية';
        }
        if (typeof stationData?.operator !== 'string') {
          stationUpdate.operator = '';
        }
        if (typeof stationData?.createdAt !== 'number') {
          stationUpdate.createdAt = now.getTime();
        }
        await updateDoc(stationRef, stationUpdate);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, stationPath);
      }
    }

    return {
      success: true,
      message: `تم التبديل بنجاح إلى ${nextPumpToRun.name}`,
      nextPumpName: nextPumpToRun.name,
    };
  }

  return { success: false, message: 'لم يتم التمكن من اختيار الطلمبة التالية' };
}
