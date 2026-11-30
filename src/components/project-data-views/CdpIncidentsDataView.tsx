"use client";

// OWNER: cdp-session-manager — 데이터는 src/lib/cdp-incidents-data.ts 경유. Introduced 2026-11-30.
import type { CdpIncidentsData } from "@/lib/cdp-incidents-data";

const kst = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
// 글자 스타일은 백로그 탭(BacklogBoard.tsx의 항목 행)과 맞춘다.
const body = { fontSize: "13px", color: "var(--text-primary)", lineHeight: 1.6, wordBreak: "keep-all" } as const;
const muted = { fontSize: "11px", color: "var(--text-secondary)" } as const;
const pathPill = {
  fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--accent)",
  backgroundColor: "var(--card-elevated)", padding: "2px 6px", borderRadius: "4px", wordBreak: "break-all",
} as const;

export function CdpIncidentsDataView({ data }: { data: CdpIncidentsData & { error?: string } }) {
  if (!data.available) {
    return (
      <p style={{ fontSize: "0.8rem", color: "var(--error)" }}>
        사고 원장을 읽지 못했습니다{data.error ? `: ${data.error}` : ""}
      </p>
    );
  }
  return (
    <div>
      <p style={{ ...muted, marginBottom: "0.5rem" }}>
        미해결 {data.unresolvedTotal}건 중 최근 {data.incidents.length}건 (state/incidents.json
        {data.updatedAt ? ` · 갱신 ${kst(data.updatedAt)}` : ""})
      </p>
      {data.incidents.map((i) => (
        <div
          key={i.incidentId}
          style={{
            border: "1px solid var(--border)", backgroundColor: "var(--card)",
            borderRadius: "10px", padding: "14px 18px", marginBottom: "10px",
          }}
        >
          <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--text-primary)", wordBreak: "keep-all" }}>
            {i.details?.title ?? i.incidentId}
          </h3>
          <div style={{ ...body, marginTop: "6px" }}>
            {i.scope} · {i.issueType} · {i.occurrences}회
            {i.details?.status != null ? ` · HTTP ${i.details.status}` : ""}
          </div>
          {i.details?.hint && <div style={body}>{i.details.hint}</div>}
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginTop: "6px" }}>
            {i.details?.runbookLink && <span style={pathPill}>→ {i.details.runbookLink}</span>}
            <span style={muted}>발생 {kst(i.occurredAt)} · 마지막 관측 {kst(i.lastSeenAt)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
