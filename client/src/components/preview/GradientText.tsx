interface GradientTextProps {
  text: string;
  color?: string;
  endColor: string;
}

export default function GradientText({ text, color = '#ffffff', endColor }: GradientTextProps) {
  return (
    <span className="relative block">
      {text}
      <span
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `linear-gradient(135deg, ${color}, ${endColor})`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          WebkitTextStrokeWidth: 0,
          textShadow: 'none',
        }}
      >
        {text}
      </span>
    </span>
  );
}
