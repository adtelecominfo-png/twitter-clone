import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiCheck, FiClock } from "react-icons/fi";
import { useCastPollVote, useSession } from "../../hooks/runsecrets";

const compactCount = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export default function PollWidget({ postId, poll }) {
  const { profile } = useSession();
  const castVote = useCastPollVote();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(poll?.viewer_option_id || "");
  const [changing, setChanging] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setSelected(poll?.viewer_option_id || "");
    setChanging(false);
  }, [poll?.viewer_option_id, postId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!poll?.options?.length) {
    return <div className="poll-widget mt-4" role="status">Poll choices are unavailable right now.</div>;
  }

  const closed = new Date(poll.ends_at).getTime() <= now;
  const resultsVisible = Boolean(poll.results_visible && !changing);
  const hasVoted = Boolean(poll.viewer_option_id);
  const totalVotes = resultsVisible ? Number(poll.options[0]?.total_votes || 0) : 0;

  const submit = async () => {
    if (!profile) { navigate("/login"); return; }
    if (!selected) { setErrorMessage("Choose an answer first."); return; }
    setErrorMessage("");
    try {
      await castVote.mutateAsync({ postId, optionId: selected });
      setChanging(false);
    } catch (error) {
      setErrorMessage(error?.message || "Your vote could not be saved. Try again.");
    }
  };

  return <section className="poll-widget mt-4" aria-label="Poll" data-testid={`poll-widget-${postId}`} data-poll-state={resultsVisible ? "results" : "voting"}>
    <ul className="poll-options" role={resultsVisible ? "list" : "radiogroup"} aria-label="Poll answer choices">
      {poll.options.map((option) => {
        const votes = resultsVisible ? Number(option.vote_count || 0) : 0;
        const percent = resultsVisible && totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
        const chosen = selected === option.id;
        return <li key={option.id}>
          {resultsVisible ? <div className={`poll-result ${chosen ? "is-selected" : ""}`}>
            <span className="poll-result-fill" style={{ width: `${percent}%` }} aria-hidden="true"/>
            <span className="poll-result-label">{option.label}{chosen && <FiCheck aria-label="Your choice"/>}</span>
            <span className="poll-result-percent">{percent}%</span>
          </div> : <label className={`poll-choice ${chosen ? "is-selected" : ""}`}>
            <input
              type="radio"
              name={`poll-${postId}`}
              value={option.id}
              checked={chosen}
              onChange={() => setSelected(option.id)}
            />
            <span>{option.label}</span>
          </label>}
        </li>;
      })}
    </ul>
    {!resultsVisible && <div className="poll-vote-actions">
      {!profile ? <Link to="/login" className="poll-submit">Sign in to vote</Link> :
        <button type="button" data-testid={`poll-submit-${postId}`} onClick={submit} disabled={!selected || castVote.isPending} className="poll-submit">
          {castVote.isPending ? "Saving…" : hasVoted ? "Update vote" : "Vote"}
        </button>}
      {hasVoted && !closed && <button type="button" onClick={() => { setChanging(false); setSelected(poll.viewer_option_id); }}
        className="poll-cancel-change">Keep my vote</button>}
    </div>}
    {resultsVisible && hasVoted && !closed && !changing && <button type="button" data-testid={`poll-change-${postId}`}
      onClick={() => { setChanging(true); setSelected(poll.viewer_option_id); }}
      className="poll-change-vote">Change your vote</button>}
    <div className="poll-meta"><FiClock aria-hidden="true"/><span>{closed ? "Poll closed" : `Closes ${new Date(poll.ends_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`}</span>{resultsVisible && <><span aria-hidden="true">·</span><span>{compactCount.format(totalVotes)} {totalVotes === 1 ? "vote" : "votes"}</span></>}</div>
    {errorMessage && <p role="alert" className="poll-error">{errorMessage}</p>}
  </section>;
}
