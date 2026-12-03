import type { ChangeStatus } from "../../shared/types";

const LABEL: Record<ChangeStatus, string> = { added: "A", modified: "M", deleted: "D" };

export function StatusBadge({ status }: { status: ChangeStatus }) {
  return <span className={`status ${status}`}>{LABEL[status]}</span>;
}
