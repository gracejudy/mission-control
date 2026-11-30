"use client";

import { useState, useEffect } from "react";
import { BacklogProjectCard } from "./BacklogBoard";
import { CollapsibleSection } from "./CollapsibleSection";
import type { BacklogData } from "@/lib/backlog";

const message = { fontSize: "13px", color: "var(--text-primary)", lineHeight: 1.6, wordBreak: "keep-all" } as const;

/** 프로젝트 탭의 "백로그" 섹션 — 백로그 탭과 같은 /api/backlog와 카드를 쓴다.
 *  backlog.md 섹션 이름이 프로젝트 라벨과 같거나 "라벨 (설명)"이면 같은 프로젝트로 본다.
 *  호출부는 key={projectId}를 줘야 한다. */
export function ProjectBacklogSection({ projectLabel }: { projectLabel: string }) {
  const [data, setData] = useState<BacklogData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/backlog", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || json.error) throw new Error(json.error ?? "불러오기 실패");
        setData(json as BacklogData);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "불러오기 실패"));
  }, []);

  const label = projectLabel.toLowerCase();
  const sections = data?.summary.projects.filter((p) => {
    const name = p.name.toLowerCase();
    return name === label || name.startsWith(`${label} (`);
  }) ?? [];
  const openCount = sections.reduce((sum, p) => sum + p.open, 0);

  return (
    <CollapsibleSection
      // 로딩이 끝난 뒤 항목이 있으면 펼친 상태로 다시 마운트한다.
      key={data ? "loaded" : "loading"}
      title="백로그"
      defaultOpen={openCount > 0 || Boolean(error)}
      badge={
        data && <span style={{ fontSize: "11px", color: "var(--text-secondary)" }}>{openCount}건</span>
      }
    >
      {error ? (
        <p style={{ ...message, color: "var(--error)" }}>백로그를 읽지 못했습니다: {error}</p>
      ) : !data ? (
        <p style={message}>불러오는 중…</p>
      ) : sections.length === 0 ? (
        <p style={message}>backlog.md에 이 프로젝트의 섹션이 없습니다.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {sections.map((project) => (
            <BacklogProjectCard
              key={project.name}
              project={project}
              items={data.detail.items.filter((item) => item.project === project.name)}
            />
          ))}
        </div>
      )}
    </CollapsibleSection>
  );
}
