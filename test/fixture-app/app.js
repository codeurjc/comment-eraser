// Example application
import express from 'express'; // web framework
import mustacheExpress from 'mustache-express';
import router from './routes/index.js';

/*
 * Template configuration
 */
const app = express();
app.set('views', import.meta.dirname + '/views'); // views folder
app.engine('html', mustacheExpress(/* no cache */));
app.set('view engine', 'html');

app.use(express.static(import.meta.dirname + '/public')); // static files
app.use('/', router);

const port = process.env.PORT ?? 3000; // port
app.listen(port, () => console.log(`Listening on http://localhost:${port} // ok`));
