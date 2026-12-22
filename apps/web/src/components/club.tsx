/** Nil, the Futile Club cat (face pose, from Club's Cat.astro). */
function Nil() {
  return (
    <svg className="club-nil" viewBox="0 0 100 100" aria-hidden>
      <path fill="#ff2d87" stroke="#f7f1e6" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke" d="M18 6 L35 30 Q50 25 65 30 L82 6 L86 40 Q93 52 87 63 L96 66 L85 71 L90 81 L77 79 L71 93 L61 83 L50 96 L39 83 L29 93 L23 79 L10 81 L15 71 L4 66 L13 63 Q7 52 14 40 Z" />
      <path fill="#ffffff" opacity="0.35" d="M22 16 L31 30 Q26 33 23 38 Z" />
      <g fill="none" stroke="#0e0b12" strokeWidth="3.2" strokeLinecap="round">
        <path d="M28 50 Q35 45 42 50" />
        <path d="M42 61 Q46 66 50 62 Q54 66 58 61" />
        <path d="M24 60 L6 57 M24 64 L7 66 M76 60 L94 57 M76 64 L93 66" />
      </g>
      <path fill="#0e0b12" d="M47 56 L53 56 L50 59 Z" />
      <path className="club-star" fill="#0e0b12" d="M65 37 L68 45 L76 45 L70 50 L72 58 L65 53 L58 58 L60 50 L54 45 L62 45 Z" />
    </svg>
  );
}

/** Futile Club sign-in as a swing tag hung on the stall; once signed in, the tag carries the Club name. */
export function ClubTag({ name, join = false }: { name: string | null; join?: boolean }) {
  if (name) {
    return (
      <p className="club-tag self-start">
        <span className="club-tag-card club-tag-on"><Nil /><span><strong>{name}</strong> · Futile Club</span></span>
      </p>
    );
  }
  const label = `${join ? 'Join' : 'Sign in'} with Futile Club`;
  return (
    <a href={`/auth/club/start?return=${encodeURIComponent(location.pathname)}`} aria-label={label} className="club-tag self-start">
      <span className="club-tag-card">
        <Nil />
        <span className="flex flex-col leading-none">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em]">{join ? 'Join' : 'Sign in'} with</span>
          <span className="font-display text-[22px] font-black uppercase">Futile Club</span>
        </span>
      </span>
    </a>
  );
}
