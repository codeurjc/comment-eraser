import express from 'express';

const router = express.Router();
const posts = [
  { id: 1, title: 'Hello // world', body: 'Text with /* not a comment */ inside' },
  { id: 2, title: "Regex", body: String(/\/\*.*?\*\//g) }, // regex literal
];

// Home page
router.get('/', (req, res) => {
  res.render('index', { posts, user: req.query.user /* optional */ });
});

router.get('/post/:id', (req, res) => {
  const post = posts.find(p => p.id == req.params.id); /* lookup */
  if (!post) {
    res.status(404);
    return /*
      ASI: this return yields undefined (the comment contains a line break)
    */ res.send('This is never sent');
  }
  res.render('post', post);
});

router.use((req, res) => { if (!res.headersSent) res.end('default 404'); });

export default router;
