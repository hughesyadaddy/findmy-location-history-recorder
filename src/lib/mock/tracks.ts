import type { RecorderLocation } from "@/lib/api/types";
import { MAX_GAP_SECONDS } from "@/lib/track/filter";

const MOCK_ADDRESSES = [
  "123 Cedar St, Seattle, WA",
  "456 Market Ave, Portland, OR",
  "789 Lakeview Rd, Boise, ID",
  "22 Harbor Way, San Francisco, CA",
  "8 Union Pl, Austin, TX",
];

function seededRandom(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function generateMockTrack(
  user: string,
  device: string,
  name: string,
  centerLat: number,
  centerLon: number,
  fromTst: number,
  toTst: number,
  seed: number,
): RecorderLocation[] {
  const rand = seededRandom(seed);
  const points: RecorderLocation[] = [];
  let tst = fromTst;
  let lat = centerLat;
  let lon = centerLon;
  let mode: "stop" | "trip" = "stop";
  let modeUntil = fromTst + 3600 + rand() * 7200;

  const nowSec = Math.floor(Date.now() / 1000);
  const effectiveNow = Math.max(nowSec, fromTst + 9 * 3600);
  const endTst = Math.min(toTst, effectiveNow);

  while (tst < endTst) {
    if (tst > modeUntil) {
      mode = mode === "stop" ? "trip" : "stop";
      modeUntil = tst + (mode === "stop" ? 3600 + rand() * 14_000 : 900 + rand() * 3600);
    }

    if (mode === "stop") {
      lat += (rand() - 0.5) * 0.00015;
      lon += (rand() - 0.5) * 0.00015;
    } else {
      lat += (rand() - 0.3) * 0.004;
      lon += (rand() - 0.3) * 0.004;
    }

    const acc = rand() < 0.08 ? 120 + rand() * 80 : 8 + rand() * 35;
    const gap = Math.floor(180 + rand() * 420);
    if (rand() < 0.02) {
      tst += MAX_GAP_SECONDS + Math.floor(rand() * 3600);
    } else {
      tst += gap;
    }

    if (tst > endTst) break;

    points.push({
      _type: "location",
      tst,
      lat,
      lon,
      acc: Math.round(acc),
      batt: Math.round(40 + rand() * 55),
      username: user,
      device,
      topic: `owntracks/${user}/${device}`,
      name,
      addr:
        mode === "stop"
          ? MOCK_ADDRESSES[Math.floor(rand() * MOCK_ADDRESSES.length)]
          : undefined,
      isotst: new Date(tst * 1000).toISOString(),
    });
  }

  return points;
}