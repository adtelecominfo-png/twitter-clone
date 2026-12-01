import { FiCheck } from "react-icons/fi";

export default function Avatar({ profile, size = "md", className = "" }) {
  const sizes = { sm: "h-9 w-9 text-xs", md: "h-11 w-11 text-sm", lg: "h-[72px] w-[72px] text-xl" };
  const name = profile?.display_name || profile?.username || "Campus";
  const initials = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "R";
  const hue = profile?.avatar_seed ? (String(profile.avatar_seed).split("").reduce((n, c) => n + c.charCodeAt(0), 0) % 3) : 0;
  const palettes = [
    "from-[#584665] to-[#30263b]",
    "from-[#734b68] to-[#3a293f]",
    "from-[#455b64] to-[#292f42]",
  ];
  const accessibleName = profile?.student_verified
    ? `${name}, verified student`
    : name;
  return <span role="img" aria-label={accessibleName} title={profile?.student_verified ? "Verified student" : undefined}
    className={`avatar-orb relative bg-gradient-to-br ${palettes[hue]} ${sizes[size] || sizes.md} shrink-0 ${className}`}>
    {initials}
    {profile?.student_verified && <span className="avatar-verified-badge" aria-hidden="true"><FiCheck size={9}/></span>}
  </span>;
}
