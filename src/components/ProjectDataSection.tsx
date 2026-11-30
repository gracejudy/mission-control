"use client";

import { useState, useEffect, type ReactNode } from "react";
import { Database, Loader2 } from "lucide-react";
import { CollapsibleSection } from "./CollapsibleSection";
import { PROJECT_DATA_VIEWS, PROJECT_EXTRA_SECTIONS } from "@/lib/project-data-views";

interface ProjectDataSectionProps {
  projectId: string;
  /** 모든 프로젝트 공통 섹션. "최근 이슈"와 프로젝트별 표시 섹션 사이에 렌더링한다. */
  children?: ReactNode;
}

/** 프로젝트 탭의 섹션 배치: 최근 이슈 → children(공통 섹션) → 프로젝트별 표시 섹션.
 *  데이터는 한 번만 가져와 위아래 섹션이 같이 쓴다. 호출부는 key={projectId}를 줘야 한다
 *  (없으면 탭 전환 직후 이전 프로젝트의 payload가 새 뷰에 전달된다).
 *
 *  "최근 이슈" — 등록된 뷰가 있으면 fetch해서 보여주고,
 *  없으면 빈 상태로 접힌 채 표시한다("기본은 데이터 있는 섹션이 펼쳐져있고 없는 곳은 접힘"). */
export function ProjectDataSection({ projectId, children }: ProjectDataSectionProps) {
  const View = PROJECT_DATA_VIEWS[projectId];
  const [loaded, setLoaded] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [payload, setPayload] = useState<any>(null);

  useEffect(() => {
    if (!View) return;
    setLoaded(false);
    setPayload(null);
    fetch(`/api/project-data/${projectId}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => { setPayload(data); setLoaded(true); })
      .catch(() => { setPayload({ available: false, hasContent: false }); setLoaded(true); });
  }, [projectId, View]);

  const extra = PROJECT_EXTRA_SECTIONS[projectId];

  let issues: ReactNode;
  if (!View) {
    issues = (
      <CollapsibleSection title="최근 이슈" defaultOpen={false}>
        <p style={{ fontSize: "13px", color: "var(--text-primary)", lineHeight: 1.6, wordBreak: "keep-all" }}>
          이 프로젝트에는 아직 등록된 데이터 뷰가 없습니다.
        </p>
      </CollapsibleSection>
    );
  } else if (!loaded) {
    issues = (
      <div
        className="rounded-xl mb-4 flex items-center gap-2"
        style={{ border: "1px solid var(--border)", backgroundColor: "var(--card)", padding: "12px 16px" }}
      >
        <Loader2 className="animate-spin" style={{ width: "14px", height: "14px", color: "var(--text-secondary)" }} />
        <span style={{ fontSize: "13px", color: "var(--text-secondary)" }}>데이터 불러오는 중…</span>
      </div>
    );
  } else {
    issues = (
      <CollapsibleSection
        title="최근 이슈"
        defaultOpen={Boolean(payload?.hasContent)}
        badge={
          <span style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
            <Database style={{ width: "11px", height: "11px", display: "inline", marginRight: "3px" }} />
            {payload?.hasContent ? "수집됨" : "데이터 없음"}
          </span>
        }
      >
        <View data={payload} />
      </CollapsibleSection>
    );
  }

  return (
    <>
      {issues}
      {children}
      {extra && loaded && payload?.available && (
        <CollapsibleSection title={extra.title} defaultOpen={Boolean(payload.hasContent)}>
          <extra.View data={payload as never} />
        </CollapsibleSection>
      )}
    </>
  );
}
