const http = require('node:http');

const port = process.env.PORT || 3000;
const greeting = process.env.GREETING || 'hello from the container';

http
  .createServer((req, res) => {
    console.log(`${req.method} ${req.url}`);
    res.end(`${greeting}\n`);
  })
  .listen(port, () => {
    console.log(`listening on port ${port}`);
  });
