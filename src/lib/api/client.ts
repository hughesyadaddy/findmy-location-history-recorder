import type { RecorderClient } from "@/lib/api/recorder";
import { liveRecorderClient } from "@/lib/api/recorder";
import {
  getMockLast,
  getMockLocations,
  getMockPeople,
} from "@/lib/mock/store";

export const mockRecorderClient: RecorderClient = {
  async listUsers() {
    return getMockPeople().map((p) => p.user);
  },
  async fetchLast() {
    return getMockLast();
  },
  async fetchLocations(params) {
    return getMockLocations(params.user, params.device, params.from, params.to);
  },
};

export function getRecorderClient(mock: boolean): RecorderClient {
  return mock ? mockRecorderClient : liveRecorderClient;
}