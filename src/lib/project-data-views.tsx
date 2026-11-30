/**
 * 프로젝트별 "데이터 뷰" 레지스트리(클라이언트 쪽). 서버 쪽 짝은
 * src/lib/project-data.ts의 PROJECT_DATA_PROVIDERS — 같은 projectId로 맞춰 등록한다.
 */
import type { ComponentType } from "react";
import { CoupangDemandTables, CoupangListerDataView } from "@/components/project-data-views/CoupangListerDataView";
import { CdpIncidentsDataView } from "@/components/project-data-views/CdpIncidentsDataView";

export const PROJECT_DATA_VIEWS: Record<string, ComponentType<{ data: never }>> = {
  "coupang-lister": CoupangListerDataView as ComponentType<{ data: never }>,
  "cdp-session-manager": CdpIncidentsDataView as ComponentType<{ data: never }>,
};

/** 탭 맨 아래에 별도로 붙는 프로젝트별 표시 섹션. 데이터는 위 뷰와 같은 payload를 쓴다. */
export const PROJECT_EXTRA_SECTIONS: Record<string, { title: string; View: ComponentType<{ data: never }> }> = {
  "coupang-lister": {
    title: "카테고리 수요·소싱 후보 키워드",
    View: CoupangDemandTables as ComponentType<{ data: never }>,
  },
};
