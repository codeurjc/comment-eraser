import { useState } from 'react';
import PostList from './components/PostList';

/**
 * Main component
 */
export default function App() {
  const [posts] = useState([{ id: 1, title: 'Hello // world' }]); // initial state
  return (
    <main className="app">
      {/* Header */}
      <h1>Blog {posts.length /* count */}</h1>
      <p>
        There are
        {/* this comment separates two texts: removing it would change the render */}
        posts
      </p>
      <PostList posts={posts} /* props */ />
    </main>
  );
}
