import { z } from "zod";
import { CONTENT_TYPES, PROJECT_STATUSES } from "@/lib/domain/constants";

const contentTypeValues = CONTENT_TYPES.map((c) => c.value) as [string, ...string[]];
const statusValues = PROJECT_STATUSES.map((s) => s.value) as [string, ...string[]];

export const ProjectInputSchema = z.object({
  name: z.string().trim().min(1, "프로젝트명을 입력하세요.").max(100),
  title: z.string().trim().max(150),
  contentType: z.enum(contentTypeValues),
  topic: z.string().trim().max(200),
  industry: z.string().max(50),
  accidentType: z.string().max(50),
  description: z.string().max(5000),
  status: z.enum(statusValues),
  tags: z.array(z.string().max(30)).max(30),
  brandId: z.string().max(100).nullable(),
  assigneeName: z.string().max(50),
  reviewerName: z.string().max(50),
  approverName: z.string().max(50),
  publishedUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "http(s) URL을 입력하세요." }).max(500)]),
  dueDate: z.date().nullable(),
  publishedAt: z.date().nullable(),
});
