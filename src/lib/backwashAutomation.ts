import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { TreatmentUnit, Pump } from '../types';

export function isSpecialBackwashStation(stationName?: string | null): boolean {
  if (!stationName) return false;
  const name = stationName.trim();
  return name.includes('البياض') || name.includes('المندورة') || name.includes('النوايجة');
}

export function formatLastBackwashDateTime(
  lastBackwashTime?: string | null,
  lastMaintenance?: string | null,
  backwashEndTime?: string | null
): string {
  const val = lastBackwashTime || backwashEndTime;
  if (!val && !lastMaintenance) {
    return 'لم تغسل بعد';
  }
  if (!val && lastMaintenance) {
    return lastMaintenance;
  }
  if (val) {
    if (val.includes('/') || (val.includes('-') && val.length > 10)) {
      return val;
    }
    if (lastMaintenance) {
      return `${lastMaintenance} - ${val}`;
    }
    return val;
  }
  return 'لم تغسل بعد';
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export async function processBackwashAutomationForStation(selectedStationId: string) {
  if (!selectedStationId) return;
  const nowMs = Date.now();

  try {
    const stationSnap = await getDoc(doc(db, 'stations', selectedStationId));
    const stationName = stationSnap.exists() ? (stationSnap.data()?.name || '') : '';
    const isSpecialStation = isSpecialBackwashStation(stationName);

    const unitsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'treatmentUnits'));
    if (unitsSnap.empty) return;

    const units = unitsSnap.docs.map(d => ({ id: d.id, ...d.data() } as TreatmentUnit));
    const backwashingUnits = units.filter(u => u.status === 'backwashing' && u.backwashStartTimestamp);

    // Fetch wash pumps / blowers
    const washPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'washPumps'));
    let allEquip: Pump[] = [];
    if (washPumpsSnap.empty) {
      const seeds = ['طلمبة غسيل 1', 'طلمبة غسيل 2', 'بلاور 1', 'بلاور 2'];
      for (let idx = 0; idx < seeds.length; idx++) {
        const pId = uid();
        const pData: Pump = {
          id: pId,
          name: seeds[idx],
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: idx
        };
        await setDoc(doc(db, 'stations', selectedStationId, 'washPumps', pId), pData);
        allEquip.push(pData);
      }
    } else {
      allEquip = washPumpsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Pump));
    }

    if (backwashingUnits.length === 0) {
      // Ensure all wash pumps / blowers are stopped if no filter is currently backwashing
      for (const equip of allEquip) {
        if (equip.status === 'running') {
          const isBlower = equip.name.includes('بلاور') || equip.name.toLowerCase().includes('blower');
          const maxSec = isBlower ? 600 : 840;
          const rawRunSec = equip.currentStart ? (nowMs - equip.currentStart) / 1000 : maxSec;
          const runSec = Math.min(rawRunSec, maxSec);
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', equip.id), {
            status: 'stopped',
            totalSeconds: (equip.totalSeconds || 0) + runSec,
            currentStart: null
          });
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: equip.id,
            pumpName: equip.name,
            type: 'stop',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `إيقاف آلي لـ ${equip.name} لعدم وجود أي مرشح قيد الغسيل حالياً`
          });
        }
      }

      // For special stations (البياض، المندورة، النوايجة): Restart raw and filtered pumps when filter backwash completes / returns to service
      if (isSpecialStation) {
        // 1. Restart Raw Water Pumps
        const rawPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'pumps'));
        if (!rawPumpsSnap.empty) {
          const pausedRaw = rawPumpsSnap.docs.filter(d => d.data().wasPausedForBackwash === true);
          if (pausedRaw.length > 0) {
            for (const pDoc of pausedRaw) {
              await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pDoc.id), {
                status: 'running',
                currentStart: nowMs,
                wasPausedForBackwash: false
              });
              const evtId = uid();
              await setDoc(doc(db, 'stations', selectedStationId, 'events', evtId), {
                id: evtId,
                pumpId: pDoc.id,
                pumpName: pDoc.data().name,
                type: 'start',
                timestamp: nowMs,
                operator: 'آلي (إعادة الخدمة بعد الغسيل)',
                note: `إعادة تشغيل آلي لطلمبة العكرة بعد اكتمال الغسيل العكسي واستعادة الخدمة (خاص بمحطة ${stationName})`
              });
            }
          }
        }

        // 2. Restart Filtered Water Pumps
        const filteredPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'filteredPumps'));
        if (!filteredPumpsSnap.empty) {
          const pausedFiltered = filteredPumpsSnap.docs.filter(d => d.data().wasPausedForBackwash === true);
          if (pausedFiltered.length > 0) {
            for (const pDoc of pausedFiltered) {
              await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pDoc.id), {
                status: 'running',
                currentStart: nowMs,
                wasPausedForBackwash: false
              });
              const evtId = uid();
              await setDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', evtId), {
                id: evtId,
                pumpId: pDoc.id,
                pumpName: pDoc.data().name,
                type: 'start',
                timestamp: nowMs,
                operator: 'آلي (إعادة الخدمة بعد الغسيل)',
                note: `إعادة تشغيل آلي لطلمبة المرشحة بعد اكتمال الغسيل العكسي واستعادة الخدمة (خاص بمحطة ${stationName})`
              });
            }
          }
        }
      }

      return;
    }

    // Special stations (البياض، المندورة، النوايجة): Stop raw and filtered pumps while backwashing is active
    if (isSpecialStation) {
      // 1. Pause Raw Water Pumps
      const rawPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'pumps'));
      if (!rawPumpsSnap.empty) {
        for (const pDoc of rawPumpsSnap.docs) {
          const pData = pDoc.data() as Pump;
          if (pData.status === 'running') {
            const runSec = pData.currentStart ? (nowMs - pData.currentStart) / 1000 : 0;
            await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pDoc.id), {
              status: 'stopped',
              totalSeconds: (pData.totalSeconds || 0) + runSec,
              currentStart: null,
              wasPausedForBackwash: true
            });
            const evtId = uid();
            await setDoc(doc(db, 'stations', selectedStationId, 'events', evtId), {
              id: evtId,
              pumpId: pDoc.id,
              pumpName: pData.name,
              type: 'stop',
              timestamp: nowMs,
              operator: 'آلي (غسيل عكسي)',
              note: `إيقاف آلي لطلمبة العكرة أثناء عملية الغسيل العكسي للمرشح (خاص بمحطة ${stationName})`
            });
          }
        }
      }

      // 2. Pause Filtered Water Pumps
      const filteredPumpsSnap = await getDocs(collection(db, 'stations', selectedStationId, 'filteredPumps'));
      if (!filteredPumpsSnap.empty) {
        for (const pDoc of filteredPumpsSnap.docs) {
          const pData = pDoc.data() as Pump;
          if (pData.status === 'running') {
            const runSec = pData.currentStart ? (nowMs - pData.currentStart) / 1000 : 0;
            await updateDoc(doc(db, 'stations', selectedStationId, 'filteredPumps', pDoc.id), {
              status: 'stopped',
              totalSeconds: (pData.totalSeconds || 0) + runSec,
              currentStart: null,
              wasPausedForBackwash: true
            });
            const evtId = uid();
            await setDoc(doc(db, 'stations', selectedStationId, 'filteredEvents', evtId), {
              id: evtId,
              pumpId: pDoc.id,
              pumpName: pData.name,
              type: 'stop',
              timestamp: nowMs,
              operator: 'آلي (غسيل عكسي)',
              note: `إيقاف آلي لطلمبة المرشحة أثناء عملية الغسيل العكسي للمرشح (خاص بمحطة ${stationName})`
            });
          }
        }
      }
    }

    const blowers = allEquip.filter(p => p.name.includes('بلاور') || p.name.toLowerCase().includes('blower'));
    const washPumps = allEquip.filter(p => p.name.includes('غسيل') || p.name.toLowerCase().includes('wash'));

    blowers.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    washPumps.sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    for (const unit of backwashingUnits) {
      const elapsedMin = (nowMs - (unit.backwashStartTimestamp || nowMs)) / 60000;

      let assignedBlower = unit.backwashBlowerId ? blowers.find(b => b.id === unit.backwashBlowerId) : null;
      let assignedWashPump = unit.backwashWashPumpId ? washPumps.find(p => p.id === unit.backwashWashPumpId) : null;

      if (!assignedBlower || !assignedWashPump) {
        const previousWithBlower = units.filter(u => u.backwashBlowerId && u.id !== unit.id);
        previousWithBlower.sort((a, b) => (b.backwashStartTimestamp || 0) - (a.backwashStartTimestamp || 0));
        const lastBlowerId = previousWithBlower.length > 0 ? previousWithBlower[0].backwashBlowerId : null;

        const previousWithPump = units.filter(u => u.backwashWashPumpId && u.id !== unit.id);
        previousWithPump.sort((a, b) => (b.backwashStartTimestamp || 0) - (a.backwashStartTimestamp || 0));
        const lastPumpId = previousWithPump.length > 0 ? previousWithPump[0].backwashWashPumpId : null;

        if (blowers.length > 0) {
          if (lastBlowerId && blowers.length > 1) {
            const lastIdx = blowers.findIndex(b => b.id === lastBlowerId);
            assignedBlower = blowers[(lastIdx + 1) % blowers.length];
          } else {
            assignedBlower = blowers[0];
          }
        }

        if (washPumps.length > 0) {
          if (lastPumpId && washPumps.length > 1) {
            const lastIdx = washPumps.findIndex(p => p.id === lastPumpId);
            assignedWashPump = washPumps[(lastIdx + 1) % washPumps.length];
          } else {
            assignedWashPump = washPumps[0];
          }
        }

        if (assignedBlower || assignedWashPump) {
          await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', unit.id), {
            backwashBlowerId: assignedBlower?.id || null,
            backwashBlowerName: assignedBlower?.name || null,
            backwashWashPumpId: assignedWashPump?.id || null,
            backwashWashPumpName: assignedWashPump?.name || null,
          });
        }
      }

      // Phase 1: t = 0 to 6 min -> Blower ON (starts t=0, runs alone for 6 min), Wash Pump OFF
      if (elapsedMin < 6) {
        if (assignedBlower && assignedBlower.status !== 'running') {
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedBlower.id), {
            status: 'running',
            currentStart: nowMs
          });
          assignedBlower.status = 'running';
          assignedBlower.currentStart = nowMs;
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: assignedBlower.id,
            pumpName: assignedBlower.name,
            type: 'start',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `تشغيل آلي مع بدء غسيل المرشح (${unit.name}) - مرحلة 1: البلاور فقط لمدة 10 دقائق (0-6 دقائق منفرد)`
          });
        }
        if (assignedWashPump && assignedWashPump.status === 'running') {
          const runSec = assignedWashPump.currentStart ? (nowMs - assignedWashPump.currentStart) / 1000 : 0;
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedWashPump.id), {
            status: 'stopped',
            totalSeconds: (assignedWashPump.totalSeconds || 0) + runSec,
            currentStart: null
          });
          assignedWashPump.status = 'stopped';
        }
      }
      // Phase 2: t = 6 to 10 min -> Blower ON + Wash Pump ON (Overlap for 4 min, Blower total 10 min)
      else if (elapsedMin >= 6 && elapsedMin < 10) {
        if (assignedBlower && assignedBlower.status !== 'running') {
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedBlower.id), {
            status: 'running',
            currentStart: nowMs
          });
          assignedBlower.status = 'running';
        }
        if (assignedWashPump && assignedWashPump.status !== 'running') {
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedWashPump.id), {
            status: 'running',
            currentStart: nowMs
          });
          assignedWashPump.status = 'running';
          assignedWashPump.currentStart = nowMs;
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: assignedWashPump.id,
            pumpName: assignedWashPump.name,
            type: 'start',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `تشغيل آلي لطلمبة الغسيل عند الدقيقة 6 للمرشح (${unit.name}) - تعمل لمدة 14 دقيقة حتى الدقيقة 20`
          });
        }
      }
      // Phase 3: t = 10 to 20 min -> Blower OFF (stopped at t=10 min), Wash Pump ON (continues till t=20 min)
      else if (elapsedMin >= 10 && elapsedMin < 20) {
        if (assignedBlower && assignedBlower.status === 'running') {
          const runSec = assignedBlower.currentStart ? Math.min((nowMs - assignedBlower.currentStart) / 1000, 600) : 600;
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedBlower.id), {
            status: 'stopped',
            totalSeconds: (assignedBlower.totalSeconds || 0) + runSec,
            currentStart: null
          });
          assignedBlower.status = 'stopped';
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: assignedBlower.id,
            pumpName: assignedBlower.name,
            type: 'stop',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `إيقاف آلي للبلاور عند الدقيقة 10 من غسيل المرشح (${unit.name}) بعد اكتمال 10 دقائق تشغيل`
          });
        }
        if (assignedWashPump && assignedWashPump.status !== 'running') {
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedWashPump.id), {
            status: 'running',
            currentStart: nowMs
          });
          assignedWashPump.status = 'running';
        }
      }
      // Phase 4: t >= 20 min -> Wash Pump OFF (completed 14 min run), Filter -> Active (Loss of head resets to 0.3 m)
      else if (elapsedMin >= 20) {
        if (assignedBlower && assignedBlower.status === 'running') {
          const runSec = assignedBlower.currentStart ? Math.min((nowMs - assignedBlower.currentStart) / 1000, 600) : 600;
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedBlower.id), {
            status: 'stopped',
            totalSeconds: (assignedBlower.totalSeconds || 0) + runSec,
            currentStart: null
          });
          assignedBlower.status = 'stopped';
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: assignedBlower.id,
            pumpName: assignedBlower.name,
            type: 'stop',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `إيقاف آلي للبلاور عند انتهاء زمن غسيل المرشح (${unit.name})`
          });
        }
        if (assignedWashPump && assignedWashPump.status === 'running') {
          const runSec = assignedWashPump.currentStart ? Math.min((nowMs - assignedWashPump.currentStart) / 1000, 840) : 840;
          await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', assignedWashPump.id), {
            status: 'stopped',
            totalSeconds: (assignedWashPump.totalSeconds || 0) + runSec,
            currentStart: null
          });
          assignedWashPump.status = 'stopped';
          const evtId = uid();
          await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
            id: evtId,
            pumpId: assignedWashPump.id,
            pumpName: assignedWashPump.name,
            type: 'stop',
            timestamp: nowMs,
            operator: 'آلي (نظام الغسيل العكسي)',
            note: `إيقاف آلي لطلمبة الغسيل عند الدقيقة 20 بعد تشغيل 14 دقيقة واكتفاء المرشح (${unit.name})`
          });
        }

        // If no other filters are currently backwashing, ensure any remaining running equipment is stopped
        const otherBackwashingUnits = backwashingUnits.filter(u => u.id !== unit.id);
        if (otherBackwashingUnits.length === 0) {
          for (const equip of allEquip) {
            if (equip.status === 'running' && equip.id !== assignedBlower?.id && equip.id !== assignedWashPump?.id) {
              const isBlower = equip.name.includes('بلاور') || equip.name.toLowerCase().includes('blower');
              const maxSec = isBlower ? 600 : 840;
              const rawRunSec = equip.currentStart ? (nowMs - equip.currentStart) / 1000 : maxSec;
              const runSec = Math.min(rawRunSec, maxSec);
              await updateDoc(doc(db, 'stations', selectedStationId, 'washPumps', equip.id), {
                status: 'stopped',
                totalSeconds: (equip.totalSeconds || 0) + runSec,
                currentStart: null
              });
              const evtId = uid();
              await setDoc(doc(db, 'stations', selectedStationId, 'washEvents', evtId), {
                id: evtId,
                pumpId: equip.id,
                pumpName: equip.name,
                type: 'stop',
                timestamp: nowMs,
                operator: 'آلي (نظام الغسيل العكسي)',
                note: `إيقاف آلي لـ ${equip.name} مع انقضاء زمن غسيل المرشح (${unit.name})`
              });
            }
          }
        }

        const dateStr = new Date(nowMs).toLocaleDateString('ar-EG');
        const timeStr = new Date(nowMs).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
        const nowStr = `${dateStr} - ${timeStr}`;
        await updateDoc(doc(db, 'stations', selectedStationId, 'treatmentUnits', unit.id), {
          status: 'active',
          activeStartTimestamp: nowMs,
          lossOfHead: null, // resets dynamic loss of head back to 0.3 m
          backwashBlowerId: null,
          backwashBlowerName: null,
          backwashWashPumpId: null,
          backwashWashPumpName: null,
          lastMaintenance: dateStr,
          lastBackwashTime: nowStr,
          backwashCount: (unit.backwashCount || 0) + 1,
          backwashNotes: (unit.backwashNotes ? unit.backwashNotes + ' | ' : '') + `اكتمال الغسيل التلقائي بنجاح (10 د بلاور + 14 د طلمبة غسيل) باستخدام (${assignedBlower?.name || 'بلاور'} و ${assignedWashPump?.name || 'طلمبة غسيل'}) وإعادة فقد الضغط لـ 0.3 م`
        });

        (window as any).logUserActivity?.('update', 'وحدات المعالجة', `تحويل تلقائي للمرشح (${unit.name}) من غسيل إلى نشط بعد الانتهاء من أزمنة التشغيل وإعادة فقد الضغط لـ 0.3 م`);
      }
    }
  } catch (err) {
    console.error("Error in processBackwashAutomationForStation:", err);
  }
}
