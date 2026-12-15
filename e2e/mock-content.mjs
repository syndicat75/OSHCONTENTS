/**
 * OpenAI 모의 서버용 3단계 응답(포스터·카드뉴스·게시글). 입력에 [수정 지시]가 있으면 현재 문구를 고친 결과를 돌려준다.
 */

/** 입력의 [현재 문구(JSON)] 한 줄 */
function currentJson(input) {
  const m = /\[현재 문구\(JSON\)\]\n(.+)/.exec(input);
  try {
    return m ? JSON.parse(m[1]) : null;
  } catch {
    return null;
  }
}
const edited = (input) => /\[수정 지시\]/.test(input);

export function posterCopy(input) {
  const cur = currentJson(input);
  if (cur && edited(input)) return { ...cur, slogan: "AI가 고친 슬로건", rules: cur.rules.slice(0, 3) };
  return {
    title: "올라갈 때도 내려올 때도 3점 지지",
    subtitle: "믹서트럭 상부 작업 추락 예방",
    slogan: "잠깐의 확인이 생명을 지킵니다",
    rules: ["작업 전 발판·손잡이 상태 확인", "3점 지지 유지", "젖은 발판 사용 금지", "공구는 올려서 전달"],
    causes: ["젖은 발판", "한 손 이동"],
    body: "하차 중 추락 사고가 반복되고 있습니다.",
    imagePrompt: "a worker climbing down a concrete mixer truck ladder holding with both hands",
  };
}

export function cardPages(input) {
  const roles = [...(/\[페이지 구성\(role 순서\)\] (.+)/.exec(input)?.[1] ?? "").matchAll(/\d+\.([a-z]+)\(/g)].map((m) => m[1]);
  return {
    pages: (roles.length ? roles : ["cover", "rules", "closing"]).map((role, i) => ({
      role,
      title: `${i + 1}쪽 제목`,
      body: `${i + 1}쪽 본문 내용`,
      bullets: role === "rules" ? ["3점 지지", "발판 확인"] : [],
      imagePrompt: `scene ${i + 1}`,
    })),
  };
}

export function cardPage(input) {
  const cur = currentJson(input);
  const m = /(\d+)번째 페이지\(role=([a-z]+)\)/.exec(input);
  const idx = Number(m?.[1] ?? 1) - 1;
  return {
    page: { ...(cur?.[idx] ?? {}), role: m?.[2] ?? "custom", title: edited(input) ? "AI가 고친 페이지 제목" : "다시 쓴 페이지 제목", body: "다시 쓴 본문", bullets: ["새 항목"], imagePrompt: "new scene" },
  };
}

export function publishingPost(input) {
  const n = Number(/이 순서·개수\((\d+)개\)/.exec(input)?.[1] ?? 0);
  const cur = currentJson(input);
  if (cur && edited(input)) return { ...cur, intro: "AI가 고친 도입 문구" };
  return {
    title: "[안전보건] 믹서트럭 하차, 3점 지지가 생명을 지킵니다",
    thumbnailText: "내려올 때도 3점 지지",
    intro: "믹서트럭 상부 작업 후 하차하다 추락하는 사고가 반복되고 있습니다.",
    background: "현장 근로자 교육을 위해 제작했습니다.",
    caseSummary: "발판에서 미끄러져 추락한 사례를 재구성했습니다.",
    causes: ["젖은 발판", "한 손 이동"],
    hazards: ["추락", "미끄러짐"],
    laws: [{ name: "산업안전보건기준에 관한 규칙", article: "제42조", note: "추락 방지" }],
    preventions: ["발판 미끄럼 방지", "3점 지지 교육"],
    rules: ["3점 지지", "발판 확인"],
    closing: "오늘도 안전한 하루 되세요.",
    hashtags: ["안전보건", "추락예방"],
    altTexts: Array.from({ length: n }, (_, i) => `이미지 ${i + 1} 설명`),
    seoTitle: "믹서트럭 하차 추락 예방 3점 지지",
    seoDescription: "믹서트럭 하차 시 3점 지지로 추락을 예방하는 방법",
  };
}

export const CONTENT_RESPONSES = { poster_copy: posterCopy, cardnews_copy: cardPages, cardnews_page: cardPage, publishing_post: publishingPost };
