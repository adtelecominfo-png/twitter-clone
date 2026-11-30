import { useState } from "react";
import { MdOutlineMail, MdPassword } from "react-icons/md";
import "./_group.css";

const XMark = ({ className = "" }: { className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export function Current() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  return (
    <div className="current-login mx-auto flex h-screen max-w-screen-xl px-6">
      <div className="hidden flex-1 items-center justify-center lg:flex">
        <XMark className="w-2/3 fill-white" />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center">
        <form
          className="flex w-full max-w-md flex-col gap-4"
          onSubmit={(event) => event.preventDefault()}
        >
          <XMark className="mx-auto w-24 fill-white lg:hidden" />
          <h1 className="text-4xl font-extrabold text-white">Let&apos;s go.</h1>
          <label className="input input-bordered">
            <MdOutlineMail />
            <input
              type="text"
              placeholder="username"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label className="input input-bordered">
            <MdPassword />
            <input
              type="password"
              placeholder="Password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button className="btn btn-primary" type="submit">Login</button>
        </form>
        <div className="mt-4 flex w-full max-w-md flex-col gap-2 text-center">
          <p className="text-lg text-white">Don&apos;t have an account?</p>
          <button className="btn btn-primary btn-outline w-1/2 self-center">
            Sign up
          </button>
        </div>
      </div>
    </div>
  );
}
