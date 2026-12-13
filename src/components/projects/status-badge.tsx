import { Badge } from "@/components/ui/badge";
import { statusMeta } from "@/lib/domain/constants";

export function StatusBadge({ status }: { status: string }) {
  const m = statusMeta(status);
  return <Badge variant={m.tone}>{m.label}</Badge>;
}
