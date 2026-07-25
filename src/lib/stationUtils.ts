export function cleanStationName(str: string): string {
  if (!str) return '';
  return str
    .replace(/[أإآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, '')
    .trim();
}

export function isMahallaAbuAliStation(stationName?: string | null): boolean {
  if (!stationName) return false;
  const clean = cleanStationName(stationName);
  return clean.includes(cleanStationName('محلة ابوعلي')) || clean.includes(cleanStationName('ابوعلي'));
}

export function isExcludedFromPumpRotation(stationName?: string | null): boolean {
  if (!stationName) return false;
  const clean = cleanStationName(stationName);
  const isMahalla = clean.includes(cleanStationName('محلة ابوعلي')) || clean.includes(cleanStationName('ابوعلي'));
  const isKashla = clean.includes(cleanStationName('الكشلة')) || clean.includes(cleanStationName('كشلة'));
  return isMahalla || isKashla;
}

