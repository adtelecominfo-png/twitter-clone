import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useSession } from "../../hooks/runsecrets";
import { safeNextPath } from "../../lib/auth-navigation";
import Brand from "../../components/runsecrets/Brand";

export default function AuthCallback() {
  // The configured Supabase client automatically exchanges PKCE callback codes.
  const { user, loading, error } = useSession();
  const [params] = useSearchParams();
  const providerError = params.has("error") || params.has("error_description");
  if (!loading && user && !providerError) return <Navigate to={safeNextPath(params.get("next"))} replace/>;
  return <main className="mx-auto flex min-h-[100dvh] w-full max-w-lg flex-col justify-center gap-6 px-6 py-10">
    <Brand/>
    <section className="rounded-3xl border border-white/10 bg-[#1b1723] p-7">
      <h1 className="font-display text-2xl font-extrabold">{loading ? "Finishing sign-in…" : "Sign-in wasn’t completed"}</h1>
      {loading ? <p role="status" className="mt-3 text-sm text-[#aaa2b3]">Securely connecting your account.</p> : <>
        <p role="alert" className="mt-3 text-sm leading-6 text-[#aaa2b3]">{providerError || error ? "The sign-in link was cancelled, expired, or could not be verified." : "No active sign-in was returned. Please try again."}</p>
        <Link to="/login" className="mt-6 inline-block rounded-full bg-[#c7f36b] px-5 py-3 text-sm font-bold text-[#1b2011]">Back to log in</Link>
      </>}
    </section>
  </main>;
}
