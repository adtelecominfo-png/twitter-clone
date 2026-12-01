import { useEffect } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { FiArrowLeft } from "react-icons/fi";
import { usePost } from "../../hooks/runsecrets";
import PostCard from "../../components/runsecrets/PostCard";
import { ConnectionNotice } from "../../components/runsecrets/Feed";
import PostReplies from "../../components/runsecrets/PostReplies";
import { getCommentCount } from "../../lib/post-metrics";

export default function PostPage() {
  const { postId } = useParams();
  const { data: post, error, isLoading, refetch } = usePost(postId);
  const { hash } = useLocation();
  const loadedPostId = post?.id;
  useEffect(() => {
    if (hash !== "#replies" || !loadedPostId) return;
    const timer = setTimeout(() => {
      const target = document.getElementById("reply-composer") || document.getElementById("replies");
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      target?.focus({ preventScroll: true });
    }, 100);
    return () => clearTimeout(timer);
  }, [hash, loadedPostId]);
  return <section className="post-thread-page">
     <header className="reference-page-header">
       <Link to="/" aria-label="Back" className="reference-back"><FiArrowLeft/></Link>
       <h1 className="font-display">Thread</h1>
    </header>
    <ConnectionNotice/>
    {isLoading && <p className="p-6 text-sm text-[#9992a8]" role="status">Loading the conversation…</p>}
    {error && <div className="p-6"><p role="alert" className="text-sm text-[#ff9caa]">This thought could not be opened. It may have been removed.</p><button onClick={() => refetch()} className="mt-4 text-sm text-[#c9adff]">Try again</button></div>}
    {post && <><PostCard post={post} detail/><PostReplies key={post.id} postId={post.id} totalCount={getCommentCount(post)}/></>}
  </section>;
}
