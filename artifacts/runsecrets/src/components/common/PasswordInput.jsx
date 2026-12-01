import { useId, useState } from "react";
import { FiEye, FiEyeOff } from "react-icons/fi";

export default function PasswordInput({ id, className = "", containerClassName = "", ...props }) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const [visible, setVisible] = useState(false);
  return <span className={`relative block min-w-0 ${containerClassName}`}>
    <input {...props} id={inputId} type={visible ? "text" : "password"} className={`w-full min-w-0 ${className}`} style={{ ...props.style, paddingRight: "3rem" }}/>
    <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? "Hide password" : "Show password"} aria-controls={inputId} aria-pressed={visible} title={visible ? "Hide password" : "Show password"} className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-[#b9a6d5] hover:bg-white/[.06] hover:text-white">
      {visible ? <FiEyeOff size={18}/> : <FiEye size={18}/>}
    </button>
  </span>;
}
