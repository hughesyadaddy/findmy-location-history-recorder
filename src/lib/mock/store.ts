import type { RecorderLocation } from "@/lib/api/types";
import { DEVICE_NAME } from "@/lib/config";
import { generateFaceBase64 } from "@/lib/mock/avatar";
import { mockFullName, mockUserAlias } from "@/lib/mock/names";
import { generateMockTrack } from "@/lib/mock/tracks";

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
  return d.toISOString().slice(0, 10);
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
      day.setUTCDate(day.getUTCDate() - d);
      day.setUTCHours(0, 0, 0, 0);
      const fromTst = Math.floor(day.getTime() / 1000);
      const to = new Date(day);
      to.setUTCHours(23, 59, 59, 0);
      const toTst = Math.floor(to.getTime() / 1000);
      history.set(
        dayKey(day),
        generateMockTrack(user, device, name, lat, lon, fromTst, toTst, i * 1000 + d),
      );
    }

    const todayTrack = history.get(dayKey(new Date())) ?? [];
    const lastPoint = todayTrack[todayTrack.length - 1];
    const face = generateFaceBase64(name);
    const last: RecorderLocation = lastPoint
      ? { ...lastPoint, name, face }
      : {
          _type: "location",
          tst: now - 300,
          lat,
          lon,
          acc: 15,
          batt: 88,
          username: user,
          device,
          topic: `owntracks/${user}/${device}`,
          name,
          face,
          addr: "123 Cedar St, Seattle, WA",
          isotst: new Date((now - 300) * 1000).toISOString(),
        };

    people.push({ user, device, name, last, history });
  }

  return people;
}

let people = buildPeople();

export function resetMockStore(): void {
  people = buildPeople();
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
    p.last = {
      ...p.last,
      lat: p.last.lat + jitter(),
      lon: p.last.lon + jitter(),
      tst: Math.floor(Date.now() / 1000),
      isotst: new Date().toISOString(),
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

  const fromDate = from ? new Date(from) : new Date();
  if (!from) fromDate.setUTCHours(0, 0, 0, 0);
  const toDate = to ? new Date(to) : new Date(fromDate);
  if (!to) {
    toDate.setUTCHours(23, 59, 59, 999);
  }

  const out: RecorderLocation[] = [];
  const cursor = new Date(fromDate);
  cursor.setUTCHours(0, 0, 0, 0);
  const end = new Date(toDate);
  end.setUTCHours(23, 59, 59, 999);

  while (cursor <= end) {
    const key = dayKey(cursor);
    const day = person.history.get(key);
    if (day) {
      const fromTst = Math.floor(fromDate.getTime() / 1000);
      const toTst = Math.floor(toDate.getTime() / 1000);
      out.push(
        ...day.filter((p) => p.tst >= fromTst && p.tst <= toTst),
      );
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return out.sort((a, b) => a.tst - b.tst);
}