type LogoProps = {
  size?: number;
  /** Colour of the outer and third squares. */
  fg?: string;
  /** Colour of the second and fourth squares; set it to the colour behind the logo. */
  bg?: string;
  className?: string;
};

// Four rounded squares, each turned a little further than the one before: a doorway into depth.
function Logo({ size = 32, fg = "#111827", bg = "#FFFFFF", className }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Logo" className={className} style={{ flexShrink: 0 }}>
      <rect x="8" y="8" width="104" height="104" rx="26" fill={fg} />
      <rect x="20" y="20" width="80" height="80" rx="19" fill={bg} transform="rotate(14 60 60)" />
      <rect x="32" y="32" width="56" height="56" rx="13" fill={fg} transform="rotate(28 60 60)" />
      <rect x="44" y="44" width="32" height="32" rx="8" fill={bg} transform="rotate(42 60 60)" />
    </svg>
  );
}

export default Logo;
