export type RangePreset =
  | "today"
  | "yesterday"
  | "last7"
  | "custom"
  | "customSpan";

export {
  presetHistoryRange,
  filterLocationsToRange,
  historyRangeFromParam,
  type HistoryLocalRange,
} from "@/lib/history/localHistoryRange";
export { toRecorderUtcParam } from "@/lib/history/recorderTimeParam";