export function getCommentCount(post) {
  const summary = post.comments?.[0];
  return typeof summary?.count === "number" ? summary.count : post.comments?.length || 0;
}

export function getActivityScore(post) {
  return (post.likes?.length || 0) + getCommentCount(post) * 2 + (post.reposts?.length || 0) * 2;
}
