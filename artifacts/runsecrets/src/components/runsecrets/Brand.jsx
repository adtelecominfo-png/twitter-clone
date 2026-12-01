import { Link } from "react-router-dom";

export default function Brand({ compact = false }) {
  return (
    <Link to="/" className="inline-flex items-center gap-3 group" aria-label="RUNSecrets home">
      <span className="relative grid h-11 w-11 place-items-center rounded-[16px] bg-[#261e33] transition-transform group-hover:-rotate-6">
        <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden="true">
          <path d="M9 29V11h11c6 0 9 3 9 8 0 3-2 6-5 7l7 9h-9l-6-8h-1v8H9zm7-13v5h4c2 0 3-1 3-3s-1-2-3-2h-4z" fill="#c9adff" />
          <circle cx="31" cy="10" r="4" fill="#c7f36b" />
        </svg>
      </span>
      {!compact && <span className="brand-word font-display text-[19px] font-extrabold tracking-[-.055em]">RUN<span className="text-[#c9adff]">Secrets</span></span>}
    </Link>
  );
}
