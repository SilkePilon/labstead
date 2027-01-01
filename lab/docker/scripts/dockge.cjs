const { io } = require('socket.io-client');
const { password } = JSON.parse(process.env.LAB_INPUT);
const socket = io('http://127.0.0.1:5001', { transports: ['websocket'] });
const timer = setTimeout(() => {
  console.error('setup got no answer');
  process.exit(1);
}, 30000);
socket.emit('setup', 'alex', password, (reply) => {
  clearTimeout(timer);
  if (reply.ok) console.log('{}');
  else console.error(reply.msg);
  process.exit(reply.ok ? 0 : 1);
});
