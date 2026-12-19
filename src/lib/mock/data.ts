import type { RecorderLocation } from "@/types/contracts";
import { DEVICE_NAME } from "@/lib/config";
import { mockIllustratedFace } from "@/lib/mock/avatarIllustrations";

/** Seattle-ish hub for deterministic mock geography. */
export const MOCK_CENTER = { lat: 47.6062, lon: -122.3321 };

export interface MockPersonRecord {
  user: string;
  device: string;
  displayName: string;
  last: RecorderLocation;
  /** Full rolling 30-day points (sorted by tst). */
  history30d: RecorderLocation[];
}

const FEATURED_NAMES = [
  "José Müller",
  "Renée Dubois",
  "Sofía Alvarez",
] as const;

const EXTRA_FIRST = [
  "Avery",
  "Blake",
  "Casey",
  "Drew",
  "Ellis",
  "Finley",
  "Harper",
  "Kai",
  "Logan",
  "Morgan",
] as const;

const EXTRA_LAST = [
  "Rivera",
  "Chen",
  "Patel",
  "Nguyen",
  "Brooks",
  "Foster",
  "Hayes",
  "Wright",
  "Coleman",
  "Murphy",
] as const;

export const MOCK_PEOPLE_COUNT = 12;

function seededRandom(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function displayNameForIndex(i: number): string {
  if (i < FEATURED_NAMES.length) return FEATURED_NAMES[i]!;
  const fi = (i - FEATURED_NAMES.length) % EXTRA_FIRST.length;
  const li = (i * 3) % EXTRA_LAST.length;
  return `${EXTRA_FIRST[fi]} ${EXTRA_LAST[li]}`;
}

function userForIndex(i: number): string {
  return `friend${String(i + 1).padStart(2, "0")}`;
}

type Anchor = { lat: number; lon: number; label: string };

function anchorsForPerson(
  i: number,
  centerLat: number,
  centerLon: number,
): { home: Anchor; work: Anchor; gym: Anchor; cafe: Anchor } {
  const rand = seededRandom(i * 9973);
  const home: Anchor = {
    lat: centerLat + (rand() - 0.5) * 0.01,
    lon: centerLon + (rand() - 0.5) * 0.012,
    label: "Home",
  };
  const work: Anchor = {
    lat: centerLat + 0.035 + rand() * 0.01,
    lon: centerLon - 0.02 + rand() * 0.008,
    label: "Work",
  };
  const gym: Anchor = {
    lat: centerLat - 0.018 + rand() * 0.006,
    lon: centerLon + 0.028,
    label: "Gym",
  };
  const cafe: Anchor = {
    lat: centerLat + 0.008,
    lon: centerLon + 0.015,
    label: "Fulcrum Café",
  };
  return { home, work, gym, cafe };
}

function locAt(
  user: string,
  device: string,
  name: string,
  tst: number,
  lat: number,
  lon: number,
  addr?: string,
): RecorderLocation {
  return {
    _type: "location",
    tst,
    lat,
    lon,
    acc: 12,
    batt: 72,
    username: user,
    device,
    topic: `owntracks/${user}/${device}`,
    name,
    addr,
    isotst: new Date(tst * 1000).toISOString(),
  };
}

function dwellSegment(
  user: string,
  device: string,
  name: string,
  anchor: Anchor,
  startTst: number,
  durationS: number,
  seed: number,
  drift = false,
): RecorderLocation[] {
  const rand = seededRandom(seed);
  const points: RecorderLocation[] = [];
  let tst = startTst;
  const end = startTst + durationS;
  while (tst < end) {
    let lat = anchor.lat;
    let lon = anchor.lon;
    if (drift) {
      lat += (rand() - 0.5) * 0.00012;
      lon += (rand() - 0.5) * 0.00012;
    }
    points.push(
      locAt(
        user,
        device,
        name,
        tst,
        lat,
        lon,
        `${anchor.label} · Seattle, WA`,
      ),
    );
    tst += 240 + Math.floor(rand() * 360);
  }
  return points;
}

function travelSegment(
  user: string,
  device: string,
  name: string,
  from: Anchor,
  to: Anchor,
  startTst: number,
  durationS: number,
  seed: number,
): RecorderLocation[] {
  const rand = seededRandom(seed);
  const points: RecorderLocation[] = [];
  const steps = Math.max(4, Math.floor(durationS / 180));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const tst = startTst + Math.floor(t * durationS);
    const lat = from.lat + (to.lat - from.lat) * t + (rand() - 0.5) * 0.0004;
    const lon = from.lon + (to.lon - from.lon) * t + (rand() - 0.5) * 0.0004;
    points.push(locAt(user, device, name, tst, lat, lon));
  }
  return points;
}

/** One day: home (frequent), work (medium), gym (rare), optional A→B→A spike. */
function generateDayTrack(
  user: string,
  device: string,
  name: string,
  anchors: ReturnType<typeof anchorsForPerson>,
  dayStartTst: number,
  personIndex: number,
  dayOffset: number,
): RecorderLocation[] {
  const rand = seededRandom(personIndex * 1000 + dayOffset);
  const points: RecorderLocation[] = [];
  let tst = dayStartTst + 7 * 3600;

  const visits: Array<{ anchor: Anchor; dwell: number; weight: number }> = [
    { anchor: anchors.home, dwell: 3600 * 9, weight: 1 },
    { anchor: anchors.work, dwell: 3600 * 7, weight: 0.55 },
    { anchor: anchors.gym, dwell: 3600 * 1.2, weight: 0.18 },
    { anchor: anchors.cafe, dwell: 1800, weight: 0.25 },
  ];

  const driftClusterDay = dayOffset === 5;
  const abaDay = dayOffset === 12;

  for (const visit of visits) {
    if (rand() > visit.weight) continue;
    if (points.length) {
      const last = points[points.length - 1]!;
      points.push(
        ...travelSegment(
          user,
          device,
          name,
          { lat: last.lat, lon: last.lon, label: "trip" },
          visit.anchor,
          tst,
          900 + Math.floor(rand() * 1200),
          personIndex + dayOffset + tst,
        ),
      );
      tst += 1800;
    }
    points.push(
      ...dwellSegment(
        user,
        device,
        name,
        visit.anchor,
        tst,
        visit.dwell,
        personIndex + dayOffset + visit.anchor.label.length,
        driftClusterDay && visit.anchor.label === "Home",
      ),
    );
    tst += visit.dwell;
    if (
      dayOffset === 29 &&
      personIndex === 0 &&
      visit.anchor.label === "Home"
    ) {
      tst += 90 * 60;
    }
  }

  if (abaDay) {
    const spikeA = anchors.cafe;
    const spikeB = anchors.gym;
    points.push(
      ...travelSegment(
        user,
        device,
        name,
        anchors.home,
        spikeA,
        tst,
        600,
        9001,
      ),
    );
    tst += 700;
    points.push(
      ...dwellSegment(user, device, name, spikeA, tst, 1200, 9002, false),
    );
    tst += 1300;
    points.push(
      ...travelSegment(user, device, name, spikeA, spikeB, tst, 500, 9003),
    );
    tst += 600;
    points.push(
      ...dwellSegment(user, device, name, spikeB, tst, 900, 9004, false),
    );
    tst += 1000;
    points.push(
      ...travelSegment(user, device, name, spikeB, spikeA, tst, 480, 9005),
    );
    tst += 500;
    points.push(
      ...dwellSegment(user, device, name, spikeA, tst, 600, 9006, false),
    );
  }

  return points.filter((p) => p.tst < dayStartTst + 86_400);
}

function buildPerson(i: number): MockPersonRecord {
  const user = userForIndex(i);
  const device = DEVICE_NAME;
  const displayName = displayNameForIndex(i);
  const angle = (i / MOCK_PEOPLE_COUNT) * Math.PI * 2;
  const radius = 0.05 + (i % 4) * 0.015;
  const centerLat = MOCK_CENTER.lat + Math.sin(angle) * radius;
  const centerLon = MOCK_CENTER.lon + Math.cos(angle) * radius * 1.2;
  const anchors = anchorsForPerson(i, centerLat, centerLon);

  const now = Math.floor(Date.now() / 1000);
  const history30d: RecorderLocation[] = [];

  for (let d = 29; d >= 0; d--) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - d);
    const dayStartTst = Math.floor(day.getTime() / 1000);
    history30d.push(
      ...generateDayTrack(
        user,
        device,
        displayName,
        anchors,
        dayStartTst,
        i,
        d,
      ),
    );
  }

  history30d.sort((a, b) => a.tst - b.tst);

  const past = history30d.filter((p) => p.tst <= now);
  const lastPoint = past[past.length - 1];
  const staleSec = 90 + (i % 8) * 30;
  const face =
    i < 6 ? mockIllustratedFace(i) : undefined;
  const last: RecorderLocation = lastPoint
    ? {
        ...lastPoint,
        name: displayName,
        face,
        tst: Math.min(lastPoint.tst, now - staleSec),
        isotst: new Date((now - staleSec) * 1000).toISOString(),
      }
    : locAt(
        user,
        device,
        displayName,
        now - staleSec,
        anchors.home.lat,
        anchors.home.lon,
        "1420 Pine St, Seattle",
      );
  if (face) last.face = face;

  return { user, device, displayName, last, history30d };
}

let people: MockPersonRecord[] = buildAll();

function buildAll(): MockPersonRecord[] {
  const list: MockPersonRecord[] = [];
  for (let i = 0; i < MOCK_PEOPLE_COUNT; i++) {
    list.push(buildPerson(i));
  }
  return list;
}

export function resetMockData(): void {
  people = buildAll();
}

export function getMockPeopleRecords(): readonly MockPersonRecord[] {
  return people;
}

export function getMockPeopleList(): string[] {
  return people.map((p) => `${p.user}/${p.device}`);
}

export function getMockLastLocations(): RecorderLocation[] {
  return people.map((p) => ({ ...p.last }));
}

export function nudgeMockLastLocations(): RecorderLocation[] {
  for (const p of people) {
    const jitter = () => (Math.random() - 0.5) * 0.0008;
    const now = Math.floor(Date.now() / 1000);
    p.last = {
      ...p.last,
      lat: p.last.lat + jitter(),
      lon: p.last.lon + jitter(),
      tst: now - 20 - Math.floor(Math.random() * 120),
      isotst: new Date((now - 30) * 1000).toISOString(),
    };
  }
  return getMockLastLocations();
}

function parseBoundToTst(param: string): number {
  const localDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(param);
  if (localDate) {
    const y = Number(localDate[1]);
    const m = Number(localDate[2]);
    const d = Number(localDate[3]);
    return Math.floor(new Date(y, m - 1, d, 0, 0, 0, 0).getTime() / 1000);
  }
  const localDateTime =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(param);
  if (localDateTime) {
    const y = Number(localDateTime[1]);
    const m = Number(localDateTime[2]);
    const d = Number(localDateTime[3]);
    const hh = Number(localDateTime[4]);
    const mm = Number(localDateTime[5]);
    const ss = Number(localDateTime[6]);
    return Math.floor(new Date(y, m - 1, d, hh, mm, ss).getTime() / 1000);
  }
  const ms = Date.parse(param);
  if (Number.isNaN(ms)) return 0;
  return Math.floor(ms / 1000);
}

export function getMockLocationsInRange(
  user: string,
  device: string,
  from: string,
  to: string,
): RecorderLocation[] {
  const person = people.find((p) => p.user === user && p.device === device);
  if (!person) return [];
  const fromTst = parseBoundToTst(from);
  const toTst = parseBoundToTst(to);
  let out = person.history30d.filter(
    (p) => p.tst >= fromTst && p.tst <= toTst,
  );
  if (!out.length && toTst > fromTst) {
    out = person.history30d.filter(
      (p) => p.tst >= fromTst - 86_400 && p.tst <= toTst,
    );
  }
  if (!out.length) {
    out = person.history30d.filter((p) => p.tst <= toTst).slice(-500);
  }
  return out;
}

export function getMock30DayLocations(
  user: string,
  device: string,
): RecorderLocation[] {
  const person = people.find((p) => p.user === user && p.device === device);
  if (!person) return [];
  const now = Math.floor(Date.now() / 1000);
  const fromTst = now - 30 * 86_400;
  return person.history30d.filter((p) => p.tst >= fromTst && p.tst <= now);
}

/** Dense-building coordinate cluster for place-fix modal nearby list. */
export const MOCK_DENSE_BUILDING = {
  lat: 40.71284,
  lon: -74.00601,
} as const;