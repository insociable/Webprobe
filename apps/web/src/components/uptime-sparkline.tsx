type UptimeSparklineProps = {
  values: number[];
};

export function UptimeSparkline({ values }: UptimeSparklineProps) {
  if (values.length === 0) {
    return (
      <p className="text-sm text-[#7f8a9f]">
        Pas encore assez de mesures pour tracer le temps de réponse.
      </p>
    );
  }

  const width = 320;
  const height = 64;
  const max = Math.max(...values, 1);
  const points = values
    .map((value, index) => {
      const x =
        values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
      const y = height - (value / max) * (height - 6) - 3;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Temps de réponse récent"
      className="h-16 w-full max-w-md text-[#51d3a5]"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        points={points}
      />
    </svg>
  );
}
