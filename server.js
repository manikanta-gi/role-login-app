const { createApp } = require('./src/server');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const { server } = createApp();

server.listen(PORT, HOST, () => {
  console.log(`Role Login App running at http://${HOST}:${PORT}`);
});
