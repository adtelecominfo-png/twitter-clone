import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import Feed, { ConnectionNotice } from "../../components/runsecrets/Feed";
import { useSession } from "../../hooks/runsecrets";
import { Link } from "react-router-dom";
import Brand from "../../components/runsecrets/Brand";
import Avatar from "../../components/runsecrets/Avatar";
import Stories from "../../components/runsecrets/Stories";

export default function HomePage() {
  const [mode, setMode] = useState("latest");
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useSession();
  const requestedStoryId = searchParams.get("story");
  const clearStoryLink = () => {
    if (!requestedStoryId) return;
    const next = new URLSearchParams(searchParams);
    next.delete("story");
    setSearchParams(next, { replace: true });
  };

  return (
    <section className="home-feed" aria-label="Home feed">
      <header className="reference-page-header">
        <Brand compact/>
        <h1 className="font-display">Home</h1>
        {profile && <Link to={`/profile/${profile.username}`} aria-label="Open my public profile" className="home-profile-link"><Avatar profile={profile} size="sm"/></Link>}
      </header>

      {profile && <Stories requestedStoryId={requestedStoryId} onRequestHandled={clearStoryLink}/>}
      <ConnectionNotice />

      <div className="feed-tabs reference-feed-tabs" role="tablist" aria-label="Choose your feed">
        <button type="button" role="tab" aria-selected={mode === "latest"} className={`feed-tab ${mode === "latest" ? "is-active" : ""}`} onClick={() => setMode("latest")}>For you</button>
        <button type="button" role="tab" aria-selected={mode === "following"} className={`feed-tab ${mode === "following" ? "is-active" : ""}`} onClick={() => setMode("following")}>Following</button>
      </div>

      <Feed
        mode={mode}
        showHeader={false}
        showNotice={false}
      />
    </section>
  );
}
