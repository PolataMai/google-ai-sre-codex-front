import type { ChangeSourceType } from "../change-source";

export const SOURCE_LABELS: Record<ChangeSourceType, string> = {
  release: "发布",
  config: "配置",
  database: "数据库",
};

const SOURCE_GLYPHS: Record<ChangeSourceType, string> = {
  release: "发",
  config: "配",
  database: "数",
};

export function getSourceLabel(sourceType: ChangeSourceType): string {
  return SOURCE_LABELS[sourceType] ?? "未知来源";
}

interface SourceMarkProps {
  sourceType: ChangeSourceType;
  sourceName?: string;
}

export function SourceMark({ sourceType, sourceName }: SourceMarkProps) {
  const label = getSourceLabel(sourceType);

  return (
    <span
      className="source-mark"
      data-source={sourceType}
      aria-label={sourceName ? `${label}变更，来源 ${sourceName}` : `${label}变更`}
    >
      <span className="source-mark__glyph" aria-hidden="true">
        {SOURCE_GLYPHS[sourceType]}
      </span>
      <span className="source-mark__label">{label}</span>
      {sourceName ? <span className="source-mark__name">{sourceName}</span> : null}
    </span>
  );
}
