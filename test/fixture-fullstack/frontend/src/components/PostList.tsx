// Post list in TypeScript
interface Post {
  id: number; // identifier
  title: string;
}

export default function PostList({ posts }: { posts: Post[] }) {
  return (
    <ul>
      {posts.map((p) => (
        // each item
        <li key={p.id}>{p.title}</li>
      ))}
    </ul>
  );
}
