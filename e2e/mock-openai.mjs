/**
 * E2E 전용 OpenAI API 모의 서버 (실제 과금·외부 전송 없음).
 * 앱은 OPENAI_BASE_URL 환경변수로 이 서버를 바라본다. 운영 환경에서는 사용하지 않는다.
 *  - POST /v1/responses           : JSON Schema 이름(source_analysis / webtoon_story / 3단계 콘텐츠(mock-content.mjs) / 기타)에 맞는 응답
 *  - GET  /v1/models              : 모델 목록(키 test-key만 허용)
 *  - POST /v1/chat/completions    : Chat Completions 방식(같은 응답 내용, 스키마 이름은 response_format 또는 지시문에서 추출)
 *  - POST /v1/images/generations  : 파란색 PNG
 *  - POST /v1/images/edits        : 마스크가 있으면 빨간색(부분 수정), 없으면 초록색(참조 기반 생성)
 *  - GET  /v1/organization/costs  : 관리자 키 Costs API(6단계 실제 비용 카드) — 1.25 + 0.5 USD
 */
import http from "node:http";
import { createRequire } from "node:module";
import { CONTENT_RESPONSES } from "./mock-content.mjs";
import { SAFETY_RESPONSES } from "./mock-safety.mjs";
import { EDU_RESPONSES } from "./mock-edu.mjs";
const sharp = createRequire(import.meta.url)("sharp");

export const COLORS = { generate: [0, 0, 255], reference: [0, 160, 0], edit: [255, 0, 0] };

async function png(size, [r, g, b]) {
  const [w, h] = String(size || "1024x1024").split("x").map(Number);
  return sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
}

function responseBody(model, text) {
  return {
    id: `resp_mock_${Date.now()}`,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model,
    output: [{ type: "message", id: "msg_mock", status: "completed", role: "assistant", content: [{ type: "output_text", text, annotations: [] }] }],
    usage: { input_tokens: 1200, output_tokens: 800, total_tokens: 2000, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
  };
}

function outputFor(schema, input) {
  return (
          schema === "source_analysis"
            ? { summary: "출하장에서 믹서트럭 후진 중 근로자A가 협착될 뻔한 아차사고.", hazards: ["후진 차량 사각지대"], causes: ["유도자 미배치"], preventions: ["유도자 배치", "후방 카메라 점검"], keyMessage: "후진은 유도자와 함께", unverified: ["(자료 미확인) 경보음 작동 여부"] }
            : schema === "webtoon_story"
              ? storyFor(input)
              : CONTENT_RESPONSES[schema]
                ? CONTENT_RESPONSES[schema](input)
                : SAFETY_RESPONSES[schema]
                  ? SAFETY_RESPONSES[schema](input)
                  : EDU_RESPONSES[schema]
                    ? EDU_RESPONSES[schema](input)
                    : null
  );
}

function storyFor(input) {
  const n = Number(/\[컷 수\] (\d+)/.exec(input)?.[1] ?? 3);
  const name = /\[캐릭터\]\n- ([^(\n]+?) \(/.exec(input)?.[1]?.trim() ?? "김안전";
  const bg = /\[배경 목록\] ([^,\n]+)/.exec(input)?.[1]?.trim() ?? "";
  return {
    title: "믹서트럭 후진, 3초의 방심",
    logline: "유도자 없이 후진하던 믹서트럭 뒤에 근로자가 서 있었다.",
    synopsis: "출하장에서 믹서트럭이 후진하는 순간, 사각지대에 있던 근로자가 위험에 처한다. 반장이 이를 발견해 작업을 멈추고 유도자 배치의 중요성을 강조한다.",
    lesson: "후진 작업에는 반드시 유도자를 배치하고 사각지대에 들어가지 않는다.",
    safetyPoints: ["후진 시 유도자 배치", "사각지대 접근 금지", "경보음 확인"],
    panels: Array.from({ length: n }, (_, i) => ({
      scene: `${i + 1}번째 장면: 레미콘 출하장에서 믹서트럭이 후진한다`,
      action: i === 0 ? "근로자가 트럭 뒤에서 호스를 정리한다" : "반장이 손을 들어 정지 신호를 보낸다",
      camera: ["wide", "medium", "closeup"][i % 3],
      characters: [name],
      background: bg,
      dialogue: i === n - 1 ? [{ speaker: name, text: "후진할 땐 유도자부터!" }] : [{ speaker: name, text: `멈춰! (${i + 1})` }],
      caption: i === 0 ? "어느 날 아침, 출하장" : "",
    })),
  };
}

export function startMockOpenAI(port = 3199) {
  const log = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (status, obj) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    try {
      if (req.method === "POST" && req.url === "/v1/responses") {
        const j = JSON.parse(body.toString("utf8"));
        const schema = j.text?.format?.name ?? null;
        // 이미지 포함 입력(배열): 글자는 이어 붙이고 이미지 수는 표시만
        const input = Array.isArray(j.input)
          ? j.input.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).map((c) => (c.type === "input_text" ? c.text : c.type === "input_image" ? "[input_image]" : "")).join("\n")
          : String(j.input);
        const images = Array.isArray(j.input) ? j.input.flatMap((m) => m.content ?? []).filter((c) => c.type === "input_image").length : 0;
        log.push({ path: req.url, schema, input, images });
        const out = outputFor(schema, input);
        return send(200, responseBody(j.model, out ? JSON.stringify(out) : "연결 성공"));
      }
      if (req.method === "GET" && req.url === "/v1/models") {
        log.push({ path: req.url, auth: req.headers.authorization ? "set" : "none" });
        if (req.headers.authorization !== "Bearer test-key" && !process.env.MOCK_ANY_KEY) return send(401, { error: { message: "mock: invalid api key" } });
        return send(200, { object: "list", data: [["mock-text-1", "text"], ["mock-image-1", "image"]].map(([id, out]) => ({ id, object: "model", created: 0, owned_by: "mock", input_modalities: ["text"], output_modalities: [out] })) });
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        const j = JSON.parse(body.toString("utf8"));
        const msgs = Array.isArray(j.messages) ? j.messages : [];
        const system = msgs.filter((m) => m.role === "system").map((m) => String(m.content)).join("\n");
        const parts = msgs.filter((m) => m.role === "user").flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: "text", text: String(m.content) }]));
        const input = parts.map((c) => (c.type === "text" ? c.text : c.type === "image_url" ? "[input_image]" : "")).join("\n");
        const images = parts.filter((c) => c.type === "image_url").length;
        const format = j.response_format?.type ?? "none";
        // json_schema: 응답 형식의 이름, 그 외: 지시문에 덧붙인 스키마 이름
        const schema = j.response_format?.json_schema?.name ?? /JSON 스키마\("([\w-]+)"\)/.exec(system)?.[1] ?? null;
        log.push({ path: req.url, schema, format, input, images, maxTokens: j.max_tokens });
        const out = outputFor(schema, input);
        // 지시문만(prompt) 방식은 코드 블록으로 감싸 돌려줘 앱의 제거 처리를 검증
        const text = out ? (format === "none" ? "```json\n" + JSON.stringify(out) + "\n```" : JSON.stringify(out)) : "연결 성공";
        return send(200, {
          id: `chatcmpl_mock_${Date.now()}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: j.model,
          choices: [{ index: 0, message: { role: "assistant", content: text, refusal: null }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1100, completion_tokens: 700, total_tokens: 1800 },
        });
      }
      if (req.method === "POST" && req.url === "/v1/images/generations") {
        const j = JSON.parse(body.toString("utf8"));
        log.push({ path: req.url, size: j.size, quality: j.quality, prompt: j.prompt });
        return send(200, { created: Date.now(), data: [{ b64_json: (await png(j.size, COLORS.generate)).toString("base64") }], usage: { input_tokens: 50, output_tokens: 1000 } });
      }
      if (req.method === "POST" && req.url === "/v1/images/edits") {
        const form = await new Request("http://x", { method: "POST", headers: { "content-type": req.headers["content-type"] }, body }).formData();
        const images = form.getAll("image[]").length || form.getAll("image").length;
        const hasMask = form.has("mask");
        const size = String(form.get("size"));
        log.push({ path: req.url, images, hasMask, size, prompt: String(form.get("prompt")) });
        return send(200, { created: Date.now(), data: [{ b64_json: (await png(size, hasMask ? COLORS.edit : COLORS.reference)).toString("base64") }] });
      }
      if (req.method === "GET" && req.url.startsWith("/v1/organization/costs")) {
        log.push({ path: "/v1/organization/costs", auth: req.headers.authorization ?? "" });
        if (req.headers.authorization !== "Bearer sk-admin-mock-e2e") return send(401, { error: { message: "invalid admin key" } });
        const day = Math.floor(Date.now() / 86_400_000) * 86_400;
        return send(200, {
          object: "page",
          data: [
            { object: "bucket", start_time: day, end_time: day + 86_400, results: [{ object: "organization.costs.result", amount: { value: 1.25, currency: "usd" }, line_item: "Responses API" }, { object: "organization.costs.result", amount: { value: 0.5, currency: "usd" }, line_item: "Image models" }] },
          ],
          has_more: false,
          next_page: null,
        });
      }
      send(404, { error: { message: `mock: ${req.method} ${req.url} 미지원` } });
    } catch (e) {
      send(500, { error: { message: String(e) } });
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, log })));
}
