import { useLevel } from "./useLevel";

interface Props {
  label: string;
  stream: MediaStream | undefined;
  silentHint: string;
}

export const LevelMeter = ({ label, stream, silentHint }: Props) => {
  const { level, silent } = useLevel(stream);
  const percent = Math.min(100, Math.round(level * 400)); // speech is quiet; scale up for visibility
  return (
    <div style={{ margin: "6px 0" }}>
      <div>
        {label}: {stream ? "" : <em>not active</em>}
      </div>
      <div style={{ background: "#ddd", height: 12, width: 320, borderRadius: 6, overflow: "hidden" }}>
        <div style={{ background: silent ? "#c33" : "#2a2", height: "100%", width: `${percent}%` }} />
      </div>
      {stream && silent && <div style={{ color: "crimson" }}>No sound heard for 3 seconds. {silentHint}</div>}
    </div>
  );
};
