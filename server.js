'use strict';

require('dotenv').config?.();
const path = require('path');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const db = require('./src/database');
const { GameManager } = require('./src/game-manager');

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-this-secret-before-deploying';
if (process.env.NODE_ENV === 'production' && JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET phải có ít nhất 32 ký tự trong môi trường production.');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, pingInterval: 25000, pingTimeout: 20000, maxHttpBufferSize: 1e6 });
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Thử lại sau một lúc nhé.' } });
const generalLimiter = rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api/', generalLimiter);

function issueToken(user) { return jwt.sign({ sub: user.id, username: user.username }, JWT_SECRET, { expiresIn: '14d' }); }
function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  try { const payload = jwt.verify(token, JWT_SECRET); req.userId = String(payload.sub); next(); }
  catch { res.status(401).json({ error: 'Phiên đăng nhập hết hạn. Hãy đăng nhập lại.' }); }
}

app.get('/api/health', (_req,res)=>res.json({ ok:true, game:'BLOCK HUNT 3D', time:new Date().toISOString() }));
app.post('/api/auth/register', authLimiter, async (req,res)=>{
  try {
    const username=String(req.body?.username||'').trim();
    const email=String(req.body?.email||'').trim().toLowerCase();
    const password=String(req.body?.password||'');
    const displayName=String(req.body?.displayName||username).trim().slice(0,32);
    if(!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return res.status(400).json({error:'Tên tài khoản gồm 3–24 ký tự: chữ, số hoặc dấu gạch dưới.'});
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) return res.status(400).json({error:'Email chưa hợp lệ.'});
    if(password.length<8||password.length>72) return res.status(400).json({error:'Mật khẩu phải từ 8 đến 72 ký tự.'});
    if(displayName.length<2) return res.status(400).json({error:'Tên hiển thị cần ít nhất 2 ký tự.'});
    const user=await db.createUser({username,email,password,displayName});
    res.status(201).json({token:issueToken(user),user});
  } catch(err) {
    if(err.code==='23505') return res.status(409).json({error:'Tên tài khoản hoặc email đã tồn tại.'});
    console.error('[register]',err); res.status(500).json({error:'Không tạo được tài khoản. Thử lại nhé.'});
  }
});
app.post('/api/auth/login', authLimiter, async (req,res)=>{
  try {
    const identifier=String(req.body?.identifier||'').trim(); const password=String(req.body?.password||'');
    if(!identifier||!password) return res.status(400).json({error:'Nhập tên tài khoản/email và mật khẩu.'});
    const row=await db.findUserByLogin(identifier);
    if(!row||!(await db.verifyPassword(row,password))) return res.status(401).json({error:'Thông tin đăng nhập không đúng.'});
    const user=await db.getPublicUser(row.id); res.json({token:issueToken(user),user});
  } catch(err){console.error('[login]',err);res.status(500).json({error:'Đăng nhập gặp lỗi.'});}
});
app.get('/api/auth/me', requireAuth, async (req,res)=>{
  const user=await db.getPublicUser(req.userId); if(!user)return res.status(404).json({error:'Không tìm thấy tài khoản.'}); res.json({user});
});
app.put('/api/profile/outfit', requireAuth, async(req,res)=>{
  const outfit=req.body?.outfit||{};
  const colors=['body','accent','hair'];
  const clean={};
  for(const key of colors){const value=String(outfit[key]||'');if(!/^#[0-9a-fA-F]{6}$/.test(value))return res.status(400).json({error:'Màu trang phục không hợp lệ.'});clean[key]=value;}
  const user=await db.updateUser(req.userId,{outfit:clean});res.json({user});
});
app.get('/api/leaderboard', async(_req,res)=>{res.json({players:await db.leaderboard(20)});});
app.get('/api/missions', requireAuth, async(req,res)=>{
  const user=await db.getPublicUser(req.userId); if(!user)return res.status(404).json({error:'Không tìm thấy tài khoản.'});
  res.json({missions:[
    {id:'join',title:'Vào sân chơi',description:'Tham gia một trận đấu',progress:Math.min(user.matches,1),goal:1,reward:50},
    {id:'wins',title:'Chiến thắng đầu tiên',description:'Thắng một trận đấu',progress:Math.min(user.wins,1),goal:1,reward:100},
    {id:'catches',title:'Thợ săn tập sự',description:'Bắt hoặc hạ gục 3 người trốn',progress:Math.min(user.catches,3),goal:3,reward:120}
  ]});
});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));

io.use(async(socket,next)=>{
  try {
    const token=socket.handshake.auth?.token;
    if(!token) return next(new Error('Bạn cần đăng nhập để chơi.'));
    const payload=jwt.verify(token,JWT_SECRET);
    const user=await db.getPublicUser(String(payload.sub));
    if(!user)return next(new Error('Tài khoản không tồn tại.'));
    socket.data.user=user; next();
  } catch { next(new Error('Phiên đăng nhập hết hạn.')); }
});

async function start(){
  await db.initDatabase();
  const game=new GameManager(io);
  io.on('connection',socket=>game.attach(socket,socket.data.user));
  server.listen(PORT,'0.0.0.0',()=>console.log(`BLOCK HUNT 3D listening on ${PORT}`));
}
start().catch(err=>{console.error('Startup failed:',err);process.exit(1);});
