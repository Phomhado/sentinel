import "../styles/components/ProgressBar.css";

export default function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const value = Math.min(100, Math.max(0, percent));
  return <progress className="progress-bar" aria-label={label} max={100} value={value} />;
}
