import type { RecorderLocation } from "@/lib/api/types";
import { DEVICE_NAME } from "@/lib/config";
import { generateFaceBase64 } from "@/lib/mock/avatar";
import { mockFullName, mockUserAlias } from "@/lib/mock/names";
import { generateMockTrack } from "@/lib/mock/tracks";
import { format } from "date-fns";
import { parseRecorderBoundParam } from "@/lib/history/recorderTimeParam";

const PEOPLE_COUNT = 50;

/** Seattle-ish spread for mock map */
const CENTER = { lat: 47.6062, lon: -122.3321 };

export interface MockPerson {
  user: string;
  device: string;
  name: string;
  last: RecorderLocation;
  history: Map<string, RecorderLocation[]>;
}

function dayKey(d: Date): string {
  return format(d, "yyyy-MM-dd");
}

function parseDayParam(day: string, end = false): number {
  const d = new Date(`${day}T00:00:00`);
  if (end) {
    d.setHours(23, 59, 59, 999);
  } else {
    d.setHours(0, 0, 0, 0);
  }
  return Math.floor(d.getTime() / 1000);
}

function buildPeople(): MockPerson[] {
  const people: MockPerson[] = [];
  const now = Math.floor(Date.now() / 1000);

  for (let i = 0; i < PEOPLE_COUNT; i++) {
    const user = mockUserAlias(i);
    const device = DEVICE_NAME;
    const name = mockFullName(i);
    const angle = (i / PEOPLE_COUNT) * Math.PI * 2;
    const radius = 0.08 + (i % 5) * 0.02;
    const lat = CENTER.lat + Math.sin(angle) * radius;
    const lon = CENTER.lon + Math.cos(angle) * radius * 1.3;

    const history = new Map<string, RecorderLocation[]>();
    for (let d = 0; d < 8; d++) {
      const day = new Date();
      day.setDate(day.getDate() - d);
      day.setHours(0, 0, 0, 0);
      const fromTst = Math.floor(day.getTime() / 1000);
      const end = new Date(day);
      end.setHours(23, 59, 59, 0);
      const toTst = Math.floor(end.getTime() / 1000);
      history.set(
        dayKey(day),
        generateMockTrack(user, device, name, lat, lon, fromTst, toTst, i * 1000 + d),
      );
    }

    const todayKey = dayKey(new Date());
    const todayTrack = history.get(todayKey) ?? [];
    const staleSec = 120 + (i % 12) * 45;
    const pastPoints = todayTrack.filter((p) => p.tst <= now);
    const lastPoint = pastPoints[pastPoints.length - 1];

    let last: RecorderLocation;
    if (lastPoint) {
      last = {
        ...lastPoint,
        name,
        tst: Math.min(lastPoint.tst, now - staleSec),
        isotst: new Date((now - staleSec) * 1000).toISOString(),
      };
    } else {
      last = {
        _type: "location",
        tst: now - staleSec,
        lat,
        lon,
        acc: 15,
        batt: 88,
        username: user,
        device,
        topic: `owntracks/${user}/${device}`,
        name,
        addr: "123 Cedar St, Seattle, WA",
        isotst: new Date((now - staleSec) * 1000).toISOString(),
      };
    }

    people.push({ user, device, name, last, history });
  }

  return people;
}

let people = buildPeople();

function applyFaces(): void {
  if (typeof document === "undefined") return;
  for (const p of people) {
    const face = generateFaceBase64(p.name);
    p.last = { ...p.last, face };
    for (const [, track] of p.history) {
      for (const point of track) {
        point.name = p.name;
        point.face = face;
      }
    }
  }
}

export function resetMockStore(): void {
  people = buildPeople();
  applyFaces();
}

export function getMockPeople(): MockPerson[] {
  return people;
}

export function getMockLast(): RecorderLocation[] {
  return people.map((p) => ({ ...p.last }));
}

export function nudgeMockPositions(): RecorderLocation[] {
  for (const p of people) {
    const jitter = () => (Math.random() - 0.5) * 0.0008;
    const now = Math.floor(Date.now() / 1000);
    p.last = {
      ...p.last,
      lat: p.last.lat + jitter(),
      lon: p.last.lon + jitter(),
      tst: now - 30 - Math.floor(Math.random() * 240),
      isotst: new Date((now - 60) * 1000).toISOString(),
    };
  }
  return getMockLast();
}

export function getMockLocations(
  user: string,
  device: string,
  from?: string,
  to?: string,
): RecorderLocation[] {
  const person = people.find((p) => p.user === user && p.device === device);
  if (!person) return [];

  const fromTst = from
    ? parseRecorderBoundParam(from)
    : parseDayParam(dayKey(new Date()));
  const toTstExclusive = to
    ? parseRecorderBoundParam(to)
    : parseDayParam(dayKey(new Date()), true) + 1;

  const merged: RecorderLocation[] = [];
  for (const points of person.history.values()) {
    merged.push(...points);
  }

  const uniq = merged
    .filter((p) => p.tst >= fromTst && p.tst < toTstExclusive)
    .sort((a, b) => a.tst - b.tst);

  if (uniq.length) return uniq;

  const todayKey = dayKey(new Date());
  const today = person.history.get(todayKey);
  if (today?.length) return today;

  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const fromGen = Math.floor(day.getTime() / 1000);
  const end = new Date(day);
  end.setHours(23, 59, 59, 0);
  const toGen = Math.floor(end.getTime() / 1000);
  return generateMockTrack(
    person.user,
    person.device,
    person.name,
    person.last.lat,
    person.last.lon,
    fromGen,
    toGen,
    42,
  );
}