import { useState } from "react";
import { FiClock, FiUsers } from "react-icons/fi";
import { useSession } from "../../hooks/runsecrets";
import Composer from "../../components/runsecrets/Composer";
import Feed, { ConnectionNotice } from "../../components/runsecrets/Feed";

const tabs = [
  { id: "latest", label: "For you", note: "Latest posts, in order", icon: FiClock },
  { id: "following", label: "Following", note: "Voices you follow", icon: FiUsers },
];

export default function HomePage() {
  const [mode, setMode] = useState("latest");
  const { profile } = useSession();

  return (
    <section className="home-feed" aria-label="Home feed">
      <header className="home-heading">
        <div className="home-heading-copy">
          <p className="eyebrow">RUNSecrets / campus feed</p>
          <h1 className="font-display">Home</h1>
          <p className="home-description">
            {profile
              ? "A chronological look at what your campus is saying."
              : "The thoughts, questions, and small moments happening around campus."}
          </p>
        </div>
        <span className="live-mark"><span aria-hidden="true" />Live campus</span>
      </header>

      <ConnectionNotice />

      <div className="feed-tabs" role="tablist" aria-label="Choose your feed">
        {tabs.map(({ id, label, note, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            className={`feed-tab ${mode === id ? "is-active" : ""}`}
            onClick={() => setMode(id)}
          >
            <Icon aria-hidden="true" />
            <span className="feed-tab-copy">
              <span className="feed-tab-label">{label}</span>
              <span className="feed-tab-note">{note}</span>
            </span>
          </button>
        ))}
      </div>

      <Composer />
      <Feed
        mode={mode}
        showComposer={false}
        showHeader={false}
        showNotice={false}
      />
    </section>
  );
}
