import { Link, useParams } from "react-router-dom";
import { usePost } from "../../hooks/runsecrets";
import PostCard from "../../components/runsecrets/PostCard";
import { ConnectionNotice } from "../../components/runsecrets/Feed";

export default function PostPage() {
  const { postId } = useParams();
  const { data: post, error, isLoading, refetch } = usePost(postId);
  return <section>
    <header className="px-6 py-5 border-b border-white/10">
      <Link to="/" className="text-xs text-[#c9adff]">← Back to the lounge</Link>
      <h1 className="font-display mt-3 text-2xl font-extrabold">The conversation</h1>
    </header>
    <ConnectionNotice/>
    {isLoading && <p className="p-6 text-sm text-[#9992a8]" role="status">Loading the conversation…</p>}
    {error && <div className="p-6"><p role="alert" className="text-sm text-[#ff9caa]">This thought could not be opened. It may have been removed.</p><button onClick={() => refetch()} className="mt-4 text-sm text-[#c9adff]">Try again</button></div>}
    {post && <PostCard post={post}/>}
  </section>;
}
