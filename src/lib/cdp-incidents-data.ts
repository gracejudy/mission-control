// OWNER: cdp-session-manager (/Users/judy/dev/cdp-session-manager). Introduced 2026-11-30.
// state/incidents.json(사고 원장)을 읽기 전용으로만 읽는다. 상태를 쓰거나 점검을 실행하지 않는다.
// Consumer: src/components/project-data-views/CdpIncidentsDataView.tsx
import fs from "fs";
import path from "path";

const LEDGER_FILE = path.join(
  process.env.CDP_SESSION_MANAGER_DIR || path.join(process.env.HOME || "", "dev/cdp-session-manager"),
  "state/incidents.json"
);
const MAX_ITEMS = 3;

export interface CdpIncident {
  incidentId: string;
  scope: string;
  issueType: string;
  occurredAt: string;
  lastSeenAt: string;
  occurrences: number;
  details?: { title?: string; hint?: string; status?: number | null; runbookLink?: string | null };
}

export interface CdpIncidentsData {
  available: boolean;
  hasContent: boolean;
  updatedAt: string | null;
  unresolvedTotal: number;
  incidents: CdpIncident[];
  [key: string]: unknown;
}

export function getCdpIncidentsData(): CdpIncidentsData {
  // 파일이 없거나 깨졌으면 throw → API가 에러로 응답한다("미해결 0건"으로 보이면 안 된다).
  const ledger = JSON.parse(fs.readFileSync(LEDGER_FILE, "utf-8"));
  if (!Array.isArray(ledger.incidents)) throw new Error("incidents.json 형식이 예상과 다릅니다");
  const unresolved = (ledger.incidents as (CdpIncident & { resolved: boolean })[])
    .filter((i) => i.resolved === false)
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  return {
    available: true,
    // 0건이어도 섹션을 펼쳐 "미해결 없음"을 보여준다.
    hasContent: true,
    updatedAt: ledger.updatedAt ?? null,
    unresolvedTotal: unresolved.length,
    incidents: unresolved.slice(0, MAX_ITEMS),
  };
}
